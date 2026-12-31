import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import type { XlsxCell } from '../exports/xlsx.ts';
import { zipWriter } from '../exports/zip.ts';
import { getBlob, putBlobParts, sha256Of } from '../files/store.ts';
import { Problem } from '../http/problem.ts';
import { JobError, type JobContext } from '../jobs/job.ts';
import { csvOf } from '../pdf/vn/csv.ts';
import type { Actor } from '../policy.ts';
import { hidesStaff, openProject, requireOffice } from './access.ts';
import { staffHidden, storeGrantFile } from './files.ts';
import { figuresOf } from './figures.ts';

/** Everything of a project may leave the house: the office, and whoever sees single salaries if there are any. Asked by the route and again when the job runs. */
export async function mayExport(db: Db, actor: Actor, projectId: string) {
  requireOffice(actor);
  const project = await openProject(db, actor, projectId, 'write');
  if (hidesStaff(actor)) {
    const staff = await db.selectFrom('allocation as a').innerJoin('receipt as r', 'r.id', 'a.receipt_id').select('r.id').where('a.project_id', '=', projectId).where('r.kind', '=', 'staff').limit(1).executeTakeFirst();
    if (staff) throw staffHidden();
  }
  return project;
}

const day = (d: string | Date | null): XlsxCell => (d ? { date: (typeof d === 'string' ? d : d.toISOString()).slice(0, 10) } : null);
const euro = (c: number | null): XlsxCell => (c === null ? null : { cents: c });
const STATE = { open: 'offen', counted: 'gezählt', left_out: 'weggelassen' } as const;
const BASIS = { gross: 'mit Umsatzsteuer', net: 'ohne Umsatzsteuer' } as const;
const ROLE = { bill: 'Rechnung', payment: 'Zahlungsnachweis', other: 'Anlage' } as const;
const REASON = { period: 'Zahltag außerhalb des Zeitraums', duplicate: 'kein doppelter Beleg', invoice: 'mehr als die Rechnung', payment: 'Zahlungsnachweis fehlt' } as const;
const RULE = { period: 'Zeitraum', overrun: 'Positionen überziehen', proof_due: 'Nachweis abgeben', interim: 'Zwischennachweis', spend: 'Auszahlung ausgeben', inventory: 'Inventarliste', retention: 'Unterlagen aufbewahren', layout: 'Form des Nachweises' } as const;

interface Paper { folder: string; name: string; sha256: string; belongs: string }

