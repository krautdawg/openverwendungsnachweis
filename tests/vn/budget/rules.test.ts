import { describe, expect, it } from 'vitest';
import { budgetOf, shiftOf } from '../../../src/shared/vn/budget.ts';
import { noConditions, type ConditionKey, type ConditionValue } from '../../../src/shared/vn/conditions.ts';
import { deadlinePath, deadlinesOf, dueSoon, payoutsOf, retentionOf } from '../../../src/shared/vn/deadlines.ts';
import type { FundingFacts, ProjectFacts } from '../../../src/shared/vn/facts.ts';

/** Every number of design §8 that this lane works out, by hand, on facts without a database. */
type Rules = { [K in ConditionKey]?: ConditionValue<K> };
const rules = (r: Rules, state: 'confirmed' | 'unconfirmed' = 'confirmed') => {
  const c = noConditions() as unknown as Record<string, unknown>;
  for (const [k, value] of Object.entries(r)) c[k] = { state, value, source: { letterId: 'l', letterOn: '2026-02-10', place: 'Nr. 2', template: null, confirmedAt: null } };
  return c as unknown as FundingFacts['conditions'];
};
const BUND: Rules = { period: { from: '2026-03-01', to: '2026-12-31' }, overrun: { rule: 'percent', percent: 20 }, proof_due: { months: 6, count: 'month_end' }, spend: { procedure: 'request', weeks: 6 }, retention: { years: 5 } };
const line = (id: string, approved: number | null, counted: number, kind: 'expense' | 'income' = 'expense') => ({ id, kind, label: id, position: 1, source: null, approvedCents: approved, countedCents: counted, openCents: 0 });
const PAID = [['2026-03-15', 300_000], ['2026-04-15', 310_000], ['2026-05-20', 238_000], ['2026-06-12', 35_700], ['2026-06-28', 8_990], ['2026-07-01', 11_111], ['2026-07-02', -3_570]] as const;

/** The Bund grant after step 2: 9,002.31 counted, nothing open. */
function bund(over: { rules?: Rules; unconfirmed?: Rules; funding?: Partial<FundingFacts> } & Partial<ProjectFacts> = {}): ProjectFacts {
  const { rules: r, unconfirmed, funding, ...facts } = over;
  const conditions = { ...rules(r ?? BUND), ...(unconfirmed ? Object.fromEntries(Object.entries(rules(unconfirmed, 'unconfirmed')).filter(([k]) => k in unconfirmed)) : {}) } as FundingFacts['conditions'];
  return {
    id: 'p', name: 'Offene Bühne', vatBasis: 'gross', completedOn: null, plan: { id: 'v', version: 1, approvedOn: '2026-02-10' }, openReceipts: 0, unassigned: { receipts: 0, cents: 0 }, openCreditCents: 0,
    fundings: [{ id: 'f', funder: 'Bundesamt Beispiel', funderKind: 'federal', reference: null, financing: 'share', amountCents: 720_000, conditions, filed: [], ...funding }],
    lines: [line('1 Personal', 600_000, 610_000), line('2 Honorare', 200_000, 238_000), line('3 Sachkosten', 100_000, 52_231), line('Zuwendung', 720_000, 720_000, 'income'), line('Eigenmittel', 180_000, 180_000, 'income')],
    expenses: PAID.map(([paidOn, cents]) => ({ paidOn, cents })), incomes: [], objects: [], lastDay: '2027-01-15', ...facts,
  };
}
const JULY = '2026-07-20';
const AFTER = '2027-01-10';
const without = (key: ConditionKey, from: Rules = BUND) => Object.fromEntries(Object.entries(from).filter(([k]) => k !== key)) as Rules;
/** R06 left out as well: Sachkosten 432.41. */
const covered = { lines: [line('1 Personal', 600_000, 610_000), line('2 Honorare', 200_000, 238_000), line('3 Sachkosten', 100_000, 43_241)] };

