import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { DECISIONS } from '../../../../shared/vn/common.ts';
import type { ImportPreview } from '../../../../shared/vn/imports.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText, type Tx } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { Klammer, Whole } from '../shared/Parts.tsx';
import { moneyKeys } from '../shared/queries.ts';
import { Refusal } from './index.tsx';
import { Mapping } from './Mapping.tsx';
import { Rows } from './Rows.tsx';

/** One change after the other, with the last refusal beside it. True when it went through. */
export type Run = (work: () => Promise<unknown>) => Promise<boolean>;

const ready = (d: ImportPreview) => d.counts.new + d.counts.match + d.counts.income;
/** Nothing can be taken over before a person says what the columns or accounts mean. */
const unmapped = (d: ImportPreview) => !ready(d) && !d.sameFile && (d.layout === 'datev' ? !d.mapping.bankAccounts?.length : d.layout === 'table' && d.errors === d.rows);

function headline(d: ImportPreview, tx: Tx, num: (n: number) => string) {
  if (d.status !== 'preview') return tx(`import.head.${d.status}`);
  if (unmapped(d)) return tx(d.layout === 'datev' ? 'import.head.accounts' : 'import.head.columns');
  const n = ready(d);
  return n === 0 ? tx('import.head.nothing') : n === 1 ? tx('import.head.one') : tx('import.head.many', { count: num(n) });
}

export function Preview({ id, mayWrite }: { id: string; mayWrite: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();
  const [undoing, setUndoing] = useState(false);
  const q = useQuery({ queryKey: ['imports', id], queryFn: () => api<ImportPreview>(`/imports/${encodeURIComponent(id)}`), retry: false });
  const d = q.data;
  const title = d ? headline(d, tx, fmt.num) : tx('import.title');
  useTitle(title);

  if (q.isError && !d) {
    return (
      <div className="page">
        <PageHead title={tx('import.gone')} intro={tx('import.goneWhy')} />
        <div className="actions-row"><Link className="btn btn-primary" to="/einlesen">{tx('import.all')}</Link><button className="btn" onClick={() => void q.refetch()}>{tx('vn.retry')}</button></div>
      </div>
    );
  }
  if (!d) return <div className="page"><PageHead title={title} /><p className="sr-only" role="status">{tx('vn.loading')}</p><div className="skeleton" style={{ width: 320, height: 120 }} /></div>;

  // Fields that hold the focus are never disabled while the server works. What follows from a change is read again, never worked out here.
  const run: Run = async (work) => {
    setBusy(true);
    setError(undefined);
    let done = true;
    try {
      await work();
    } catch (err) {
      setError(err as Error);
      done = false;
    }
    await qc.invalidateQueries({ queryKey: ['imports'] });
    setBusy(false);
    return done;
  };
  const finish = (path: 'commit' | 'undo', body: unknown) => run(async () => {
    await api(`/imports/${id}/${path}`, { method: 'POST', body });
    setUndoing(false);
    window.scrollTo(0, 0);
    for (const queryKey of moneyKeys) void qc.invalidateQueries({ queryKey });
  });
  const change = d.status === 'preview' && mayWrite;
  const first = unmapped(d);
  const n = ready(d);
  const open = d.effect.reduce((sum, e) => sum + Math.max(0, e.openCents), 0);
  const discard = <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await api(`/imports/${id}`, { method: 'DELETE' }); void navigate('/einlesen'); })}>{tx('import.discard')}</button>;
  const mapping = change && d.layout !== 'bank' && <Mapping key={JSON.stringify([d.mapping, d.header])} d={d} first={first} busy={busy} discard={first && discard} save={(m) => run(() => api(`/imports/${id}/mapping`, { method: 'PUT', body: m }))} />;
  return (
    <div className="page vn">
      <PageHead title={title} intro={tx(d.status === 'preview' ? 'import.lede.preview' : `import.lede.${d.status}`, { file: d.fileName, rows: fmt.num(d.rows), when: d.finishedAt ? fmt.dateTime(d.finishedAt) : '' })} actions={<Link className="btn" to="/einlesen">{tx('import.all')}</Link>} />
      <Refusal error={error} />
      {d.sameFile && <p className="alert alert-warn">{tx('import.sameFile', { when: fmt.dateTime(d.sameFile.at) })} <Link to={`/einlesen/${d.sameFile.id}`}>{tx('import.sameFile.open')}</Link></p>}
      {first && mapping}

      {!first && d.status !== 'undone' && (
        <section className="wirkung" aria-labelledby="import-effect">
          <h2 id="import-effect" className="sr-only">{tx('import.effect')}</h2>
          {d.effect.length > 0 && (
            <div className="aufteilung">
              <Whole cents={d.effect.reduce((sum, e) => sum + e.countedCents, 0)} label={tx(d.status === 'preview' ? 'import.effect.whole' : 'import.effect.wholeDone')} />
              <Klammer closed={!open} />
              <table className="teile-z" aria-label={tx('import.effect.byLine')}>
                <tbody>
                  {d.effect.map((e) => (
                    <tr key={e.lineId}>
                      <th scope="row">{e.line}<small>{e.project}</small></th>
                      <td className="z">{fmt.cents(e.countedCents)}{e.openCents > 0 && <small className="unklar">{tx('import.effect.open', { amount: fmt.cents(e.openCents) })}</small>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <ul className="anzahl">
            {DECISIONS.filter((k) => d.counts[k]).map((k) => <li key={k}><b className="z">{fmt.num(d.counts[k])}</b> {tx(`import.count.${k}`)}</li>)}
          </ul>
          {!!d.errors && <p className="fehler-z"><b className="unklar">{d.errors === 1 ? tx('import.errors.one') : tx('import.errors.many', { count: fmt.num(d.errors) })}</b> <a href={`/api/v1/imports/${id}/errors.csv`} download>{tx('import.errors.csv')}</a></p>}
          {change && (
            <div className="acts">
              {n > 0 && <button className="btn btn-primary" disabled={busy} aria-busy={busy || undefined} onClick={() => void finish('commit', { expected: d.counts })}>{tx('import.commit')}</button>}
              {discard}
            </div>
          )}
          {change && n > 0 && <p className="hint">{tx(open ? 'import.commit.open' : 'import.commit.hint')}</p>}
        </section>
      )}
      {d.status === 'committed' && (
        <div className="acts nach">
          {open ? <Link className="btn btn-primary" to="/offen">{tx('import.toOpen')}</Link> : <Link className="btn btn-primary" to="/belege">{tx('import.toReceipts')}</Link>}
          {mayWrite && !undoing && <button className="btn" onClick={() => setUndoing(true)}>{tx('import.undo')}</button>}
        </div>
      )}
      {undoing && d.status === 'committed' && (
        <section className="section" aria-labelledby="import-undo">
          <h2 id="import-undo">{tx('import.undo.title')}</h2>
          <p>{tx('import.undo.text')}</p>
          <div className="actions-row">
            <button className="btn btn-danger" disabled={busy} aria-busy={busy || undefined} onClick={() => void finish('undo', {})}>{tx('import.undo.sure')}</button>
            <button className="btn" disabled={busy} autoFocus onClick={() => setUndoing(false)}>{tx('import.cancel')}</button>
          </div>
        </section>
      )}
      {!first && mapping}
      {/* Without the meaning of the columns every row would only complain. */}
      {!(first && change && d.layout === 'table') && <Rows d={d} change={change && !first} busy={busy} run={run} />}
    </div>
  );
}
