import { sql } from 'kysely';
import { normalise } from '../../shared/vn/common.ts';
import { retentionOf, type Retention } from '../../shared/vn/deadlines.ts';
import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import type { Actor } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { spellings } from './gdpr.ts';
import { figuresOf } from './figures.ts';
import { projectFacts } from './projectFacts.ts';
import { field } from './refusals.ts';

/** Final deletion of a project after its retention (design §3.8). Never on its own: a person starts it. The only place that sets `vn.purge`. */

/** Every funding has a final proof that was filed and is not being corrected. */
async function allFiled(db: Db, projectId: string) {
  const open = await db.selectFrom('funding as f').select('f.id').where('f.project_id', '=', projectId)
    .where((eb) => eb.not(eb.exists(eb.selectFrom('proof as p').select('p.id').whereRef('p.funding_id', '=', 'f.id').where('p.kind', '=', 'final').where('p.filed_on', 'is not', null).where('p.reopened_at', 'is', null)))).executeTakeFirst();
  const draft = await db.selectFrom('proof as p').innerJoin('funding as f', 'f.id', 'p.funding_id').select('p.id').where('f.project_id', '=', projectId).where('p.filed_on', 'is', null).executeTakeFirst();
  return !open && !draft;
}

/** A person under a legal hold is named in the project, or one of its files is held. */
async function held(db: Db, organizationId: string, projectId: string, files: readonly string[]) {
  if (files.length && (await db.selectFrom('file').select('id').where('id', 'in', [...files]).where('legal_hold', '=', true).executeTakeFirst())) return true;
  const persons = await db.selectFrom('person').select('id').where('organization_id', '=', organizationId).where('legal_hold_reason', 'is not', null).execute();
  if (!persons.length) return false;
  const { rows } = await sql<{ name: string | null }>`
    select r.payee as name from receipt r join allocation a on a.receipt_id = r.id where a.project_id = ${projectId}
    union select payer from income where project_id = ${projectId}
    union select x.party from proof_row x join budget_line l on l.id = x.line_id where l.project_id = ${projectId}`.execute(db);
  const named = new Set(rows.map((r) => normalise(r.name)));
  for (const p of persons) if ((await spellings(db, organizationId, p.id)).some((s) => named.has(s))) return true;
  return false;
}

/** What goes with the project: its receipts and files that no other project uses, and finished exports of it. */
async function belongings(db: Db, projectId: string) {
  const { rows: receipts } = await sql<{ id: string }>`
    select distinct a.receipt_id as id from allocation a where a.project_id = ${projectId} and not exists (select 1 from allocation b where b.receipt_id = a.receipt_id and b.project_id <> ${projectId}) order by 1`.execute(db);
  const { rows: files } = await sql<{ id: string }>`
    with gone as (select a.receipt_id as id from allocation a where a.project_id = ${projectId} and not exists (select 1 from allocation b where b.receipt_id = a.receipt_id and b.project_id <> ${projectId})),
    mine as (
      select rf.file_id as id from receipt_file rf where rf.receipt_id in (select id from gone)
      union select l.file_id from funding_letter l join funding f on f.id = l.funding_id where f.project_id = ${projectId}
      union select i.file_id from income i where i.project_id = ${projectId}
      union select unnest(array[p.pdf_file_id, p.xlsx_file_id]) from proof p join funding f on f.id = p.funding_id where f.project_id = ${projectId}
      union select j.result_file_id from job j where j.kind = 'project_export' and j.params->>'projectId' = ${projectId})
    select m.id from mine m where m.id is not null
      and not exists (select 1 from receipt_file rf where rf.file_id = m.id and rf.receipt_id not in (select id from gone))
      and not exists (select 1 from funding_letter l join funding f on f.id = l.funding_id where l.file_id = m.id and f.project_id <> ${projectId})
      and not exists (select 1 from income i where i.file_id = m.id and i.project_id <> ${projectId})
    order by 1`.execute(db);
  return { receipts: receipts.map((r) => r.id), files: files.map((f) => f.id) };
}

/** Why the project cannot be deleted for good today, or null. */
async function blocker(db: Db, organizationId: string, projectId: string, today: string): Promise<{ retention: Retention; why: 'retention-running' | 'legal-hold' | null }> {
  const retention = retentionOf(await projectFacts(db, organizationId, projectId), today);
  if (!retention.mayPurge || !retention.end || retention.end >= today || !(await allFiled(db, projectId))) return { retention, why: 'retention-running' };
  return { retention, why: (await held(db, organizationId, projectId, (await belongings(db, projectId)).files)) ? 'legal-hold' : null };
}

