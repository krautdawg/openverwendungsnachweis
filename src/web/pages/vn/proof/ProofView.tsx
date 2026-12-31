import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download } from 'lucide-react';
import { Link } from 'react-router';
import { todayIn } from '../../../../shared/dates.ts';
import type { Funding } from '../../../../shared/vn/grants.ts';
import { bySource, type Proof } from '../../../../shared/vn/proofs.ts';
import { Field } from '../../../components/Field.tsx';
import { useText, type TextKey } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Klammer, pointText } from '../shared/Parts.tsx';
import { moneyKeys } from '../shared/queries.ts';
import { problemText, proofState } from './index.tsx';
import { useDraft } from './useDraft.ts';

type Line = Proof['lines'][number];
/** Without their facts, kept back from this person, these sentences would name wrong amounts or days. */
const NEEDS_FACTS = ['over', 'future', 'outside', 'duplicate', 'invoice_over', 'credit_short'];
const above = (l: Line) => l.kind === 'expense' && l.actualCents > (l.plannedCents ?? 0);

/** One proof: figures and lines as they are printed, what a draft still needs, and the next step. */
export function ProofView({ id, funding, onOpen }: { id: string; funding: Funding; onOpen: (id: string) => void }) {
  const tx = useText();
  const key = ['project', funding.projectId, 'proof', id];
  const { data: p, isError, refetch } = useQuery({ queryKey: key, queryFn: () => api<Proof>(`/proofs/${id}`) });
  if (isError) return <div className="alert alert-error" role="alert">{tx('shell.loadFailed')} <button type="button" className="linklike" onClick={() => void refetch()}>{tx('vn.retry')}</button></div>;
  if (!p) return <p className="muted" aria-busy="true">{tx('vn.loading')}</p>;
  return p.frozenAt ? <Frozen p={p} qk={key} onOpen={onOpen} /> : <Draft key={p.id} p={p} qk={key} onOpen={onOpen} />;
}

function Head({ p, children }: { p: Proof; children?: ReactNode }) {
  const tx = useText();
  const fmt = useFormat();
  return (
    <header className="nw-kopf">
      <div>
        <h3>{tx(p.layout === 'own' ? `proof.kind.${p.kind}` : 'proof.transfer')}, {tx('proof.version', { no: p.version })}</h3>
        <p className="muted">{proofState(tx, fmt.day, p)}. {tx('proof.period', { from: fmt.day(p.from), to: fmt.day(p.to) })}</p>
        {p.correctionReason && <p>{tx('proof.correctionOf', { no: p.version - 1, reason: p.correctionReason })}</p>}
        {children}
      </div>
      <div className="acts">
        <a className="btn" href={`/api/v1/proofs/${p.id}.pdf`} download><Download size={18} aria-hidden />{tx(p.frozenAt ? 'proof.pdf' : 'proof.pdfDraft')}</a>
        <a className="btn" href={`/api/v1/proofs/${p.id}.xlsx`} download><Download size={18} aria-hidden />XLSX</a>
      </div>
    </header>
  );
}

