import { useInfiniteQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import type { z } from 'zod';
import type { Me } from '../../../../shared/auth.ts';
import { parseAmount, type Income, type incomeList } from '../../../../shared/vn/receiptForms.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { euroInput } from '../../../lib/money.ts';
import { usePlans, useProject, useProjects } from '../shared/queries.ts';
import { Alert, errorText, mayEnter, useRefresh } from './common.tsx';

/** Money received and paid back, with its sum: only what is entered here counts as received, never what is planned. */
export function IncomeList({ me, projectId }: { me: Me; projectId?: string }) {
  const tx = useText();
  const fmt = useFormat();
  const [editing, setEditing] = useState<Income | 'new'>();
  const [done, setDone] = useState('');
  const q = useInfiniteQuery({
    queryKey: ['receipts', 'incomes', projectId ?? ''], initialPageParam: '',
    queryFn: ({ pageParam }) => api<z.infer<typeof incomeList>>(`/incomes?${new URLSearchParams({ ...(projectId ? { projectId } : {}), ...(pageParam ? { cursor: pageParam } : {}) })}`),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const head = q.data?.pages[0];
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  if (q.isError) return <Alert>{tx('shell.loadFailed')} <button type="button" className="linklike" onClick={() => void q.refetch()}>{tx('vn.retry')}</button></Alert>;
  return (
    <>
      <div className="summe">
        <p>{head ? tx('receipts.income.sum', { amount: fmt.euro(head.sumCents) }) : tx('vn.loading')}</p>
        {mayEnter(me) && <button type="button" className="btn" onClick={() => { setDone(''); setEditing('new'); }}>{tx('receipts.income.new')}</button>}
      </div>
      <p role="status" className="meldung">{done}</p>
      {head && !rows.length && <p className="leer">{tx('receipts.income.empty')}</p>}
      {rows.length > 0 && (
        <table className="belege eingaenge" aria-label={tx('receipts.income.title')}>
          <thead><tr><th scope="col">{tx('receipts.income.receivedOn')}</th><th scope="col">{tx('receipts.income.what')}</th><th scope="col">{tx('receipts.col.where')}</th><th scope="col" className="r">{tx('receipts.col.amount')}</th></tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id}>
                <td className="z tag">{fmt.day(i.receivedOn)}</td>
                <th scope="row">{i.mayWrite ? <button type="button" className="linklike" onClick={() => { setDone(''); setEditing(i); }}>{i.reason}</button> : i.reason}<small>{i.payer}</small></th>
                <td className="wo"><span>{i.project}: {i.line}</span>{i.funder && <span>{tx(i.cents < 0 ? 'receipts.income.backTo' : 'receipts.income.payoutOf', { funder: i.funder })}</span>}</td>
                <td className="z r">{fmt.cents(i.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {q.hasNextPage && <div className="acts"><button type="button" className="btn" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{tx('receipts.moreRows')}</button></div>}
      {editing && <IncomeSheet key={editing === 'new' ? 'new' : editing.id} income={editing === 'new' ? null : editing} projectId={projectId} onClose={() => setEditing(undefined)} onDone={(text) => { setEditing(undefined); setDone(text); }} />}
    </>
  );
}

function IncomeSheet({ income, projectId, onClose, onDone }: { income: Income | null; projectId?: string; onClose: () => void; onDone: (text: string) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const id = useId();
  const refresh = useRefresh();
  const projects = useProjects();
  const only = projects.data?.items.length === 1 ? projects.data.items[0]!.id : '';
  const [picked, setPicked] = useState(income?.projectId ?? projectId ?? '');
  const project = picked || only;
  const plans = usePlans(project || undefined);
  const fundings = useProject(project || undefined).data?.fundings ?? [];
  const lines = (plans.data?.[0]?.lines ?? []).filter((l) => l.kind === 'income');
  const [lineId, setLineId] = useState(income?.lineId ?? '');
  const line = lines.find((l) => l.id === lineId);
  const [funding, setFunding] = useState<string | undefined>(income ? (income.fundingId ?? '') : undefined);
  // Money on the line of the grant is a payout. With several funders a person says which one paid it.
  const payout = line?.source === 'grant' && fundings.length > 0;
  const fundingId = funding || (payout && fundings.length === 1 ? fundings[0]!.id : '');
  const funder = fundings.find((f) => f.id === fundingId)?.funder ?? '';
  const [v, setV] = useState({ receivedOn: income?.receivedOn ?? '', amount: income ? euroInput(Math.abs(income.cents), fmt.lang) : '', payer: income?.payer, reason: income?.reason });
  const [back, setBack] = useState((income?.cents ?? 0) < 0);
  const payer = v.payer ?? funder;
  const reason = v.reason ?? (fundingId ? tx(back ? 'receipts.income.repayment' : 'receipts.income.payout') : '');
  const [error, setError] = useState<ApiError | string>();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const fieldError = (n: string) => (error instanceof ApiError ? error.fieldError(n) : undefined);

  async function send(work: () => Promise<unknown>, text: string) {
    setError(undefined);
    setBusy(true);
    try {
      await work();
      await refresh();
      onDone(text);
    } catch (err) {
      setError(err instanceof ApiError ? err : tx('shell.tryAgain'));
      setBusy(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const cents = parseAmount(v.amount);
    if (!project || !lineId) return setError(tx('receipts.split.line'));
    if (payout && !fundingId) return setError(tx('receipts.income.needFunder'));
    if (!v.receivedOn) return setError(tx('receipts.income.needDay'));
    if (!cents) return setError(tx('receipts.split.amount'));
    const signed = back ? -Math.abs(cents) : Math.abs(cents);
    const body = { projectId: project, lineId, fundingId: fundingId || null, receivedOn: v.receivedOn, cents: signed, payer, reason };
    void send(() => (income ? api(`/incomes/${income.id}`, { method: 'PATCH', ifMatch: income.version, body }) : api('/incomes', { method: 'POST', body })), tx('receipts.income.saved', { amount: fmt.euro(signed) }));
  }
  return (
    <Sheet title={tx(income ? 'receipts.income.edit' : 'receipts.income.new')} open onClose={onClose}>
      <form className="form" noValidate onSubmit={submit}>
        {!!income?.proofs.length && <p className="alert alert-warn">{tx('receipts.income.frozen')}</p>}
        {!projectId && (projects.data?.items.length ?? 0) > 1 && (
          <div className="field">
            <label htmlFor={`${id}-p`}>{tx('receipts.field.project')}</label>
            <select id={`${id}-p`} className="select" value={project} onChange={(e) => { setPicked(e.target.value); setLineId(''); setFunding(undefined); }}><option value="">{tx('receipts.split.choose')}</option>{projects.data!.items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </div>
        )}
        <div className="field">
          <label htmlFor={`${id}-l`}>{tx('receipts.income.line')}</label>
          <select id={`${id}-l`} className="select" value={lineId} disabled={!project} onChange={(e) => setLineId(e.target.value)} aria-describedby={`${id}-lh`}>
            <option value="">{tx('receipts.split.choose')}</option>
            {income && income.projectId === project && !lines.some((l) => l.id === income.lineId) && <option value={income.lineId}>{income.line}</option>}
            {lines.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
          <span className="hint" id={`${id}-lh`}>{tx(plans.data && !lines.length ? 'receipts.income.noLine' : 'receipts.income.lineHint')}</span>
        </div>
        <div className="field">
          <label htmlFor={`${id}-f`}>{tx('receipts.income.from')}</label>
          <select id={`${id}-f`} className="select" value={fundingId} disabled={!project} onChange={(e) => setFunding(e.target.value)}><option value="">{tx(payout ? 'receipts.split.choose' : 'receipts.income.noPayout')}</option>{fundings.map((f) => <option key={f.id} value={f.id}>{tx('receipts.income.payoutOf', { funder: f.funder })}</option>)}</select>
        </div>
        <div className="form-row">
          <Field label={tx(back ? 'receipts.income.paidBackOn' : 'receipts.income.receivedOn')} type="date" value={v.receivedOn} onChange={(e) => setV({ ...v, receivedOn: e.target.value })} error={fieldError('receivedOn')} />
          <Field label={tx('receipts.field.amountCents')} inputMode="decimal" autoComplete="off" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} error={fieldError('cents')} />
        </div>
        <label className="check"><input type="checkbox" checked={back} onChange={(e) => setBack(e.target.checked)} />{tx('receipts.income.back')}</label>
        <Field label={tx(back ? 'receipts.income.payee' : 'receipts.income.payer')} autoComplete="off" value={payer} onChange={(e) => setV({ ...v, payer: e.target.value })} error={fieldError('payer')} />
        <Field label={tx('receipts.field.reason')} autoComplete="off" value={reason} onChange={(e) => setV({ ...v, reason: e.target.value })} error={fieldError('reason')} />
        {error && <Alert>{typeof error === 'string' ? error : errorText(tx, error)}</Alert>}
        <div className="acts">
          <button className="btn btn-primary" disabled={busy} aria-busy={busy}>{tx('shell.save')}</button>
          {income && (asking
            ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void send(() => api(`/incomes/${income.id}`, { method: 'DELETE' }), tx('receipts.income.deleted'))}>{tx('receipts.delete.sure')}</button>
            : <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setAsking(true)}>{tx('receipts.delete.do')}</button>)}
        </div>
      </form>
    </Sheet>
  );
}