describe('shift between lines', () => {
  it('step 2: every line below its limit, but 2.31 is not made up for', () => {
    const s = shiftOf(bund(), 'f', JULY);
    expect(s).toMatchObject({ state: 'outside', missing: [], failed: ['not_covered'], overCents: 48_000, savedCents: 47_769, uncoveredCents: 231, rule: 'percent', percent: 20, place: 'Nr. 2', letterOn: '2026-02-10' });
    expect(s.lines.map((l) => [l.overCents, l.limitCents, l.failed])).toEqual([[10_000, 120_000, null], [38_000, 40_000, null], [0, 20_000, null]]);
  });
  it('the same under "only the total binds"', () => {
    const s = shiftOf(bund({ rules: { ...BUND, overrun: { rule: 'total' } } }), 'f', JULY);
    expect(s).toMatchObject({ state: 'outside', failed: ['not_covered'], uncoveredCents: 231 });
    expect(s.lines.every((l) => l.limitCents === null && l.failed === null)).toBe(true);
  });
  it('with 17 %, Honorare are 40.00 above their limit of 340.00', () => {
    const s = shiftOf(bund({ rules: { ...BUND, overrun: { rule: 'percent', percent: 17 } } }), 'f', JULY);
    expect(s).toMatchObject({ state: 'outside', failed: ['line_limit', 'not_covered'] });
    expect(s.lines[1]).toMatchObject({ overCents: 38_000, limitCents: 34_000, failed: 'line_limit' });
  });
  it('covered: unknown while the project runs, inside once it is over or finished', () => {
    const f = bund(covered);
    expect(shiftOf(f, 'f', JULY)).toMatchObject({ state: 'unknown', missing: ['running'], overCents: 48_000, savedCents: 56_759, uncoveredCents: 0 });
    expect(shiftOf(f, 'f', AFTER)).toMatchObject({ state: 'inside', missing: [], failed: [] });
    expect(shiftOf(f, 'f', '2026-12-31').state).toBe('unknown');
    expect(shiftOf(bund({ ...covered, completedOn: JULY }), 'f', JULY).state).toBe('inside');
    expect(shiftOf(bund({ ...covered, completedOn: '2026-07-21' }), 'f', JULY).state).toBe('unknown');
  });
  it('never inside before the end, whatever was spent', () => {
    for (const counted of [0, 1, 100_000, 599_999, 600_000]) for (const rule of [{ rule: 'percent', percent: 20 }, { rule: 'total' }, { rule: 'consent' }] as const) {
      expect(shiftOf(bund({ rules: { ...BUND, overrun: rule }, lines: [line('1', 600_000, counted)] }), 'f', '2026-12-31').state).toBe('unknown');
    }
  });
  it('consent: any line above the plan is outside', () => {
    const consent = { ...BUND, overrun: { rule: 'consent' } as const };
    expect(shiftOf(bund({ ...covered, rules: consent }), 'f', AFTER)).toMatchObject({ state: 'outside', failed: ['consent'] });
    expect(shiftOf(bund({ rules: consent, lines: [line('1', 600_000, 600_000)] }), 'f', AFTER).state).toBe('inside');
  });
  it('each missing fact is named, and no test is reported as failed', () => {
    const missing = (over: Parameters<typeof bund>[0], today = AFTER) => { const s = shiftOf(bund(over), 'f', today); expect([s.state, s.failed]).toEqual(['unknown', []]); expect(s.lines.every((l) => l.failed === null)).toBe(true); return s.missing; };
    expect(missing({ openReceipts: 1 })).toEqual(['open_receipts']);
    expect(missing({ plan: null })).toEqual(['plan']);
    expect(missing({ rules: without('overrun') })).toEqual(['overrun']);
    expect(missing({ rules: without('overrun'), unconfirmed: { overrun: { rule: 'percent', percent: 20 } } })).toEqual(['overrun']);
    expect(missing({ funding: { financing: null } })).toEqual(['financing']);
    expect(missing({ ...covered, rules: without('period') })).toEqual(['period']);
    expect(missing({ openReceipts: 4, plan: null, rules: {}, funding: { financing: null } })).toEqual(['open_receipts', 'plan', 'overrun', 'financing']);
  });
  it('a fixed sum gets no limit, not even with a recorded rule', () => {
    const s = shiftOf(bund({ ...covered, funding: { financing: 'fixed' } }), 'f', AFTER);
    expect(s).toMatchObject({ state: 'unknown', missing: ['fixed_sum'] });
    expect(s.lines.every((l) => l.limitCents === null)).toBe(true);
  });
  it('a line that is not in the current plan counts as fully above it', () => {
    expect(shiftOf(bund({ lines: [line('1', 600_000, 100), line('neu', null, 500)] }), 'f', AFTER)).toMatchObject({ state: 'outside', failed: ['line_limit'], overCents: 500 });
  });
});

