import type { UiLang } from '../../../../shared/lang.ts';
import type { ConditionKey, ConditionValue } from '../../../../shared/vn/conditions.ts';
import type { Tx } from '../../../lang/index.ts';
import type { useFormat } from '../../../lib/format.ts';
import { euroInput, parseEuro } from '../../../lib/money.ts';

type Fmt = ReturnType<typeof useFormat>;
export type RuleFields = Record<string, string>;

/** Every field any rule can hold; which ones are there depends on the key (CONDITION_VALUES). */
interface Loose { from: string; to: string; date?: string; rule: string; percent: number; months: number; weeks?: number; count: string; procedure: string; overCents: number; basis: string; years: number; kind: string; name?: string; list?: false }

/** What a recorded rule says, in one short sentence. */
export function ruleText(tx: Tx, fmt: Fmt, key: ConditionKey, value: Record<string, unknown>): string {
  const v = value as unknown as Loose;
  const count = (n: number, unit: 'months' | 'weeks' | 'years') => tx(`grants.count.${unit}.${n === 1 ? 'one' : 'many'}`, { n });
  switch (key) {
    case 'period': return tx('grants.value.period', { from: fmt.day(v.from), to: fmt.day(v.to) });
    case 'overrun': return tx(`grants.value.overrun.${v.rule as 'percent' | 'total' | 'consent'}`, { percent: v.percent });
    case 'proof_due': return v.date ? tx('grants.value.by', { day: fmt.day(v.date) }) : tx(`grants.value.proof_due.${v.count as 'month_end' | 'same_day'}`, { time: count(v.months, 'months') });
    case 'interim':
      if (v.date) return tx('grants.value.by', { day: fmt.day(v.date) });
      if (v.rule === 'yearly') return tx('grants.value.interim.yearly', { time: count(v.months, 'months') });
      if (v.rule === 'request') return v.months ? tx('grants.value.interim.requestIn', { time: count(v.months, 'months') }) : tx('grants.value.interim.request');
      return tx('grants.value.interim.none');
    case 'spend':
      if (v.procedure === 'request') return tx('grants.value.spend.request', { time: v.weeks ? count(v.weeks, 'weeks') : count(v.months, 'months') });
      return tx(`grants.value.spend.${v.procedure as 'draw' | 'schedule' | 'reimburse'}`);
    case 'inventory': return tx(`grants.value.inventory.${v.basis as 'net' | 'cost'}`, { amount: fmt.euro(v.overCents) });
    case 'retention': return tx('grants.value.retention', { time: count(v.years, 'years') });
    case 'layout': {
      const kind = tx(`grants.value.layout.${v.kind as 'own' | 'form' | 'portal'}`) + (v.name ? `: ${v.name}` : '');
      return v.list === false ? tx('grants.value.layout.noList', { kind }) : kind;
    }
  }
}

const str = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? String(v) : '');
/** A stored value as the fields of its form. `is` holds the choice, where a rule has one. */
export function toFields(key: ConditionKey, value: Record<string, unknown> | null, lang: UiLang): RuleFields {
  if (!value) return {};
  const v = value;
  switch (key) {
    case 'period': return { from: str(v.from), to: str(v.to) };
    case 'overrun': return { is: str(v.rule), percent: str(v.percent) };
    case 'proof_due': return v.date ? { is: 'date', date: str(v.date) } : { is: str(v.count), months: str(v.months) };
    case 'interim': return v.date ? { is: 'date', date: str(v.date) } : { is: str(v.rule), months: str(v.months) };
    case 'spend': return { is: str(v.procedure), number: str(v.weeks ?? v.months), unit: v.months ? 'months' : 'weeks' };
    case 'inventory': return { is: str(v.basis), amount: euroInput(v.overCents as number, lang) };
    case 'retention': return { years: str(v.years) };
    case 'layout': return { is: str(v.kind), name: str(v.name), list: v.list === false ? 'no' : '' };
  }
}

/** A whole number from 1 up. */
const whole = (s: string | undefined) => (/^0*[1-9]\d{0,3}$/.test((s ?? '').trim()) ? Number(s) : null);
/** The value of a form, or null while something is missing: then nothing is sent, and nothing is made up. The server checks it again. */
export function toValue(key: ConditionKey, f: RuleFields): ConditionValue<ConditionKey> | null {
  const months = whole(f.months);
  switch (key) {
    case 'period': return f.from && f.to ? { from: f.from, to: f.to } : null;
    case 'overrun': {
      const percent = whole(f.percent);
      return f.is === 'percent' ? percent ? { rule: 'percent', percent } : null : f.is === 'total' || f.is === 'consent' ? { rule: f.is } : null;
    }
    case 'proof_due':
      if (f.is === 'date') return f.date ? { date: f.date } : null;
      return months && (f.is === 'month_end' || f.is === 'same_day') ? { months, count: f.is } : null;
    case 'interim':
      if (f.is === 'date') return f.date ? { date: f.date } : null;
      if (f.is === 'yearly') return months ? { rule: 'yearly', months } : null;
      // "on request" may name a time; something unreadable there is not the same as nothing.
      if (f.is === 'request') return months ? { rule: 'request', months } : f.months?.trim() ? null : { rule: 'request' };
      return f.is === 'none' ? { rule: 'none' } : null;
    case 'spend': {
      const number = whole(f.number);
      if (f.is === 'request') return !number ? null : f.unit === 'months' ? { procedure: 'request', months: number } : { procedure: 'request', weeks: number };
      return f.is === 'draw' || f.is === 'schedule' || f.is === 'reimburse' ? { procedure: f.is } : null;
    }
    case 'inventory': {
      const overCents = parseEuro(f.amount ?? '');
      return overCents && (f.is === 'net' || f.is === 'cost') ? { overCents, basis: f.is } : null;
    }
    case 'retention': {
      const years = whole(f.years);
      return years ? { years } : null;
    }
    case 'layout': return f.is === 'own' || f.is === 'form' || f.is === 'portal' ? { kind: f.is, ...(f.name?.trim() ? { name: f.name.trim() } : {}), ...(f.list ? { list: false } : {}) } : null;
  }
}
