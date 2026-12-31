import { useQuery } from '@tanstack/react-query';
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { ReasonRule } from '../../../../shared/vn/common.ts';
import type { Point } from '../../../../shared/vn/points.ts';
import { parseAmount, type Receipt } from '../../../../shared/vn/receiptForms.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api, uploadFile } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { pointText } from '../shared/Parts.tsx';
import { Alert, errorText, IN_RULES, IN_SHEET, isOffice, useReceiptName, useRefresh } from './common.tsx';
import { Papers } from './Papers.tsx';

export const oneReceipt = (id: string) => ({ queryKey: ['receipts', 'one', id], queryFn: () => api<Receipt>(`/receipts/${id}`), retry: false });

/** The button of a point, named after what to do: the sheet here, the split on the page of the receipt, or the rules of the project. */
export function SolveButton({ me, receiptId, point, name, disabled, onOpen }: { me: Me; disabled?: boolean; receiptId: string; point: Point; name: string; onOpen: () => void }) {
  const tx = useText();
  const label = tx(`vn.solve.${point.code}`);
  const who = <span className="sr-only">: {name}</span>;
  if (IN_SHEET.includes(point.code)) return <button type="button" className="btn" disabled={disabled} onClick={onOpen}>{label}{who}</button>;
  if (IN_RULES.includes(point.code)) return isOffice(me) ? <Link className="btn" to={`/foerderungen/${point.projectId}/regeln#${point.code === 'vat_open' ? 'umsatzsteuer' : 'zeitraum'}`}>{label}{who}</Link> : <small>{tx('receipts.solve.office')}</small>;
  return <Link className="btn" to={`/belege/${receiptId}#aufteilung`}>{label}{who}</Link>;
}

/** Solves one point on the spot: enter what is missing, give a reason, or leave the receipt out. */
export function SolveSheet({ me, receiptId, point, onClose, onDone }: { me: Me; receiptId: string; point: Point; onClose: () => void; onDone: (r: Receipt) => void }) {
  const tx = useText();
  const { data: r, error } = useQuery(oneReceipt(receiptId));
  const name = useReceiptName();
  return (
    <Sheet title={tx(`vn.solve.${point.code}`)} open onClose={onClose}>
      <div className="vn loesen">
        {error && <Alert>{errorText(tx, error)}</Alert>}
        {!r && !error && <p aria-busy="true">{tx('vn.loading')}</p>}
        {r && <><Facts r={r} title={name(r)} /><Solve key={r.version} me={me} r={r} point={point} onDone={onDone} /></>}
      </div>
    </Sheet>
  );
}

const Facts = ({ r, title }: { r: Receipt; title: string }) => {
  const fmt = useFormat();
  return (
    <div className="vergleich-beleg">
      <h3><Link to={`/belege/${r.id}`}>{title}</Link></h3>
      <p className="muted">{[r.payee, fmt.day(r.paidOn), r.invoiceNo].filter(Boolean).join(', ')}</p>
      {r.amountCents !== null && <b className="z">{fmt.euro(r.amountCents)}</b>}
    </div>
  );
};