it('budget: rest per line and in total, received against counted', () => {
  const b = budgetOf(bund(), JULY);
  expect(b).toMatchObject({ approvedCents: 900_000, countedCents: 900_231, restCents: -231, receivedCents: 900_000, plannedIncomeCents: 900_000, differenceCents: -231 });
  expect(b.lines.map((l) => l.restCents)).toEqual([-10_000, -38_000, 47_769, 0, 0]);
  expect(budgetOf(bund({ plan: null, lines: [line('1', null, 5)] }), JULY)).toMatchObject({ approvedCents: null, restCents: null, plannedIncomeCents: null, countedCents: 5 });
});

describe('proof', () => {
  const proof = (over: Parameters<typeof bund>[0] = {}) => deadlinesOf(bund(over), JULY).find((d) => d.kind === 'proof');
  const period = (to: string, count: 'month_end' | 'same_day' = 'month_end') => ({ rules: { ...BUND, period: { from: '2026-03-01', to }, proof_due: { months: 6, count } } });
  it('counts from the end of the period, or earlier from the day of completion', () => {
    expect(proof()).toMatchObject({ on: '2027-06-30', notes: ['maybe_earlier'], state: null, missing: [], rule: 'proof_due', place: 'Nr. 2' });
    expect(proof({ completedOn: '2026-10-15' })).toMatchObject({ on: '2027-04-15', notes: [] });
    expect(proof({ completedOn: '2027-03-31' })).toMatchObject({ on: '2027-06-30' });
    expect(proof(period('2027-03-15'))!.on).toBe('2027-09-30');
    expect(proof(period('2027-03-15', 'same_day'))!.on).toBe('2027-09-15');
    expect(proof(period('2026-08-31'))!.on).toBe('2027-02-28');
    expect(proof(period('2026-08-31', 'same_day'))!.on).toBe('2027-02-28');
  });
  it('a day in the letter wins', () => {
    expect(proof({ rules: { ...BUND, proof_due: { date: '2027-03-01' } }, completedOn: '2026-08-01' })).toMatchObject({ on: '2027-03-01', notes: ['by_date'] });
  });
  it('unknown without a compared rule or period, and gone once filed', () => {
    expect(proof({ rules: without('proof_due') })).toMatchObject({ on: null, state: 'unknown', missing: ['proof_due'], place: null });
    expect(proof({ rules: without('proof_due'), unconfirmed: { proof_due: { months: 6, count: 'month_end' } } })).toMatchObject({ on: null, missing: ['proof_due'], place: null });
    expect(proof({ rules: without('period'), completedOn: '2026-10-15' })).toMatchObject({ on: null, missing: ['period'] });
    const filed = { funding: { filed: [{ kind: 'final' as const, from: '2026-03-01', to: '2026-12-31', filedOn: '2027-04-20' }] } };
    expect(deadlinesOf(bund(filed), '2027-05-01').map((d) => d.kind)).toEqual(['retention']);
    expect(proof({ funding: { filed: [{ kind: 'interim', from: '2026-03-01', to: '2026-12-31', filedOn: '2027-04-20' }] } })).toBeDefined();
  });
});

describe('interim proof', () => {
  const interim = (value: ConditionValue<'interim'> | null, over: Parameters<typeof bund>[0] = {}, to = '2027-09-30') =>
    deadlinesOf(bund({ ...over, rules: { ...BUND, period: { from: '2026-03-01', to }, ...(value ? { interim: value } : {}) } }), JULY).filter((d) => d.kind === 'interim');
  const yearly = { rule: 'yearly', months: 4 } as const;
  const filed = (from: string, to: string, filedOn: string) => ({ funding: { filed: [{ kind: 'interim' as const, from, to, filedOn }] } });
  it('yearly: one for each year that ends inside the period', () => {
    expect(interim(yearly)).toMatchObject([{ on: '2027-04-30', year: 2026 }]);
    expect(interim(yearly, {}, '2026-12-31')).toEqual([]);
    expect(interim(yearly, {}, '2028-06-30').map((d) => d.on)).toEqual(['2027-04-30', '2028-04-30']);
    expect(interim(yearly, { completedOn: '2026-12-15' })).toEqual([]);
  });
  it('a filed one takes its own year away, and no other', () => {
    expect(interim(yearly, filed('2026-03-01', '2026-12-31', '2027-04-02'), '2028-06-30').map((d) => d.year)).toEqual([2027]);
    expect(interim(yearly, filed('2026-03-01', '2026-10-31', '2026-11-02'))).toHaveLength(1);
  });
  it('by day, on request, none, and not compared', () => {
    expect(interim({ date: '2026-11-30' })).toMatchObject([{ on: '2026-11-30', notes: ['by_date'] }]);
    expect(interim({ date: '2026-11-30' }, filed('2026-03-01', '2026-09-30', '2026-10-05'))).toEqual([]);
    expect(interim({ date: '2026-11-30' }, filed('2025-03-01', '2025-09-30', '2025-10-05'))).toHaveLength(1);
    expect(interim({ rule: 'request' })).toMatchObject([{ on: null, state: null, notes: ['on_request'] }]);
    expect(interim({ rule: 'none' })).toEqual([]);
    expect(interim(null)).toMatchObject([{ on: null, state: 'unknown', missing: ['interim'] }]);
  });
});

