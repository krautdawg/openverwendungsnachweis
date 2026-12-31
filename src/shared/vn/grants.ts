import { z } from 'zod';
import { cents, day, FINANCINGS, FUNDER_KINDS, LETTER_KINDS, LINE_KINDS, LINE_SOURCES, needed, page, nextCursor, text, VAT_BASES, version } from './common.ts';
import { CONDITION_KEYS } from './conditions.ts';
import { deadline } from './deadlines.ts';
import { reopened } from './points.ts';
import { TEMPLATE_NOTES } from './templates.ts';

/** Projects, fundings, letters, rules and plans as the API speaks them (design §2, lane l1). */
const reference = text(100).optional();
export const fundingFields = {
  funder: needed(200), funderKind: z.enum(FUNDER_KINDS), reference, financing: z.enum(FINANCINGS).nullable().optional(), amountCents: cents.min(1, 'Bitte einen Betrag über 0 angeben.'), duties: text(5000).optional(),
};
/** The period with the place in the notice: entered together, it counts as confirmed. */
export const periodInput = z.object({ from: day, to: day, place: needed(200) }).strict().refine((v) => v.from <= v.to, { path: ['to'], message: 'Das Ende liegt vor dem Beginn.' });
export const planLineInput = z.object({ id: z.uuid().optional(), kind: z.enum(LINE_KINDS), label: needed(200), cents: cents.min(0, 'Bitte einen Betrag ab 0 angeben.'), source: z.enum(LINE_SOURCES).nullable().optional() }).strict();
export type PlanLineInput = z.infer<typeof planLineInput>;
const lines = z.array(planLineInput).max(200);

export const funding = z.object({
  id: z.uuid(), projectId: z.uuid(), funder: z.string(), funderKind: z.enum(FUNDER_KINDS), reference: z.string().nullable(), financing: z.enum(FINANCINGS).nullable(), amountCents: cents, duties: z.string().nullable(), updatedAt: z.string(), version,
});
export type Funding = z.infer<typeof funding>;

export const projectQuery = z.object({ ...page, search: z.string().trim().max(200).optional() });
/** `points`: how many receipts of the project have an open point. */
export const projectRow = z.object({
  id: z.uuid(), name: z.string(), funders: z.array(z.string()), approvedCents: cents.nullable(), countedCents: cents, openCents: cents, restCents: cents.nullable(), points: z.number(), nextDeadline: deadline.nullable(),
});
export type ProjectRow = z.infer<typeof projectRow>;
export const projectList = z.object({ items: z.array(projectRow), nextCursor });
export const project = z.object({
  id: z.uuid(), name: z.string(), vatBasis: z.enum(VAT_BASES).nullable(), completedOn: z.string().nullable(), note: z.string().nullable(), fundings: z.array(funding),
  /** Whether this person may enter receipts, and whether they may change rules, plans and proofs. */
  mayWrite: z.boolean(), mayManage: z.boolean(), updatedAt: z.string(), version, reopened,
});
export type Project = z.infer<typeof project>;
export const projectInput = z.object({
  name: needed(200), vatBasis: z.enum(VAT_BASES).nullable().optional(), completedOn: day.nullable().optional(), funding: z.object(fundingFields).strict(), letterOn: day, period: periodInput.optional(), template: z.string().max(40).optional(), lines: lines.optional(),
}).strict();
export type ProjectInput = z.infer<typeof projectInput>;
export const projectPatch = z.object({ name: needed(200).optional(), vatBasis: z.enum(VAT_BASES).nullable().optional(), completedOn: day.nullable().optional(), note: text(5000).optional() }).strict();

/** Every active user whose role sees grants at all. `every`: the role sees all of them, so no access is needed. `until` null and `has` = without an end. */
export const accessRow = z.object({ userId: z.uuid(), name: z.string(), has: z.boolean(), until: z.string().nullable(), every: z.boolean() });
export const accessParams = z.object({ id: z.uuid(), userId: z.uuid() });
export const accessInput = z.object({ until: day.nullable().optional() }).strict();

