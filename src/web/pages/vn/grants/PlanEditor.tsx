import { Trash2 } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { useQueries } from '@tanstack/react-query';
import { LINE_KINDS, LINE_SOURCES, normalise, type LineKind } from '../../../../shared/vn/common.ts';
import type { Letter, PlanDto, PlanLineInput, PlanParsed, Project } from '../../../../shared/vn/grants.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { euroInput, parseEuro } from '../../../lib/money.ts';
import { Klammer, Whole } from '../shared/Parts.tsx';
import { problemLines, useSave } from './lib.ts';
import type { PlanStart } from './PlanSection.tsx';
import { LetterSelect } from './RuleSheet.tsx';

interface Row { key: number; id?: string; kind: LineKind; label: string; amount: string; source: string }
/** An amount of a plan is whole cents from 0 up; anything else keeps the brace open. */
const centsOf = (r: Row) => parseEuro(r.amount);

/** A version of the plan, line by line or pasted from a spreadsheet. The brace closes when every line has a name and an amount. */
export function PlanEditor({ project, from, fix, start, onClose }: { project: Project; from?: PlanDto; fix: boolean; start?: PlanStart; onClose: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const next = useRef(0);
  const row = (l: Partial<PlanLineInput> & { kind: LineKind }): Row => ({ key: next.current++, id: l.id, kind: l.kind, label: l.label ?? '', amount: l.cents === undefined ? '' : euroInput(l.cents, fmt.lang), source: l.source ?? '' });
  const [rows, setRows] = useState<Row[]>(() => (from ? from.lines.map(row) : LINE_KINDS.map((kind) => row({ kind }))));
  const [approvedOn, setApprovedOn] = useState(start?.approvedOn ?? (fix ? from!.approvedOn : ''));
  const [letterId, setLetterId] = useState(start?.letterId ?? (fix ? from!.letterId ?? '' : ''));
  const [note, setNote] = useState(fix ? from!.note ?? '' : '');
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<{ taken: number; errors: PlanParsed['errors'] }>();
  const [tried, setTried] = useState(false);
  const { save, busy, error, fail } = useSave();
  const reading = useSave();
  const letters = useQueries({ queries: project.fundings.map((f) => ({ queryKey: ['project', project.id, 'letters', f.id], queryFn: () => api<Letter[]>(`/fundings/${f.id}/letters`) })) }).flatMap((q) => q.data ?? []);

  const patch = (key: number, change: Partial<Row>) => setRows((old) => old.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const used = rows.filter((r) => r.label.trim() || r.amount.trim());
  const of = (kind: LineKind) => used.filter((r) => r.kind === kind);
  const total = (kind: LineKind) => of(kind).reduce((s, r) => s + (centsOf(r) ?? 0), 0);
  const whole = (kind: LineKind) => of(kind).length > 0 && of(kind).every((r) => r.label.trim() && centsOf(r) !== null);
  const at = (r: Row, field: string) => error?.fieldError(`lines.${used.indexOf(r)}.${field}`);

  async function read() {
    const r = await reading.save(() => api<PlanParsed>(`/projects/${project.id}/plans/parse`, { method: 'POST', body: { text } }));
    if (!r) return;
    setParsed({ taken: r.lines.length, errors: r.errors });
    // The same name is the same line: only its amount changes. Nothing that stands there is removed.
    setRows((old) => {
      const out = old.filter((x) => x.label.trim() || x.amount.trim());
      for (const l of r.lines) {
        const i = out.findIndex((x) => x.kind === l.kind && normalise(x.label) === normalise(l.label));
        if (i < 0) out.push(row(l));
        else out[i] = { ...out[i]!, amount: euroInput(l.cents, fmt.lang) };
      }
      return out;
    });
    // What could not be read stays in the field, to be put right there.
    setText(r.errors.map((e) => text.split(/\r\n|\r|\n/)[e.line - 1]).join('\n'));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!used.length) return fail(tx('grants.plan.empty'));
    if (used.some((r) => !r.label.trim() || centsOf(r) === null)) return fail(tx('grants.plan.incomplete'));
    if (text.trim()) return fail(tx('grants.plan.unread'));
    const lines = used.map((r) => ({ ...(r.id ? { id: r.id } : {}), kind: r.kind, label: r.label, cents: centsOf(r), source: r.kind === 'income' ? r.source || null : null }));
    const body = { approvedOn, letterId: letterId || null, note, lines };
    if (await save(() => (fix ? api(`/plans/${from!.id}`, { method: 'PATCH', body }) : api(`/projects/${project.id}/plans`, { method: 'POST', body })))) onClose();
  }

  const group = (kind: LineKind) => {
    const list = rows.filter((r) => r.kind === kind);
    const ok = whole(kind);
    return (
      <fieldset key={kind} className="seite">
        <legend>{tx(`grants.plan.${kind}`)}</legend>
        <div className="rechnung">
          <div><Whole cents={total(kind)} label={ok ? tx('grants.plan.sum') : <span className="unklar">{tx('grants.plan.sumOpen')}</span>} /></div>
          <Klammer closed={ok} />
          <div>
            <ul>
              {list.map((r, i) => {
                const n = i + 1;
                const filled = r.label.trim() || r.amount.trim();
                const label = at(r, 'label') ?? (tried && filled && !r.label.trim() ? tx('grants.plan.noLabel') : undefined);
                const amount = at(r, 'cents') ?? (centsOf(r) === null && (r.amount.trim() || (tried && filled)) ? tx('grants.plan.noAmount') : undefined);
                const other = at(r, 'kind') ?? at(r, 'source') ?? at(r, 'id');
                return (
                  <li key={r.key}>
                    <input className="input" aria-label={tx('grants.plan.labelOf', { n })} placeholder={tx('grants.plan.line')} maxLength={200} value={r.label} aria-invalid={!!label || undefined} onChange={(e) => patch(r.key, { label: e.target.value })} />
                    <input className="input num" aria-label={tx('grants.plan.amountOf', { n })} placeholder="0,00" inputMode="decimal" value={r.amount} aria-invalid={!!amount || undefined} onChange={(e) => patch(r.key, { amount: e.target.value })} />
                    {kind === 'income' && <select className="select" aria-label={tx('grants.plan.sourceOf', { n })} value={r.source} onChange={(e) => patch(r.key, { source: e.target.value })}><option value="">{tx('grants.source.unknown')}</option>{LINE_SOURCES.map((s) => <option key={s} value={s}>{tx(`grants.source.${s}`)}</option>)}</select>}
                    <button type="button" className="icon-btn" aria-label={tx('grants.plan.remove', { line: r.label || String(n) })} onClick={() => setRows(rows.filter((x) => x !== r))}><Trash2 size={18} aria-hidden /></button>
                    {(label ?? amount ?? other) && <span className="error" role="alert">{[label, amount, other].filter(Boolean).join(' ')}</span>}
                  </li>
                );
              })}
            </ul>
            <button type="button" className="btn" onClick={() => setRows([...rows, row({ kind })])}>{tx(`grants.plan.add.${kind}`)}</button>
          </div>
        </div>
      </fieldset>
    );
  };
  const differs = used.length > 0 && whole('expense') && whole('income') && total('expense') !== total('income');

  return (
    <form className="form planform" noValidate onSubmit={(e) => void submit(e)}>
      <h3>{tx(fix ? 'grants.plan.fix' : from ? 'grants.plan.new' : 'grants.plan.first', { version: from?.version ?? 1 })}</h3>
      <p className="muted">{tx(fix ? 'grants.plan.fixWhy' : from ? 'grants.plan.newWhy' : 'grants.plan.firstWhy')}</p>
      <div className="form-row">
        <Field label={tx('grants.plan.approvedOn')} type="date" value={approvedOn} onChange={(e) => setApprovedOn(e.target.value)} error={error?.fieldError('approvedOn')} />
        <LetterSelect label={`${tx('grants.source.letter')} ${tx('shell.optional')}`} none={tx('grants.plan.noLetter')} letters={letters} value={letterId} onChange={setLetterId} error={error?.fieldError('letterId')} />
      </div>
      <details className="einfuegen" open={!from || undefined}>
        <summary>{tx('grants.plan.paste')}</summary>
        <div className="field">
          <label htmlFor="plan-paste">{tx('grants.plan.pasteLabel')}</label>
          <textarea id="plan-paste" className="textarea" rows={5} value={text} onChange={(e) => setText(e.target.value)} aria-describedby="plan-paste-hint" />
          <span className="hint" id="plan-paste-hint">{tx('grants.plan.pasteHint')}</span>
        </div>
        <button type="button" className="btn" disabled={!text.trim() || reading.busy} onClick={() => void read()}>{tx('grants.plan.read')}</button>
        <div role="status">
          {parsed && <p>{tx(parsed.taken === 1 ? 'grants.plan.taken.one' : 'grants.plan.taken.many', { count: parsed.taken })}</p>}
          {!!parsed?.errors.length && (
            <div className="alert alert-warn">
              <b>{tx(parsed.errors.length === 1 ? 'grants.plan.notRead.one' : 'grants.plan.notRead.many', { count: parsed.errors.length })}</b>
              <ul>{parsed.errors.map((e) => <li key={e.line}>{tx('grants.plan.row', { line: e.line, text: e.text, message: e.message })}</li>)}</ul>
            </div>
          )}
        </div>
        {reading.error && <div className="alert alert-error" role="alert">{problemLines(reading.error.problem)}</div>}
      </details>
      {LINE_KINDS.map(group)}
      <div role="status">{differs && <p className="unklar">{tx('grants.plan.differs', { expense: fmt.euro(total('expense')), income: fmt.euro(total('income')) })}</p>}</div>
      <Field label={`${tx('grants.note')} ${tx('shell.optional')}`} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
      {error && <div className="alert alert-error" role="alert">{problemLines(error.problem, ['approvedOn', 'letterId', ...used.flatMap((_, i) => ['label', 'cents', 'kind', 'source', 'id'].map((f) => `lines.${i}.${f}`))])}</div>}
      <div className="actions-row"><button className="btn btn-primary" disabled={busy} aria-busy={busy}>{tx('grants.plan.save')}</button><button type="button" className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button></div>
    </form>
  );
}
