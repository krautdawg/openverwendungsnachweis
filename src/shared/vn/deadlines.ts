import { z } from 'zod';
import { addDays, addMonths, addMonthsKeepDay, maxDate, minDate } from '../dates.ts';
import { cents, day, nextCursor } from './common.ts';
import { CONDITION_KEYS, confirmed, type ConditionKey, type ConditionValue } from './conditions.ts';
import type { FundingFacts, ProjectFacts } from './facts.ts';
import { missing, ruleState, unknown, type Missing, type Ruled } from './states.ts';

/** Deadlines, payouts and retention (design §3.5). */
export const DEADLINE_KINDS = ['proof', 'interim', 'payout', 'object', 'retention'] as const;
export type DeadlineKind = (typeof DEADLINE_KINDS)[number];
/** Sentences of the page and the mail (`vn.deadline.note.<code>`): the day can be earlier, only on request, no day by this payout procedure. */
export const DEADLINE_NOTES = ['maybe_earlier', 'on_request', 'draw', 'schedule', 'reimburse', 'by_date', 'books_ten_years', 'assessment_open'] as const;

/** `on` null = no day; then `missing` or `notes` say why. A day is never moved because of a weekend or holiday. */
export const deadline = z.object({
  kind: z.enum(DEADLINE_KINDS), projectId: z.uuid(), project: z.string(), fundingId: z.uuid().nullable(), funder: z.string().nullable(),
  /** The payout or receipt it is about. */
  subjectId: z.uuid().nullable(), on: z.string().nullable(), state: ruleState.nullable(), missing, notes: z.array(z.enum(DEADLINE_NOTES)),
  /** The rule it rests on, with its place in the notice. */
  rule: z.enum(CONDITION_KEYS).nullable(), place: z.string().nullable(), letterOn: z.string().nullable(), year: z.number().nullable(),
});
export type Deadline = z.infer<typeof deadline>;
export const deadlineQuery = z.object({ until: day.optional(), projectId: z.uuid().optional() });
export const deadlineList = z.object({ items: z.array(deadline), nextCursor });

/** Where a confirmed rule stands; nothing for one that nobody compared with the letter. */
const sourceOf = (f: FundingFacts, key: ConditionKey) => (f.conditions[key].state === 'confirmed' ? { place: f.conditions[key].source!.place, letterOn: f.conditions[key].source!.letterOn } : { place: null, letterOn: null });
/** The last day of the month `months` after the month of `date`. */
const monthEnd = (date: string, months: number) => addDays(addMonths(date, months + 1), -1);

function proofDay(f: FundingFacts, completedOn: string | null): Pick<Deadline, 'on' | 'missing' | 'notes'> {
  const rule = confirmed(f.conditions, 'proof_due');
  const period = confirmed(f.conditions, 'period');
  if (!rule) return { on: null, missing: ['proof_due'], notes: [] };
  if ('date' in rule) return { on: rule.date, missing: [], notes: ['by_date'] };
  if (!period) return { on: null, missing: ['period'], notes: [] };
  const latest = rule.count === 'month_end' ? monthEnd(period.to, rule.months) : addMonthsKeepDay(period.to, rule.months);
  return completedOn ? { on: minDate(latest, addMonthsKeepDay(completedOn, rule.months)), missing: [], notes: [] } : { on: latest, missing: [], notes: ['maybe_earlier'] };
}

type InterimDay = Pick<Deadline, 'on' | 'missing' | 'notes' | 'year'>;
/** Interim proofs still to file. When in doubt whether a filed one answers a day, the day stays. */
function interimDays(f: FundingFacts, completedOn: string | null): InterimDay[] {
  const rule = confirmed(f.conditions, 'interim');
  const period = confirmed(f.conditions, 'period');
  const filed = f.filed.filter((p) => p.kind === 'interim');
  if (!rule) return [{ on: null, missing: ['interim'], notes: [], year: null }];
  // A new day comes with a new letter, so a proof filed before that letter does not answer it.
  if ('date' in rule) return filed.some((p) => p.filedOn >= f.conditions.interim.source!.letterOn!) ? [] : [{ on: rule.date, missing: [], notes: ['by_date'], year: null }];
  if (rule.rule === 'none') return [];
  if (rule.rule === 'request') return [{ on: null, missing: [], notes: ['on_request'], year: null }];
  if (!period) return [{ on: null, missing: ['period'], notes: [], year: null }];
  const out: InterimDay[] = [];
  for (let year = Number(period.from.slice(0, 4)); ; year++) {
    const last = `${year}-12-31`;
    if (last >= period.to || (completedOn && last >= completedOn)) return out;
    if (!filed.some((p) => p.from <= last && p.to >= last)) out.push({ on: monthEnd(last, rule.months), missing: [], notes: [], year });
  }
}

