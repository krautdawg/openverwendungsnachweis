import { z } from 'zod';

/** The only three answers the app gives about a rule (design D6). There is no "allowed": the funder decides. */
export const RULE_STATES = ['inside', 'outside', 'unknown'] as const;
export type RuleState = (typeof RULE_STATES)[number];
export const ruleState = z.enum(RULE_STATES);

/**
 * What keeps an answer from being given. The web catalogue has a sentence for each (`vn.missing.<code>`).
 * A condition that is not confirmed is named by its key.
 */
export const MISSING = ['period', 'overrun', 'proof_due', 'interim', 'spend', 'inventory', 'retention', 'layout', 'plan', 'open_receipts', 'unassigned_receipts', 'financing', 'fixed_sum', 'running', 'vat_basis', 'net', 'object_count', 'object_value', 'spent_on', 'other_payouts', 'payout_funder', 'filed', 'last_year'] as const;
export type Missing = (typeof MISSING)[number];
export const missing = z.array(z.enum(MISSING));

/** An answer of a rule. `unknown` always says what is missing, so no page can show it as harmless. */
export type Ruled<T extends object = object> = T & { state: RuleState; missing: Missing[] };
export const unknown = <T extends object>(why: Missing[], rest: T): Ruled<T> => {
  if (!why.length) throw new Error('unknown needs a reason');
  return { ...rest, state: 'unknown', missing: [...new Set(why)] };
};
