import { sql, type Selectable } from 'kysely';
import type { Database, Db } from '../db.ts';
import { forbidden, notFound, Problem } from '../http/problem.ts';
import { can, isAgent, requirePermission, restrictedFields, type Actor } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { field } from './refusals.ts';

export type Need = 'read' | 'write';
/** The projects a person reaches: every one, or only those listed. */
export type ProjectScope = { all: true } | { all: false; ids: string[] };

/**
 * Rights are "every project" (module `grants`) or "assigned projects" (`own_grants`, table project_access until its last
 * day). Without either right the answer is 403; a project outside the scope is 404, as if it did not exist.
 */
export async function projectScope(db: Db, actor: Actor, need: Need = 'read'): Promise<ProjectScope> {
  if (can(actor, 'grants', need)) return { all: true };
  requirePermission(actor, 'own_grants', need);
  if (!actor.userId) return { all: false, ids: [] };
  const today = await orgToday(db, actor.organizationId);
  const rows = await db.selectFrom('project_access').select('project_id').where('user_id', '=', actor.userId).where('organization_id', '=', actor.organizationId)
    .where((eb) => eb.or([eb('until', 'is', null), eb('until', '>=', today)])).execute();
  return { all: false, ids: rows.map((r) => r.project_id) };
}
export const inScope = (scope: ProjectScope, projectId: string) => scope.all || scope.ids.includes(projectId);

/** The office works on every project: notices, rules, plans, imports, proofs. */
export const requireOffice = (actor: Actor, need: Need = 'write') => requirePermission(actor, 'grants', need);

/** A project this person may read or write, else 404. Reading is asked first: whoever reads but may not write gets 403. */
export async function openProject(db: Db, actor: Actor, id: string, need: Need = 'read'): Promise<Selectable<Database['project']>> {
  const scope = await projectScope(db, actor, 'read');
  const p = inScope(scope, id) ? await db.selectFrom('project').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst() : undefined;
  if (!p) throw notFound('Vorhaben');
  if (need === 'write' && !inScope(await projectScope(db, actor, 'write'), id)) throw forbidden('own_grants:write');
  return p;
}

const NOUN = { funding: 'Förderung', plan_version: 'Plan', budget_line: 'Position', income: 'Geldeingang' } as const;
type ProjectRow = keyof typeof NOUN;
/** A row that belongs to one project, with the right on that project. A foreign id is 404. */
export async function openRow<T extends ProjectRow>(db: Db, actor: Actor, table: T, id: string, need: Need = 'read'): Promise<Selectable<Database[T]>> {
  // Kysely cannot follow a table name that is a type parameter; every table in NOUN has id, organization_id and project_id.
  const row = await db.selectFrom(table as 'income').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
  const scope = await projectScope(db, actor, 'read');
  if (!row || !inScope(scope, row.project_id)) throw notFound(NOUN[table]);
  if (need === 'write') await openProject(db, actor, row.project_id, 'write');
  return row as unknown as Selectable<Database[T]>;
}

const VIA = { funding_letter: 'Schreiben', funding_condition: 'Regel', proof: 'Nachweis' } as const;
/** A letter, rule or proof: reached through its funding. */
export async function openFundingRow<T extends keyof typeof VIA>(db: Db, actor: Actor, table: T, id: string, need: Need = 'read') {
  const row = await db.selectFrom(table as 'proof').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
  const funding = row && (await db.selectFrom('funding').selectAll().where('id', '=', row.funding_id).executeTakeFirstOrThrow());
  if (!row || !funding || !inScope(await projectScope(db, actor, 'read'), funding.project_id)) throw notFound(VIA[table]);
  if (need === 'write') await openProject(db, actor, funding.project_id, 'write');
  return { row: row as unknown as Selectable<Database[T]>, funding };
}

/**
 * A receipt this person may see: one with a share in a project of theirs, or one without any share that they entered
 * themselves. Writing needs every share to be in own projects (403 `shared-receipt`): a change would move money of a
 * project they do not know.
 */
export async function openReceipt(db: Db, actor: Actor, id: string, need: Need = 'read'): Promise<Selectable<Database['receipt']>> {
  const r = await db.selectFrom('receipt').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
  const scope = await projectScope(db, actor, 'read');
  if (!r) throw notFound('Beleg');
  if (scope.all && (need === 'read' || can(actor, 'grants', 'write'))) return r;
  const shares = await db.selectFrom('allocation').select('project_id').where('receipt_id', '=', id).execute();
  if (!scope.all && !(shares.length ? shares.some((s) => inScope(scope, s.project_id)) : r.created_by !== null && r.created_by === actor.userId)) throw notFound('Beleg');
  if (need === 'write') {
    const writes = await projectScope(db, actor, 'write');
    if (!shares.every((s) => inScope(writes, s.project_id))) throw new Problem(403, 'shared-receipt', 'Dieser Beleg gehört auch zu einem anderen Vorhaben.', 'Ändern kann ihn nur, wer alle beteiligten Vorhaben bearbeiten darf. Wende Dich an die Kassenführung.');
  }
  return r;
}

/** Name, reason, amount and files of staff receipts are kept from this person; the sum of the line stays visible. Agents never see them. */
export const hidesStaff = (actor: Actor) => isAgent(actor) || restrictedFields(actor, 'own_grants').has('staff');

/** Those of these receipts that are staff costs or were: the log still holds what they said before they became one. */
export async function everStaff(db: Db, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const now = await db.selectFrom('receipt').select('id').where('id', 'in', ids).where('kind', '=', 'staff').execute();
  // An entry about a staff cost names its fields only (receipts.ts, auditReceipt).
  const then = await db.selectFrom('audit_event').select('entity_id as id').distinct().where('entity_type', '=', 'receipt').where('entity_id', 'in', ids).where(sql<boolean>`diff -> 'fields' is not null`).execute();
  return new Set([...now, ...then].map((r) => r.id!));
}

/** Single receipts with their names: every person with the right, an agent only in the scope "with names" (agentGate.ts). */
export const seesNames = (actor: Actor) => !isAgent(actor) || actor.agentScope === 'names';

/** A run of an import; only the office reads files in. */
export async function openRun(db: Db, actor: Actor, id: string): Promise<Selectable<Database['import_run']>> {
  const r = await db.selectFrom('import_run').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
  if (!r) throw notFound('Datei');
  return r;
}

/** A day that something was done on cannot be ahead. */
export async function notFuture(db: Db, actor: Actor, name: string, day: string) {
  if (day > (await orgToday(db, actor.organizationId))) throw field(name, 'Dieser Tag liegt in der Zukunft.');
}
