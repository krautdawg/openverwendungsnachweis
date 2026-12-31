import { describe, expect, it } from 'vitest';
import { CONDITION_KEYS, CONDITION_VALUES, confirmed, noConditions, type ConditionKey } from '../../src/shared/vn/conditions.ts';
import { TEMPLATE_NOTES, TEMPLATES, templateOf } from '../../src/shared/vn/templates.ts';

/**
 * The cells of design §3.3, typed from the table and not from templates.ts. Order: overrun, proof due, interim, time to
 * spend a payout on request, inventory, retention; each value with its number in the text.
 */
const TABLE: Record<string, string[]> = {
  'bund-2026': ['20 % 1.2', '6 month_end 6.1', 'yearly 4 6.1', '6 weeks 8.5', '80000 net 4.2', '5 6.5'],
  'bund-2025': ['20 % 1.2', '6 month_end 6.1', 'yearly 4 6.1', '6 weeks 8.5', '80000 net 4.2', '5 6.5'],
  'bund-2024': ['20 % 1.2', '6 month_end 6.1', 'yearly 4 6.1', '6 weeks 8.5', '80000 net 4.2', '5 6.5'],
  'bund-2019': ['20 % 1.2', '6 month_end 6.1', 'yearly 4 6.1', '6 weeks 8.5', '80000 net 4.2', '5 6.5'],
  'bb-2025': ['30 % 1.2', '6 month_end 6.1', 'yearly 4 6.1', '3 months 1.4, 5.4', '80000 net 4.2', '10 6.6'],
  'nw-2026-04': ['total 1.2', '6 month_end 6.1', 'yearly 4 6.1', '2 months 8.5', '80000 net 4.2', '5 6.8'],
  'nw-2025': ['total 1.2', '6 month_end 6.1', 'yearly 4 6.1', '2 months 8.5', '80000 net 4.2', '5 6.8'],
  'nw-2026': ['total 1.2', '6 month_end 6.1', 'request 4 6.1', '4 months 8.5', '100000 net 4.2', '5 6.10'],
  'by-2026': ['consent 1.2', '6 same_day 7.1', '-', '-', '80000 net 4.2', '5 6.2'],
  'he-2026': ['50 % 1.2', '6 month_end 6.1', 'yearly 4 6.1', '3 months 8.5', '80000 cost 4.2', '5 6.8'],
  'he-2025': ['50 % 1.2', '6 month_end 6.1', 'yearly 4 6.1', '3 months 8.5', '80000 cost 4.2', '5 6.8'],
};
const place = (p: string) => ` ${p.replace(/^(Nr\.|Nummern?)\s*/, '').replace(/ und /, ', ').replace(/Nr\. /g, '')}`;

describe('templates', () => {
  it('hold what the official texts say, cell by cell', () => {
    const cells = Object.fromEntries(TEMPLATES.map((t) => {
      const v = t.values;
      const o = v.overrun!.value;
      const p = v.proof_due!.value as { months: number; count: string };
      const i = v.interim?.value as { rule: string; months: number } | undefined;
      const s = t.spend?.value as { weeks?: number; months?: number } | undefined;
      return [t.key, [
        (o.rule === 'percent' ? `${o.percent} %` : o.rule) + place(v.overrun!.place), `${p.months} ${p.count}${place(v.proof_due!.place)}`, i ? `${i.rule} ${i.months}${place(v.interim!.place)}` : '-',
        s ? `${s.weeks ? `${s.weeks} weeks` : `${s.months} months`}${place(t.spend!.place)}` : '-', `${v.inventory!.value.overCents} ${v.inventory!.value.basis}${place(v.inventory!.place)}`, `${v.retention!.value.years}${place(v.retention!.place)}`,
      ]];
    }));
    expect(cells).toEqual(TABLE);
  });

  it('name their source, and an agency copy as one', () => {
    for (const t of TEMPLATES) {
      expect(new URL(t.url).protocol, t.key).toBe('https:');
      expect(t.readOn, t.key).toMatch(/^2026-12-\d\d$/);
      expect(t.notes.every((n) => TEMPLATE_NOTES.includes(n)), t.key).toBe(true);
      expect(t.name.en && t.edition.en, t.key).toBeTruthy();
    }
    expect(TEMPLATES.filter((t) => t.copy).map((t) => t.key).sort()).toEqual(['he-2025', 'he-2026']);
    expect(templateOf('bund-2026')?.key).toBe('bund-2026');
    expect(templateOf('unknown')).toBeUndefined();
  });

  it('never fill the time to spend a payout, and every value passes its schema', () => {
    for (const t of TEMPLATES) {
      expect(Object.keys(t.values)).not.toContain('spend');
      expect(Object.keys(t.values)).not.toContain('period');
      for (const [key, v] of Object.entries(t.values)) expect(CONDITION_VALUES[key as ConditionKey].safeParse(v.value).success, `${t.key} ${key}`).toBe(true);
      if (t.spend) expect(CONDITION_VALUES.spend.safeParse(t.spend.value).success, t.key).toBe(true);
    }
  });
});

describe('conditions', () => {
  it('only a confirmed value may carry a rule', () => {
    const c = noConditions();
    expect(CONDITION_KEYS.map((k) => c[k].state)).toEqual(CONDITION_KEYS.map(() => 'missing'));
    const source = { letterId: null, letterOn: null, place: null, template: 'bund-2026', confirmedAt: null };
    c.retention = { state: 'unconfirmed', value: { years: 5 }, source };
    expect(confirmed(c, 'retention')).toBeNull();
    c.retention = { state: 'confirmed', value: { years: 5 }, source };
    expect(confirmed(c, 'retention')).toEqual({ years: 5 });
  });

  it('refuse values that say nothing or two things', () => {
    const bad: [ConditionKey, unknown][] = [
      ['period', { from: '2026-02-30', to: '2026-12-31' }], ['period', { from: '2026-12-31', to: '2026-01-01' }], ['overrun', { rule: 'percent' }], ['overrun', { rule: 'percent', percent: 0 }], ['overrun', { rule: 'total', percent: 20 }],
      ['proof_due', { months: 6 }], ['proof_due', { date: '2027-06-30', months: 6, count: 'month_end' }], ['interim', { rule: 'yearly' }], ['spend', { procedure: 'request' }], ['spend', { procedure: 'request', weeks: 6, months: 2 }], ['spend', { procedure: 'draw', weeks: 6 }],
      ['inventory', { overCents: 0, basis: 'net' }], ['retention', { years: 0 }], ['layout', { kind: 'other' }],
    ];
    expect(bad.filter(([k, v]) => CONDITION_VALUES[k].safeParse(v).success)).toEqual([]);
  });
});
