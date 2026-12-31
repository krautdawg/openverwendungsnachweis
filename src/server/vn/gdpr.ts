import { sql, type Expression } from 'kysely';
import { formatDate } from '../../shared/dates.ts';
import { normalise } from '../../shared/vn/common.ts';
import { retentionOf } from '../../shared/vn/deadlines.ts';
import type { NameHit } from '../../shared/privacy.ts';
import type { Db } from '../db.ts';
import { orgToday } from '../tenant.ts';
import { projectFacts } from './projectFacts.ts';

/**
 * Data protection of the grant tables (design §1.2, D11). Payees and payers are text without a link to a person, so they are
 * found by name: a person decides whether a hit is really meant.
 */

/** The same comparison as normalise(), in SQL. */
const norm = (col: Expression<string | null>) => sql<string>`trim(regexp_replace(lower(normalize(${col}, nfkc)), '\\s+', ' ', 'g'))`;

/** The ways a person's name is written on a receipt. */
export async function spellings(db: Db, organizationId: string, personId: string): Promise<string[]> {
  const p = await db.selectFrom('person').select(['first_name', 'last_name', 'company_name', 'anonymised_at']).where('id', '=', personId).where('organization_id', '=', organizationId).executeTakeFirst();
  if (!p || p.anonymised_at) return [];
  const [first, last] = [normalise(p.first_name), normalise(p.last_name)];
  const full = first && last ? [`${first} ${last}`, `${last}, ${first}`, `${last} ${first}`] : [];
  return [...new Set([normalise(p.company_name), ...full, ...(first ? [] : [last])].filter(Boolean))];
}

/** Receipts, incomes and rows of proofs with that name, each with the projects it belongs to. */
export async function nameHits(db: Db, organizationId: string, personId: string): Promise<NameHit[]> {
  const names = await spellings(db, organizationId, personId);
  if (!names.length) return [];
  const { rows } = await sql<NameHit>`
    select 'receipt' as "table", r.id, r.paid_on as "day", r.payee as "name", r.reason, r.amount_cents as "cents", array(select distinct p.name from allocation a join project p on p.id = a.project_id where a.receipt_id = r.id order by 1) as "projects"
      from receipt r where r.organization_id = ${organizationId} and ${norm(sql.ref('r.payee'))} = any(${names})
    union all
    select 'income', i.id, i.received_on, i.payer, i.reason, i.cents, array[p.name] from income i join project p on p.id = i.project_id where i.organization_id = ${organizationId} and ${norm(sql.ref('i.payer'))} = any(${names})
    union all
    select 'proof_row', x.id, x.day, x.party, x.reason, x.cents, array[p.name] from proof_row x join budget_line l on l.id = x.line_id join project p on p.id = l.project_id
      where x.organization_id = ${organizationId} and ${norm(sql.ref('x.party'))} = any(${names})
    order by 3 nulls last, 2`.execute(db);
  return rows;
}

const SECTION = { receipt: 'Belege', income: 'Geldeingänge', proof_row: 'Zeilen in Nachweisen' } as const;
/** Sections of the Art. 15 report. */
export async function grantSections(db: Db, organizationId: string, personId: string): Promise<[string, Record<string, unknown>[]][]> {
  const hits = await nameHits(db, organizationId, personId);
  return (Object.keys(SECTION) as (keyof typeof SECTION)[]).map((t) => [`${SECTION[t]} (nach Name gefunden, bitte prüfen)`, hits.filter((h) => h.table === t).map((h) => ({ Tag: h.day, Name: h.name, Grund: h.reason, 'Betrag in Cent': h.cents, Vorhaben: h.projects.join(', ') || null }))]);
}

/** Why a person cannot be anonymised yet: a receipt with the name belongs to a project that is still stored. Names the project and the end of its retention. */
export async function grantBlockers(db: Db, organizationId: string, personId: string): Promise<string[]> {
  const names = await spellings(db, organizationId, personId);
  if (!names.length) return [];
  const { rows } = await sql<{ id: string | null }>`
    select distinct a.project_id as id from receipt r left join allocation a on a.receipt_id = r.id where r.organization_id = ${organizationId} and ${norm(sql.ref('r.payee'))} = any(${names})
    union select project_id from income where organization_id = ${organizationId} and ${norm(sql.ref('payer'))} = any(${names})
    union select l.project_id from proof_row x join budget_line l on l.id = x.line_id where x.organization_id = ${organizationId} and ${norm(sql.ref('x.party'))} = any(${names})
    order by 1`.execute(db);
  const today = await orgToday(db, organizationId);
  const out: string[] = [];
  for (const { id } of rows) {
    if (!id) {
      out.push('Ihr Name steht in einem Beleg, der noch keinem Vorhaben zugeordnet ist.');
      continue;
    }
    const facts = await projectFacts(db, organizationId, id);
    const { end } = retentionOf(facts, today);
    out.push(end ? `Ihr Name steht in Belegen zu „${facts.name}“. Die Unterlagen werden bis ${formatDate(end)} aufbewahrt.` : `Ihr Name steht in Belegen zu „${facts.name}“. Das Ende der Aufbewahrung steht noch nicht fest.`);
  }
  return out;
}

/** Part of an erasure (gdpr/service.ts), before the person's row is emptied: rows of finished imports and log entries with the name. A preview goes by itself after 14 days. */
export async function eraseFromGrants(tx: Db, organizationId: string, personId: string) {
  const names = await spellings(tx, organizationId, personId);
  if (!names.length) return;
  const named = (col: Expression<unknown>) => sql<boolean>`exists (select from unnest(${names}::text[]) n where position(n in ${norm(sql<string>`${col}::text`)}) > 0)`;
  await tx.updateTable('import_row').set({ raw: '{}', parsed: null }).where('organization_id', '=', organizationId).where(named(sql.ref('raw'))).where('run_id', 'in', tx.selectFrom('import_run').select('id').where('organization_id', '=', organizationId).where('status', '<>', 'preview')).execute();
  await sql`select set_config('ov.scrub', 'on', true)`.execute(tx);
  await tx.updateTable('audit_event').set({ diff: null }).where('organization_id', '=', organizationId).where('entity_type', 'in', ['receipt', 'income']).where('diff', 'is not', null).where(named(sql.ref('diff'))).execute();
  await sql`select set_config('ov.scrub', 'off', true)`.execute(tx);
}

/** A preview goes after 14 days, the rows of a finished run after 90 (index.ts, hourly). The run itself stays as the origin of its receipts. */
export async function pruneImports(db: Db) {
  await db.transaction().execute(async (tx) => {
    await tx.deleteFrom('import_run').where('status', '=', 'preview').where(sql<boolean>`created_at < now() - interval '14 days'`).execute();
    await tx.deleteFrom('import_row').where('run_id', 'in', tx.selectFrom('import_run').select('id').where('status', '<>', 'preview').where(sql<boolean>`finished_at < now() - interval '90 days'`)).execute();
  });
}