function Solve({ me, r, point, onDone }: { me: Me; r: Receipt; point: Point; onDone: (r: Receipt) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const id = useId();
  const refresh = useRefresh();
  const name = useReceiptName();
  const [value, setValue] = useState(point.code === 'future' ? (r.paidOn ?? '') : '');
  const [why, setWhy] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const twinId = point.code === 'duplicate' && typeof point.facts.receiptId === 'string' ? point.facts.receiptId : undefined;
  const twin = useQuery({ ...oneReceipt(twinId ?? ''), enabled: !!twinId });

  async function run(work: () => Promise<Receipt>) {
    setError(undefined);
    setBusy(true);
    try {
      const done = await work();
      await refresh();
      onDone(done);
    } catch (err) {
      setError(errorText(tx, err));
      setBusy(false);
    }
  }
  const patch = (body: object) => run(() => api<Receipt>(`/receipts/${r.id}`, { method: 'PATCH', ifMatch: r.version, body }));
  const paper = () => run(async () => { await api('/receipts/payment-proof', { method: 'POST', body: { ids: [r.id], kind: 'paper' } }); return api<Receipt>(`/receipts/${r.id}`); });
  const upload = (files: File[]) => run(async () => { let last = r; for (const f of files) last = await uploadFile<Receipt>(`/receipts/${r.id}/files`, f, { role: 'payment' }); return last; });
  const decide = (rule: ReasonRule) => run(() => api<Receipt>(`/receipts/${r.id}/reasons/${rule}`, { method: 'PUT', body: { reason: value, ...(rule === 'period' ? { fundingId: point.fundingId } : {}) } }));

  const form = (field: ReactNode, send: () => void, label = tx('shell.save')) => (
    <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); send(); }}>{field}<div className="acts"><button className="btn btn-primary" disabled={busy || !value.trim()} aria-busy={busy}>{label}</button></div></form>
  );
  const one = (label: string, more: { type?: string; inputMode?: 'decimal'; hint?: string } = {}) => <Field label={label} value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" {...more} />;
  const reason = (rule: ReasonRule, hint: string, label = tx('receipts.solve.count')) => form(
    <div className="field">
      <label htmlFor={`${id}-r`}>{tx(`receipts.solve.why.${rule}`)}</label>
      <textarea id={`${id}-r`} className="textarea" maxLength={500} value={value} onChange={(e) => setValue(e.target.value)} aria-describedby={`${id}-rh`} />
      <span className="hint" id={`${id}-rh`}>{hint}</span>
    </div>, () => void decide(rule), label);

  let content: ReactNode;
  switch (point.code) {
    case 'payday': case 'future': content = form(one(tx('receipts.field.paidOn'), { type: 'date', hint: tx('receipts.hint.paidOn') }), () => void patch({ paidOn: value })); break;
    case 'payee': content = form(one(tx('receipts.field.payee')), () => void patch({ payee: value })); break;
    case 'reason': content = form(one(tx('receipts.field.reason'), { hint: tx('receipts.hint.reason') }), () => void patch({ reason: value })); break;
    case 'net_missing': content = form(one(tx('receipts.field.netCents'), { inputMode: 'decimal' }), () => { const c = parseAmount(value); if (c === null) setError(tx('receipts.split.amount')); else void patch({ netCents: Math.abs(c) * Math.sign(r.amountCents ?? 1) }); }); break;
    case 'payment_proof': content = <><Papers role="payment" stored={[]} waiting={[]} busy={busy} onAdd={(f) => void upload(f)} onDrop={() => undefined} /><p>{tx('receipts.proof.or')}</p><div className="acts"><button type="button" className="btn btn-primary" disabled={busy} onClick={() => void paper()}>{tx('receipts.proof.paper')}</button></div>{isOffice(me) && <details className="mehr"><summary>{tx('receipts.proof.missing')}</summary>{reason('payment', tx('receipts.solve.hint.payment'), tx('shell.save'))}</details>}</>; break;
    case 'outside': content = isOffice(me) ? reason('period', tx('receipts.solve.hint.period')) : <p>{tx('receipts.solve.periodOffice')}</p>; break;
    case 'duplicate': content = <>{twin.data && <Facts r={twin.data} title={name(twin.data)} />}{reason('duplicate', tx('receipts.solve.hint.duplicate'))}</>; break;
    default: content = reason('invoice', tx('receipts.solve.hint.invoice'));
  }
  return (
    <>
      <p className={point.class === 'A' ? 'unklar' : undefined}>{pointText(tx, fmt, point)}</p>
      {error && <Alert>{error}</Alert>}
      {content}
      <details className="mehr">
        <summary>{tx('receipts.leave.instead')}</summary>
        <LeaveOut why={why} setWhy={setWhy} busy={busy} onSend={() => void run(() => api<Receipt>(`/receipts/${r.id}/leave-out`, { method: 'POST', body: { reason: why } }))} />
      </details>
    </>
  );
}

export function LeaveOut({ why, setWhy, busy, onSend }: { why: string; setWhy: (v: string) => void; busy: boolean; onSend: () => void }) {
  const tx = useText();
  return (
    <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); onSend(); }}>
      <Field label={tx('receipts.leave.why')} hint={tx('receipts.leave.hint')} value={why} maxLength={500} onChange={(e) => setWhy(e.target.value)} autoComplete="off" />
      <div className="acts"><button className="btn" disabled={busy || why.trim().length < 3}>{tx('receipts.leave.do')}</button></div>
    </form>
  );
}

/** What became of the receipt after a step: it counts, it is out, or what is still missing. */
export function useOutcome() {
  const tx = useText();
  const fmt = useFormat();
  const name = useReceiptName();
  return (r: Receipt) => {
    if (r.state === 'left_out') return tx('receipts.outcome.left', { name: name(r) });
    const next = r.points[0];
    if (!next) return tx(r.state === 'counted' ? 'receipts.outcome.done' : 'receipts.outcome.open', { name: name(r) });
    return tx(r.state === 'counted' ? 'receipts.outcome.counted' : 'receipts.outcome.still', { name: name(r), point: pointText(tx, fmt, next) });
  };
}
