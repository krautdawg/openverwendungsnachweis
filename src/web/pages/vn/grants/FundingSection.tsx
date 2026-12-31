import { useState, type FormEvent } from 'react';
import type { ConditionKey } from '../../../../shared/vn/conditions.ts';
import type { ConditionDto, Funding, Letter, Project } from '../../../../shared/vn/grants.ts';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Source } from '../shared/Parts.tsx';
import { FundingFields, fundingOf } from './FundingFields.tsx';
import { Letters } from './Letters.tsx';
import { problemLines, useLetters, useRules, useSave, useTemplates, wording, type TemplateDto } from './lib.ts';
import { LetterSelect, RuleSheet } from './RuleSheet.tsx';
import { ruleText } from './ruleValues.ts';

type Open = { sheet: 'rule'; key: ConditionKey; letterId?: string } | { sheet: 'confirm' | 'template' | 'funding' } | null;

/** One funder: who, how much, the eight rules with their state and source, and the letters they stand in. */
export function FundingSection({ project, funding, first, primary, onPlan }: { project: Project; funding: Funding; first: boolean; primary: boolean; onPlan: (letter: Letter) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const [open, setOpen] = useState<Open>(null);
  const [history, setHistory] = useState(false);
  const rules = useRules(project.id, funding.id, history);
  const letters = useLetters(project.id, funding.id);
  const templates = useTemplates();
  const close = () => setOpen(null);
  const manage = project.mayManage;
  const list = rules.data?.conditions ?? [];
  const templateOf = (r?: ConditionDto) => templates.data?.find((t) => t.key === (r?.template ?? list.find((c) => c.template)?.template));
  const waiting = list.filter((r) => r.state === 'unconfirmed');
  const compared = list.filter((r) => r.state === 'confirmed').length;
  const what = wording(funding.funderKind);
  const value = (r: ConditionDto) => (r.value ? ruleText(tx, fmt, r.key, r.value) : null);

  return (
    <section aria-labelledby={`f-${funding.id}`} className="foerderer">
      <div className="kopf">
        <div>
          <h2 id={`f-${funding.id}`}>{funding.funder}</h2>
          <p className="muted">{[tx(`vn.funder.${funding.funderKind}`), fmt.euro(funding.amountCents), funding.financing ? tx(`grants.financing.${funding.financing}`) : tx('grants.financing.unknown'), funding.reference && tx('grants.reference.is', { reference: funding.reference })].filter(Boolean).join(' · ')}</p>
          {funding.duties && <p>{tx('grants.duties')}: {funding.duties}</p>}
        </div>
        {manage && <button className="btn" onClick={() => setOpen({ sheet: 'funding' })}>{tx('shell.change')}<span className="sr-only"> {funding.funder}</span></button>}
      </div>

      <h3 id={first ? 'zeitraum' : undefined} tabIndex={first ? -1 : undefined}>{tx(`grants.rules.${what}`)}</h3>
      {rules.isPending && <p className="muted" role="status">{tx('vn.loading')}</p>}
      {rules.isError && <div className="alert alert-error" role="alert">{tx('grants.failed')} <button className="linklike" onClick={() => void rules.refetch()}>{tx('vn.retry')}</button></div>}
      {rules.data && (
        <>
          <p className="muted">{tx('grants.rules.count', { done: compared, all: list.length })} {tx('grants.rules.countWhy')}</p>
          {manage && (
            <div className="actions-row">
              {waiting.length > 0 && <button className={primary ? 'btn btn-primary' : 'btn'} onClick={() => setOpen({ sheet: 'confirm' })}>{tx('grants.confirm.open')}</button>}
              {compared < list.length && <button className="btn" onClick={() => setOpen({ sheet: 'template' })}>{tx('grants.template.open')}</button>}
            </div>
          )}
          <div className="grenzen">
            <table>
              <thead><tr><th scope="col">{tx('grants.col.rule')}</th><th scope="col">{tx('grants.col.value')}</th><th scope="col">{tx('grants.col.source')}</th>{manage && <th scope="col"><span className="sr-only">{tx('shell.change')}</span></th>}</tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.key}>
                    <th scope="row">{tx(`vn.rule.${r.key}`)}</th>
                    <td data-l={tx('grants.col.value')}>{value(r) ?? <b className="unklar">{tx('grants.rule.missing')}</b>}</td>
                    <td data-l={tx('grants.col.source')}>
                      {r.state === 'confirmed' && <Source place={r.place} letterOn={r.letterOn} />}
                      {r.state === 'unconfirmed' && <><b className="unklar">{tx('grants.rule.unconfirmed')}</b>{r.template && <small>{tx('grants.rule.fromTemplate', { name: templateOf(r)?.name ?? r.template })}</small>}</>}
                      {r.state === 'missing' && <small>{tx(`grants.rule.${r.key}.missing`)}</small>}
                    </td>
                    {manage && <td><button className="btn" onClick={() => setOpen({ sheet: 'rule', key: r.key })}>{tx(r.state === 'missing' ? 'grants.rule.enter' : r.state === 'unconfirmed' ? 'grants.rule.compare' : 'shell.change')}<span className="sr-only"> {tx(`vn.rule.${r.key}`)}, {funding.funder}</span></button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">{tx('grants.rules.notCovered')}</p>
          <button className="linklike" aria-expanded={history} onClick={() => setHistory(!history)}>{tx(history ? 'grants.history.hide' : 'grants.history.show')}</button>
          {history && (rules.data.history.length ? (
            <ul className="verlauf">
              {rules.data.history.map((h, i) => <li key={`${h.key}${h.replacedAt}${i}`}><b>{tx(`vn.rule.${h.key}`)}</b> {value(h)} <Source place={h.confirmedAt ? h.place : null} letterOn={h.letterOn} />{h.replacedAt && <small className="muted">{tx('grants.history.until', { day: fmt.date(h.replacedAt) })}</small>}</li>)}
            </ul>
          ) : !rules.isFetching && <p className="muted">{tx('grants.history.none')}</p>)}
        </>
      )}
      <Letters funding={funding} manage={manage} letters={letters} onRule={(key, letterId) => setOpen({ sheet: 'rule', key, letterId })} onPlan={onPlan} />

      {open?.sheet === 'rule' && <RuleSheet key={open.key} fundingId={funding.id} rule={list.find((r) => r.key === open.key)!} letters={letters.data ?? []} letterId={open.letterId} template={templateOf(list.find((r) => r.key === open.key))} onClose={close} />}
      {open?.sheet === 'confirm' && <ConfirmSheet fundingId={funding.id} rules={waiting} letters={letters.data ?? []} text={value} templates={templates.data ?? []} onClose={close} />}
      {open?.sheet === 'template' && <TemplateSheet fundingId={funding.id} templates={templates} onClose={close} />}
      {open?.sheet === 'funding' && <FundingSheet funding={funding} last={project.fundings.length === 1} onClose={close} />}
    </section>
  );
}

/** Several rules at once, but each with its own tick and place: nothing is ticked for the reader. */
function ConfirmSheet({ fundingId, rules, letters, text, templates, onClose }: { fundingId: string; rules: ConditionDto[]; letters: Letter[]; text: (r: ConditionDto) => string | null; templates: TemplateDto[]; onClose: () => void }) {
  const tx = useText();
  const [letter, setLetter] = useState(letters.length === 1 ? letters[0]!.id : '');
  const [ticked, setTicked] = useState<ReadonlySet<ConditionKey>>(new Set());
  const [places, setPlaces] = useState<Partial<Record<ConditionKey, string>>>(() => Object.fromEntries(rules.map((r) => [r.key, r.place ?? templates.find((t) => t.key === r.template)?.values.find((v) => v.key === r.key)?.place ?? ''])));
  const { save, busy, error, fail } = useSave();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const items = rules.filter((r) => ticked.has(r.key)).map((r) => ({ key: r.key, letterId: letter, place: places[r.key]!.trim() }));
    if (!items.length) return fail(tx('grants.confirm.nothing'));
    if (!letter || items.some((i) => !i.place)) return fail(tx('grants.rule.needsSource'));
    if (await save(() => api(`/fundings/${fundingId}/conditions/confirm`, { method: 'POST', body: { items } }))) onClose();
  }
  return (
    <Sheet open title={tx('grants.confirm.open')} onClose={onClose}>
      <form className="form" noValidate onSubmit={(e) => void submit(e)}>
        <p className="muted">{tx('grants.confirm.intro')}</p>
        <LetterSelect label={tx('grants.source.letter')} letters={letters} value={letter} onChange={setLetter} />
        <ul className="abgleich">
          {rules.map((r) => (
            <li key={r.key}>
              <label className="check"><input type="checkbox" checked={ticked.has(r.key)} onChange={(e) => { const next = new Set(ticked); if (e.target.checked) next.add(r.key); else next.delete(r.key); setTicked(next); }} /><span><b>{tx(`vn.rule.${r.key}`)}</b><br />{text(r)}</span></label>
              <label className="stelle"><span>{tx('grants.place')}<span className="sr-only"> {tx(`vn.rule.${r.key}`)}</span></span><input className="input" maxLength={200} value={places[r.key] ?? ''} onChange={(e) => setPlaces({ ...places, [r.key]: e.target.value })} /></label>
            </li>
          ))}
        </ul>
        {error && <div className="alert alert-error" role="alert">{problemLines(error.problem)}</div>}
        <div className="actions-row"><button className="btn btn-primary" disabled={busy} aria-busy={busy}>{tx('grants.confirm.save', { count: ticked.size })}</button><button type="button" className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button></div>
      </form>
    </Sheet>
  );
}