/** The dates that keep the papers. `mayPurge` also asks for filed proofs and legal holds. */
export async function retentionFor(db: Db, organizationId: string, projectId: string): Promise<Retention> {
  const { retention, why } = await blocker(db, organizationId, projectId, await orgToday(db, organizationId));
  return { ...retention, mayPurge: why === null };
}

export async function purgeProject(trx: Db, actor: Actor, projectId: string, name: string) {
  const org = actor.organizationId;
  // Receipts first, then the project: the same order as every write to a receipt.
  await trx.selectFrom('receipt').select('id').where('id', 'in', trx.selectFrom('allocation').select('receipt_id').where('project_id', '=', projectId)).orderBy('id').forUpdate().execute();
  const project = await trx.selectFrom('project').select(['id', 'name']).where('id', '=', projectId).where('organization_id', '=', org).forUpdate().executeTakeFirst();
  if (!project) throw notFound('Vorhaben');
  const { why } = await blocker(trx, org, projectId, await orgToday(trx, org));
  if (why === 'legal-hold') throw new Problem(409, 'legal-hold', 'Für dieses Vorhaben gilt eine Löschsperre.', 'Hebe sie zuerst bei der Person oder Datei auf.');
  if (why) throw new Problem(409, 'retention-running', 'Die Unterlagen müssen noch bleiben.', 'Löschen geht erst, wenn jeder Schlussnachweis eingereicht und die Aufbewahrung vorbei ist.');
  if (name.trim() !== project.name) throw field('name', 'Das ist nicht der Name des Vorhabens.');

  const { receipts, files } = await belongings(trx, projectId);
  const figures = await figuresOf(trx, projectId);
  const fundings = trx.selectFrom('funding').select('id').where('project_id', '=', projectId);
  const lines = trx.selectFrom('budget_line').select('id').where('project_id', '=', projectId);
  const proofs = await trx.selectFrom('proof').select(['id', 'sha256', 'filed_on']).where('funding_id', 'in', fundings).orderBy('id').execute();
  const incomes = (await trx.selectFrom('income').select('id').where('project_id', '=', projectId).execute()).map((i) => i.id);

  await sql`select set_config('vn.purge', 'on', true)`.execute(trx);
  await trx.deleteFrom('proof_row').where('line_id', 'in', lines).execute();
  await trx.deleteFrom('proof').where('funding_id', 'in', fundings).execute();
  await trx.deleteFrom('income').where('project_id', '=', projectId).execute();
  await trx.deleteFrom('receipt_reason').where('funding_id', 'in', fundings).execute();
  await trx.deleteFrom('allocation').where('project_id', '=', projectId).execute();
  if (receipts.length) {
    // A credit note of another project keeps its own figures and loses only the link.
    await trx.updateTable('receipt').set({ credit_of: null }).where('credit_of', 'in', receipts).where('id', 'not in', receipts).execute();
    await trx.deleteFrom('receipt').where('id', 'in', receipts).execute();
  }
  await trx.deleteFrom('plan_version').where('project_id', '=', projectId).execute();
  await trx.deleteFrom('budget_line').where('project_id', '=', projectId).execute();
  await trx.deleteFrom('funding_condition').where('funding_id', 'in', fundings).execute();
  await trx.deleteFrom('funding').where('project_id', '=', projectId).execute();
  await trx.deleteFrom('project').where('id', '=', projectId).execute();
  // The bytes go with the hourly sweep once no row points to them.
  if (files.length) await trx.deleteFrom('file').where('id', 'in', files).execute();
  await sql`select set_config('vn.purge', 'off', true)`.execute(trx);

  // The log keeps who did what and when, but no payee and no purpose.
  const gone = [...receipts, ...incomes];
  if (gone.length) {
    await sql`select set_config('ov.scrub', 'on', true)`.execute(trx);
    await trx.updateTable('audit_event').set({ diff: null }).where('organization_id', '=', org).where('entity_type', 'in', ['receipt', 'income']).where('entity_id', 'in', gone).where('diff', 'is not', null).execute();
    await sql`select set_config('ov.scrub', 'off', true)`.execute(trx);
  }
  const answer = { receipts: receipts.length, files: files.length, proofs: proofs.length };
  await audit(trx, org, actor, { action: 'project.purged', entityType: 'project', entityId: projectId, diff: { name: [project.name, null], expensesCents: [figures.expenses, null], incomeCents: [figures.income, null], filed: [proofs.map((p) => ({ sha256: p.sha256, filedOn: p.filed_on })), null], ...answer } });
  return answer;
}
