import { noConditions, type ConditionKey, type Conditions } from '../../shared/vn/conditions.ts';
import type { Db } from '../db.ts';

/** The current rules of several fundings, each value with its state and source. Only `confirmed` ones may carry a statement. */
export async function conditionsOfAll(db: Db, fundingIds: readonly string[]): Promise<Map<string, Conditions>> {
  const out = new Map(fundingIds.map((id) => [id, noConditions()]));
  if (!fundingIds.length) return out;
  const rows = await db.selectFrom('funding_condition as c').leftJoin('funding_letter as l', 'l.id', 'c.letter_id')
    .select(['c.funding_id', 'c.key', 'c.value', 'c.template', 'c.letter_id', 'c.place', 'c.confirmed_at', 'l.letter_on'])
    .where('c.funding_id', 'in', [...fundingIds]).where('c.replaced_at', 'is', null).execute();
  for (const r of rows) {
    const of = out.get(r.funding_id) as unknown as Record<ConditionKey, unknown>;
    of[r.key] = {
      state: r.confirmed_at ? 'confirmed' : 'unconfirmed',
      value: r.value,
      source: { letterId: r.letter_id, letterOn: r.letter_on, place: r.place, template: r.template, confirmedAt: r.confirmed_at?.toISOString() ?? null },
    };
  }
  return out;
}

export const conditionsOf = async (db: Db, fundingId: string): Promise<Conditions> => (await conditionsOfAll(db, [fundingId])).get(fundingId)!;
