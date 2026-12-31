import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { idParams, page } from '../../../shared/vn/common.ts';
import { commitInput, importList, importMapping, importPreview, importQuery, importRowDto, importRowParams, importRowPatch, importRowQuery, importRows, importRun, sampleInput } from '../../../shared/vn/imports.ts';
import { requireActor } from '../../auth/session.ts';
import { acceptRawBytes, bytesOf, uploadName } from '../../http/upload.ts';
import { msg } from '../../lang/index.ts';
import { openRun, requireOffice } from '../../vn/access.ts';
import { assertSampleAllowed, commitRun, createRun, decideRow, dropRun, errorsCsv, oneRow, previewDto, remap, rowPage, runDtos, sampleFile, undoRun } from '../../vn/import/index.ts';
import { inOneGo } from '../../vn/receipts.ts';

/** Import of tables, bank statements and DATEV files (design §2 and §4). The file itself is never stored, only its rows, and those go after 90 days. */
const tags = ['imports'];

export const importsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  acceptRawBytes(app);

  app.get('/imports', { schema: { tags, summary: 'Eingelesene Dateien', querystring: z.object(page), response: { 200: importList } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor, 'read');
    const last = req.query.cursor ? await openRun(db, actor, req.query.cursor) : undefined;
    let q = db.selectFrom('import_run').selectAll().where('organization_id', '=', actor.organizationId).orderBy('created_at', 'desc').orderBy('id', 'desc').limit(req.query.limit + 1);
    if (last) q = q.where((eb) => eb(eb.refTuple('created_at', 'id'), '<', eb.selectFrom('import_run').select(['created_at', 'id']).where('id', '=', last.id).$asTuple('created_at', 'id')));
    const rows = await q.execute();
    const items = rows.slice(0, req.query.limit);
    return { items: await runDtos(db, actor, items), nextCursor: rows.length > items.length ? items.at(-1)!.id : null };
  });

  app.get('/imports/:id', { schema: { tags, summary: 'Eine eingelesene Datei mit Zuordnung und Wirkung', params: idParams, response: { 200: importPreview } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor, 'read');
    return previewDto(db, actor, await openRun(db, actor, req.params.id));
  });

  app.post('/imports', { schema: { tags, summary: 'Datei einlesen, erst nur als Vorschau (Rohbytes, Name in X-File-Name)', querystring: importQuery, response: { 201: importPreview } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const file = { name: uploadName(req, undefined), bytes: bytesOf(req.body) };
    const run = await inOneGo(db, (trx) => createRun(trx, actor, file, req.query.layout));
    reply.code(201);
    return previewDto(db, actor, run);
  });

  app.post('/imports/sample', { schema: { tags, summary: 'Beispieldatei einlesen, nur in der Demo oder ohne Belege', body: sampleInput, response: { 201: importPreview } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const run = await inOneGo(db, async (trx) => {
      await assertSampleAllowed(trx, actor.organizationId);
      return createRun(trx, actor, await sampleFile(trx, actor.organizationId, req.body.sample), req.body.sample);
    });
    reply.code(201);
    return previewDto(db, actor, run);
  });

  app.put('/imports/:id/mapping', { schema: { tags, summary: 'Zuordnung der Spalten ändern und neu rechnen', params: idParams, body: importMapping, response: { 200: importPreview } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const run = await openRun(db, actor, req.params.id);
    return previewDto(db, actor, await inOneGo(db, (trx) => remap(trx, actor, run, req.body)));
  });

  app.get('/imports/:id/rows', { schema: { tags, summary: 'Zeilen einer Datei mit Entscheidung', params: idParams, querystring: importRowQuery, response: { 200: importRows } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor, 'read');
    return rowPage(db, actor, await openRun(db, actor, req.params.id), req.uiLang, req.query);
  });

  app.get('/imports/:id/errors.csv', { schema: { tags, summary: 'Fehlerhafte Zeilen als CSV', params: idParams } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor, 'read');
    const csv = await errorsCsv(db, actor, await openRun(db, actor, req.params.id), req.uiLang);
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${msg(req.uiLang, 'import.csv.file')}"`).header('cache-control', 'private, no-store').send(csv);
  });

  app.patch('/imports/:id/rows/:rowNo', { schema: { tags, summary: 'Über eine Zeile entscheiden', params: importRowParams, body: importRowPatch, response: { 200: importRowDto } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const run = await openRun(db, actor, req.params.id);
    await inOneGo(db, (trx) => decideRow(trx, actor, run, req.params.rowNo, req.body));
    return oneRow(db, actor, run, req.params.rowNo, req.uiLang);
  });

  app.post('/imports/:id/commit', { schema: { tags, summary: 'Vorschau übernehmen', params: idParams, body: commitInput, response: { 200: importRun } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const run = await openRun(db, actor, req.params.id);
    return (await runDtos(db, actor, [await inOneGo(db, (trx) => commitRun(trx, actor, run, req.body.expected))]))[0]!;
  });

  app.post('/imports/:id/undo', { schema: { tags, summary: 'Übernahme zurücknehmen', params: idParams, body: z.object({}).optional(), response: { 200: importRun } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const run = await openRun(db, actor, req.params.id);
    return (await runDtos(db, actor, [await inOneGo(db, (trx) => undoRun(trx, actor, run))]))[0]!;
  });

  app.delete('/imports/:id', { schema: { tags, summary: 'Vorschau verwerfen', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const run = await openRun(db, actor, req.params.id);
    await inOneGo(db, (trx) => dropRun(trx, actor, run));
    return reply.code(204).send(null);
  });
};
