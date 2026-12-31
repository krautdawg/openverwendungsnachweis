import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { idParams } from '../../../shared/vn/common.ts';
import { income, incomeInput, incomeList, incomePatch, incomeQuery, type Income } from '../../../shared/vn/receiptForms.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db, IncomeTable } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { can, isAgent, type Actor } from '../../policy.ts';
import { inScope, openRow, projectScope } from '../../vn/access.ts';
import { removeIncome, saveIncome } from '../../vn/incomes.ts';
import { inOneGo } from '../../vn/receipts.ts';

/** Money received and paid back (design §2, lane l2). Every change goes through vn/incomes.ts. */
const tags = ['receipts'];

async function dtosOf(db: Db, actor: Actor, rows: readonly Selectable<IncomeTable>[]): Promise<Income[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const writes = !isAgent(actor) && can(actor, 'own_grants', 'write') ? await projectScope(db, actor, 'write') : null;
  const names = await db.selectFrom('income as i').innerJoin('project as p', 'p.id', 'i.project_id').innerJoin('budget_line as l', 'l.id', 'i.line_id').leftJoin('funding as f', 'f.id', 'i.funding_id').select(['i.id', 'p.name as project', 'l.label as line', 'f.funder']).where('i.id', 'in', ids).execute();
  const proofs = await db.selectFrom('proof_row as x').innerJoin('proof as p', 'p.id', 'x.proof_id').innerJoin('funding as f', 'f.id', 'p.funding_id').select(['x.income_id', 'p.id', 'f.project_id as projectId']).distinct()
    .where('x.income_id', 'in', ids).where('p.frozen_at', 'is not', null).where('p.reopened_at', 'is', null).orderBy('p.id').execute();
  return rows.map((r) => {
    const n = names.find((x) => x.id === r.id)!;
    return {
      id: r.id, projectId: r.project_id, project: n.project, lineId: r.line_id, line: n.line, fundingId: r.funding_id, funder: n.funder, receivedOn: r.received_on, cents: r.cents, payer: r.payer, reason: r.reason, spentOn: r.spent_on, fileId: r.file_id,
      proofs: proofs.filter((p) => p.income_id === r.id).map(({ id, projectId }) => ({ id, projectId })), mayWrite: !!writes && inScope(writes, r.project_id), updatedAt: r.updated_at.toISOString(), version: versionOf(r.updated_at),
    };
  });
}

export const incomesRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/incomes', { schema: { tags, summary: 'Geldeingänge und Rückzahlungen', querystring: incomeQuery, response: { 200: incomeList } } }, async (req) => {
    const actor = requireActor(req);
    const scope = await projectScope(db, actor);
    const f = req.query;
    if (!scope.all && !scope.ids.length) return { items: [], nextCursor: null, total: 0, sumCents: 0 };
    let q = db.selectFrom('income').selectAll().where('organization_id', '=', actor.organizationId);
    if (!scope.all) q = q.where('project_id', 'in', scope.ids);
    if (f.projectId) q = q.where('project_id', '=', f.projectId);
    if (f.lineId) q = q.where('line_id', '=', f.lineId);
    if (f.from) q = q.where('received_on', '>=', f.from);
    if (f.to) q = q.where('received_on', '<=', f.to);
    const rows = await q.orderBy('received_on', 'desc').orderBy('id', 'desc').execute();
    const from = f.cursor ? rows.findIndex((r) => r.id === f.cursor) + 1 : 0;
    const page = rows.slice(from, from + f.limit);
    return { items: await dtosOf(db, actor, page), nextCursor: from + f.limit < rows.length ? page.at(-1)!.id : null, total: rows.length, sumCents: rows.reduce((n, r) => n + r.cents, 0) };
  });

  app.post('/incomes', { schema: { tags, summary: 'Geldeingang erfassen; eine Rückzahlung hat einen negativen Betrag', body: incomeInput, response: { 201: income } } }, async (req, reply) => {
    const actor = requireActor(req);
    await projectScope(db, actor, 'write');
    const [made] = await inOneGo(db, async (trx) => dtosOf(trx, actor, [await saveIncome(trx, actor, { fields: { fundingId: null, ...req.body } })]));
    setETag(reply, made!.version);
    return reply.status(201).send(made!);
  });

  app.patch('/incomes/:id', { schema: { tags, summary: 'Geldeingang ändern (If-Match)', params: idParams, body: incomePatch, response: { 200: income } } }, async (req, reply) => {
    const actor = requireActor(req);
    const [saved] = await inOneGo(db, async (trx) => {
      await openRow(trx, actor, 'income', req.params.id, 'write');
      const now = await trx.selectFrom('income').select('updated_at').where('id', '=', req.params.id).forNoKeyUpdate().executeTakeFirstOrThrow();
      assertIfMatch(req, versionOf(now.updated_at));
      return dtosOf(trx, actor, [await saveIncome(trx, actor, { id: req.params.id, fields: req.body })]);
    });
    setETag(reply, saved!.version);
    return saved!;
  });

  app.delete('/incomes/:id', { schema: { tags, summary: 'Geldeingang löschen, solange er in keinem Nachweis steht', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    await inOneGo(db, async (trx) => {
      await openRow(trx, actor, 'income', req.params.id, 'write');
      await removeIncome(trx, actor, req.params.id);
    });
    return reply.status(204).send(null);
  });
};
