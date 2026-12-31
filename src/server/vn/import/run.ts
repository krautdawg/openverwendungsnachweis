import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql, type Selectable } from 'kysely';
import { todayIn } from '../../../shared/dates.ts';
import type { UiLang } from '../../../shared/lang.ts';
import { DECISIONS, type Decision, type ImportLayout, type PaymentProof } from '../../../shared/vn/common.ts';
import type { ImportMapping, ImportPreview, ImportRowDto, ImportRun } from '../../../shared/vn/imports.ts';
import { audit } from '../../audit.ts';
import { config } from '../../config.ts';
import { demoMonths, moveDays } from '../../demo/days.ts';
import type { Db, ImportRowTable, ImportRunTable } from '../../db.ts';
import { sha256Of } from '../../files/store.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { msg } from '../../lang/index.ts';
import { isAgent, type Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';
import { hidesStaff } from '../access.ts';
import { PAYOUT_FUNDER, removeIncome, saveIncome } from '../incomes.ts';
import { assertNotInProof, pointsFor, removeReceipt, saveReceipt } from '../receipts.ts';
import { field } from '../refusals.ts';
import { checkMapping, proposeMapping, stillValid } from './mapping.ts';
import { wholeTo, type Parsed, type PlanLine, type RowError } from './parse.ts';
import { candidatesFor, decide, effectOf, existingFor, planLines, planRows, type Existing, type LineEffect, type PlannedRow } from './plan.ts';
import { readFile } from './read.ts';

/** Preview, mapping, decisions, commit and undo of a file (design §4). Every function that writes runs in the caller's transaction. */
export type RunRow = Selectable<ImportRunTable>;
type Counts = ImportRun['counts'];

/** `import_run.mapping`: what a person chose, and what the file looked like. The file itself is not kept. */
interface Stored {
  mapping: ImportMapping;
  sheets: { name: string; header: string[]; signature: string }[];
  /** Which sheet is read. Its rows are numbered from `sheet * SHEET`. */
  sheet: number;
  from: 'file' | 'last_time' | null;
  period: { from: string; to: string } | null;
  /** After the commit: the figures of then, since the rows go after 90 days. */
  done?: { rows: number; errors: number; counts: Counts; effect: LineEffect[] };
}
const SHEET = 10_000;
const storedOf = (run: RunRow): Stored => ({ mapping: {}, sheets: [], sheet: 0, from: null, period: null, ...(run.mapping as Partial<Stored>) });
const headerOf = (s: Stored) => s.sheets[s.sheet]?.header ?? [];

/** What a commit wrote: a new receipt or income, or the receipt that got a day and a proof, with what stood there before. `hash`: its content afterwards. */
interface Result { receiptId?: string; incomeId?: string; before?: { paidOn: string | null; paymentProof: PaymentProof | null }; hash?: string }

const importDone = () => new Problem(409, 'import-done', 'Diese Datei ist schon übernommen oder zurückgenommen.', 'Lade die Seite neu, um den Stand zu sehen.');
const importChanged = () => new Problem(409, 'import-changed', 'Die Vorschau stimmt nicht mehr.', 'Seitdem hat jemand etwas geändert. Es wurde nichts übernommen. Sieh die Zeilen noch einmal durch.');

async function lockRun(trx: Db, run: RunRow, status: RunRow['status']): Promise<RunRow> {
  const r = await trx.selectFrom('import_run').selectAll().where('id', '=', run.id).forUpdate().executeTakeFirst();
  if (!r) throw notFound('Datei');
  if (r.status !== status) throw importDone();
  return r;
}

// ---------- Reading and planning ----------

const SAMPLES: Record<ImportLayout, string> = { table: 'excel-belegliste.csv', bank: 'bank-camt053.xml', datev: 'datev-buchungsstapel.csv' };
/** In the demo the days of the sample move with those of the demo's receipts, or the statement would find none of them. */
export async function sampleFile(db: Db, organizationId: string, layout: ImportLayout) {
  const bytes = readFileSync(join(import.meta.dirname, 'samples', SAMPLES[layout]));
  const org = await db.selectFrom('organization').select(['is_demo', 'created_at', 'time_zone']).where('id', '=', organizationId).executeTakeFirstOrThrow();
  // Latin-1 keeps every byte as it is, whatever the encoding of the file.
  return { name: SAMPLES[layout], bytes: org.is_demo ? Buffer.from(moveDays(bytes.toString('latin1'), demoMonths(todayIn(org.time_zone, org.created_at))), 'latin1') : bytes };
}
/** The samples are for trying out: in the demo, or while no receipt could get mixed up with them. */
export async function assertSampleAllowed(db: Db, organizationId: string) {
  const org = await db.selectFrom('organization').select('is_demo').where('id', '=', organizationId).executeTakeFirstOrThrow();
  if (config.demoMode || org.is_demo || !(await db.selectFrom('receipt').select('id').where('organization_id', '=', organizationId).executeTakeFirst())) return;
  throw new Problem(409, 'sample-not-now', 'Es gibt schon Belege.', 'Die Beispieldateien würden sich mit Deinen Belegen mischen. Sie gehen nur, solange es noch keinen Beleg gibt.');
}

const bulk = 1000;
export async function createRun(trx: Db, actor: Actor, file: { name: string; bytes: Buffer }, wanted?: ImportLayout): Promise<RunRow> {
  const read = readFile(file.bytes, wanted);
  const lines = await planLines(trx, actor.organizationId);
  const stored: Stored = { mapping: {}, sheets: read.sheets.map((s, i) => ({ name: s.name, header: s.header, signature: read.signatures[i]! })), sheet: read.best, from: null, period: read.period };
  await offerMapping(trx, actor.organizationId, read.layout, stored, lines);
  const run = await trx.insertInto('import_run').values({ organization_id: actor.organizationId, layout: read.layout, file_name: file.name, file_sha256: sha256Of(file.bytes), mapping: JSON.stringify(stored), created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
  const rows = read.sheets.flatMap((s, i) => s.rows.map((r) => ({ organization_id: actor.organizationId, run_id: run.id, row_no: i * SHEET + r.line, raw: JSON.stringify(r.cells), errors: '[]' })));
  for (let i = 0; i < rows.length; i += bulk) await trx.insertInto('import_row').values(rows.slice(i, i + bulk)).execute();
  await plan(trx, run, stored, lines);
  // The name of the file stays out of the log: it can hold the name of a person.
  await audit(trx, actor.organizationId, actor, { action: 'import.previewed', entityType: 'import_run', entityId: run.id, diff: { layout: [null, run.layout], rows: [null, rows.length] } });
  return run;
}

/** The mapping of the last file with the same header, else what the headers suggest. */
async function offerMapping(db: Db, organizationId: string, layout: ImportLayout, stored: Stored, lines: ReadonlyMap<string, PlanLine>) {
  const { header, signature } = stored.sheets[stored.sheet]!;
  const last = layout === 'bank' ? undefined : await db.selectFrom('import_mapping').select('mapping').where('organization_id', '=', organizationId).where('layout', '=', layout).where('signature', '=', signature).executeTakeFirst();
  if (last) {
    stored.mapping = stillValid(last.mapping as ImportMapping, header, lines);
    stored.from = 'last_time';
  } else if (layout === 'table') {
    stored.mapping = proposeMapping(header, lines);
    stored.from = Object.keys(stored.mapping.columns!).length ? 'file' : null;
  } else stored.mapping = {};
}

const inSheet = (db: Db, runId: string, sheet: number) => db.selectFrom('import_row').selectAll().where('run_id', '=', runId).where('row_no', '>=', sheet * SHEET).where('row_no', '<', (sheet + 1) * SHEET).orderBy('row_no');
const planned = (r: Selectable<ImportRowTable>): PlannedRow => ({ rowNo: r.row_no, cells: Array.isArray(r.raw) ? (r.raw as string[]) : [], parsed: r.parsed as Parsed, errors: r.errors as RowError[], decision: r.decision, matchId: r.match_id });

/** Reads every row of the chosen sheet with the mapping, and offers a decision for each. Decisions made before are gone. */
async function plan(trx: Db, run: RunRow, stored: Stored, lines: ReadonlyMap<string, PlanLine>) {
  const raw = (await inSheet(trx, run.id, stored.sheet).execute()).map((r) => ({ rowNo: r.row_no, cells: r.raw as string[] }));
  const rows = planRows(run.layout, headerOf(stored), stored.mapping, stored.period, lines, raw);
  const existing = await existingFor(trx, run.organization_id, rows.map((r) => r.parsed));
  await store(trx, run.id, decide(run.layout, rows, existing, !!(await sameFile(trx, run))));
}

async function store(trx: Db, runId: string, rows: readonly PlannedRow[]) {
  const json = JSON.stringify(rows.map((r) => ({ row_no: r.rowNo, parsed: r.parsed, errors: r.errors, decision: r.decision, match_id: r.matchId })));
  await sql`update import_row r set parsed = x.parsed, errors = x.errors, decision = x.decision, match_id = x.match_id
    from jsonb_to_recordset(${json}::jsonb) as x(row_no integer, parsed jsonb, errors jsonb, decision text, match_id uuid) where r.run_id = ${runId} and r.row_no = x.row_no`.execute(trx);
}

/** The first run that took over the same bytes; one that was taken back does not count. */
const sameFile = (db: Db, run: RunRow) =>
  db.selectFrom('import_run').select(['id', 'finished_at']).where('organization_id', '=', run.organization_id).where('file_sha256', '=', run.file_sha256).where('status', '=', 'committed').where('id', '<>', run.id).orderBy('finished_at').limit(1).executeTakeFirst();

export async function remap(trx: Db, actor: Actor, old: RunRow, input: ImportMapping): Promise<RunRow> {
  const run = await lockRun(trx, old, 'preview');
  const stored = storedOf(run);
  const lines = await planLines(trx, actor.organizationId);
  const { sheet: name, ...mapping } = input;
  const sheet = name === undefined || name === null ? stored.sheet : stored.sheets.findIndex((s) => s.name === name);
  if (sheet < 0) throw field('sheet', 'Dieses Blatt gibt es in der Datei nicht.');
  if (sheet !== stored.sheet) {
    // Another sheet has other columns: its own proposal, not the choice made for the first one.
    stored.sheet = sheet;
    await trx.updateTable('import_row').set({ parsed: null, errors: '[]', decision: 'skip', match_id: null }).where('run_id', '=', run.id).execute();
    await offerMapping(trx, actor.organizationId, run.layout, stored, lines);
  } else {
    checkMapping(mapping, headerOf(stored), lines);
    stored.mapping = mapping;
  }
  const after = await trx.updateTable('import_run').set({ mapping: JSON.stringify(stored) }).where('id', '=', run.id).returningAll().executeTakeFirstOrThrow();
  await plan(trx, after, stored, lines);
  return after;
}

// ---------- Decisions ----------

export interface RowChange { decision: Decision; matchId?: string | null; projectId?: string | null; lineId?: string | null; fundingId?: string | null }
export async function decideRow(trx: Db, actor: Actor, old: RunRow, rowNo: number, change: RowChange) {
  const run = await lockRun(trx, old, 'preview');
  const { sheet } = storedOf(run);
  const row = await inSheet(trx, run.id, sheet).where('row_no', '=', sheet * SHEET + rowNo).where('parsed', 'is not', null).executeTakeFirst();
  if (!row) throw notFound('Zeile');
  const r = planned(row);
  const p = r.parsed;
  const { decision } = change;
  if (decision !== 'skip' && r.errors.length) throw field('decision', 'Diese Zeile lässt sich nicht lesen. Ändere sie in der Datei, und lies sie noch einmal ein.');
  const line = change.lineId ? (await planLines(trx, actor.organizationId)).get(change.lineId) : undefined;
  if (change.lineId && !line) throw notFound('Position');
  if (line && change.projectId && line.projectId !== change.projectId) throw field('lineId', 'Diese Position gehört zu einem anderen Vorhaben.');
  let matchId: string | null = null;
  if (decision === 'new') {
    if (!p.payment) throw field('decision', 'Diese Buchung bewegt kein Geld auf einem Deiner Bank- oder Kassenkonten. Sie ist keine Zahlung.');
    if (line && line.kind !== 'expense') throw field('lineId', 'Ein Beleg gehört zu einer Position für Ausgaben.');
    if (line) p.shares = [wholeTo(line, p)];
    else if (change.lineId === null) p.shares = [];
  } else if (decision === 'match') {
    if (run.layout !== 'bank') throw field('decision', 'Eine Zahlung zuordnen geht nur mit einem Kontoauszug.');
    const hit = candidatesFor('bank', p, await existingFor(trx, actor.organizationId, [p])).find((c) => c.id === change.matchId);
    if (!hit) throw field('matchId', 'Dieser Beleg passt nicht zu der Zahlung. Betrag, Tag oder Empfänger sind anders.');
    if (hit.paid_on !== p.paidOn) await assertNotInProof(trx, { receiptId: hit.id });
    if (await trx.selectFrom('import_row').select('row_no').where('run_id', '=', run.id).where('match_id', '=', hit.id).where('row_no', '<>', row.row_no).executeTakeFirst()) throw field('matchId', 'Diesem Beleg ist schon eine andere Zeile zugeordnet.');
    matchId = hit.id;
  } else if (decision === 'income') {
    if (run.layout !== 'bank' || p.amountCents! > 0) throw field('decision', 'Ein Geldeingang ist nur eine Gutschrift auf einem Kontoauszug.');
    if (line) p.income = { projectId: line.projectId, lineId: line.id, fundingId: change.fundingId ?? null };
    if (!p.income) throw field('lineId', 'Wähle die Position, zu der das Geld gehört.');
    if (line && line.kind !== 'income') throw field('lineId', 'Ein Geldeingang gehört zu einer Position für Einnahmen.');
    if (line && change.fundingId && !line.funders.some((f) => f.id === change.fundingId)) throw notFound('Förderung');
    if (line && line.funders.length > 1 && !change.fundingId) throw field('fundingId', PAYOUT_FUNDER);
    if (!p.payee || !p.reason) throw field('decision', 'Auf dem Kontoauszug fehlt, von wem oder wofür das Geld kommt. Trage den Eingang bei den Belegen ein.');
    if (await incomeExists(trx, run, p)) throw field('decision', 'Dieser Geldeingang ist schon erfasst: gleicher Tag, Betrag und Einzahler.');
  }
  await store(trx, run.id, [{ ...r, parsed: p, decision, matchId }]);
}

/** Statements overlap: the same money must not come in twice. Two equal rows of one file are two bookings. */
const incomeExists = async (db: Db, run: RunRow, p: Parsed) =>
  !!(await db.selectFrom('income').select('id').where('organization_id', '=', run.organization_id).where('received_on', '=', p.paidOn!).where('cents', '=', -p.amountCents!).where(sql<boolean>`lower(payer) = lower(${p.payee})`)
    .where((eb) => eb.or([eb('import_run_id', 'is', null), eb('import_run_id', '<>', run.id)])).executeTakeFirst());

// ---------- Commit and undo ----------

const countsOf = (rows: readonly { decision: Decision }[]) => Object.fromEntries(DECISIONS.map((d) => [d, rows.filter((r) => r.decision === d).length])) as Counts;
const lineNo = (rowNo: number) => rowNo % SHEET;

/** What a receipt or income says, without its state and the time of the last write: `settle` changes those without anybody touching it. */
async function hashes(db: Db, organizationId: string, receiptIds: string[], incomeIds: string[]): Promise<Map<string, string>> {
  const { rows } = await sql<{ id: string; content: string }>`
    select r.id, jsonb_build_array(to_jsonb(r) - 'state' - 'updated_at',
      (select jsonb_agg(jsonb_build_array(a.line_id, a.basis, a.cents, a.share_bp) order by a.line_id) from allocation a where a.receipt_id = r.id),
      (select jsonb_agg(jsonb_build_array(x.rule, x.funding_id, x.reason) order by x.rule, x.funding_id) from receipt_reason x where x.receipt_id = r.id),
      (select jsonb_agg(f.file_id order by f.file_id) from receipt_file f where f.receipt_id = r.id))::text as content
    from receipt r where r.organization_id = ${organizationId} and r.id = any(${receiptIds}::uuid[])
    union all select i.id, (to_jsonb(i) - 'updated_at')::text from income i where i.organization_id = ${organizationId} and i.id = any(${incomeIds}::uuid[])`.execute(db);
  return new Map(rows.map((r) => [r.id, createHash('sha256').update(r.content).digest('hex')]));
}

/** `expected`: the numbers the person saw. All rows are written or none; every receipt goes through saveReceipt and every income through saveIncome. */
export async function commitRun(trx: Db, actor: Actor, old: RunRow, expected: Counts): Promise<RunRow> {
  const run = await lockRun(trx, old, 'preview');
  const stored = storedOf(run);
  const org = run.organization_id;
  const rows = (await inSheet(trx, run.id, stored.sheet).where('parsed', 'is not', null).execute()).map(planned);
  const counts = countsOf(rows);
  if (DECISIONS.some((d) => counts[d] !== expected[d])) throw importChanged();
  if (counts.new + counts.match + counts.income === 0) throw new Problem(409, 'import-empty', 'Es ist nichts zum Übernehmen da.', 'Alle Zeilen stehen auf „auslassen“.');
  const { effect } = await effectOf(trx, org, run.layout, rows, await orgToday(trx, org));
  const lines = await planLines(trx, org);
  const results = new Map<number, Result>();
  for (const r of rows) {
    if (r.decision === 'skip') continue;
    // An autoanalyze during this transaction does not see its rows, takes the tables for empty, and every further receipt then reads all others.
    if (results.size % 250 === 249) await sql`analyze (skip_locked) receipt, allocation`.execute(trx);
    try {
      results.set(r.rowNo, await write(r));
    } catch (err) {
      // The person has to find the row in the file.
      throw err instanceof Problem ? new Problem(err.status, err.type, err.message, err.detail, { ...err.extra, row: lineNo(r.rowNo) }) : err;
    }
  }
  async function write(r: PlannedRow): Promise<Result> {
    const { payment: _, documentOn: __, income, shares, ...fields } = r.parsed;
    const importedFrom = { runId: run.id, row: lineNo(r.rowNo) };
    if (r.decision === 'new') {
      if (shares.some((s) => !lines.has(s.lineId))) throw importChanged();
      const { row } = await saveReceipt(trx, actor, { fields: { ...fields, amountCents: fields.amountCents!, paymentProof: run.layout === 'bank' ? 'statement' : null }, shares: shares.map(({ lineId, basis, cents }) => ({ lineId, basis, cents })), importedFrom, allowExcess: true });
      return { receiptId: row.id };
    }
    if (r.decision === 'income') {
      if (!income || !lines.has(income.lineId) || (await incomeExists(trx, run, r.parsed))) throw importChanged();
      const row = await saveIncome(trx, actor, { fields: { ...income, fundingId: income.fundingId ?? null, receivedOn: fields.paidOn!, cents: -fields.amountCents!, payer: fields.payee!, reason: fields.reason! }, importedFrom });
      return { incomeId: row.id };
    }
    // The receipt may have been changed since the preview: it still has to fit.
    const hit = candidatesFor('bank', r.parsed, await existingFor(trx, org, [r.parsed])).find((c) => c.id === r.matchId);
    if (!hit) throw importChanged();
    await saveReceipt(trx, actor, { id: hit.id, fields: { paidOn: fields.paidOn, paymentProof: 'statement' } });
    return { receiptId: hit.id, before: { paidOn: hit.paid_on, paymentProof: hit.payment_proof } };
  }

  const now = await hashes(trx, org, [...results.values()].flatMap((r) => r.receiptId ?? []), [...results.values()].flatMap((r) => r.incomeId ?? []));
  const json = JSON.stringify([...results].map(([row_no, r]) => ({ row_no, result: { ...r, hash: now.get((r.receiptId ?? r.incomeId)!) } })));
  await sql`update import_row r set result = x.result from jsonb_to_recordset(${json}::jsonb) as x(row_no integer, result jsonb) where r.run_id = ${run.id} and r.row_no = x.row_no`.execute(trx);
  // Rows of the other sheets were only kept in case a person wanted them.
  await trx.deleteFrom('import_row').where('run_id', '=', run.id).where('parsed', 'is', null).execute();
  const { signature } = stored.sheets[stored.sheet]!;
  if (run.layout !== 'bank') {
    const mapping = JSON.stringify(stored.mapping);
    await trx.insertInto('import_mapping').values({ organization_id: org, layout: run.layout, signature, mapping }).onConflict((oc) => oc.columns(['organization_id', 'layout', 'signature']).doUpdateSet({ mapping, updated_at: new Date() })).execute();
  }
  stored.done = { rows: rows.length, errors: rows.filter((r) => r.errors.length).length, counts, effect };
  await audit(trx, org, actor, { action: 'import.committed', entityType: 'import_run', entityId: run.id, diff: Object.fromEntries(DECISIONS.map((d) => [d, [null, counts[d]]])) });
  return trx.updateTable('import_run').set({ status: 'committed', finished_at: new Date(), mapping: JSON.stringify(stored) }).where('id', '=', run.id).returningAll().executeTakeFirstOrThrow();
}

/** Takes a whole run back, or nothing: a receipt somebody changed since, or one in a frozen proof, stops it. */
export async function undoRun(trx: Db, actor: Actor, old: RunRow): Promise<RunRow> {
  const run = await lockRun(trx, old, 'committed');
  const org = run.organization_id;
  const rows = (await trx.selectFrom('import_row').select(['row_no', 'result']).where('run_id', '=', run.id).where('result', 'is not', null).orderBy('row_no').execute()).map((r) => ({ rowNo: r.row_no, ...(r.result as Result) }));
  if (!rows.length) throw new Problem(409, 'import-too-old', 'Diese Übernahme lässt sich nicht mehr zurücknehmen.', 'Die Zeilen der Datei werden nach 90 Tagen gelöscht. Ändere oder lösche die Belege einzeln.');
  // Nobody changes the receipts between the check and the undo.
  const ids = rows.flatMap((r) => r.receiptId ?? []);
  if (ids.length) await trx.selectFrom('receipt').select('id').where('id', 'in', ids).orderBy('id').forNoKeyUpdate().execute();
  const now = await hashes(trx, org, ids, rows.flatMap((r) => r.incomeId ?? []));
  for (const r of rows) {
    const id = (r.receiptId ?? r.incomeId)!;
    // Deleted by hand: nothing is left to take back.
    if (!now.has(id)) continue;
    if (r.receiptId) await assertNotInProof(trx, { receiptId: id });
    if (now.get(id) === r.hash) continue;
    const receipt = r.receiptId ? await trx.selectFrom('receipt').select(['own_no', 'kind']).where('id', '=', id).executeTakeFirst() : undefined;
    const name = receipt?.own_no && !(receipt.kind === 'staff' && hidesStaff(actor)) ? receipt.own_no : '–';
    throw new Problem(409, 'import-used', 'Seit der Übernahme wurde etwas geändert.', `Zuerst betroffen ist Zeile ${lineNo(r.rowNo)} der Datei, Beleg ${name}. Es wurde nichts zurückgenommen. Ändere oder lösche die Belege einzeln.`, { row: lineNo(r.rowNo), ...(r.receiptId ? { receiptId: id } : { incomeId: id }) });
  }
  for (const r of rows.reverse()) {
    if (!now.has((r.receiptId ?? r.incomeId)!)) continue;
    if (r.incomeId) await removeIncome(trx, actor, r.incomeId);
    else if (r.before) await saveReceipt(trx, actor, { id: r.receiptId!, fields: r.before });
    else await removeReceipt(trx, actor, r.receiptId!);
  }
  await trx.updateTable('import_row').set({ result: null }).where('run_id', '=', run.id).execute();
  await audit(trx, org, actor, { action: 'import.undone', entityType: 'import_run', entityId: run.id, diff: { status: ['committed', 'undone'] } });
  return trx.updateTable('import_run').set({ status: 'undone', finished_at: new Date() }).where('id', '=', run.id).returningAll().executeTakeFirstOrThrow();
}

export async function dropRun(trx: Db, actor: Actor, old: RunRow) {
  const run = await lockRun(trx, old, 'preview');
  await trx.deleteFrom('import_run').where('id', '=', run.id).execute();
  await audit(trx, run.organization_id, actor, { action: 'import.discarded', entityType: 'import_run', entityId: run.id });
}

// ---------- Answers ----------

/** An agent gets figures; names of files, headers and cost centres can name persons. */
export async function runDtos(db: Db, actor: Actor, runs: readonly RunRow[]): Promise<ImportRun[]> {
  const open = runs.filter((r) => !storedOf(r).done).map((r) => r.id);
  const found = open.length
    ? await db.selectFrom('import_row').select(['run_id', 'decision']).select((eb) => [eb.fn.countAll<number>().as('n'), sql<number>`count(*) filter (where errors <> '[]')`.as('errors')]).where('run_id', 'in', open).where('parsed', 'is not', null).groupBy(['run_id', 'decision']).execute()
    : [];
  return runs.map((r) => {
    const own = found.filter((f) => f.run_id === r.id);
    const n = (d: Decision) => Number(own.find((f) => f.decision === d)?.n ?? 0);
    const { done } = storedOf(r);
    const counts = done?.counts ?? { new: n('new'), match: n('match'), income: n('income'), skip: n('skip') };
    return {
      id: r.id, layout: r.layout, fileName: isAgent(actor) ? '' : r.file_name, status: r.status, rows: done?.rows ?? own.reduce((sum, f) => sum + Number(f.n), 0), errors: done?.errors ?? own.reduce((sum, f) => sum + Number(f.errors), 0),
      counts, createdAt: r.created_at.toISOString(), finishedAt: r.finished_at?.toISOString() ?? null,
    };
  });
}

/** Values of a column, the most used first. */
function used(values: readonly string[]) {
  const n = new Map<string, number>();
  for (const v of values) if (v) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([v]) => v).slice(0, 500);
}

export async function previewDto(db: Db, actor: Actor, run: RunRow): Promise<ImportPreview> {
  const stored = storedOf(run);
  const [head] = await runDtos(db, actor, [run]);
  const lines = await planLines(db, run.organization_id);
  const rows = run.status === 'preview' ? (await inSheet(db, run.id, stored.sheet).where('parsed', 'is not', null).execute()).map(planned) : [];
  const effect = run.status === 'preview' ? (await effectOf(db, run.organization_id, run.layout, rows, await orgToday(db, run.organization_id))).effect : run.status === 'committed' ? (stored.done?.effect ?? []) : [];
  const header = headerOf(stored);
  const centre = run.layout === 'datev' ? 8 : header.indexOf(stored.mapping.columns?.costCentre ?? '');
  const same = run.status === 'preview' ? await sameFile(db, run) : undefined;
  const order = [...lines.keys()];
  const closed = isAgent(actor);
  return {
    ...head!, sheets: stored.sheets.length > 1 && !closed ? stored.sheets.map((s) => s.name) : [], header: closed ? [] : header,
    mapping: closed ? {} : { ...(stored.sheets.length > 1 && { sheet: stored.sheets[stored.sheet]!.name }), ...stored.mapping }, mappingFrom: stored.from,
    accounts: run.layout === 'datev' && !closed ? used(rows.flatMap((r) => [r.cells[3]!, r.cells[4]!])) : [], costCentres: closed || centre < 0 ? [] : used(rows.map((r) => r.cells[centre] ?? '')).filter((c) => c.length <= 40),
    sameFile: same ? { id: same.id, at: same.finished_at!.toISOString() } : null,
    // A line that was deleted since has no name any more.
    effect: effect.filter((e) => lines.has(e.lineId)).sort((a, b) => order.indexOf(a.lineId) - order.indexOf(b.lineId)).map((e) => ({ ...e, project: lines.get(e.lineId)!.project, line: lines.get(e.lineId)!.label })),
    lines: [...lines.values()].map(({ id, projectId, project, label, kind, funders }) => ({ id, projectId, project, label, kind, funders: funders.length > 1 ? funders : [] })),
  };
}

const unreadable = sql<boolean>`errors <> '[]'::jsonb`;
const rowErrors = (errors: readonly RowError[], lang: UiLang) => errors.map((e) => ({ column: e.column, message: msg(lang, `import.error.${e.code}`) }));

async function rowDtos(db: Db, actor: Actor, run: RunRow, page: readonly Selectable<ImportRowTable>[], lang: UiLang): Promise<ImportRowDto[]> {
  const org = run.organization_id;
  const today = await orgToday(db, org);
  const lines = await planLines(db, org);
  const preview = run.status === 'preview';
  const written = new Map(page.map((r) => [r.row_no, (r.result as Result | null)?.receiptId]));
  // In a preview the rows before this page matter too: they can be the first of two equal receipts.
  const points = preview
    ? (await effectOf(db, org, run.layout, (await inSheet(db, run.id, storedOf(run).sheet).where('parsed', 'is not', null).where('decision', 'in', ['new', 'match']).execute()).map(planned), today)).points
    : new Map<number, never[]>();
  const now = preview ? new Map() : await pointsFor(db, org, [...written.values()].filter((x) => x !== undefined), today);
  const existing = preview ? await existingFor(db, org, page.map((r) => r.parsed as Parsed)) : new Map<number, Existing[]>();
  const closed = (kind: string) => kind === 'staff' && hidesStaff(actor);
  return page.map((row) => {
    const { parsed: p, errors, decision, matchId } = planned(row);
    const base = { rowNo: lineNo(row.row_no), decision, errors: rowErrors(errors, lang), hint: p.documentOn ? ('document_date' as const) : null, matchId: written.get(row.row_no) ?? matchId };
    // Single staff costs stay hidden from whoever may not see them, here too.
    if (closed(p.kind)) return { ...base, hint: null, ownNo: null, payee: null, reason: null, day: null, amountCents: null, projectId: null, lineId: null, fundingId: null, shares: [], candidates: [], points: [] };
    const target = decision === 'income' ? p.income : p.shares.length === 1 ? p.shares[0]! : null;
    return {
      ...base, ownNo: p.ownNo, payee: p.payee, reason: p.reason, day: p.paidOn ?? p.documentOn, amountCents: p.amountCents !== null && run.layout === 'bank' ? -p.amountCents : p.amountCents, projectId: target?.projectId ?? null, lineId: target?.lineId ?? null, fundingId: decision === 'income' ? (p.income?.fundingId ?? null) : null,
      shares: p.shares.flatMap((s) => { const l = lines.get(s.lineId); return l ? [{ lineId: s.lineId, project: l.project, line: l.label, cents: s.cents }] : []; }),
      candidates: errors.length ? [] : candidatesFor(run.layout, p, existing).filter((c) => !closed(c.kind)).slice(0, 10).map((c) => ({ id: c.id, ownNo: c.own_no, payee: c.payee, paidOn: c.paid_on, amountCents: c.amount_cents })),
      points: points.get(row.row_no) ?? now.get(base.matchId) ?? [],
    };
  });
}

export async function rowPage(db: Db, actor: Actor, run: RunRow, lang: UiLang, q: { decision?: Decision; errors?: 'true'; cursor?: string; limit: number }) {
  const { sheet } = storedOf(run);
  const after = q.cursor === undefined ? 0 : Number(q.cursor);
  if (!Number.isInteger(after) || after < 0 || after > SHEET) throw field('cursor', 'Diese Stelle der Liste gibt es nicht.');
  let query = inSheet(db, run.id, sheet).where('parsed', 'is not', null).where('row_no', '>', sheet * SHEET + after).limit(q.limit + 1);
  if (q.decision) query = query.where('decision', '=', q.decision);
  if (q.errors) query = query.where(unreadable);
  const rows = await query.execute();
  const page = rows.slice(0, q.limit);
  return { items: page.length ? await rowDtos(db, actor, run, page, lang) : [], nextCursor: rows.length > q.limit ? String(lineNo(page.at(-1)!.row_no)) : null };
}
export const oneRow = async (db: Db, actor: Actor, run: RunRow, rowNo: number, lang: UiLang) => (await rowPage(db, actor, run, lang, { cursor: String(rowNo - 1), limit: 1 })).items[0]!;

/** Text for a spreadsheet: a cell that would start a formula gets an apostrophe in front. */
const csvCell = (s: string) => {
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?[\d.,]+$/.test(s) ? `'${s}` : s;
  return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
/** The rows that cannot be read, with their number, the reason and the cells as they stand in the file. */
export async function errorsCsv(db: Db, actor: Actor, run: RunRow, lang: UiLang) {
  const stored = storedOf(run);
  const header = headerOf(stored);
  const rows = await inSheet(db, run.id, stored.sheet).where(unreadable).execute();
  const out = [[msg(lang, 'import.csv.row'), msg(lang, 'import.csv.why'), ...header], ...rows.map(planned).map((r) => [
    String(lineNo(r.rowNo)), rowErrors(r.errors, lang).map((e) => (e.column ? `${e.column}: ${e.message}` : e.message)).join(' '), ...(r.parsed?.kind === 'staff' && hidesStaff(actor) ? [] : header.map((_, i) => r.cells[i] ?? '')),
  ])];
  return `\ufeff${out.map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`;
}
