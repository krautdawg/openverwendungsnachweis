import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { flag, idParams } from '../../../shared/vn/common.ts';
import type { ConditionKey } from '../../../shared/vn/conditions.ts';
import { conditionAnswer, conditionInput, conditionList, conditionParams, confirmInput, letter, letterInput, letterPatch, templateDto, templateInput, type Letter } from '../../../shared/vn/grants.ts';
import { TEMPLATES } from '../../../shared/vn/templates.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import type { Actor } from '../../policy.ts';
import { acceptRawBytes, bytesOf, uploadName } from '../../http/upload.ts';
import { openFundingRow, openRow, projectScope, requireOffice, seesNames } from '../../vn/access.ts';
import { storeGrantFile } from '../../vn/files.ts';
import { checkedValue, conditionListOf, dropFiles, fillTemplate, letterOfFunding, replaceCondition } from '../../vn/projects.ts';
import { inOneGo, settleProject } from '../../vn/receipts.ts';
import { field, REFUSALS } from '../../vn/refusals.ts';

/** Letters, templates and rules (design §2, lane l1). */
const tags = ['projects'];

/** The letters of one funding, or one of them, newest first. */
async function lettersOf(db: Db, actor: Actor, fundingId: string, id?: string): Promise<Letter[]> {
  let q = db.selectFrom('funding_letter as l').leftJoin('file as f', 'f.id', 'l.file_id').select(['l.id', 'l.kind', 'l.letter_on', 'l.note', 'f.id as file_id', 'f.name', 'f.size_bytes']).where('l.funding_id', '=', fundingId);
  if (id) q = q.where('l.id', '=', id);
  return (await q.orderBy('l.letter_on', 'desc').orderBy('l.id', 'desc').execute()).map((l) => ({ id: l.id, fundingId, kind: l.kind, letterOn: l.letter_on, note: seesNames(actor) ? l.note : null, file: l.file_id ? { id: l.file_id, name: seesNames(actor) ? l.name! : '', sizeBytes: Number(l.size_bytes) } : null }));
}