describe('payouts', () => {
  const income = (receivedOn: string, cents: number, spentOn: string | null = null, id = receivedOn) => ({ id, fundingId: 'f', grant: true, receivedOn, cents, spentOn });
  const judge = (incomes: ProjectFacts['incomes'], over: Parameters<typeof bund>[0] = {}, today = JULY) => payoutsOf(bund({ ...over, incomes }), 'f', today).items;
  it('six weeks each; enough was spent, so only a person can say when', () => {
    const [march, june] = judge([income('2026-03-10', 300_000), income('2026-06-01', 420_000)]);
    expect(march).toMatchObject({ until: '2026-04-21', state: 'unknown', missing: ['spent_on'], unusedCents: null });
    expect(june).toMatchObject({ until: '2026-07-13', state: 'unknown', missing: ['spent_on'] });
    expect(judge([income('2026-03-10', 300_000, '2026-04-21')])[0]).toMatchObject({ state: 'inside', missing: [] });
    expect(judge([income('2026-03-10', 300_000, '2026-04-22')])[0]!.state).toBe('outside');
  });
  it('all at once: 1,100.00 not used, also against the word of a person', () => {
    for (const spentOn of [null, '2026-04-20']) expect(judge([income('2026-03-10', 720_000, spentOn)])[0]).toMatchObject({ until: '2026-04-21', state: 'outside', unusedCents: 110_000 });
    expect(judge([income('2026-03-10', 720_000), income('2026-04-15', -110_000)])[0]).toMatchObject({ state: 'unknown', missing: ['spent_on'], unusedCents: null });
    // Paid back one day too late.
    expect(judge([income('2026-03-10', 720_000), income('2026-04-22', -110_000)])[0]!.state).toBe('outside');
  });
  it('no verdict while the day is ahead or a receipt is open, and none for a word the figures do not bear', () => {
    expect(judge([income('2026-03-10', 720_000)], {}, '2026-04-21')[0]).toMatchObject({ state: 'unknown', missing: ['spent_on'] });
    expect(judge([income('2026-03-10', 720_000)], { openReceipts: 1 })[0]).toMatchObject({ state: 'unknown', missing: ['open_receipts', 'spent_on'], unusedCents: 110_000 });
    expect(judge([income('2026-03-10', 720_000, '2026-04-20')], { openReceipts: 1 })[0]).toMatchObject({ state: 'unknown', missing: ['open_receipts'] });
    expect(judge([income('2026-03-10', 720_000, '2026-04-18')], {}, '2026-04-20')[0]).toMatchObject({ state: 'unknown', missing: ['running'] });
  });
  it('the same expenses do not stand for two funders, nor for money an open credit note may take back', () => {
    const two = [income('2026-03-10', 300_000, '2026-04-20'), { ...income('2026-03-10', 350_000), id: 'g1', fundingId: 'g' }];
    // 6,100.00 spent by 21.04.; both together want 6,500.00.
    expect(judge(two)[0]).toMatchObject({ state: 'unknown', missing: ['other_payouts'], unusedCents: null });
    expect(judge([two[0]!, { ...two[1]!, cents: 310_000 }])[0]!.state).toBe('inside');
    // Later money of the other funder does not have to be spent by this day.
    expect(judge([two[0]!, { ...two[1]!, receivedOn: '2026-05-01' }])[0]!.state).toBe('inside');
    expect(judge([two[0]!], { openReceipts: 1, openCreditCents: 310_001 })[0]).toMatchObject({ state: 'unknown', missing: ['open_receipts'] });
    expect(judge([two[0]!], { openReceipts: 1, openCreditCents: 310_000 })[0]!.state).toBe('inside');
    expect(judge([income('2026-03-10', 720_000)], { unassigned: { receipts: 1, cents: 5 } })[0]).toMatchObject({ state: 'unknown', missing: ['unassigned_receipts', 'spent_on'] });
  });
  it('months keep the day; other procedures have no day; no compared rule, no statement', () => {
    const rule = (spend: ConditionValue<'spend'>) => ({ rules: { ...BUND, spend } });
    expect(judge([income('2026-12-31', 100)], rule({ procedure: 'request', months: 2 }))[0]!.until).toBe('2027-02-28');
    for (const procedure of ['draw', 'schedule', 'reimburse'] as const) {
      expect(judge([income('2026-03-10', 720_000, '2026-04-20')], rule({ procedure }))[0]).toMatchObject({ until: null, state: 'unknown', missing: [], notes: [procedure] });
      expect(deadlinesOf(bund(rule({ procedure })), JULY).filter((d) => d.kind === 'payout')).toMatchObject([{ on: null, state: null, notes: [procedure] }]);
    }
    expect(judge([income('2026-03-10', 100)], { rules: without('spend') })[0]).toMatchObject({ until: null, state: 'unknown', missing: ['spend'] });
  });
  it('the list drops what a person has settled', () => {
    const f = bund({ incomes: [income('2026-03-10', 300_000, '2026-04-20'), income('2026-06-01', 420_000)] });
    expect(deadlinesOf(f, JULY).filter((d) => d.kind === 'payout')).toMatchObject([{ on: '2026-07-13', subjectId: '2026-06-01', state: 'unknown' }]);
  });
});