/** Totals, then each line of the plan with the receipts it consists of. `explain` adds the field below a line. */
function Figures({ p, explain }: { p: Proof; explain?: (l: Line) => ReactNode }) {
  const tx = useText();
  const fmt = useFormat();
  const planned = (l: Line) => (l.plannedCents === null ? tx('proof.notPlanned') : tx('proof.planned', { amount: fmt.cents(l.plannedCents) }));
  return (
    <>
      <dl className="zahlen nw-zahlen">
        <div><dt>{tx('proof.expenses')}</dt><dd className="z">{fmt.euro(p.expensesCents)}</dd></div>
        <div><dt>{tx('proof.income')}</dt><dd className="z">{fmt.euro(p.incomeCents)}</dd></div>
        <div><dt>{tx('proof.difference')}</dt><dd className="z">{fmt.euro(p.differenceCents)}<small>{tx('proof.differenceWhy')}</small></dd></div>
      </dl>
      <h4>{tx('proof.byLine')}</h4>
      <ol className="plan">
        {p.lines.filter((l) => l.kind === 'expense').map((l) => {
          const rows = p.rows?.filter((r) => r.lineId === l.lineId) ?? [];
          const diff = l.actualCents - (l.plannedCents ?? 0);
          const table = (
            <table>
              <colgroup><col className="nr" /><col className="tag" /><col /><col className="r" /></colgroup>
              <thead className="sr-only"><tr><th scope="col">{tx('proof.col.receipt')}</th><th scope="col">{tx('proof.col.day')}</th><th scope="col">{tx('proof.col.reason')}</th><th scope="col">{tx('proof.col.amount')}</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (r.withheld
                  ? <tr key={i}><td colSpan={4} className="muted">{tx('proof.staffHidden')}</td></tr>
                  : <tr key={i}><td className="nr">{r.ownNo}</td><td className="tag z">{fmt.day(r.day)}</td><td>{r.receiptId ? <Link to={`/belege/${r.receiptId}`}>{r.reason}</Link> : r.reason}<small>{r.party}</small></td><td className="r z">{fmt.cents(r.cents ?? 0)}</td></tr>))}
              </tbody>
            </table>
          );
          return (
            <li key={l.lineId}>
              <div className="pos-kopf">
                <h5>{l.label}</h5>
                <p className="gross z">{fmt.cents(l.actualCents)}</p>
                <p className="z meta">{planned(l)}{l.plannedCents !== null && diff !== 0 && <>, <b>{tx(diff > 0 ? 'proof.over' : 'proof.under', { amount: fmt.cents(Math.abs(diff)) })}</b></>}</p>
              </div>
              {rows.length ? <Klammer closed={!l.open} /> : <span />}
              {rows.length > 8 ? <details><summary>{tx('proof.receipts', { count: rows.length })}</summary>{table}</details> : rows.length ? table : <p className="muted">{tx(l.open ? 'proof.noneCounted' : 'proof.noReceipts')}</p>}
              {explain?.(l) ?? (l.explanation && <p className="nw-erl"><b>{tx('proof.explanation')}</b> {l.explanation}</p>)}
            </li>
          );
        })}
      </ol>
      <h4>{tx('proof.income')}</h4>
      <div className="uebersicht">
        <table>
          <thead><tr><th scope="col">{tx('proof.col.line')}</th><th scope="col" className="r">{tx('proof.col.planned')}</th><th scope="col" className="r">{tx('proof.col.actual')}</th></tr></thead>
          <tbody>{p.lines.filter((l) => l.kind === 'income').map((l) => <tr key={l.lineId}><th scope="row">{l.label}</th><td className="r z" data-l={tx('proof.col.planned')}>{l.plannedCents === null ? tx('proof.notPlanned') : fmt.cents(l.plannedCents)}</td><td className="r z" data-l={tx('proof.col.actual')}>{fmt.cents(l.actualCents)}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}

/** Each figure with a button that copies it as a form takes it: "522,31". */
function Transfer({ p }: { p: Proof }) {
  const tx = useText();
  const fmt = useFormat();
  const [said, setSaid] = useState('');
  const own = p.layout === 'own';
  const lines = (kind: Line['kind']) => p.lines.filter((l) => l.kind === kind).map((l) => [l.label, l.actualCents] as const);
  const groups: [string, (readonly [string, number])[]][] = [
    [tx('proof.expenses'), [...lines('expense'), [tx('proof.sum'), p.expensesCents]]], [tx('proof.income'), [...lines('income'), [tx('proof.sum'), p.incomeCents]]],
    [tx('proof.bySource'), bySource(p.lines).map((g) => [tx(`proof.source.${g.source ?? 'none'}`), g.actualCents] as const)],
  ];
  async function copy(label: string, cents: number) {
    try {
      await navigator.clipboard.writeText((cents / 100).toFixed(2).replace('.', ','));
      setSaid(tx('proof.copied', { label }));
    } catch {
      setSaid(tx('proof.copyFailed'));
    }
  }
  const body = (
    <>
      <p className="muted">{own ? tx('proof.transferWhy') : tx('proof.transferTo', { name: p.layoutName ?? tx(`proof.layout.${p.layout}`) })}</p>
      <div className="nw-zahlenliste">
        {groups.map(([title, rows]) => (
          <div key={title}>
            <h5>{title}</h5>
            <ul>{rows.map(([label, cents], i) => <li key={i}><span>{label}</span><b className="z">{fmt.cents(cents)}</b><button type="button" className="icon-btn" aria-label={tx('proof.copy', { label: `${title}, ${label}` })} onClick={() => void copy(`${title}, ${label}`, cents)}><Copy size={18} aria-hidden /></button></li>)}</ul>
          </div>
        ))}
      </div>
      <p role="status">{said}</p>
      <div className="acts"><a className="btn" href={`/api/v1/proofs/${p.id}/transfer.csv`} download><Download size={18} aria-hidden />{tx('proof.csv')}</a></div>
    </>
  );
  return own ? <details className="nw-block"><summary>{tx('proof.transfer')}</summary>{body}</details> : <section className="nw-block" aria-labelledby="nw-u"><h4 id="nw-u">{tx('proof.transfer')}</h4>{body}</section>;
}

/** Runs one step, shows its refusal, and refreshes everything the step can have changed. */
function useStep(p: Proof, qk: readonly unknown[]) {
  const tx = useText();
  const qc = useQueryClient();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  async function run(path: string, body?: unknown, method = 'POST') {
    setBusy(true);
    setError(undefined);
    try {
      const next = await api<Proof | undefined>(`/proofs/${p.id}${path}`, { method, body });
      if (next?.id === p.id) qc.setQueryData(qk, next);
      // The deleted draft itself is not asked for again.
      for (const queryKey of moneyKeys) void qc.invalidateQueries({ queryKey, predicate: (q) => !!next || q.queryKey[3] !== p.id });
      return next ?? true;
    } catch (err) {
      setError(err);
      void qc.invalidateQueries({ queryKey: qk });
      return null;
    } finally {
      setBusy(false);
    }
  }
  const field = (name: string) => (error instanceof ApiError ? error.fieldError(name) : undefined);
  const refusal = !!error && !(error instanceof ApiError && error.problem.errors?.length) && <div className="alert alert-error" role="alert">{problemText(error, tx)}</div>;
  return { run, busy, field, refusal };
}

function Draft({ p, qk, onOpen }: { p: Proof; qk: readonly unknown[]; onOpen: (id: string) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const { texts, state, change, save, resolve } = useDraft(p, qk);
  const step = useStep(p, qk);
  const [agreed, setAgreed] = useState(false);
  const edit = p.mayManage;
  const mute = p.lines.filter((l) => above(l) && !texts.explanations[l.lineId]?.trim());
  const unread = p.notices.filter((n) => !texts.seen.includes(n.key));
  const planned = p.lines.some((l) => l.plannedCents !== null);
  const left: [string, string][] = [
    ...(planned ? [] : [[tx('proof.left.plan'), '#nw-plan'] as [string, string]]),
    ...(p.points.length ? [[tx(p.points.length === 1 ? 'proof.left.point' : 'proof.left.points', { count: p.points.length }), '#nw-punkte'] as [string, string]] : []),
    ...(unread.length ? [[tx(unread.length === 1 ? 'proof.left.notice' : 'proof.left.notices', { count: unread.length }), '#nw-hinweise'] as [string, string]] : []),
    ...mute.map((l) => [tx('proof.left.explain', { line: l.label }), `#nw-${l.lineId}`] as [string, string]),
  ];
  const noticeText = (n: Proof['notices'][number]) => {
    const f = n.facts as Record<string, string | number | null | undefined>;
    const d = (v: unknown) => fmt.day(typeof v === 'string' ? v : null);
    const e = (v: unknown) => fmt.euro(typeof v === 'number' ? v : 0);
    const no = f.ownNo ?? tx('vn.receipt.noNumber');
    switch (n.code) {
      case 'shift': return tx(f.state === 'outside' ? 'proof.notice.shift.outside' : 'proof.notice.shift.unknown', { over: e(f.overCents) });
      case 'unconfirmed': return tx(f.state === 'missing' ? 'proof.notice.unconfirmed.missing' : 'proof.notice.unconfirmed', { rule: tx(`vn.rule.${f.rule}` as TextKey) });
      case 'difference': return tx(Number(f.cents) > 0 ? 'proof.notice.difference.more' : 'proof.notice.difference.less', { amount: e(Math.abs(Number(f.cents))) });
      case 'income_below': return tx('proof.notice.income_below', { line: f.label ?? '', actual: e(f.actualCents), planned: e(f.plannedCents) });
      case 'unassigned': return tx(f.cents === undefined ? 'proof.notice.unassigned.count' : 'proof.notice.unassigned', { count: Number(f.count), amount: e(f.cents) });
      case 'object_value': return tx('proof.notice.object_value', { no, value: e(f.cents), limit: e(f.limitCents) });
      case 'invoice_day': return tx('proof.notice.invoice_day', { no });
      case 'before_start': return tx('proof.notice.before_start', { no, day: d(f.day), limit: d(f.limit) });
      case 'after_end': return tx('proof.notice.after_end', { no, day: d(f.day), limit: d(f.limit) });
    }
  };
  async function remove() {
    if (window.confirm(tx('proof.deleteSure')) && (await step.run('', undefined, 'DELETE'))) onOpen('');
  }
  return (
    <article className="nw-doc">
      <Head p={p}>{!edit && <p className="muted">{tx('proof.readOnly')}</p>}</Head>
      <div id="nw-plan">
        <Figures p={p} explain={(l) => {
          const needs = above(l);
          if (!edit || (!needs && !texts.explanations[l.lineId])) return undefined;
          return (
            <div className="field nw-erl">
              <label htmlFor={`nw-${l.lineId}`}>{tx('proof.explainLine', { line: l.label })}</label>
              <textarea id={`nw-${l.lineId}`} className="textarea" maxLength={2000} value={texts.explanations[l.lineId] ?? ''} onChange={(e) => change({ explanations: { [l.lineId]: e.target.value } })} onBlur={() => void save()} aria-describedby={`nw-h-${l.lineId}`} />
              <span className="hint" id={`nw-h-${l.lineId}`}>{tx('proof.explainHint')}</span>
            </div>
          );
        }} />
      </div>
      {p.layout !== 'own' && <Transfer p={p} />}

      {p.points.length > 0 && (
        <section className="nw-block" id="nw-punkte" aria-labelledby="nw-p">
          <h4 id="nw-p">{tx('proof.points')}</h4>
          <p className="muted">{tx('proof.pointsWhy')}</p>
          <ul className="nw-liste">
            {p.points.map((x) => <li key={x.receiptId}><Link to={`/belege/${x.receiptId}`}>{x.ownNo ?? tx('vn.receipt.noNumber')}</Link><span>{x.points.map((y, i) => <span key={i} className={y.class === 'A' ? 'unklar' : undefined}>{NEEDS_FACTS.includes(y.code) && !Object.keys(y.facts).length ? tx('proof.pointElsewhere') : pointText(tx, fmt, y)}</span>)}</span></li>)}
          </ul>
        </section>
      )}
      {p.leftOut > 0 && <p className="muted nw-block">{tx(p.leftOut === 1 ? 'proof.leftOut.one' : 'proof.leftOut', { count: p.leftOut })}</p>}

      {p.notices.length > 0 && (
        <fieldset className="wahl nw-block" id="nw-hinweise" disabled={!edit}>
          <legend><h4>{tx('proof.notices')}</h4></legend>
          <p className="muted">{tx('proof.noticesWhy')}</p>
          {p.notices.map((n) => (
            <label key={n.key}>
              <input type="checkbox" checked={texts.seen.includes(n.key)} onChange={(e) => change({ seen: e.target.checked ? [...texts.seen, n.key] : texts.seen.filter((k) => k !== n.key) })} />
              <span>{noticeText(n)}</span>
              {n.receiptId ? <Link to={`/belege/${n.receiptId}`}>{tx('proof.toReceipt')}</Link> : <span />}
            </label>
          ))}
        </fieldset>
      )}

      {(edit || p.report) && (
        <div className="field nw-block">
          <h4>{edit ? <label htmlFor="nw-bericht">{tx('proof.report')}</label> : tx('proof.report')}</h4>
          {edit ? <textarea id="nw-bericht" className="textarea nw-bericht" maxLength={50_000} value={texts.report} onChange={(e) => change({ report: e.target.value })} onBlur={() => void save()} aria-describedby="nw-bericht-h" /> : <p className="nw-text">{p.report}</p>}
          {edit && <span className="hint" id="nw-bericht-h">{tx('proof.reportHint')}</span>}
        </div>
      )}
      {edit && (
        <>
          <p className="nw-stand" role="status">{state === 'waiting' ? tx('proof.save.waiting') : state === 'saved' ? tx('proof.save.saved') : ''}</p>
          {state === 'failed' && <div className="alert alert-error" role="alert">{tx('proof.save.failed')} <button type="button" className="linklike" onClick={() => void save()}>{tx('vn.retry')}</button></div>}
          {state === 'stale' && <div className="alert alert-warn" role="alert">{tx('proof.save.stale')} <button type="button" className="linklike" onClick={() => void resolve(true)}>{tx('proof.save.mine')}</button> <button type="button" className="linklike" onClick={() => void resolve(false)}>{tx('proof.save.theirs')}</button></div>}
          <section className="nw-block nw-schluss" aria-labelledby="nw-f">
            <h4 id="nw-f">{tx('proof.freeze')}</h4>
            <p className="muted">{tx('proof.freezeWhy')}</p>
            {left.length > 0 ? <><p>{tx('proof.left')}</p><ul className="nw-offen">{left.map(([text, to]) => <li key={text}><a href={to}>{text}</a></li>)}</ul></> : (
              <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> {tx('proof.freezeSure', { amount: fmt.euro(p.expensesCents) })}</label>
            )}
            {step.refusal}
            <div className="actions-row">
              <button className="btn btn-primary" disabled={left.length > 0 || !agreed || step.busy || !['idle', 'saved'].includes(state)} onClick={() => void step.run('/freeze', { figuresHash: p.figuresHash, confirmed: true }).then(() => setAgreed(false))}>{tx('proof.freeze')}</button>
              <button className="btn btn-danger" disabled={step.busy} onClick={() => void remove()}>{tx('proof.delete')}</button>
            </div>
          </section>
        </>
      )}
      {p.layout === 'own' && <Transfer p={p} />}
    </article>
  );
}

function Frozen({ p, qk, onOpen }: { p: Proof; qk: readonly unknown[]; onOpen: (id: string) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const step = useStep(p, qk);
  const [form, setForm] = useState<'file' | 'correct' | 'outcome' | null>(null);
  const [filedOn, setFiledOn] = useState(p.filedOn ?? '');
  // Before the freezing: possible only for a proof that went out earlier, so a person says so.
  const early = filedOn !== '' && p.frozenAt !== null && filedOn < todayIn('Europe/Berlin', new Date(p.frozenAt));
  const value = (e: FormEvent<HTMLFormElement>, name: string) => String(new FormData(e.currentTarget).get(name) ?? '');
  const send = (e: FormEvent<HTMLFormElement>, path: string, body: object, method?: string) => {
    e.preventDefault();
    void step.run(path, body, method).then((next) => {
      if (!next) return;
      setForm(null);
      if (typeof next === 'object' && next.id !== p.id) onOpen(next.id);
    });
  };
  const buttons = (label: string) => <div className="actions-row"><button className="btn btn-primary" disabled={step.busy}>{label}</button><button type="button" className="btn" onClick={() => setForm(null)}>{tx('shell.cancel')}</button></div>;
  const c = p.changedSince;
  return (
    <article className="nw-doc">
      <Head p={p}>
        <p className="muted">{tx('proof.frozenAt', { at: fmt.dateTime(p.frozenAt!) })}{p.filedHow && ` ${tx('proof.filedHow', { how: p.filedHow })}`}</p>
        {p.outcome && <p>{tx('proof.outcomeWas', { text: p.outcome })}</p>}
        {p.reopenedAt && <p>{tx('proof.reopened')}</p>}
      </Head>
      {c && <div className="alert alert-warn" role="note">{tx('proof.changed', { added: c.added, removed: c.removed, amount: fmt.euro(c.cents) })} {tx(p.filedOn ? 'proof.changed.filed' : 'proof.changed.frozen')}</div>}
      {p.mayManage && (
        <section className="nw-schluss" aria-label={tx('proof.next')}>
          {step.refusal}
          {form === 'file' && (
            <form className="nw-form" onSubmit={(e) => send(e, '/file', { filedOn, how: value(e, 'how'), ...(early && { alreadyFiled: value(e, 'early') === 'on' }), ...(p.filedOn && { reason: value(e, 'reason') }) })}>
              <Field label={tx('proof.filedOn')} name="filedOn" type="date" required value={filedOn} onChange={(e) => setFiledOn(e.target.value)} error={step.field('filedOn')} />
              {early && <label className="check"><input type="checkbox" name="early" /> {tx('proof.file.early', { day: fmt.day(todayIn('Europe/Berlin', new Date(p.frozenAt!))) })}</label>}
              <Field label={tx('proof.how')} name="how" required maxLength={200} defaultValue={p.filedHow ?? ''} hint={tx('proof.howHint')} error={step.field('how')} />
              {p.filedOn && <Field label={tx('proof.file.changeWhy')} name="reason" required maxLength={500} error={step.field('reason')} />}
              {buttons(tx('proof.file.save'))}
            </form>
          )}
          {form === 'correct' && (
            <form className="nw-form" onSubmit={(e) => send(e, '/correct', { reason: value(e, 'reason') })}>
              <Field label={tx('proof.reason')} name="reason" required maxLength={500} hint={tx('proof.correctWhy')} error={step.field('reason')} />
              {buttons(tx('proof.correct'))}
            </form>
          )}
          {form === 'outcome' && (
            <form className="nw-form" onSubmit={(e) => send(e, '/outcome', { on: value(e, 'on'), text: value(e, 'text') }, 'PUT')}>
              <Field label={tx('proof.outcomeOn')} name="on" type="date" required defaultValue={p.outcomeOn ?? ''} error={step.field('on')} />
              <Field label={tx('proof.outcome')} name="text" required maxLength={2000} defaultValue={p.outcome ?? ''} hint={tx('proof.outcomeHint')} error={step.field('text')} />
              {buttons(tx('shell.save'))}
            </form>
          )}
          {!form && (
            <div className="acts">
              {!p.filedOn && <><button className="btn btn-primary" onClick={() => setForm('file')}>{tx('proof.file')}</button><button className="btn" disabled={step.busy} onClick={() => void step.run('/unfreeze', {})}>{tx('proof.unfreeze')}</button></>}
              {p.filedOn && <button className="btn" onClick={() => setForm('outcome')}>{tx(p.outcome ? 'proof.outcome.change' : 'proof.outcome.add')}</button>}
              {p.filedOn && !p.reopenedAt && <button className="btn" onClick={() => setForm('correct')}>{tx('proof.correct')}</button>}
              {p.filedOn && <button className="btn" onClick={() => setForm('file')}>{tx('proof.file.change')}</button>}
            </div>
          )}
          {!p.filedOn && !form && <p className="muted">{tx('proof.fileWhy')}</p>}
        </section>
      )}
      <Figures p={p} />
      <Transfer p={p} />
      {p.report && <section className="nw-block" aria-labelledby="nw-b"><h4 id="nw-b">{tx('proof.report')}</h4><p className="nw-text">{p.report}</p></section>}
      <p className="muted nw-summe">{tx('proof.sha')} <code>{p.sha256}</code></p>
    </article>
  );
}