export const conditionsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  acceptRawBytes(app);

  app.get('/fundings/:id/letters', { schema: { tags, summary: 'Schreiben zu einer Förderung', params: idParams, response: { 200: z.array(letter) } } }, async (req) => {
    const actor = requireActor(req);
    const { id } = await openRow(db, actor, 'funding', req.params.id);
    return lettersOf(db, actor, id);
  });

  app.post('/fundings/:id/letters', { schema: { tags, summary: 'Schreiben eintragen', params: idParams, body: letterInput, response: { 201: letter } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { id } = await openRow(db, actor, 'funding', req.params.id, 'write');
    const { kind, letterOn, note } = req.body;
    const row = await db.transaction().execute(async (trx) => {
      const l = await trx.insertInto('funding_letter').values({ organization_id: actor.organizationId, funding_id: id, kind, letter_on: letterOn, note: note ?? null }).returning('id').executeTakeFirstOrThrow();
      await audit(trx, actor.organizationId, actor, { action: 'letter.created', entityType: 'funding_letter', entityId: l.id, diff: { fundingId: [null, id], kind: [null, kind], letterOn: [null, letterOn] } });
      return l;
    });
    return reply.status(201).send((await lettersOf(db, actor, id, row.id))[0]!);
  });

  app.patch('/letters/:id', { schema: { tags, summary: 'Schreiben ändern', params: idParams, body: letterPatch, response: { 200: letter } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { row: l } = await openFundingRow(db, actor, 'funding_letter', req.params.id, 'write');
    const { kind, letterOn, note } = req.body;
    await db.transaction().execute(async (trx) => {
      const before = await trx.selectFrom('funding_letter').selectAll().where('id', '=', l.id).forNoKeyUpdate().executeTakeFirstOrThrow();
      const set = { kind, letter_on: letterOn, note };
      const diff = diffOf(before as unknown as Record<string, unknown>, set);
      if (!Object.keys(diff).length) return;
      await trx.updateTable('funding_letter').set(set).where('id', '=', l.id).execute();
      await audit(trx, actor.organizationId, actor, { action: 'letter.updated', entityType: 'funding_letter', entityId: l.id, diff });
    });
    return (await lettersOf(db, actor, l.funding_id, l.id))[0]!;
  });

  app.put('/letters/:id/file', { schema: { tags, summary: 'Datei eines Schreibens ablegen (Rohbytes, Name in X-File-Name)', params: idParams, response: { 200: letter } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { row: l } = await openFundingRow(db, actor, 'funding_letter', req.params.id, 'write');
    const name = uploadName(req, undefined);
    const bytes = bytesOf(req.body);
    await db.transaction().execute(async (trx) => {
      const before = await trx.selectFrom('funding_letter').select('file_id').where('id', '=', l.id).forNoKeyUpdate().executeTakeFirstOrThrow();
      const f = await storeGrantFile(trx, actor, { name, bytes });
      await trx.updateTable('funding_letter').set({ file_id: f.id }).where('id', '=', l.id).execute();
      await dropFiles(trx, [before.file_id]);
      await audit(trx, actor.organizationId, actor, { action: 'letter.file', entityType: 'funding_letter', entityId: l.id, diff: { file: [before.file_id, f.id] } });
    });
    return (await lettersOf(db, actor, l.funding_id, l.id))[0]!;
  });

  app.get('/grant-templates', { schema: { tags, summary: 'Vorlagen aus öffentlichen Nebenbestimmungen, mit Fundstellen', response: { 200: z.array(templateDto) } } }, async (req) => {
    await projectScope(db, requireActor(req));
    return TEMPLATES.map((t) => ({
      key: t.key, name: t.name[req.uiLang], edition: t.edition[req.uiLang], url: t.url, readOn: t.readOn, copy: t.copy, values: Object.entries(t.values).map(([key, v]) => ({ key: key as ConditionKey, ...v })), spend: t.spend, notes: [...t.notes],
    }));
  });

  app.post('/fundings/:id/template', { schema: { tags, summary: 'Leere Regeln aus einer Vorlage füllen; abgeglichen sind sie damit nicht', params: idParams, body: templateInput, response: { 200: conditionAnswer } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { id } = await openRow(db, actor, 'funding', req.params.id, 'write');
    await db.transaction().execute((trx) => fillTemplate(trx, actor, id, req.body.key));
    // A template holds no period, so no receipt can stop counting.
    return { ...(await conditionListOf(db, actor, id)), reopened: [] };
  });

  app.get('/fundings/:id/conditions', { schema: { tags, summary: 'Regeln einer Förderung mit Quelle und Stand', params: idParams, querystring: z.object({ history: flag }), response: { 200: conditionList } } }, async (req) => {
    const actor = requireActor(req);
    const { id } = await openRow(db, actor, 'funding', req.params.id);
    return conditionListOf(db, actor, id, req.query.history);
  });

  app.put('/fundings/:id/conditions/:key', { schema: { tags, summary: 'Regel eintragen oder ersetzen', params: conditionParams, body: conditionInput, response: { 200: conditionAnswer } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const f = await openRow(db, actor, 'funding', req.params.id, 'write');
    const { key } = req.params;
    const { letterId, place, confirmed } = req.body;
    const value = checkedValue(key, req.body.value);
    const reopened = await inOneGo(db, async (trx) => {
      if (letterId) await letterOfFunding(trx, f.id, letterId);
      const done = await replaceCondition(trx, actor, f.id, key, value, { letterId, place, confirmed });
      if (!done) return [];
      await audit(trx, actor.organizationId, actor, { action: 'condition.updated', entityType: 'funding_condition', entityId: f.id, diff: { [key]: [done.before?.value ?? null, value], place: [done.before?.place ?? null, place ?? null], confirmed: [!!done.before?.confirmed_at, confirmed] } });
      return key === 'period' ? (await settleProject(trx, actor.organizationId, f.project_id)).reopened : [];
    });
    return { ...(await conditionListOf(db, actor, f.id)), reopened };
  });

  app.post('/fundings/:id/conditions/confirm', { schema: { tags, summary: 'Mehrere Regeln mit dem Schreiben abgleichen', params: idParams, body: confirmInput, response: { 200: conditionAnswer } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const f = await openRow(db, actor, 'funding', req.params.id, 'write');
    const { items } = req.body;
    if (new Set(items.map((i) => i.key)).size !== items.length) throw field('items', 'Jede Regel kommt höchstens einmal vor.');
    const reopened = await inOneGo(db, async (trx) => {
      for (const [n, i] of items.entries()) {
        await letterOfFunding(trx, f.id, i.letterId, `items.${n}.letterId`);
        // Only a value that nobody confirmed yet: whoever sends this has just read it.
        const done = await trx.updateTable('funding_condition').set({ letter_id: i.letterId, place: i.place, confirmed_at: new Date(), confirmed_by: actor.userId })
          .where('funding_id', '=', f.id).where('key', '=', i.key).where('replaced_at', 'is', null).where('confirmed_at', 'is', null).returning('id').executeTakeFirst();
        if (!done) throw REFUSALS.condition_current!();
      }
      await audit(trx, actor.organizationId, actor, { action: 'condition.confirmed', entityType: 'funding_condition', entityId: f.id, diff: Object.fromEntries(items.map((i) => [i.key, [null, i.place]])) });
      return items.some((i) => i.key === 'period') ? (await settleProject(trx, actor.organizationId, f.project_id)).reopened : [];
    });
    return { ...(await conditionListOf(db, actor, f.id)), reopened };
  });
};