describe('retention', () => {
  const filed = (filedOn = '2027-04-20') => ({ funding: { filed: [{ kind: 'final' as const, from: '2026-03-01', to: '2026-12-31', filedOn }] } });
  it('the latest of the three dates', () => {
    const r = retentionOf(bund(filed()), '2027-05-01');
    expect(r).toMatchObject({ state: 'inside', missing: [], end: '2035-12-31', mayPurge: false, notes: ['books_ten_years', 'assessment_open'] });
    expect(r.dates.map((d) => [d.source, d.on])).toEqual([['condition', '2032-04-20'], ['tax', '2035-12-31']]);
    expect(retentionOf(bund({ ...filed(), lastDay: '2026-12-20' }), '2027-05-01').end).toBe('2034-12-31');
    expect(retentionOf(bund({ ...filed(), rules: { ...BUND, retention: { years: 10 } } }), '2027-05-01')).toMatchObject({ end: '2037-04-20' });
    expect(retentionOf(bund({ ...filed(), objects: [{ receiptId: 'r', until: '2040-01-01' }] }), '2027-05-01').end).toBe('2040-01-01');
  });
  it('over only on the day after the end', () => {
    expect(retentionOf(bund(filed()), '2035-12-31')).toMatchObject({ mayPurge: false, state: 'inside' });
    expect(retentionOf(bund(filed()), '2036-01-01')).toMatchObject({ mayPurge: true, state: 'outside' });
  });
  it('never over while a date is missing', () => {
    expect(retentionOf(bund(), '2099-01-01')).toMatchObject({ state: 'unknown', missing: ['filed'], end: null, mayPurge: false });
    expect(retentionOf(bund({ ...filed(), rules: without('retention') }), '2099-01-01')).toMatchObject({ missing: ['retention'], mayPurge: false });
    expect(retentionOf(bund({ ...filed(), lastDay: null }), '2099-01-01')).toMatchObject({ missing: ['last_year'], mayPurge: false });
  });
});

it('what is due soon, and where each row is solved', () => {
  const f = bund({ objects: [{ receiptId: 'r', until: '2026-08-01' }, { receiptId: 'alt', until: '2026-07-19' }], incomes: [{ id: 'i', fundingId: 'f', grant: true, receivedOn: '2026-06-20', cents: 5, spentOn: null }] });
  const all = deadlinesOf(f, JULY);
  expect(all.filter((d) => dueSoon(d, JULY)).map((d) => [d.kind, d.on])).toEqual([['payout', '2026-08-01'], ['object', '2026-08-01']]);
  expect(all.map((d) => [d.kind, deadlinePath(d)])).toEqual([['proof', '/foerderungen/p/nachweis'], ['interim', '/foerderungen/p/regeln'], ['payout', '/foerderungen/p/plan#auszahlungen'], ['object', '/belege/r'], ['retention', '/foerderungen/p/unterlagen']]);
  const proof = all[0]!;
  expect([dueSoon(proof, '2027-04-30'), dueSoon(proof, '2027-05-01'), dueSoon(proof, '2027-08-01')]).toEqual([false, true, true]);
});
