import { z } from 'zod';
import { cents, LINE_KINDS, LINE_SOURCES } from './common.ts';
import { DEADLINE_KINDS } from './deadlines.ts';
import type { ProjectFacts } from './facts.ts';
import { confirmed } from './conditions.ts';
import { missing, ruleState, unknown, type Missing, type Ruled } from './states.ts';

/** Budget and overrun of a plan (design §3.4). */
export const SHIFT_TESTS = ['line_limit', 'not_covered', 'consent'] as const;
export const OVERRUN_RULES = ['percent', 'total', 'consent'] as const;

/** `overCents` above the plan, `limitCents` = how far this line may go; `failed` = which test this line failed. */
export const shiftLine = z.object({ lineId: z.uuid(), overCents: cents, limitCents: cents.nullable(), failed: z.enum(SHIFT_TESTS).nullable() });
/**
 * `overCents` = all lines above the plan together, `savedCents` = what the others are below, `uncoveredCents` = over minus saved
 * when that is above zero. Rule and place come from the confirmed condition.
 */
export const shift = z.object({
  fundingId: z.uuid(), funder: z.string(), state: ruleState, missing, rule: z.enum(OVERRUN_RULES).nullable(), percent: z.number().nullable(), place: z.string().nullable(), letterOn: z.string().nullable(),
  overCents: cents, savedCents: cents, uncoveredCents: cents, failed: z.array(z.enum(SHIFT_TESTS)), lines: z.array(shiftLine),
});
export type Shift = z.infer<typeof shift>;

/** What a line is above its plan (positive) or below it. A line outside the current plan has 0 approved. */
const above = (l: { approvedCents: number | null; countedCents: number }) => l.countedCents - (l.approvedCents ?? 0);

/** Never `inside` while the project runs: money not yet spent is not yet saved. The amounts are there as soon as there is a plan, whatever the answer. */
export function shiftOf(facts: ProjectFacts, fundingId: string, today: string): Ruled<Shift> {
  const f = facts.fundings.find((x) => x.id === fundingId)!;
  const rule = confirmed(f.conditions, 'overrun');
  const period = confirmed(f.conditions, 'period');
  const lines = facts.plan ? facts.lines.filter((l) => l.kind === 'expense') : [];
  const overCents = lines.reduce((n, l) => n + Math.max(0, above(l)), 0);
  const savedCents = lines.reduce((n, l) => n + Math.max(0, -above(l)), 0);
  const uncoveredCents = Math.max(0, overCents - savedCents);
  // A fixed sum has no limit per line: the rule is not applied even if one is recorded.
  const applies = f.financing !== null && f.financing !== 'fixed' ? rule : null;
  const judged = lines.map((l) => {
    const over = Math.max(0, above(l));
    const limitCents = applies?.rule === 'percent' ? Math.floor(((l.approvedCents ?? 0) * applies.percent) / 100) : applies?.rule === 'consent' ? 0 : null;
    const failed = limitCents === null || over <= limitCents ? null : applies!.rule === 'consent' ? ('consent' as const) : ('line_limit' as const);
    return { lineId: l.id, overCents: over, limitCents, failed };
  });
  const answer = {
    fundingId, funder: f.funder, rule: rule?.rule ?? null, percent: rule?.rule === 'percent' ? rule.percent : null, place: rule ? f.conditions.overrun.source!.place : null, letterOn: rule ? f.conditions.overrun.source!.letterOn : null,
    overCents, savedCents, uncoveredCents, failed: [], lines: judged.map((l) => ({ ...l, failed: null })),
  };
  const why: Missing[] = [];
  if (facts.openReceipts) why.push('open_receipts');
  if (facts.unassigned.receipts) why.push('unassigned_receipts');
  if (!facts.plan) why.push('plan');
  if (!rule) why.push('overrun');
  if (f.financing === null) why.push('financing');
  if (f.financing === 'fixed') why.push('fixed_sum');
  if (why.length) return unknown(why, answer);
  const failed = SHIFT_TESTS.filter((t) => (t === 'not_covered' ? rule!.rule !== 'consent' && uncoveredCents > 0 : judged.some((l) => l.failed === t)));
  if (failed.length) return { ...answer, state: 'outside', missing: [], failed, lines: judged };
  const finished = (facts.completedOn !== null && facts.completedOn <= today) || (period !== null && period.to < today);
  if (!finished) return unknown([period || facts.completedOn ? 'running' : 'period'], answer);
  return { ...answer, state: 'inside', missing: [], lines: judged };
}

