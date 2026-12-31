import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { idParams } from '../../../shared/vn/common.ts';
import { deadlineList, deadlineQuery, deadlinesOf, payout, payoutList, payoutsOf, spentInput } from '../../../shared/vn/deadlines.ts';
import { requireActor } from '../../auth/session.ts';
import { orgToday } from '../../tenant.ts';
import { openProject, openRow, requireOffice } from '../../vn/access.ts';
import { saveIncome } from '../../vn/incomes.ts';
import { byDay, factsInScope } from '../../vn/overview.ts';
import { projectFacts } from '../../vn/projectFacts.ts';
import { inOneGo } from '../../vn/receipts.ts';
import { field } from '../../vn/refusals.ts';

/** Deadlines and payouts (design §2, lane l5). */
const tags = ['budget'];

export const deadlinesRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/deadlines', { schema: { tags, summary: 'Fristen aus den eingetragenen Regeln, mit Quelle oder dem, was fehlt', querystring: deadlineQuery, response: { 200: deadlineList } } }, async (req) => {
    const actor = requireActor(req);
    const { projectId, until } = req.query;
    const today = await orgToday(db, actor.organizationId);
    const facts = projectId ? [await projectFacts(db, actor.organizationId, (await openProject(db, actor, projectId)).id)] : await factsInScope(db, actor);
    // A row without a day stays in every answer: leaving it out would look as if nothing were due.
    return { items: facts.flatMap((f) => deadlinesOf(f, today)).filter((d) => !until || !d.on || d.on <= until).sort(byDay), nextCursor: null };
  });

  app.get('/fundings/:id/payouts', { schema: { tags, summary: 'Auszahlungen und bis wann sie verbraucht sein müssen', params: idParams, response: { 200: payoutList } } }, async (req) => {
    const actor = requireActor(req);
    const f = await openRow(db, actor, 'funding', req.params.id);
    return payoutsOf(await projectFacts(db, actor.organizationId, f.project_id), f.id, await orgToday(db, actor.organizationId));
  });

  app.put('/payouts/:incomeId/spent', { schema: { tags, summary: 'Eintragen, wann eine Auszahlung verbraucht war', params: z.object({ incomeId: z.uuid() }), body: spentInput, response: { 200: payout } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const income = await openRow(db, actor, 'income', req.params.incomeId, 'write');
    const today = await orgToday(db, actor.organizationId);
    const { spentOn } = req.body;
    if (!income.funding_id || income.cents < 0) throw field('spentOn', 'Einen Tag des Verbrauchs hat nur eine Auszahlung der Förderung.');
    if (spentOn && spentOn < income.received_on) throw field('spentOn', 'Der Tag liegt vor der Auszahlung.');
    if (spentOn && spentOn > today) throw field('spentOn', 'Der Tag liegt in der Zukunft.');
    await inOneGo(db, (trx) => saveIncome(trx, actor, { id: income.id, fields: { spentOn } }));
    return payoutsOf(await projectFacts(db, actor.organizationId, income.project_id), income.funding_id, today).items.find((p) => p.incomeId === income.id)!;
  });
};
