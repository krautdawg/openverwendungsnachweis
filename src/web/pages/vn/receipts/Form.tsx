import { useQueries, useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { Basis, FileRole } from '../../../../shared/vn/common.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import type { Project } from '../../../../shared/vn/grants.ts';
import { parseAmount, sharesLike, type Receipt } from '../../../../shared/vn/receiptForms.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError, uploadFile } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { euroInput } from '../../../lib/money.ts';
import { Klammer, Whole } from '../shared/Parts.tsx';
import { usePlans, useProjects } from '../shared/queries.ts';
import { ReceiptPicker } from '../shared/ReceiptPicker.tsx';
import { Alert, errorText, isOffice, useRefresh } from './common.tsx';
import { Papers } from './Papers.tsx';
import { oneReceipt } from './Solve.tsx';
import { reckon, type Part } from './split.ts';

const TEXTS = ['ownNo', 'payee', 'reason', 'invoiceNo', 'objectPlace', 'splitNote', 'note'] as const;
const DAYS = ['paidOn', 'invoiceOn', 'serviceFrom', 'serviceTo', 'objectUntil'] as const;
const SUMS = ['amountCents', 'netCents', 'invoiceCents'] as const;
type Name = (typeof TEXTS)[number] | (typeof DAYS)[number] | (typeof SUMS)[number] | 'objectCount';
type Values = Record<Name, string>;
/** What the person chooses. A credit note is a bill with a payment below zero. */
type Sort = 'bill' | 'staff' | 'credit' | 'other';

const show = (v: string | number | null | undefined, sum: boolean, lang: UiLang) => (v === null || v === undefined ? '' : sum ? euroInput(v as number, lang) : String(v));
const valuesOf = (r: Partial<Receipt>, lang: UiLang): Values => Object.fromEntries([...TEXTS, ...DAYS, 'objectCount', ...SUMS].map((n) => [n, show(r[n as Name], (SUMS as readonly string[]).includes(n), lang)])) as Values;

export interface Start {
  /** null = a new one. */
  receipt: Receipt | null;
  prefill?: Partial<Receipt>;
  /** The receipt a credit note or a further instalment belongs to: its split is proposed. */
  like?: Receipt;
  credit?: boolean;
  projectId?: string;
}

/** Enters or changes one receipt with its split and papers. Nothing but the amount has to be there. `onSaved` gets the receipt, and what went wrong with a paper. */
export function ReceiptForm({ me, receipt, prefill = {}, like, credit, projectId, onTouched, onSaved }: Start & { me: Me; onTouched?: () => void; onSaved: (r: Receipt, problem?: string) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const id = useId();
  const refresh = useRefresh();
  const root = useRef<HTMLFormElement>(null);
  const nextKey = useRef(100);
  const from = receipt ?? prefill;
  const [version, setVersion] = useState(receipt?.version);
  const [stored, setStored] = useState(receipt?.files ?? []);
  const [initial] = useState(() => valuesOf(from, fmt.lang));
  const [v, setV] = useState(initial);
  const [sort, setSort] = useState<Sort>(credit || receipt?.creditOf || ((receipt?.amountCents ?? 0) < 0 && receipt?.kind === 'bill') ? 'credit' : (from.kind ?? 'bill'));
  const [creditOf, setCreditOf] = useState(from.creditOf ?? null);
  const [original, setOriginal] = useState(like);
  const linked = useQuery({ ...oneReceipt(creditOf ?? ''), enabled: !!creditOf });
  const own = receipt?.allocations ?? [];
  const [percent, setPercent] = useState(own.length > 1 && own.every((a) => a.shareBp !== null));
  const partsOf = (shares: Receipt['allocations'], text: (a: Receipt['allocations'][number]) => string): Part[] => shares.map((a) => ({ key: nextKey.current++, projectId: a.projectId, lineId: a.lineId, basis: a.basis, text: text(a) }));
  const blank = (): Part => ({ key: nextKey.current++, projectId: projectId ?? '', lineId: '', text: '', basis: 'gross' });
  const [parts, setParts] = useState<Part[]>(() => {
    if (like && !receipt) return partsOf(like.allocations, () => '');
    if (!own.length) return [blank()];
    // One line with the whole amount stays "the rest", so it follows when the amount changes.
    const whole = own.length === 1 && own[0]!.cents === (own[0]!.basis === 'net' ? receipt!.netCents : receipt!.amountCents);
    return partsOf(own, (a) => (whole ? '' : euroInput(percent ? a.shareBp! : a.cents, fmt.lang)));
  });
  /** While nobody touched the parts of a credit note or instalment, they follow its original. */
  const [auto, setAuto] = useState(!!like && !receipt);
  const [waiting, setWaiting] = useState<{ role: FileRole; file: File }[]>([]);
  const [paper, setPaper] = useState(receipt?.paymentProof === 'paper');
  const [error, setError] = useState<{ text: string; problem?: ApiError }>();
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  const typed = parseAmount(v.amountCents);
  const signed = (n: number | null) => (n === null ? null : sort === 'credit' ? -Math.abs(n) : n);
  const amount = signed(typed) || null;
  const netTyped = parseAmount(v.netCents);
  const net = netTyped === null ? null : Math.abs(netTyped) * Math.sign(amount ?? 1);

  const projects = useProjects();
  const only = projects.data?.items.length === 1 ? projects.data.items[0]!.id : '';
  const ids = [...new Set(parts.map((p) => p.projectId || only).filter(Boolean))];
  const facts = useQueries({ queries: ids.map((pid) => ({ queryKey: ['project', pid], queryFn: () => api<Project>(`/projects/${pid}`) })) });
  /** How the project counts; where it is mixed or open, the person chooses per part. */
  const vatOf = (pid: string) => facts[ids.indexOf(pid)]?.data?.vatBasis ?? null;
  const basisOf = (p: Part): Basis => { const vat = vatOf(p.projectId); return vat === 'gross' || vat === 'net' ? vat : p.basis; };
  const proposed = auto && original && amount !== null ? sharesLike({ amountCents: original.amountCents!, netCents: original.netCents, shares: original.allocations }, amount, net) : null;
  const shown = parts.map((p, i) => ({ ...p, projectId: p.projectId || only, text: proposed ? (proposed[i] ? euroInput(proposed[i], fmt.lang) : '') : p.text }));
  const sum = reckon(shown.map((p) => ({ ...p, basis: basisOf(p) })), amount, net, percent);
  const closed = amount !== null && sum.shares.length > 0 && !sum.error && !sum.over && !sum.free;

  const set = (name: Name) => (e: { target: { value: string } }) => setV((old) => ({ ...old, [name]: e.target.value }));
  const change = (next: Part[]) => { onTouched?.(); setAuto(false); setParts(next); };
  const focus = (selector: string) => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(selector)?.focus());
  function choose(r: Receipt | null) {
    setCreditOf(r?.id ?? null);
    setOriginal(r ?? undefined);
    if (!r?.allocations.length) return;
    setParts(partsOf(r.allocations, () => ''));
    setPercent(false);
    setAuto(true);
    setV((old) => ({ ...old, payee: old.payee || (r.payee ?? '') }));
  }
  function toPercent(on: boolean) {
    if (on === percent) return;
    const size = Math.abs(amount ?? 0);
    change(shown.map((p, i) => {
      if (!p.text) return p;
      const c = Math.abs(sum.cents[i] ?? 0);
      const base = basisOf(p) === 'net' ? Math.abs(net ?? 0) : size;
      return { ...p, text: !c || !base ? '' : euroInput(on ? Math.round((c * 10_000) / base) : c * Math.sign(amount ?? 1), fmt.lang) };
    }));
    setPercent(on);
  }

  /** The fields as the API takes them; only those that differ when a receipt is changed. */
  function body() {
    const all: Record<string, unknown> = { kind: sort === 'credit' ? (receipt?.kind ?? 'bill') : sort, amountCents: amount, creditOf: sort === 'credit' ? creditOf : null };
    for (const n of TEXTS) all[n] = v[n].trim() || null;
    for (const n of DAYS) all[n] = v[n] || null;
    all.netCents = net;
    all.invoiceCents = parseAmount(v.invoiceCents);
    all.objectCount = v.objectCount.trim() === '' ? null : Number(v.objectCount);
    if (!receipt) return { ...Object.fromEntries(Object.entries(all).filter(([, x]) => x !== null)), allocations: sum.shares };
    const out = Object.fromEntries(Object.entries(all).filter(([k, x]) => x !== receipt[k as keyof Receipt]));
    const before = own.map((a) => (percent ? { lineId: a.lineId, basis: a.basis, shareBp: a.shareBp } : { lineId: a.lineId, basis: a.basis, cents: a.cents }));
    if (JSON.stringify(before) !== JSON.stringify(sum.shares)) out.allocations = sum.shares;
    if (receipt.paymentProof === 'paper' && !paper) out.paymentProof = null;
    return out;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    setMissing(false);
    if (amount === null) { setMissing(true); focus('[name=amountCents]'); return; }
    for (const n of ['netCents', 'invoiceCents'] as const) if (v[n].trim() && parseAmount(v[n]) === null) { setError({ text: tx('receipts.split.amount') }); focus(`[name=${n}]`); return; }
    if (sum.error) { focus(sum.error.what === 'net' ? '[name=netCents]' : `[data-part="${sum.error.index}"] ${sum.error.what === 'line' ? 'select:last-of-type' : 'input'}`); return; }
    const fields: Record<string, unknown> = body();
    // An excess that came with an imported file may stay while something else is changed.
    if (sum.over && fields.allocations) { focus('[data-part] input'); return; }
    setBusy(true);
    let saved = receipt ?? undefined;
    try {
      if (!receipt) saved = await api<Receipt>('/receipts', { method: 'POST', body: fields });
      else if (Object.keys(fields).length) saved = await api<Receipt>(`/receipts/${receipt.id}`, { method: 'PATCH', ifMatch: version, body: fields });
      setVersion(saved!.version);
    } catch (err) {
      setError({ text: errorText(tx, err), problem: err instanceof ApiError ? err : undefined });
      setBusy(false);
      if (err instanceof ApiError && err.problem.type.endsWith('/over-allocated')) focus('[data-part] input');
      return;
    }
    // The receipt is saved. What fails from here on is told, and does not undo it.
    let trouble: string | undefined;
    try {
      for (const w of waiting) {
        saved = await uploadFile<Receipt>(`/receipts/${saved!.id}/files`, w.file, { role: w.role });
        setWaiting((old) => old.filter((x) => x !== w));
      }
      if (paper && !saved!.paymentProof) await api('/receipts/payment-proof', { method: 'POST', body: { ids: [saved!.id], kind: 'paper' } });
      if (receipt?.agentDraft) await api(`/receipts/${receipt.id}/confirm`, { method: 'POST' });
    } catch (err) {
      trouble = errorText(tx, err);
    }
    await refresh();
    setBusy(false);
    onSaved(saved!, trouble);
  }

  async function removeFile(fileId: string) {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/receipts/${receipt!.id}/files/${fileId}`, { method: 'DELETE' });
      setStored((old) => old.filter((f) => f.id !== fileId));
      setVersion((await api<Receipt>(`/receipts/${receipt!.id}`)).version);
      void refresh();
    } catch (err) {
      setError({ text: errorText(tx, err) });
    } finally {
      setBusy(false);
    }
  }

  const err = (n: string) => error?.problem?.fieldError(n);
  const input = (n: Name, more: { label?: string; hint?: string; type?: string; inputMode?: 'decimal' | 'numeric' } = {}) => {
    const { label, ...rest } = more;
    return <Field label={label ?? tx(`receipts.field.${n}`)} name={n} value={v[n]} onChange={set(n)} error={n === 'amountCents' && missing ? tx('receipts.split.amount') : err(n)} autoComplete="off" {...rest} />;
  };
  const day = (n: (typeof DAYS)[number], hint?: string) => input(n, { type: 'date', hint });
  const money = (n: (typeof SUMS)[number], hint?: string) => input(n, { inputMode: 'decimal', hint });
  const staff = sort === 'staff';

  const what = (
    <section className="block" aria-labelledby={`${id}-what`}>
      <h2 id={`${id}-what`}>{tx('receipts.part.payment')}</h2>
      <fieldset className="sorten">
        <legend className="sr-only">{tx('receipts.field.kind')}</legend>
        {(['bill', 'staff', 'credit', 'other'] as const).filter((s) => s !== 'staff' || isOffice(me) || staff).map((s) => <label key={s} className="check"><input type="radio" name={`${id}-sort`} checked={sort === s} onChange={() => setSort(s)} />{tx(`receipts.kind.${s}`)}</label>)}
      </fieldset>
      {sort === 'credit' && (
        <div className="block">
          {!creditOf && <p className="muted">{tx('receipts.credit.how')}</p>}
          {linked.data
            ? <p><b>{tx('receipts.new.like', { no: linked.data.ownNo ?? tx('vn.receipt.noNumber'), payee: linked.data.payee ?? '' })}</b> <button type="button" className="linklike" onClick={() => choose(null)}>{tx('vn.pick.clear')}</button></p>
            : <ReceiptPicker label={tx('receipts.field.creditOf')} value={creditOf} onChange={choose} except={receipt?.id} />}
        </div>
      )}
      <div className="felder">
        {money('amountCents', tx(sort === 'credit' ? 'receipts.hint.credit' : 'receipts.hint.amount'))}
        {day('paidOn', tx('receipts.hint.paidOn'))}
        {input('payee', staff ? { label: tx('receipts.field.person') } : {})}
        {input('reason', { hint: tx(staff ? 'receipts.hint.reasonStaff' : 'receipts.hint.reason') })}
        {input('ownNo', { hint: tx('receipts.hint.ownNo') })}
        {money('netCents', tx('receipts.hint.net'))}
      </div>
    </section>
  );

  const result: ReactNode = sum.error ? tx(`receipts.split.${sum.error.what}`) : amount === null ? tx('receipts.split.first') : sum.over ? tx('receipts.split.over', { amount: fmt.euro(sum.over) }) : sum.free ? tx('receipts.split.free', { amount: fmt.euro(sum.free) }) : tx('receipts.split.fits', { amount: fmt.euro(amount) });
  const split = (
    <section aria-labelledby={`${id}-split`} id="aufteilung">
      <h2 id={`${id}-split`}>{tx('receipts.part.split')}</h2>
      <div className="aufteilung">
        {amount === null ? <p className="ganz"><b className="z" aria-hidden="true">–</b><span>{tx('receipts.split.noAmount')}</span></p> : <Whole cents={amount} label={tx(amount < 0 ? 'receipts.split.refunded' : 'receipts.split.paid')} />}
        <Klammer closed={closed} />
        <div className="teile">
          {shown.map((p, i) => (
            <PartRow key={p.key} n={i} part={p} percent={percent} label={own.find((a) => a.lineId === p.lineId) ?? original?.allocations.find((a) => a.lineId === p.lineId)} projects={projects.data?.items ?? []} basis={basisOf(p)} choose={!!p.projectId && facts[ids.indexOf(p.projectId)]?.data !== undefined && !['gross', 'net'].includes(vatOf(p.projectId) ?? '')}
              rest={!p.text && sum.cents[i] ? euroInput(percent ? sum.bp[i]! : sum.cents[i], fmt.lang) : ''} cents={percent ? sum.cents[i]! : null} bad={sum.error?.index === i} status={`${id}-result`}
              onChange={(next) => change(shown.map((x, k) => (k === i ? { ...x, ...next } : x)))} onRemove={shown.length > 1 ? () => { change(shown.filter((_, k) => k !== i)); focus('[data-part="0"] input'); } : undefined} />
          ))}
          <div className="acts">
            <button type="button" className="btn" onClick={() => { const next = blank(); change([...shown, { ...next, projectId: next.projectId || (shown.at(-1)?.projectId ?? '') }]); focus(`[data-part="${shown.length}"] select`); }}><Plus size={18} aria-hidden />{tx('receipts.split.add')}</button>
            {shown.length > 1 && <div className="segmented" role="group" aria-label={tx('receipts.split.unit')}>{[false, true].map((on) => <button key={String(on)} type="button" aria-pressed={percent === on} onClick={() => toPercent(on)}>{tx(on ? 'receipts.split.percent' : 'receipts.split.euro')}</button>)}</div>}
          </div>
        </div>
        <div className="fertig">
          <p className={`ergebnis${closed || (amount === null && !sum.error) ? '' : ' unklar'}`} id={`${id}-result`} role="status">{result}</p>
          {proposed && <p className="muted">{tx('receipts.split.like', { no: original!.ownNo ?? tx('vn.receipt.noNumber') })}</p>}
          {(shown.length > 1 || v.splitNote) && input('splitNote', { hint: tx('receipts.hint.splitNote') })}
        </div>
      </div>
    </section>
  );

  const papers = (role: 'bill' | 'payment') => <Papers role={role} busy={busy} stored={stored.filter((f) => (role === 'payment') === (f.role === 'payment'))} waiting={waiting.filter((w) => w.role === role).map((w) => w.file)} onAdd={(files) => { onTouched?.(); setWaiting((old) => [...old, ...files.map((file) => ({ role, file }))]); }} onDrop={(file) => setWaiting((old) => old.filter((w) => w.file !== file))} onRemove={receipt ? (f) => void removeFile(f) : undefined} />;
  const more = ['invoiceNo', 'invoiceOn', 'invoiceCents', 'serviceFrom', 'serviceTo', 'objectCount', 'objectPlace', 'objectUntil', 'note'] as const;

  return (
    <form ref={root} className="beleg" noValidate onInput={onTouched} onSubmit={(e) => void submit(e)} aria-label={tx(receipt ? 'receipts.form.edit' : 'receipts.form.new')}>
      {/* A receipt that is there leads with its split, a new one with what was paid. */}
      {receipt ? <>{split}{what}</> : <>{what}{split}</>}
      <section className="block" aria-labelledby={`${id}-files`}>
        <h2 id={`${id}-files`}>{tx('receipts.part.files')}</h2>
        {staff && <p>{tx('receipts.files.staff')}</p>}
        <div className="felder">
          {papers('bill')}
          <div>
            {papers('payment')}
            {receipt?.paymentProof === 'statement' ? <p>{tx('receipts.proof.statement')}</p> : receipt?.paymentProof !== 'file' && <label className="check"><input type="checkbox" checked={paper} onChange={(e) => setPaper(e.target.checked)} />{tx('receipts.proof.paper')}</label>}
          </div>
        </div>
      </section>
      <details className="mehr" open={more.some((n) => initial[n] !== '') || undefined}>
        <summary>{tx('receipts.part.more')}</summary>
        <div className="felder">
          {input('invoiceNo')}{day('invoiceOn')}
          {money('invoiceCents', tx('receipts.hint.invoiceCents'))}
          {day('serviceFrom')}{day('serviceTo')}
          {input('objectCount', { inputMode: 'numeric', type: 'number', hint: tx('receipts.hint.objectCount') })}
          {input('objectPlace')}{day('objectUntil', tx('receipts.hint.objectUntil'))}
          {input('note')}
        </div>
      </details>
      {error && <Alert>{error.text} {tx('receipts.form.kept')}</Alert>}
      <div className="acts"><button className="btn btn-primary" disabled={busy} aria-busy={busy}>{tx(receipt?.agentDraft ? 'receipts.form.confirm' : 'receipts.form.save')}</button></div>
    </form>
  );
}

function PartRow({ n, part, percent, label, projects, basis, choose, rest, cents, bad, status, onChange, onRemove }: { n: number; part: Part; percent: boolean; label?: Receipt['allocations'][number]; projects: { id: string; name: string }[]; basis: Basis; choose: boolean; rest: string; cents: number | null; bad: boolean; status: string; onChange: (p: Partial<Part>) => void; onRemove?: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const id = useId();
  const plans = usePlans(part.projectId || undefined);
  const lines = (plans.data?.[0]?.lines ?? []).filter((l) => l.kind === 'expense');
  // A line that has left the plan stays selectable where it is in use.
  const old = label && part.lineId === label.lineId && !lines.some((l) => l.id === label.lineId) ? label : undefined;
  return (
    <fieldset className="teil" data-part={n}>
      <legend className="sr-only">{tx('receipts.split.part', { n: n + 1 })}</legend>
      <div className="wohin">
        {(projects.length > 1 || !part.projectId) && (
          <div className="field">
            <label htmlFor={`${id}-p`}>{tx('receipts.field.project')}</label>
            <select id={`${id}-p`} className="select" value={part.projectId} onChange={(e) => onChange({ projectId: e.target.value, lineId: '' })}>
              <option value="">{tx('receipts.split.choose')}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              {label && !projects.some((p) => p.id === label.projectId) && <option value={label.projectId}>{label.project}</option>}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor={`${id}-l`}>{tx('receipts.field.line')}</label>
          <select id={`${id}-l`} className="select" value={part.lineId} disabled={!part.projectId} onChange={(e) => onChange({ lineId: e.target.value })}>
            <option value="">{tx('receipts.split.choose')}</option>
            {old && <option value={old.lineId}>{old.line}</option>}
            {lines.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
          {plans.data && !lines.length && !old && <span className="hint">{tx('receipts.split.noPlan')} <Link to={`/foerderungen/${part.projectId}/plan`}>{tx('vn.tab.plan')}</Link></span>}
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${id}-a`}>{tx(percent ? 'receipts.split.share' : basis === 'net' ? 'receipts.split.amountNet' : 'receipts.split.amountGross')}</label>
        <input id={`${id}-a`} className="input z" inputMode="decimal" autoComplete="off" value={part.text} placeholder={rest} aria-invalid={bad || undefined} aria-describedby={`${status} ${id}-r`} onChange={(e) => onChange({ text: e.target.value })} />
        <span className="hint z" id={`${id}-r`}>{cents !== null ? fmt.euro(cents) : !part.text && rest ? tx('receipts.split.rest') : ''}</span>
        {choose && (
          <select className="select" aria-label={tx('receipts.split.basis')} value={part.basis} onChange={(e) => onChange({ basis: e.target.value as Basis })}>
            <option value="gross">{tx('receipts.basis.gross')}</option><option value="net">{tx('receipts.basis.net')}</option>
          </select>
        )}
      </div>
      {onRemove && <button type="button" className="btn weg" onClick={onRemove} aria-label={tx('receipts.split.remove', { n: n + 1 })}><Trash2 size={18} aria-hidden /></button>}
    </fieldset>
  );
}
