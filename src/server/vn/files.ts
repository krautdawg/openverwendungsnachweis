import type { Selectable } from 'kysely';
import type { Db, FileTable } from '../db.ts';
import { putBlob } from '../files/store.ts';
import { notFound, Problem } from '../http/problem.ts';
import { assertCanAdd } from '../limits.ts';
import type { Actor } from '../policy.ts';
import { hidesStaff, inScope, openReceipt, projectScope } from './access.ts';
import { mayExport } from './projectExport.ts';

/** What a file is, by its first bytes: the name and the type the browser sends prove nothing. */
const KINDS: { mime: string; is: (b: Buffer) => boolean }[] = [
  { mime: 'application/pdf', is: (b) => b.subarray(0, 1024).includes('%PDF-') },
  { mime: 'image/jpeg', is: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', is: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/webp', is: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  // An e-invoice as an attachment: kept and downloaded, never shown inline or read.
  { mime: 'application/xml', is: (b) => /^\ufeff?\s*<\?xml\s/.test(b.subarray(0, 512).toString('utf8')) },
];

/**
 * Stores a paper of a project: a notice, a bill, a proof of payment, a finished document (`made`: by the app itself).
 * It opens only through GET /grant-files/:id, which asks the project or receipt it hangs on.
 * Only uploads ask for the storage limit: a full storage must never stop a proof or the papers of a project.
 */
export async function storeGrantFile(trx: Db, actor: Actor, f: { name: string; bytes: Buffer; made?: string } | { name: string; blob: { sha: string; size: number }; made: string }): Promise<Selectable<FileTable>> {
  const mime = f.made ?? ('bytes' in f ? KINDS.find((k) => k.is(f.bytes))?.mime : undefined);
  if (!mime) throw new Problem(415, 'file-kind', 'Diese Art von Datei geht hier nicht.', 'Es gehen PDF, JPEG, PNG, WebP und XML-Rechnungen.');
  const size = 'bytes' in f ? f.bytes.length : f.blob.size;
  if (!f.made) await assertCanAdd(trx, actor.organizationId, 'file', size);
  const sha256 = 'bytes' in f ? await putBlob(f.bytes) : f.blob.sha;
  return trx.insertInto('file').values({
    organization_id: actor.organizationId, folder_id: null, person_id: null, purpose: 'grants', sha256, size_bytes: size, mime_type: mime, name: f.name.slice(0, 255), retention_class: 'document', retain_until: null, uploaded_by: actor.userId,
  }).returningAll().executeTakeFirstOrThrow();
}

/** The file for someone who may see what it hangs on; else 404. A paper of a salary needs the right to single staff costs. */
export async function openGrantFile(db: Db, actor: Actor, id: string): Promise<Selectable<FileTable>> {
  const f = await db.selectFrom('file').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).where('purpose', '=', 'grants').executeTakeFirst();
  const scope = await projectScope(db, actor, 'read');
  if (!f) throw notFound('Datei');
  const receipts = await db.selectFrom('receipt_file as rf').innerJoin('receipt as r', 'r.id', 'rf.receipt_id').select(['r.id', 'r.kind']).where('rf.file_id', '=', id).execute();
  for (const r of receipts) {
    if (r.kind === 'staff' && hidesStaff(actor)) continue;
    if (await openReceipt(db, actor, r.id).then(() => true, () => false)) return f;
  }
  const projects = [
    ...(await db.selectFrom('funding_letter as l').innerJoin('funding as f', 'f.id', 'l.funding_id').select('f.project_id').where('l.file_id', '=', id).execute()),
    ...(await db.selectFrom('income').select('project_id').where('file_id', '=', id).execute()),
  ];
  if (projects.some((p) => inScope(scope, p.project_id))) return f;
  // A frozen proof lists every payment: with staff costs in it, it is closed to whoever may not see single ones.
  const proofs = await db.selectFrom('proof as p').innerJoin('funding as f', 'f.id', 'p.funding_id').select(['p.id', 'f.project_id']).where((eb) => eb.or([eb('p.pdf_file_id', '=', id), eb('p.xlsx_file_id', '=', id)])).execute();
  for (const p of proofs) {
    if (!inScope(scope, p.project_id)) continue;
    if (hidesStaff(actor) && (await proofHasStaff(db, p.id))) throw staffHidden();
    return f;
  }
  // The finished export of a project: for whoever may ask for one.
  const job = await db.selectFrom('job').select('params').where('result_file_id', '=', id).where('kind', '=', 'project_export').executeTakeFirst();
  const projectId = (job?.params as { projectId?: string } | undefined)?.projectId;
  if (projectId) {
    await mayExport(db, actor, projectId);
    return f;
  }
  throw notFound('Datei');
}

export const proofHasStaff = async (db: Db, proofId: string) => !!(await db.selectFrom('proof_row as x').innerJoin('receipt as r', 'r.id', 'x.receipt_id').select('x.id').where('x.proof_id', '=', proofId).where('r.kind', '=', 'staff').executeTakeFirst());
export const staffHidden = () => new Problem(403, 'staff-hidden', 'In diesem Dokument stehen einzelne Personalkosten.', 'Deine Rolle sieht davon nur die Summe der Position. Bitte die Kassenführung um das Dokument.');
