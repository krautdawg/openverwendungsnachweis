import { Link, useSearchParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { useProjects } from '../shared/queries.ts';
import { GrantForm } from './GrantForm.tsx';
import './grants.css';

/** /foerderungen: every grant with its amounts; `?neu` is the form for a new one, `?neu&plan=<id>` for a further funder of that plan. */
export function GrantList({ me }: { me: Me }) {
  const [params] = useSearchParams();
  const mayManage = me.permissions.grants === 'write';
  return params.has('neu') && mayManage ? <GrantForm plan={params.get('plan')} /> : <List mayManage={mayManage} />;
}

function List({ mayManage }: { mayManage: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  useTitle(tx('grants.title'));
  const { data, isPending, isError, refetch } = useProjects();
  const amount = (cents: number | null) => (cents === null ? tx('vn.noPlan') : fmt.cents(cents));
  const add = <Link className="btn btn-primary" to="/foerderungen?neu">{tx('grants.new')}</Link>;
  const empty = data?.items.length === 0;
  return (
    <div className="page vn">
      <PageHead title={tx('grants.title')} intro={empty ? undefined : tx('grants.list.intro')} actions={mayManage && !empty ? add : undefined} />
      {isPending && <p className="muted" role="status">{tx('vn.loading')}</p>}
      {isError && <div className="alert alert-error" role="alert">{tx('vn.overview.failed')} <button type="button" className="linklike" onClick={() => void refetch()}>{tx('vn.retry')}</button></div>}
      {empty && (
        <div className="leer">
          <h2>{tx(mayManage ? 'grants.empty' : 'grants.empty.lead')}</h2>
          <p className="muted">{tx(mayManage ? 'grants.empty.why' : 'grants.empty.leadWhy')}</p>
          {mayManage && add}
        </div>
      )}
      {!!data?.items.length && (
        <section className="uebersicht" aria-label={tx('grants.title')}>
          <table>
            <thead><tr><th scope="col">{tx('vn.overview.grant')}</th><th scope="col" className="r">{tx('vn.amount.approved')}</th><th scope="col" className="r">{tx('vn.amount.counted')}</th><th scope="col" className="r">{tx('vn.amount.open')}</th><th scope="col" className="r">{tx('vn.amount.rest')}</th><th scope="col">{tx('grants.list.next')}</th></tr></thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id}>
                  <th scope="row"><Link to={`/foerderungen/${p.id}`}>{p.name}</Link><small>{p.funders.join(', ')}</small></th>
                  <td className="r z" data-l={tx('vn.amount.approved')}>{amount(p.approvedCents)}</td>
                  <td className="r z" data-l={tx('vn.amount.counted')}>{fmt.cents(p.countedCents)}</td>
                  <td className={`r z${p.openCents ? ' unklar' : ''}`} data-l={tx('vn.amount.open')}>{fmt.cents(p.openCents)}</td>
                  <td className="r z" data-l={tx('vn.amount.rest')}>{amount(p.restCents)}</td>
                  <td data-l={tx('grants.list.next')}>
                    {p.points > 0 && <b className="unklar">{tx(p.points === 1 ? 'vn.overview.points.one' : 'vn.overview.points.many', { count: p.points })}</b>}
                    <small>{p.nextDeadline?.on ? `${tx(`vn.deadline.${p.nextDeadline.kind}`)}: ${tx('vn.deadline.latest', { day: fmt.day(p.nextDeadline.on) })}` : tx('grants.list.noDay')}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">{tx('vn.amount.rest')}: {tx('vn.amount.restNote')}</p>
        </section>
      )}
    </div>
  );
}
