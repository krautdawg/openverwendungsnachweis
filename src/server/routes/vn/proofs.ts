import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { idParams } from '../../../shared/vn/common.ts';
import { bySource, correctInput, filedInput, freezeInput, outcomeInput, proof, proofInput, proofPatch, proofRow } from '../../../shared/vn/proofs.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import type { XlsxCell } from '../../exports/xlsx.ts';
import { getBlob } from '../../files/store.ts';
import { assertIfMatch, setETag } from '../../http/concurrency.ts';
import { sendFile } from '../../http/upload.ts';
import { sendCsv } from '../../pdf/vn/csv.ts';
import { renderProof } from '../../pdf/vn/proof.ts';
import { proofSheet, XLSX } from '../../pdf/vn/sheet.ts';
import { documentName, isGrant, sourceName } from '../../pdf/vn/words.ts';
import { requireStepUp, type Actor } from '../../policy.ts';
import { hidesStaff, openFundingRow, openRow, requireOffice } from '../../vn/access.ts';
import { proofHasStaff, staffHidden } from '../../vn/files.ts';
import { changeDraft, correctProof, createProof, deleteDraft, fileProof, freezeProof, hasStaff, loadProof, proofDto, proofRowDto, setOutcome, unfreezeProof } from '../../vn/proofs.ts';
import { inOneGo } from '../../vn/receipts.ts';

/** Proofs of use (design §2 and §3.6, lane l4). The app fills in and calculates; freezing, filing and signing is up to a person. */
const tags = ['proofs'];