/** Every day the recorded rules ask for, and a row without a day where one cannot be worked out. What is done is gone. */
export function deadlinesOf(facts: ProjectFacts, today: string): Deadline[] {
  const base = { projectId: facts.id, project: facts.name, fundingId: null, funder: null, subjectId: null, on: null, state: null, missing: [], notes: [], rule: null, place: null, letterOn: null, year: null };
  const row = (r: Partial<Deadline> & Pick<Deadline, 'kind'>): Deadline => ({ ...base, ...r, state: r.state ?? (r.missing?.length ? 'unknown' : null) });
  const out: Deadline[] = [];
  for (const f of facts.fundings) {
    if (f.filed.some((p) => p.kind === 'final')) continue;
    const of = (rule: ConditionKey) => ({ fundingId: f.id, funder: f.funder, rule, ...sourceOf(f, rule) });
    out.push(row({ kind: 'proof', ...of('proof_due'), ...proofDay(f, facts.completedOn) }));
    for (const d of interimDays(f, facts.completedOn)) out.push(row({ kind: 'interim', ...of('interim'), ...d }));
    const spend = confirmed(f.conditions, 'spend');
    if (!spend) out.push(row({ kind: 'payout', ...of('spend'), missing: ['spend'] }));
    else if (spend.procedure !== 'request') out.push(row({ kind: 'payout', ...of('spend'), notes: [spend.procedure] }));
    else for (const p of payoutsOf(facts, f.id, today).items) if (p.state !== 'inside') out.push(row({ kind: 'payout', ...of('spend'), subjectId: p.incomeId, on: p.until, state: p.state, missing: p.missing }));
  }
  // Money of a funder, but of which one: as long as that is open, no payout of this project can be judged.
  if (facts.fundings.some((f) => !f.filed.some((p) => p.kind === 'final'))) for (const i of facts.incomes) if (i.grant && !i.fundingId) out.push(row({ kind: 'payout', subjectId: i.id, missing: ['payout_funder'] }));
  for (const o of facts.objects) if (o.until >= today) out.push(row({ kind: 'object', subjectId: o.receiptId, on: o.until }));
  const keep = retentionOf(facts, today);
  if (!keep.mayPurge) out.push(row({ kind: 'retention', on: keep.end, missing: keep.missing, notes: keep.notes, rule: 'retention' }));
  return out;
}

/** A payout without its funder has no day, but it needs somebody all the same. */
export const lacksFunder = (d: Deadline) => d.missing.includes('payout_funder');
/** What needs somebody: a day within the next 60 days, or one that has passed. The end of retention asks for nothing. */
export const dueSoon = (d: Deadline, today: string) => d.on !== null && d.kind !== 'retention' && d.on <= addDays(today, 60);
/** Where a row is solved, below /app: a rule that is missing first, else the page of what is due. */
export function deadlinePath(d: Pick<Deadline, 'kind' | 'projectId' | 'subjectId' | 'missing'>) {
  const project = `/foerderungen/${d.projectId}`;
  if (d.missing.includes('payout_funder')) return `${project}/belege`;
  if (d.missing.some((m) => (CONDITION_KEYS as readonly string[]).includes(m))) return `${project}/regeln`;
  return { proof: `${project}/nachweis`, interim: `${project}/nachweis`, payout: `${project}/plan#auszahlungen`, object: `/belege/${d.subjectId}`, retention: `${project}/unterlagen` }[d.kind];
}

/** A payout and the day until which the recorded rule wants it spent. `unusedCents`: what the counted expenses do not reach. */
export const payout = z.object({ incomeId: z.uuid(), receivedOn: z.string(), cents, until: z.string().nullable(), spentOn: z.string().nullable(), state: ruleState, missing, unusedCents: cents.nullable(), notes: z.array(z.enum(DEADLINE_NOTES)) });
export const payoutList = z.object({ fundingId: z.uuid(), procedure: z.enum(['request', 'draw', 'schedule', 'reimburse']).nullable(), place: z.string().nullable(), items: z.array(payout) });
export type Payout = z.infer<typeof payout>;
export const spentInput = z.object({ spentOn: day.nullable() }).strict();

/** The payouts of a grant in the order they came. Only the procedure "on request" has a day; the others say in a note why there is none. */
export function payoutsOf(facts: ProjectFacts, fundingId: string, today: string): z.infer<typeof payoutList> {
  const f = facts.fundings.find((x) => x.id === fundingId)!;
  const spend = confirmed(f.conditions, 'spend');
  const own = facts.incomes.filter((i) => i.fundingId === fundingId);
  let paidOut = 0;
  const items = own.filter((i) => i.cents > 0).map((i): Payout => {
    paidOut += i.cents;
    const base = { incomeId: i.id, receivedOn: i.receivedOn, cents: i.cents, until: null, spentOn: i.spentOn, unusedCents: null, notes: [] };
    if (!spend) return unknown(['spend'], base);
    if (spend.procedure !== 'request') return { ...base, state: 'unknown', missing: [], notes: [spend.procedure] };
    const until = spendUntil(i.receivedOn, spend);
    return judgePayout({ ...base, until }, facts, othersBy(facts, fundingId, until), paidOut + own.reduce((n, x) => (x.cents < 0 && x.receivedOn <= until ? n + x.cents : n), 0), today);
  });
  return { fundingId, procedure: spend?.procedure ?? null, place: sourceOf(f, 'spend').place, items };
}
const spendUntil = (receivedOn: string, spend: Extract<ConditionValue<'spend'>, { procedure: 'request' }>) => ('weeks' in spend ? addDays(receivedOn, spend.weeks * 7) : addMonthsKeepDay(receivedOn, spend.months));

