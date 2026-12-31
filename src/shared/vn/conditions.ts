import { z } from 'zod';
import { cents, day, needed } from './common.ts';

/** The rules a notice can hold, one value per key and funding (design §1). A value proves something only when a person confirmed it against the letter. */
export const CONDITION_KEYS = ['period', 'overrun', 'proof_due', 'interim', 'spend', 'inventory', 'retention', 'layout'] as const;
export type ConditionKey = (typeof CONDITION_KEYS)[number];

const months = z.number().int().min(1).max(60);

export const CONDITION_VALUES = {
  period: z.object({ from: day, to: day }).strict().refine((v) => v.from <= v.to, { path: ['to'], message: 'Das Ende liegt vor dem Beginn.' }),
  /** How far a single line may go above the plan. `total`: only the sum binds; `consent`: every overrun needs the funder's consent. */
  overrun: z.union([
    z.object({ rule: z.literal('percent'), percent: z.number().int().min(1).max(100) }).strict(),
    z.object({ rule: z.literal('total') }).strict(),
    z.object({ rule: z.literal('consent') }).strict(),
  ]),
  proof_due: z.union([z.object({ date: day }).strict(), z.object({ months, count: z.enum(['month_end', 'same_day']) }).strict()]),
  interim: z.union([
    z.object({ date: day }).strict(),
    z.object({ rule: z.literal('yearly'), months }).strict(),
    z.object({ rule: z.literal('request'), months: months.optional() }).strict(),
    z.object({ rule: z.literal('none') }).strict(),
  ]),
  /** How the money is paid out, and how long a payout on request may take until it is spent. */
  spend: z.union([
    z.object({ procedure: z.literal('request'), weeks: z.number().int().min(1).max(104) }).strict(),
    z.object({ procedure: z.literal('request'), months: z.number().int().min(1).max(24) }).strict(),
    z.object({ procedure: z.enum(['draw', 'schedule', 'reimburse']) }).strict(),
  ]),
  /** `cost` = with VAT, unless the recipient can deduct it. */
  inventory: z.object({ overCents: cents.min(1), basis: z.enum(['net', 'cost']) }).strict(),
  retention: z.object({ years: z.number().int().min(1).max(50) }).strict(),
  /** `list: false`: the notice asks for no list of receipts (simple proof). */
  layout: z.object({ kind: z.enum(['own', 'form', 'portal']), name: needed(200).optional(), list: z.literal(false).optional() }).strict(),
} as const satisfies Record<ConditionKey, z.ZodType>;

export type ConditionValue<K extends ConditionKey> = z.infer<(typeof CONDITION_VALUES)[K]>;

/** Where a value stands. `letterId` and `place` are there as soon as a person confirmed it. */
export interface ConditionSource {
  letterId: string | null;
  letterOn: string | null;
  place: string | null;
  template: string | null;
  confirmedAt: string | null;
}
export type Condition<K extends ConditionKey> = { state: 'confirmed' | 'unconfirmed'; value: ConditionValue<K>; source: ConditionSource } | { state: 'missing'; value: null; source: null };
export type Conditions = { [K in ConditionKey]: Condition<K> };

export const noConditions = (): Conditions => Object.fromEntries(CONDITION_KEYS.map((k) => [k, { state: 'missing', value: null, source: null }])) as unknown as Conditions;

/** The value a rule may rest on: only a confirmed one. Everything else belongs into `missing` of the answer. */
export function confirmed<K extends ConditionKey>(c: Conditions, key: K): ConditionValue<K> | null {
  const x = c[key] as Condition<K>;
  return x.state === 'confirmed' ? x.value : null;
}