export const proofsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  /** The proof as the page shows it, after a step or as it stands. */
  async function answer(actor: Actor, id: string) {
    const { row, funding } = await openFundingRow(db, actor, 'proof', id);
    return proofDto(db, actor, await loadProof(db, row, funding));
  }
  /** A step of the office on one proof: right, transaction, then the proof as it stands now. */
  async function step(actor: Actor, id: string, work: (trx: Db) => Promise<unknown>) {
    await openFundingRow(db, actor, 'proof', id, 'write');
    await inOneGo(db, work);
    return answer(actor, id);
  }
  /** PDF or XLSX: the stored file of a frozen proof, else a draft made now. Refused to whoever may not see single salaries in it. */
  async function documentOf(actor: Actor, id: string, ending: 'pdf' | 'xlsx') {
    const { row, funding } = await openFundingRow(db, actor, 'proof', id);
    const mime_type = ending === 'pdf' ? 'application/pdf' : XLSX;
    let file: { name: string; mime_type: string };
    let bytes: Buffer;
    if (row.frozen_at) {
      if (hidesStaff(actor) && (await proofHasStaff(db, id))) throw staffHidden();
      const f = await db.selectFrom('file').select(['name', 'sha256']).where('id', '=', (ending === 'pdf' ? row.pdf_file_id : row.xlsx_file_id)!).executeTakeFirstOrThrow();
      file = { name: f.name, mime_type };
      bytes = await getBlob(f.sha256);
    } else {
      const m = await loadProof(db, row, funding);
      if (hidesStaff(actor) && hasStaff(m)) throw staffHidden();
      file = { name: documentName(m, ending), mime_type };
      bytes = ending === 'pdf' ? await renderProof(m, null) : proofSheet(m, null);
    }
    await audit(db, actor.organizationId, actor, { action: 'proof.exported', entityType: 'proof', entityId: id, diff: { format: ending, draft: !row.frozen_at } });
    return { file, bytes };
  }

  app.get('/fundings/:id/proofs', { schema: { tags, summary: 'Nachweise einer Förderung, neueste zuerst', params: idParams, response: { 200: z.array(proofRow) } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'funding', req.params.id);
    const rows = await db.selectFrom('proof').selectAll().where('funding_id', '=', req.params.id).orderBy('created_at', 'desc').orderBy('version', 'desc').execute();
    return rows.map((p) => proofRowDto(p, actor));
  });

  app.post('/fundings/:id/proofs', { schema: { tags, summary: 'Entwurf eines Nachweises anlegen', params: idParams, body: proofInput, response: { 201: proof } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const funding = await openRow(db, actor, 'funding', req.params.id, 'write');
    const { id } = await inOneGo(db, (trx) => createProof(trx, actor, funding, req.body));
    reply.status(201);
    return answer(actor, id);
  });

  app.get('/proofs/:id', { schema: { tags, summary: 'Nachweis mit Zahlen, Hinweisen und offenen Punkten', params: idParams, response: { 200: proof } } }, async (req, reply) => {
    const p = await answer(requireActor(req), req.params.id);
    setETag(reply, p.recordVersion);
    return p;
  });

  app.patch('/proofs/:id', { schema: { tags, summary: 'Entwurf ändern: Sachbericht, Erläuterungen, gelesene Hinweise (If-Match)', params: idParams, body: proofPatch, response: { 200: proof } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const p = await step(actor, req.params.id, (trx) => changeDraft(trx, actor, req.params.id, req.body, (current) => assertIfMatch(req, current)));
    setETag(reply, p.recordVersion);
    return p;
  });

  app.get('/proofs/:id.pdf', { schema: { tags, summary: 'Nachweis als PDF, bis zum Festschreiben ein Entwurf', params: idParams } }, async (req, reply) => {
    const { file, bytes } = await documentOf(requireActor(req), req.params.id, 'pdf');
    return sendFile(reply, file, bytes);
  });

  app.get('/proofs/:id.xlsx', { schema: { tags, summary: 'Nachweis als XLSX, bis zum Festschreiben ein Entwurf', params: idParams } }, async (req, reply) => {
    const { file, bytes } = await documentOf(requireActor(req), req.params.id, 'xlsx');
    return sendFile(reply, file, bytes);
  });

  // Sums of the lines only, so a salary never shows here.
  app.get('/proofs/:id/transfer.csv', { schema: { tags, summary: 'Zahlen zum Übertragen in ein Formular oder Portal als CSV', params: idParams } }, async (req, reply) => {
    const actor = requireActor(req);
    const { row, funding } = await openFundingRow(db, actor, 'proof', req.params.id);
    const m = await loadProof(db, row, funding);
    const line = (part: string, label: string, planned: number | null, actual: number): XlsxCell[] => [part, label, planned === null ? null : { cents: planned }, { cents: actual }, planned === null ? null : { cents: actual - planned }];
    const of = (kind: 'expense' | 'income') => m.lines.filter((l) => l.kind === kind);
    const sum = (kind: 'expense' | 'income') => (m.plan ? of(kind).reduce((n, l) => n + (l.plannedCents ?? 0), 0) : null);
    await audit(db, actor.organizationId, actor, { action: 'proof.exported', entityType: 'proof', entityId: row.id, diff: { format: 'csv', draft: !row.frozen_at } });
    return sendCsv(reply, documentName({ ...m, layout: { ...m.layout, kind: 'form' } }, 'csv'), [
      [`Bereich${row.frozen_at ? '' : ' (Entwurf)'}`, 'Position', 'Bewilligt', 'Tatsächlich', 'Abweichung'],
      ...of('expense').map((l) => line('Ausgaben', l.label, l.plannedCents, l.actualCents)), line('Ausgaben', 'Zusammen', sum('expense'), m.expenses),
      ...of('income').map((l) => line('Einnahmen', l.label, l.plannedCents, l.actualCents)), line('Einnahmen', 'Zusammen', sum('income'), m.income),
      ...bySource(m.lines).map((g) => line('Einnahmen nach Herkunft', sourceName(g.source, isGrant(funding.funder_kind)), g.plannedCents, g.actualCents)),
      ['Differenz', 'Einnahmen minus Ausgaben', null, { cents: m.income - m.expenses }],
    ]);
  });

  app.post('/proofs/:id/freeze', { schema: { tags, summary: 'Nachweis festschreiben', params: idParams, body: freezeInput, response: { 200: proof } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    requireStepUp(actor);
    return step(actor, req.params.id, (trx) => freezeProof(trx, actor, req.params.id, req.body.figuresHash));
  });

  app.post('/proofs/:id/unfreeze', { schema: { tags, summary: 'Zurück zum Entwurf, solange er nicht eingereicht ist', params: idParams, body: z.object({}).optional(), response: { 200: proof } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    return step(actor, req.params.id, (trx) => unfreezeProof(trx, actor, req.params.id));
  });

  app.post('/proofs/:id/file', { schema: { tags, summary: 'Eintragen, wann und wie der Nachweis eingereicht wurde', params: idParams, body: filedInput, response: { 200: proof } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    requireStepUp(actor);
    return step(actor, req.params.id, (trx) => fileProof(trx, actor, req.params.id, req.body));
  });

  app.post('/proofs/:id/correct', { schema: { tags, summary: 'Korrektur eines eingereichten Nachweises beginnen', params: idParams, body: correctInput, response: { 201: proof } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    requireStepUp(actor);
    await openFundingRow(db, actor, 'proof', req.params.id, 'write');
    const { id } = await inOneGo(db, (trx) => correctProof(trx, actor, req.params.id, req.body.reason));
    reply.status(201);
    return answer(actor, id);
  });

  app.put('/proofs/:id/outcome', { schema: { tags, summary: 'Ergebnis der Prüfung eintragen', params: idParams, body: outcomeInput, response: { 200: proof } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    return step(actor, req.params.id, (trx) => setOutcome(trx, actor, req.params.id, req.body.on, req.body.text));
  });

  app.delete('/proofs/:id', { schema: { tags, summary: 'Entwurf löschen', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    await openFundingRow(db, actor, 'proof', req.params.id, 'write');
    await inOneGo(db, (trx) => deleteDraft(trx, actor, req.params.id));
    return reply.status(204).send(null);
  });
};