/** Money of the other funders that the same expenses have to bear by this day: what their own rule wants spent by then, and without such a day what has come in. */
function othersBy(facts: ProjectFacts, fundingId: string, until: string) {
  const due = (i: ProjectFacts['incomes'][number]) => {
    const f = facts.fundings.find((x) => x.id === i.fundingId);
    const spend = f && confirmed(f.conditions, 'spend');
    return i.cents > 0 && spend?.procedure === 'request' ? spendUntil(i.receivedOn, spend) : i.receivedOn;
  };
  return Math.max(0, facts.incomes.reduce((n, i) => (i.grant && i.fundingId !== fundingId && due(i) <= until ? n + i.cents : n), 0));
}

/** `keptCents`: all payouts up to this one without what was paid back by its day. If all counted expenses together do not reach it, no entry of a person can say otherwise. */
function judgePayout(p: Omit<Payout, 'state' | 'missing'> & { until: string }, facts: ProjectFacts, othersCents: number, keptCents: number, today: string): Payout {
  const gap = keptCents - facts.expenses.reduce((n, e) => (e.paidOn <= p.until ? n + e.cents : n), 0);
  const row = { ...p, unusedCents: gap > 0 ? gap : null };
  const passed = p.until < today;
  const waits: Missing[] = [...(facts.openReceipts ? ['open_receipts' as const] : []), ...(facts.unassigned.receipts ? ['unassigned_receipts' as const] : [])];
  if ((gap > 0 && passed && !waits.length) || (p.spentOn && p.spentOn > p.until)) return { ...row, state: 'outside', missing: [] };
  if (gap > 0) return unknown(p.spentOn ? (waits.length ? waits : ['running']) : [...waits, 'spent_on'], row);
  // Enough for this payout alone. The same expenses must not stand for the money of another funder too, nor be taken back by a credit note.
  const why: Missing[] = [...(gap + facts.openCreditCents > 0 ? waits : []), ...(gap + othersCents > 0 ? ['other_payouts' as const] : []), ...(p.spentOn ? [] : ['spent_on' as const])];
  return why.length ? unknown(why, row) : { ...row, state: 'inside', missing: [] };
}

/** The dates that keep the papers, each with its source; `end` is the latest, null while a date is missing. */
export const retentionDate = z.object({ source: z.enum(['condition', 'objects', 'tax']), fundingId: z.uuid().nullable(), funder: z.string().nullable(), on: z.string().nullable(), missing, place: z.string().nullable() });
export const retention = z.object({ projectId: z.uuid(), state: ruleState, missing, dates: z.array(retentionDate), end: z.string().nullable(), mayPurge: z.boolean(), notes: z.array(z.enum(DEADLINE_NOTES)) });
export type Retention = z.infer<typeof retention>;
/** `inside` = the papers still have to be kept, `outside` = the end has passed, `unknown` = a date is missing. */
export function retentionOf(facts: ProjectFacts, today: string): Ruled<Retention> {
  const dates: Retention['dates'] = facts.fundings.map((f) => {
    const years = confirmed(f.conditions, 'retention')?.years;
    const filedOn = f.filed.filter((p) => p.kind === 'final').map((p) => p.filedOn).sort().at(-1);
    const why: Missing[] = [...(years ? [] : ['retention' as const]), ...(filedOn ? [] : ['filed' as const])];
    return { source: 'condition', fundingId: f.id, funder: f.funder, on: years && filedOn ? addMonthsKeepDay(filedOn, years * 12) : null, missing: why, place: sourceOf(f, 'retention').place };
  });
  const own = { fundingId: null, funder: null, place: null };
  if (facts.objects.length) dates.push({ source: 'objects', ...own, on: facts.objects.map((o) => o.until).reduce(maxDate), missing: [] });
  // § 147 (3) and (4) AO: receipts eight years from the end of the year.
  dates.push({ source: 'tax', ...own, on: facts.lastDay ? `${Number(facts.lastDay.slice(0, 4)) + 8}-12-31` : null, missing: facts.lastDay ? [] : ['last_year'] });
  const rest = { projectId: facts.id, dates, notes: ['books_ten_years', 'assessment_open'] as Retention['notes'] };
  const why = dates.flatMap((d) => d.missing);
  if (why.length) return unknown(why, { ...rest, end: null, mayPurge: false });
  const end = dates.map((d) => d.on!).reduce(maxDate);
  return { ...rest, end, mayPurge: end < today, state: end < today ? 'outside' : 'inside', missing: [] };
}
