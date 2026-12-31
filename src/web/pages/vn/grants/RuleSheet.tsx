import { useId, useState, type FormEvent } from 'react';
import type { ConditionKey } from '../../../../shared/vn/conditions.ts';
import type { ConditionDto, Letter } from '../../../../shared/vn/grants.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText, type Tx } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { problemLines, useSave, type TemplateDto } from './lib.ts';
import { ruleText, toFields, toValue, type RuleFields } from './ruleValues.ts';

/** The choices of each rule that has some, in the order in which they are asked. */
const CHOICES = {
  overrun: ['percent', 'total', 'consent'], proof_due: ['month_end', 'same_day', 'date'], interim: ['yearly', 'request', 'date', 'none'], spend: ['request', 'draw', 'schedule', 'reimburse'], inventory: ['net', 'cost'], layout: ['own', 'form', 'portal'],
} as const;

export function LetterSelect({ letters, value, onChange, label, error, none }: { letters: Letter[]; value: string; onChange: (id: string) => void; label: string; error?: string; none?: string }) {
  const tx = useText();
  const fmt = useFormat();
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error || undefined}>
        <option value="">{none ?? tx('grants.choose')}</option>
        {letters.map((l) => <option key={l.id} value={l.id}>{tx('grants.letter.option', { kind: tx(`grants.letter.${l.kind}`), day: fmt.day(l.letterOn) })}{l.note ? `, ${l.note.slice(0, 40)}` : ''}</option>)}
      </select>
      {error && <span className="error" role="alert">{error}</span>}
    </div>
  );
}