/** The lists of the project as CSV, and which stored files belong to it. Read in one snapshot, so the lists agree with each other. */
async function listsOf(db: Db, projectId: string) {
  const own = db.selectFrom('allocation').select('receipt_id').where('project_id', '=', projectId);
  const receipts = await db.selectFrom('receipt').selectAll().where('id', 'in', own).orderBy('paid_on', (o) => o.asc().nullsLast()).orderBy('own_no', (o) => o.asc().nullsLast()).orderBy('id').execute();
  const reasons = await db.selectFrom('receipt_reason as x').leftJoin('funding as f', 'f.id', 'x.funding_id').select(['x.receipt_id', 'x.rule', 'x.reason', 'f.funder']).where('x.receipt_id', 'in', own).where((eb) => eb.or([eb('x.funding_id', 'is', null), eb('f.project_id', '=', projectId)])).orderBy('x.id').execute();
  const shares = await db.selectFrom('allocation as a').innerJoin('budget_line as l', 'l.id', 'a.line_id').select(['a.receipt_id', 'a.project_id', 'a.cents', 'a.basis', 'a.share_bp', 'l.label', 'l.position']).where('a.receipt_id', 'in', own).orderBy('l.position').execute();
  const incomes = await db.selectFrom('income as i').innerJoin('budget_line as l', 'l.id', 'i.line_id').leftJoin('funding as f', 'f.id', 'i.funding_id').leftJoin('file as x', 'x.id', 'i.file_id').select(['i.received_on', 'i.cents', 'i.payer', 'i.reason', 'i.spent_on', 'l.label', 'f.funder', 'x.name as file', 'x.sha256']).where('i.project_id', '=', projectId).orderBy('i.received_on').orderBy('i.id').execute();
  const plan = await db.selectFrom('plan_amount as a').innerJoin('plan_version as v', 'v.id', 'a.plan_version_id').innerJoin('budget_line as l', 'l.id', 'a.line_id').select(['v.version', 'v.approved_on', 'v.note', 'l.kind', 'l.label', 'a.cents']).where('v.project_id', '=', projectId).orderBy('v.version').orderBy('l.kind').orderBy('l.position').execute();
  const rules = await db.selectFrom('funding_condition as c').innerJoin('funding as f', 'f.id', 'c.funding_id').leftJoin('funding_letter as l', 'l.id', 'c.letter_id').select(['f.funder', 'c.key', 'c.value', 'c.template', 'c.place', 'c.confirmed_at', 'c.replaced_at', 'l.letter_on']).where('f.project_id', '=', projectId).orderBy('f.id').orderBy('c.key').orderBy('c.created_at').execute();
  const letters = await db.selectFrom('funding_letter as l').innerJoin('funding as f', 'f.id', 'l.funding_id').innerJoin('file as x', 'x.id', 'l.file_id').select(['f.funder', 'l.letter_on', 'x.name', 'x.sha256']).where('f.project_id', '=', projectId).orderBy('l.letter_on').execute();
  const proofs = await db.selectFrom('proof as p').innerJoin('funding as f', 'f.id', 'p.funding_id').leftJoin('file as a', 'a.id', 'p.pdf_file_id').leftJoin('file as b', 'b.id', 'p.xlsx_file_id')
    .select((eb) => ['f.funder', 'p.kind', 'p.from_on', 'p.to_on', 'p.version', 'p.correction_reason', 'p.frozen_at', 'p.filed_on', 'p.filed_how', 'p.outcome_on', 'p.outcome', 'p.sha256', 'a.name as pdf', 'a.sha256 as pdfSha', 'b.name as xlsx', 'b.sha256 as xlsxSha',
      eb.selectFrom('proof_row as r').select((e) => e.fn.sum<number>('r.cents').as('n')).whereRef('r.proof_id', '=', 'p.id').where('r.side', '=', 'expense').as('expenses')]).where('f.project_id', '=', projectId).orderBy('f.id').orderBy('p.created_at').execute();
  const files = await db.selectFrom('receipt_file as rf').innerJoin('file as x', 'x.id', 'rf.file_id').innerJoin('receipt as r', 'r.id', 'rf.receipt_id').select(['rf.receipt_id', 'rf.role', 'r.own_no', 'x.name', 'x.sha256']).where('rf.receipt_id', 'in', own).orderBy('r.own_no').execute();
  const figures = await figuresOf(db, projectId);

  const no = (r: { own_no: string | null; id: string }) => r.own_no ?? r.id;
  const lists: Record<string, XlsxCell[][]> = {
    'belege.csv': [
      ['Beleg', 'Kennung', 'Stand', 'Zahlung', 'Empfänger', 'Grund', 'Rechnungsnummer', 'Rechnung vom', 'Leistung von', 'Leistung bis', 'Zahlbetrag', 'davon netto', 'Rechnung gesamt', 'Zahlungsnachweis', 'Stück', 'Standort', 'Bindung bis', 'Warum weggelassen', 'Begründungen', 'Aufteilung', 'Notiz'],
      ...receipts.map((r) => [
        r.own_no, r.id, STATE[r.state], day(r.paid_on), r.payee, r.reason, r.invoice_no, day(r.invoice_on), day(r.service_from), day(r.service_to), euro(r.amount_cents), euro(r.net_cents), euro(r.invoice_cents), r.payment_proof && { file: 'Datei', paper: 'Papier', statement: 'Kontoauszug' }[r.payment_proof],
        r.object_count, r.object_place, day(r.object_until), r.left_out_reason, reasons.filter((x) => x.receipt_id === r.id).map((x) => `${REASON[x.rule]}${x.funder ? ` (${x.funder})` : ''}: ${x.reason}`).join('; '), r.split_note, r.note,
      ]),
    ],
    // Shares of other projects only as one sum: they are none of this funder's business.
    'aufteilung.csv': [
      ['Beleg', 'Kennung', 'Position', 'Betrag', 'Umsatzsteuer', 'Anteil in %', 'Stand', 'Anderswo zugeordnet'],
      ...receipts.flatMap((r) => shares.filter((s) => s.receipt_id === r.id && s.project_id === projectId).map((s) => [
        no(r), r.id, s.label, euro(s.cents), BASIS[s.basis], s.share_bp === null ? null : { cents: s.share_bp }, STATE[r.state], euro(shares.filter((x) => x.receipt_id === r.id && x.project_id !== projectId).reduce((n, x) => n + x.cents, 0)),
      ])),
      ['Gezählt zusammen', null, null, euro(figures.expenses)],
    ],
    'einnahmen.csv': [['Eingang', 'Position', 'Betrag', 'Einzahler', 'Grund', 'Auszahlung von', 'Aufgebraucht am'], ...incomes.map((i) => [day(i.received_on), i.label, euro(i.cents), i.payer, i.reason, i.funder, day(i.spent_on)]), ['Zusammen', null, euro(figures.income)]],
    'plan.csv': [['Fassung', 'Bewilligt am', 'Art', 'Position', 'Betrag', 'Notiz'], ...plan.map((p) => [p.version, day(p.approved_on), p.kind === 'expense' ? 'Ausgabe' : 'Einnahme', p.label, euro(p.cents), p.note])],
    'regeln.csv': [['Förderer', 'Regel', 'Wert', 'Vorlage', 'Schreiben vom', 'Stelle', 'Abgeglichen am', 'Ersetzt am'], ...rules.map((c) => [c.funder, RULE[c.key], JSON.stringify(c.value), c.template, day(c.letter_on), c.place, day(c.confirmed_at), day(c.replaced_at)])],
    'nachweise.csv': [
      ['Förderer', 'Art', 'Von', 'Bis', 'Fassung', 'Grund der Korrektur', 'Festgeschrieben am', 'Ausgaben', 'Eingereicht am', 'Wie', 'Ergebnis vom', 'Ergebnis', 'Prüfsumme'],
      ...proofs.map((p) => [p.funder, p.kind === 'final' ? 'Schlussnachweis' : 'Zwischennachweis', day(p.from_on), day(p.to_on), p.version, p.correction_reason, day(p.frozen_at), p.frozen_at ? euro(Number(p.expenses ?? 0)) : 'Entwurf', day(p.filed_on), p.filed_how, day(p.outcome_on), p.outcome, p.sha256]),
    ],
  };
  const papers: Paper[] = [
    ...letters.map((l) => ({ folder: 'schreiben', name: `${l.letter_on} ${l.name}`, sha256: l.sha256, belongs: `Schreiben, ${l.funder}` })),
    ...files.map((f) => ({ folder: 'belege', name: `${f.own_no ?? f.receipt_id} ${ROLE[f.role]} ${f.name}`, sha256: f.sha256, belongs: `Beleg ${f.own_no ?? f.receipt_id}` })),
    ...incomes.flatMap((i) => (i.sha256 ? [{ folder: 'einnahmen', name: `${i.received_on} ${i.file}`, sha256: i.sha256, belongs: `Einnahme vom ${i.received_on}` }] : [])),
    ...proofs.flatMap((p) => [[p.pdf, p.pdfSha], [p.xlsx, p.xlsxSha]].flatMap(([name, sha256]) => (name && sha256 ? [{ folder: 'nachweise', name, sha256, belongs: `Nachweis, ${p.funder}` }] : []))),
  ];
  return { lists, papers };
}