function TemplateSheet({ fundingId, templates, onClose }: { fundingId: string; templates: ReturnType<typeof useTemplates>; onClose: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const [key, setKey] = useState('');
  const { save, busy, error } = useSave();
  const chosen = templates.data?.find((t) => t.key === key);
  return (
    <Sheet open title={tx('grants.template.open')} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(() => api(`/fundings/${fundingId}/template`, { method: 'POST', body: { key } })).then((r) => r && onClose()); }}>
        <p>{tx('grants.template.intro')}</p>
        {templates.isError && <div className="alert alert-error" role="alert">{tx('grants.failed')} <button type="button" className="linklike" onClick={() => void templates.refetch()}>{tx('vn.retry')}</button></div>}
        {templates.isPending && <p className="muted" role="status">{tx('vn.loading')}</p>}
        <fieldset className="wahl">
          <legend className="sr-only">{tx('grants.template')}</legend>
          {templates.data?.map((t) => <label key={t.key}><input type="radio" name="template" checked={key === t.key} onChange={() => setKey(t.key)} /><span><b>{t.name}</b><small>{t.edition}</small></span></label>)}
        </fieldset>
        {chosen && (
          <div className="vorlage">
            <dl className="fakten eng">{chosen.values.map((v) => <div key={v.key}><dt>{tx(`vn.rule.${v.key}`)}</dt><dd>{ruleText(tx, fmt, v.key, v.value)}<small className="muted">{v.place}</small></dd></div>)}</dl>
            <p className="muted"><a href={chosen.url} target="_blank" rel="noreferrer">{tx('grants.template.source')}</a>, {tx('grants.template.readOn', { day: fmt.day(chosen.readOn) })}{chosen.copy && ` ${tx('grants.template.copy')}`}</p>
            <ul className="hinweise">{chosen.notes.map((n) => <li key={n}>{tx(`grants.note.${n}`)}</li>)}</ul>
          </div>
        )}
        {error && <div className="alert alert-error" role="alert">{problemLines(error.problem)}</div>}
        <div className="actions-row"><button className="btn btn-primary" disabled={!key || busy} aria-busy={busy}>{tx('grants.template.save')}</button><button type="button" className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button></div>
      </form>
    </Sheet>
  );
}