/** One rule: its value, and whether somebody has compared it with the letter. */
export function RuleSheet({ fundingId, rule, letters, letterId, template, onClose }: { fundingId: string; rule: ConditionDto; letters: Letter[]; letterId?: string; template?: TemplateDto; onClose: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const key = rule.key;
  const [f, setF] = useState<RuleFields>(() => toFields(key, rule.value, fmt.lang));
  // With one letter there is nothing to choose; with several nothing is guessed.
  const [letter, setLetter] = useState(letterId ?? rule.letterId ?? (letters.length === 1 ? letters[0]!.id : ''));
  const [place, setPlace] = useState(letterId ? '' : rule.place ?? template?.values.find((v) => v.key === key)?.place ?? '');
  const [compared, setCompared] = useState(rule.state === 'confirmed' && !letterId);
  const { save, busy, error, fail } = useSave();
  const set = (name: string) => (v: string) => setF((old) => ({ ...old, [name]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = toValue(key, f);
    if (!value) return fail(tx('grants.rule.incomplete'));
    if (compared && (!letter || !place.trim())) return fail(tx('grants.rule.needsSource'));
    const r = await save(() => api(`/fundings/${fundingId}/conditions/${key}`, { method: 'PUT', body: { value, confirmed: compared, ...(letter ? { letterId: letter } : {}), ...(place.trim() ? { place } : {}) } }));
    if (r) onClose();
  }
  return (
    <Sheet open title={tx(`vn.rule.${key}`)} onClose={onClose}>
      <form className="form" noValidate onSubmit={(e) => void submit(e)}>
        <p className="muted">{tx(`grants.rule.${key}.ask`)}</p>
        <RuleInputs ruleKey={key} f={f} set={set} offer={template?.spend ?? null} tx={tx} />
        <fieldset className="gruppe">
          <legend>{tx('grants.source')}</legend>
          <LetterSelect label={tx('grants.source.letter')} letters={letters} value={letter} onChange={setLetter} error={error?.fieldError('letterId')} />
          <Field label={tx('grants.place')} value={place} maxLength={200} onChange={(e) => setPlace(e.target.value)} hint={tx('grants.place.hint')} error={error?.fieldError('place')} />
          <label className="check"><input type="checkbox" checked={compared} onChange={(e) => setCompared(e.target.checked)} />{tx('grants.source.compared')}</label>
          {!compared && <p className="unklar">{tx('grants.source.notYet')}</p>}
        </fieldset>
        {error && <div className="alert alert-error" role="alert">{problemLines(error.problem, ['letterId', 'place'])}</div>}
        <div className="actions-row"><button className="btn btn-primary" disabled={busy} aria-busy={busy}>{tx('shell.save')}</button><button type="button" className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button></div>
      </form>
    </Sheet>
  );
}

function RuleInputs({ ruleKey: key, f, set, offer, tx }: { ruleKey: ConditionKey; f: RuleFields; set: (name: string) => (v: string) => void; offer: TemplateDto['spend']; tx: Tx }) {
  const fmt = useFormat();
  const field = (name: string, label: string, type: 'date' | 'number' | 'text', more: object = {}) => (
    <Field label={label} type={type === 'number' ? 'text' : type} inputMode={type === 'number' ? 'numeric' : undefined} value={f[name] ?? ''} onChange={(e) => set(name)(e.target.value)} {...more} />
  );
  if (key === 'period') return <div className="form-row">{field('from', tx('grants.period.from'), 'date')}{field('to', tx('grants.period.to'), 'date')}</div>;
  if (key === 'retention') return field('years', tx('grants.rule.years'), 'number');
  const choices = CHOICES[key];
  return (
    <>
      {key === 'inventory' && field('amount', tx('grants.rule.inventory.amount'), 'text', { inputMode: 'decimal' })}
      <fieldset className="wahl">
        <legend className="sr-only">{tx(`vn.rule.${key}`)}</legend>
        {choices.map((c) => <label key={c}><input type="radio" name="is" checked={f.is === c} onChange={() => set('is')(c)} /><span><b>{tx(`grants.choice.${key}.${c}` as Parameters<Tx>[0])}</b></span></label>)}
      </fieldset>
      {key === 'overrun' && f.is === 'percent' && field('percent', tx('grants.rule.percent'), 'number')}
      {(key === 'proof_due' || key === 'interim') && f.is === 'date' && field('date', tx('grants.rule.date'), 'date')}
      {key === 'proof_due' && (f.is === 'month_end' || f.is === 'same_day') && field('months', tx('grants.rule.months'), 'number')}
      {key === 'interim' && f.is === 'yearly' && field('months', tx('grants.rule.interim.months'), 'number')}
      {key === 'interim' && f.is === 'request' && field('months', `${tx('grants.rule.interim.requestMonths')} ${tx('shell.optional')}`, 'number')}
      {key === 'spend' && f.is === 'request' && (
        <>
          <div className="form-row">
            {field('number', tx('grants.rule.spend.within'), 'number')}
            <div className="field"><label htmlFor="rule-unit">{tx('grants.rule.unit')}</label><select id="rule-unit" className="select" value={f.unit ?? 'weeks'} onChange={(e) => set('unit')(e.target.value)}><option value="weeks">{tx('grants.unit.weeks')}</option><option value="months">{tx('grants.unit.months')}</option></select></div>
          </div>
          {offer && <p className="muted">{tx('grants.rule.spend.offer', { value: ruleText(tx, fmt, 'spend', offer.value), place: offer.place })} <button type="button" className="linklike" onClick={() => { const o = toFields('spend', offer.value, fmt.lang); set('number')(o.number!); set('unit')(o.unit!); }}>{tx('grants.rule.spend.take')}</button></p>}
        </>
      )}
      {key === 'layout' && (
        <>
          {f.is && f.is !== 'own' && field('name', `${tx('grants.rule.layout.name')} ${tx('shell.optional')}`, 'text', { maxLength: 200 })}
          <label className="check"><input type="checkbox" checked={!!f.list} onChange={(e) => set('list')(e.target.checked ? 'no' : '')} />{tx('grants.rule.layout.noList')}</label>
        </>
      )}
    </>
  );
}