export const fundingInput = z.object({ ...fundingFields, letterOn: day, period: periodInput }).strict();
export const fundingPatch = z.object(fundingFields).partial().strict();
export const fundingAnswer = funding.extend({ reopened });

export const letter = z.object({ id: z.uuid(), fundingId: z.uuid(), kind: z.enum(LETTER_KINDS), letterOn: z.string(), note: z.string().nullable(), file: z.object({ id: z.uuid(), name: z.string(), sizeBytes: z.number() }).nullable() });
export type Letter = z.infer<typeof letter>;
export const letterInput = z.object({ kind: z.enum(LETTER_KINDS), letterOn: day, note: text(2000).optional() }).strict();
export const letterPatch = letterInput.partial();

// ---------- Rules ----------

/** A value of any rule, checked per key with CONDITION_VALUES in the route. */
const anyValue = z.record(z.string(), z.unknown());
export const templateDto = z.object({
  key: z.string(), name: z.string(), edition: z.string(), url: z.string(), readOn: z.string(), copy: z.boolean(),
  values: z.array(z.object({ key: z.enum(CONDITION_KEYS), value: anyValue, place: z.string() })),
  /** The time to spend a payout on request: only offered, never filled in. */
  spend: z.object({ value: anyValue, place: z.string() }).nullable(), notes: z.array(z.enum(TEMPLATE_NOTES)),
});
export const templateInput = z.object({ key: z.string().max(40) }).strict();
export const conditionDto = z.object({
  key: z.enum(CONDITION_KEYS), state: z.enum(['confirmed', 'unconfirmed', 'missing']), value: anyValue.nullable(), letterId: z.uuid().nullable(), letterOn: z.string().nullable(), place: z.string().nullable(), template: z.string().nullable(),
  confirmedAt: z.string().nullable(), confirmedBy: z.string().nullable(), replacedAt: z.string().nullable(),
});
export type ConditionDto = z.infer<typeof conditionDto>;
/** `conditions` has one entry per key; `history` the replaced ones, newest first, only when asked for. */
export const conditionList = z.object({ fundingId: z.uuid(), conditions: z.array(conditionDto), history: z.array(conditionDto) });
export const conditionParams = z.object({ id: z.uuid(), key: z.enum(CONDITION_KEYS) });
export const conditionInput = z.object({ value: anyValue, letterId: z.uuid().optional(), place: needed(200).optional(), confirmed: z.boolean() }).strict()
  .refine((v) => !v.confirmed || (v.letterId && v.place), { path: ['place'], message: 'Zum Abgleichen gehören das Schreiben und die Stelle, an der der Wert steht.' });
export const confirmInput = z.object({ items: z.array(z.object({ key: z.enum(CONDITION_KEYS), letterId: z.uuid(), place: needed(200) }).strict()).min(1).max(CONDITION_KEYS.length) }).strict();
export const conditionAnswer = conditionList.extend({ reopened });

// ---------- Plan ----------

export const planParse = z.object({ text: z.string().max(100_000) }).strict();
/** `line` counts from 1 in the pasted text. */
export const planParsed = z.object({ lines: z.array(planLineInput), errors: z.array(z.object({ line: z.number(), text: z.string(), message: z.string() })) });
export type PlanParsed = z.infer<typeof planParsed>;
export const planInput = z.object({ approvedOn: day, letterId: z.uuid().nullable().optional(), note: text(2000).optional(), lines: lines.min(1) }).strict();
export const planPatch = planInput.partial();
export const planDto = z.object({
  id: z.uuid(), projectId: z.uuid(), version: z.number(), approvedOn: z.string(), letterId: z.uuid().nullable(), note: z.string().nullable(),
  /** A frozen proof rests on it: only a new version can change something. */
  fixed: z.boolean(), lines: z.array(z.object({ id: z.uuid(), kind: z.enum(LINE_KINDS), label: z.string(), position: z.number(), source: z.enum(LINE_SOURCES).nullable(), cents })),
});
export type PlanDto = z.infer<typeof planDto>;
