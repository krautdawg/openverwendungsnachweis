import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import type { z } from 'zod';
import type { Payout, payoutList } from '../../../../shared/vn/deadlines.ts';
import type { Funding, Project } from '../../../../shared/vn/grants.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Stated } from '../shared/Parts.tsx';
import { moneyKeys } from '../shared/queries.ts';

/** Every payout with the day until which the recorded rule wants it spent, and the day a person says it was. */
export function Payouts({ project }: { project: Project }) {
  const tx = useText();
  const { hash } = useLocation();
  const section = useRef<HTMLElement>(null);
  useEffect(() => { if (hash === '#auszahlungen') section.current?.scrollIntoView(); }, [hash]);
  return (
    <section ref={section} className="grenzen" id="auszahlungen" aria-labelledby="ausz-titel">
      <h2 id="ausz-titel">{tx('budget.payouts')}</h2>
      {project.fundings.map((f) => <OfFunding key={f.id} f={f} project={project} named={project.fundings.length > 1} />)}
    </section>
  );
}

function OfFunding({ f, project, named }: { f: Funding; project: Project; named: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const { data, isError, refetch } = useQuery({ queryKey: ['project', project.id, 'payouts', f.id], queryFn: () => api<z.infer<typeof payoutList>>(`/fundings/${f.id}/payouts`) });
  if (isError) return <div className="alert alert-error" role="alert">{tx('budget.payouts.failed')} <button type="button" className="linklike" onClick={() => void refetch()}>{tx('vn.retry')}</button></div>;
  if (!data) return <p className="muted">{tx('vn.loading')}</p>;
  const request = data.procedure === 'request';
  return (
    <>
      {named && <h3>{f.funder}</h3>}
      <p className="muted">
        {data.procedure ? (request ? tx('budget.payouts.request', { place: data.place ?? '' }) : tx(`vn.deadline.note.${data.procedure as 'draw' | 'schedule' | 'reimburse'}`)) : tx('vn.missing.spend')}{' '}
        {!data.procedure && project.mayManage && <Link to={`/foerderungen/${project.id}/regeln`}>{tx('budget.toRules')}</Link>}
      </p>
      {!data.items.length ? <p className="muted">{tx('budget.payouts.none')}</p> : (
        <table>
          <thead><tr><th scope="col">{tx('budget.col.payout')}</th><th scope="col">{tx('budget.col.until')}</th><th scope="col">{tx('budget.col.today')}</th></tr></thead>
          <tbody>
            {data.items.map((p) => (
              <tr key={p.incomeId}>
                <th scope="row"><span className="z">{fmt.euro(p.cents)}</span><small>{tx('budget.payouts.on', { day: fmt.day(p.receivedOn) })}</small></th>
                <td data-l={tx('budget.col.until')}>{p.until ? tx('vn.deadline.latest', { day: fmt.day(p.until) }) : tx('budget.noDay')}</td>
                <td data-l={tx('budget.col.today')}>{request ? <Judged p={p} mayManage={project.mayManage} /> : data.procedure ? tx('budget.payouts.noRule') : <Stated state={p.state} missing={[]} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function Judged({ p, mayManage }: { p: Payout; mayManage: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Stated state={p.state} missing={p.missing}>{p.spentOn && tx('budget.payouts.spentOn', { day: fmt.day(p.spentOn) })}</Stated>
      {p.unusedCents !== null && <small className={p.state === 'outside' ? 'ausser' : undefined}>{tx(p.state === 'outside' ? 'budget.payouts.unused' : 'budget.payouts.notYet', { amount: fmt.euro(p.unusedCents), day: fmt.day(p.until) })}</small>}
      {mayManage && (editing ? <SpentForm p={p} onDone={() => setEditing(false)} /> : <button type="button" className="btn" onClick={() => setEditing(true)}>{tx(p.spentOn ? 'budget.payouts.change' : 'budget.payouts.enter')}</button>)}
    </>
  );
}

function SpentForm({ p, onDone }: { p: Payout; onDone: () => void }) {
  const tx = useText();
  const qc = useQueryClient();
  const [day, setDay] = useState(p.spentOn ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api(`/payouts/${p.incomeId}/spent`, { method: 'PUT', body: { spentOn: day || null } });
      await Promise.all(moneyKeys.map((queryKey) => qc.invalidateQueries({ queryKey: [...queryKey] })));
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fieldError('spentOn') ?? err.problem.title) : tx('shell.tryAgain'));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={(e) => void save(e)} noValidate>
      <Field label={tx('budget.payouts.day')} hint={tx('budget.payouts.dayHint')} type="date" value={day} onChange={(e) => setDay(e.target.value)} error={error} autoFocus />
      <div className="acts"><button className="btn btn-primary" disabled={busy || day === (p.spentOn ?? '')}>{tx('budget.payouts.save')}</button><button type="button" className="btn btn-ghost" onClick={onDone}>{tx('budget.payouts.cancel')}</button></div>
    </form>
  );
}