function FundingSheet({ funding, last, onClose }: { funding: Funding; last: boolean; onClose: () => void }) {
  const tx = useText();
  const { save, busy, error } = useSave();
  const [asked, setAsked] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (await save(() => api(`/fundings/${funding.id}`, { method: 'PATCH', ifMatch: funding.version, body: { ...fundingOf(f), duties: String(f.get('duties') ?? '') } }))) onClose();
  }
  return (
    <Sheet open title={funding.funder} onClose={onClose}>
      <form className="form" noValidate onSubmit={(e) => void submit(e)}>
        <FundingFields of={funding} err={(k) => error?.fieldError(k)} />
        <div className="field"><label htmlFor="fd-duties">{tx('grants.duties')} {tx('shell.optional')}</label><textarea id="fd-duties" name="duties" className="textarea" maxLength={5000} defaultValue={funding.duties ?? ''} aria-describedby="fd-duties-hint" /><span className="hint" id="fd-duties-hint">{tx('grants.duties.hint')}</span></div>
        {error && <div className="alert alert-error" role="alert">{problemLines(error.problem, ['funder', 'funderKind', 'reference', 'amountCents'])}</div>}
        <div className="actions-row"><button className="btn btn-primary" disabled={busy} aria-busy={busy}>{tx('shell.save')}</button><button type="button" className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button></div>
        {!last && (
          <fieldset className="gruppe">
            <legend>{tx('grants.funder.delete')}</legend>
            <p className="muted">{tx('grants.funder.deleteWhy')}</p>
            <div className="actions-row">
              {asked ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void save(async () => { await api(`/fundings/${funding.id}`, { method: 'DELETE' }); return { reopened: [] }; }).then((r) => r && onClose())}>{tx('grants.funder.deleteSure')}</button> : <button type="button" className="btn" onClick={() => setAsked(true)}>{tx('grants.funder.delete')}</button>}
            </div>
          </fieldset>
        )}
      </form>
    </Sheet>
  );
}