/** Writes everything of one project as ZIP, one file at a time; `verzeichnis.csv` names every file with its SHA-256. */
async function writeProjectExport(db: Db, projectId: string, write: (part: Buffer) => Promise<void>, onProgress: (share: number) => Promise<void>) {
  const { lists, papers } = await db.transaction().setIsolationLevel('repeatable read').execute((trx) => listsOf(trx, projectId));
  // Without ZIP64 a ZIP holds 65,535 entries.
  if (papers.length > 65_000) throw new Problem(413, 'too-large', 'Der Export ist für diese Version zu groß (über 65.535 Dateien).');
  const out = zipWriter(write);
  const index: XlsxCell[][] = [['Datei', 'Gehört zu', 'Bytes', 'SHA-256']];
  const add = async (name: string, data: Buffer, belongs: string) => {
    index.push([name, belongs, data.length, sha256Of(data)]);
    await out.add({ name, data });
  };
  for (const [name, rows] of Object.entries(lists)) await add(name, csvOf(rows), 'Liste');
  const used = new Set<string>();
  for (const [i, p] of papers.entries()) {
    // Names come from people: no folders inside, and no two files with one name.
    // eslint-disable-next-line no-control-regex
    const clean = p.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(-180);
    let name = `${p.folder}/${clean}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${p.folder}/${n} ${clean}`;
    used.add(name.toLowerCase());
    // A stored file that is gone or damaged stops the export: an incomplete one would look complete.
    await add(name, await getBlob(p.sha256), p.belongs);
    if (i % 20 === 0) await onProgress(i / papers.length);
  }
  await out.add({ name: 'verzeichnis.csv', data: csvOf(index) });
  await out.end();
}

/** All papers of one project as ZIP (design §3.7); `job.params` holds `{projectId}`. Kept for seven days. */
export async function runProjectExport({ db, job, actor, progress, owned }: JobContext): Promise<{ fileId?: string }> {
  const { projectId } = job.params as { projectId?: string };
  if (!projectId) throw new JobError('Zu dieser Aufgabe fehlt das Vorhaben.');
  const project = await mayExport(db, actor, projectId);
  const blob = await putBlobParts((write) => writeProjectExport(db, projectId, write, (share) => progress(share * 0.9, 'Listen und Dateien werden gesammelt')));
  const name = `Unterlagen ${project.name}.zip`.replace(/[\\/:*?"<>|]/g, '-');
  return db.transaction().execute(async (trx) => {
    await owned(trx);
    // Someone may have deleted the project meanwhile: then nothing of it comes back.
    await trx.selectFrom('project').select('id').where('id', '=', projectId).forShare().executeTakeFirstOrThrow(() => new JobError('Das Vorhaben wurde inzwischen gelöscht.'));
    const f = await storeGrantFile(trx, actor, { name, blob, made: 'application/zip' });
    await trx.updateTable('file').set({ retention_class: 'temporary' }).where('id', '=', f.id).execute();
    await audit(trx, job.organization_id, actor, { action: 'project.export', entityType: 'project', entityId: projectId, diff: { sha256: [null, f.sha256], bytes: [null, f.size_bytes] } });
    return { fileId: f.id };
  });
}
