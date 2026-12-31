import type { Selectable } from 'kysely';
import { audit, diffOf } from '../audit.ts';
import type { Db, IncomeTable } from '../db.ts';
import { notFound } from '../http/problem.ts';
import type { Actor } from '../policy.ts';
import { openProject } from './access.ts';
import { assertNotInProof } from './receipts.ts';
import { field } from './refusals.ts';

type IncomeRow = Selectable<IncomeTable>;
export interface IncomeFields {
  projectId: string;
  lineId: string;
  fundingId: string | null;
  receivedOn: string;
  cents: number;
  payer: string;
  reason: string;
  spentOn: string | null;
  fileId: string | null;
}
const COLUMN = { projectId: 'project_id', lineId: 'line_id', fundingId: 'funding_id', receivedOn: 'received_on', cents: 'cents', payer: 'payer', reason: 'reason', spentOn: 'spent_on', fileId: 'file_id' } as const satisfies Record<keyof IncomeFields, keyof IncomeRow>;
/** A frozen proof copies these; the day a payout was used up and the paper may still change. */
const IN_PROOF = ['projectId', 'lineId', 'fundingId', 'receivedOn', 'cents', 'payer', 'reason'] as const;

export const PAYOUT_FUNDER = 'Wähle, von welchem Förderer das Geld kommt.';

/**
 * Creates or changes money received; a payment back has a negative amount. The caller has checked the right on the project
 * the row belongs to now; the project it goes to is checked here.
 */
export async function saveIncome(trx: Db, actor: Actor, s: { id?: string; fields: Partial<IncomeFields>; importedFrom?: { runId: string; row: number } }): Promise<IncomeRow> {
  const before = s.id ? await trx.selectFrom('income').selectAll().where('id', '=', s.id).where('organization_id', '=', actor.organizationId).forNoKeyUpdate().executeTakeFirst() : undefined;
  if (s.id && !before) throw notFound('Geldeingang');
  const set = Object.fromEntries(Object.entries(s.fields).filter(([, v]) => v !== undefined).map(([k, v]) => [COLUMN[k as keyof IncomeFields], v])) as Partial<IncomeRow>;
  const next = { ...before, ...set } as IncomeRow;
  await openProject(trx, actor, next.project_id, 'write');
  const line = await trx.selectFrom('budget_line').select(['kind', 'source']).where('id', '=', next.line_id).where('project_id', '=', next.project_id).executeTakeFirst();
  if (!line) throw notFound('Position');
  if (line.kind !== 'income') throw field('lineId', 'Ein Geldeingang gehört zu einer Position für Einnahmen.');
  if (line.source === 'grant' && !next.funding_id) {
    // Money of the grant is a payout. Without its funder it would have no day until which it has to be spent.
    const fundings = await trx.selectFrom('funding').select('id').where('project_id', '=', next.project_id).execute();
    if (fundings.length > 1) throw field('fundingId', PAYOUT_FUNDER);
    set.funding_id = next.funding_id = fundings[0]?.id ?? null;
  }
  if (next.funding_id && !(await trx.selectFrom('funding').select('id').where('id', '=', next.funding_id).where('project_id', '=', next.project_id).executeTakeFirst())) throw notFound('Förderung');
  if (!before) {
    const row = await trx.insertInto('income').values({ ...next, organization_id: actor.organizationId, import_run_id: s.importedFrom?.runId ?? null, import_row: s.importedFrom?.row ?? null, created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
    await audit(trx, actor.organizationId, actor, { action: 'income.created', entityType: 'income', entityId: row.id, diff: diffOf({}, set as Record<string, unknown>) });
    return row;
  }
  const diff = diffOf(before as unknown as Record<string, unknown>, set as Record<string, unknown>);
  if (!Object.keys(diff).length) return before;
  if (IN_PROOF.some((k) => COLUMN[k] in diff)) await assertNotInProof(trx, { incomeId: before.id });
  const row = await trx.updateTable('income').set(set).where('id', '=', before.id).returningAll().executeTakeFirstOrThrow();
  await audit(trx, actor.organizationId, actor, { action: 'income.updated', entityType: 'income', entityId: row.id, diff });
  return row;
}

export async function removeIncome(trx: Db, actor: Actor, id: string) {
  const r = await trx.selectFrom('income').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
  if (!r) throw notFound('Geldeingang');
  await assertNotInProof(trx, { incomeId: id });
  await trx.deleteFrom('income').where('id', '=', id).execute();
  await audit(trx, actor.organizationId, actor, { action: 'income.deleted', entityType: 'income', entityId: id, diff: { cents: [r.cents, null], receivedOn: [r.received_on, null], payer: [r.payer, null] } });
}
