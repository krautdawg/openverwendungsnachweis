import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import type { ConditionDto, Funding } from '../../../../shared/vn/grants.ts';
import type { Proof, ProofRow } from '../../../../shared/vn/proofs.ts';
import { Field } from '../../../components/Field.tsx';
import { useText, type Tx } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import type { TabProps } from '../shared/ProjectFrame.tsx';
import { usePlans } from '../shared/queries.ts';
import { ProofView } from './ProofView.tsx';
import './proof.css';

export { PapersTab } from './Papers.tsx';

export const problemText = (err: unknown, tx: Tx) => (err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : tx('shell.tryAgain'));

/** Proofs of a project, one section per funding: versions, a new draft, and the chosen one below (`?nachweis=`). */
export function ProofTab({ project }: TabProps) {
  const tx = useText();
  if (!project.fundings.length) return <p className="muted">{tx('proof.noFunding')}</p>;
  return <>{project.fundings.map((f) => <OfFunding key={f.id} funding={f} several={project.fundings.length > 1} mayManage={project.mayManage} />)}</>;
}

/** Where a version stands, in one phrase. */
export function proofState(tx: Tx, day: (d: string) => string, p: ProofRow) {
  if (!p.frozenAt) return tx('proof.state.draft');
  if (!p.filedOn) return tx('proof.state.frozen');
  return tx(p.outcomeOn ? 'proof.state.checked' : 'proof.state.filed', { day: day(p.outcomeOn ?? p.filedOn) });
}

function OfFunding({ funding, several, mayManage }: { funding: Funding; several: boolean; mayManage: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const key = ['project', funding.projectId, 'proofs', funding.id];
  const { data, isError, refetch } = useQuery({ queryKey: key, queryFn: () => api<ProofRow[]>(`/fundings/${funding.id}/proofs`) });
  const [starting, setStarting] = useState(false);
  const title = <h2 id={`p-${funding.id}`} className={several ? undefined : 'sr-only'}>{several ? funding.funder : tx('proof.title')}</h2>;
  const open = (id: string) => { setStarting(false); setParams({ nachweis: id }, { replace: true }); void qc.invalidateQueries({ queryKey: key }); };
  if (isError) return <section className="section">{title}<div className="alert alert-error" role="alert">{tx('shell.loadFailed')} <button type="button" className="linklike" onClick={() => void refetch()}>{tx('vn.retry')}</button></div></section>;
  if (!data) return <section className="section" aria-busy="true">{title}<p className="muted">{tx('vn.loading')}</p></section>;
  const chosen = data.find((p) => p.id === params.get('nachweis')) ?? data[0];
  return (
    <section className="section nw" aria-labelledby={`p-${funding.id}`}>
      {title}
      {data.length === 0 && !starting && <div className="nw-leer"><h3>{tx('proof.empty')}</h3><p className="muted">{tx('proof.emptyWhy')}</p></div>}
      {data.length > 1 && (
        <ol className="nw-fassungen" aria-label={tx('proof.versions')}>
          {data.map((p) => (
            <li key={p.id}>
              <Link to={`?nachweis=${p.id}`} replace aria-current={p.id === chosen?.id ? 'true' : undefined}>{tx(`proof.kind.${p.kind}`)} {p.kind === 'interim' ? p.from.slice(0, 4) : ''}, {tx('proof.version', { no: p.version })}</Link>
              <span>{proofState(tx, fmt.day, p)}</span>
            </li>
          ))}
        </ol>
      )}
      {starting && <Start funding={funding} final={!data.some((p) => p.kind === 'final')} onDone={open} onCancel={() => setStarting(false)} />}
      {chosen && !starting && <ProofView key={chosen.id} id={chosen.id} funding={funding} onOpen={open} />}
      {mayManage && !starting && <div className="acts"><button className={`btn${data.length ? '' : ' btn-primary'}`} onClick={() => setStarting(true)}>{tx(data.length ? 'proof.another' : 'proof.start')}</button></div>}
    </section>
  );
}

/** A new draft: the final proof of the whole period, or an interim one for a year. */
function Start({ funding, final, onDone, onCancel }: { funding: Funding; final: boolean; onDone: (id: string) => void; onCancel: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const [kind, setKind] = useState<'final' | 'interim'>(final ? 'final' : 'interim');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const { data } = useQuery({ queryKey: ['project', funding.projectId, 'conditions', funding.id], queryFn: () => api<{ conditions: ConditionDto[] }>(`/fundings/${funding.id}/conditions`), retry: false });
  const { data: plans } = usePlans(funding.projectId);
  const rule = data?.conditions.find((c) => c.key === 'period' && c.state === 'confirmed')?.value as { from: string; to: string } | undefined;
  const fixed = kind === 'final' && rule;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      onDone((await api<Proof>(`/fundings/${funding.id}/proofs`, { method: 'POST', body: { kind, from: fixed ? rule.from : f.get('from'), to: fixed ? rule.to : f.get('to') } })).id);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }
  const wrong = (name: string) => (error instanceof ApiError ? error.fieldError(name) : undefined);
  return (
    <form className="nw-form" onSubmit={(e) => void submit(e)}>
      <fieldset className="wahl">
        <legend className="sr-only">{tx('proof.kind')}</legend>
        {(['final', 'interim'] as const).filter((k) => final || k === 'interim').map((k) => (
          <label key={k}><input type="radio" name="kind" checked={kind === k} onChange={() => { setKind(k); setError(undefined); }} /><span><b>{tx(`proof.kind.${k}`)}</b><small>{tx(`proof.kind.${k}Why`)}</small></span></label>
        ))}
      </fieldset>
      {fixed ? <p>{tx('proof.period', { from: fmt.day(rule.from), to: fmt.day(rule.to) })}</p> : (
        <div className="nw-tage" key={kind}>
          <Field label={tx('proof.from')} name="from" type="date" required error={wrong('from')} />
          <Field label={tx('proof.to')} name="to" type="date" required error={wrong('to')} hint={tx(kind === 'interim' ? 'proof.toYear' : 'proof.toFinal')} />
        </div>
      )}
      {plans?.length === 0 && <p className="unklar">{tx('proof.left.plan')}</p>}
      {!!error && !(error instanceof ApiError && error.problem.errors?.length) && <div className="alert alert-error" role="alert">{problemText(error, tx)}</div>}
      <div className="actions-row"><button className="btn btn-primary" disabled={busy}>{tx('proof.create')}</button><button type="button" className="btn" onClick={onCancel}>{tx('shell.cancel')}</button></div>
    </form>
  );
}