/** Five amounts per line. `restCents` = approved minus counted: a calculation, not a promise. */
export const budgetLine = z.object({
  lineId: z.uuid(), kind: z.enum(LINE_KINDS), label: z.string(), position: z.number(), source: z.enum(LINE_SOURCES).nullable(), approvedCents: cents.nullable(), countedCents: cents, openCents: cents, restCents: cents.nullable(),
});
export const budget = z.object({
  projectId: z.uuid(), plan: z.object({ id: z.uuid(), version: z.number(), approvedOn: z.string() }).nullable(), lines: z.array(budgetLine), openReceipts: z.number(),
  /** Receipts without a line that may belong here. */
  unassignedReceipts: z.number(),
  approvedCents: cents.nullable(), countedCents: cents, openCents: cents, restCents: cents.nullable(), receivedCents: cents, plannedIncomeCents: cents.nullable(), differenceCents: cents, shifts: z.array(shift),
});
export type Budget = z.infer<typeof budget>;

export function budgetOf(facts: ProjectFacts, today: string): Budget {
  const lines = facts.lines.map((l) => ({
    lineId: l.id, kind: l.kind, label: l.label, position: l.position, source: l.source, approvedCents: l.approvedCents, countedCents: l.countedCents, openCents: l.openCents, restCents: l.approvedCents === null ? null : l.approvedCents - l.countedCents,
  }));
  const sum = (kind: 'expense' | 'income', of: (l: (typeof lines)[number]) => number) => lines.reduce((n, l) => (l.kind === kind ? n + of(l) : n), 0);
  const approvedCents = facts.plan ? sum('expense', (l) => l.approvedCents ?? 0) : null;
  const countedCents = sum('expense', (l) => l.countedCents);
  const receivedCents = sum('income', (l) => l.countedCents);
  return {
    projectId: facts.id, plan: facts.plan, lines, openReceipts: facts.openReceipts, unassignedReceipts: facts.unassigned.receipts, approvedCents, countedCents, openCents: sum('expense', (l) => l.openCents), restCents: approvedCents === null ? null : approvedCents - countedCents,
    receivedCents, plannedIncomeCents: facts.plan ? sum('income', (l) => l.approvedCents ?? 0) : null, differenceCents: receivedCents - countedCents, shifts: facts.fundings.map((f) => shiftOf(facts, f.id, today)),
  };
}

/** Rows of the overview: a project with its amounts, and what waits (platform spec). */
export const grantRow = z.object({
  projectId: z.uuid(), name: z.string(), funders: z.array(z.string()), approvedCents: cents.nullable(), countedCents: cents, openCents: cents, restCents: cents.nullable(), points: z.number(),
  shifts: z.array(shift.pick({ fundingId: true, funder: true, state: true, missing: true })),
});
/** `kind`: deadline = a day in the next 60 days or passed, or a payout nobody named the funder of (`on` null), points = open points of a project. `path` leads to where it is solved. */
export const waitingRow = z.object({ kind: z.enum(['deadline', 'points']), projectId: z.uuid(), project: z.string(), funder: z.string().nullable(), deadline: z.enum(DEADLINE_KINDS).nullable(), on: z.string().nullable(), count: z.number().nullable(), path: z.string() });
export const overviewGrants = z.object({ waiting: z.array(waitingRow), projects: z.array(grantRow) });
export type OverviewGrants = z.infer<typeof overviewGrants>;
