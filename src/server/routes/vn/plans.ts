import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { idParams } from '../../../shared/vn/common.ts';
import { planDto, planInput, planParse, planParsed, planPatch } from '../../../shared/vn/grants.ts';
import { parsePlan } from '../../../shared/vn/parsePlan.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { notFuture, openProject, openRow, requireOffice } from '../../vn/access.ts';
import { createPlan, letterOfProject, planOf, plansOf, writePlanLines } from '../../vn/projects.ts';
import { REFUSALS } from '../../vn/refusals.ts';

/**
 * Plans and their versions (design §2, lane l1). A plan decides nothing about whether a receipt counts, so nothing is
 * settled here: the figures of the project are worked out against the newest version when they are read.
 */
const tags = ['projects'];

export const plansRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.post('/projects/:id/plans/parse', { schema: { tags, summary: 'Kopierten Plan lesen, ohne etwas zu speichern', params: idParams, body: planParse, response: { 200: planParsed } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    await openProject(db, actor, req.params.id, 'write');
    return parsePlan(req.body.text, req.uiLang);
  });

  app.get('/projects/:id/plans', { schema: { tags, summary: 'Fassungen des Finanzierungsplans, neueste zuerst', params: idParams, response: { 200: z.array(planDto) } } }, async (req) => {
    const actor = requireActor(req);
    await openProject(db, actor, req.params.id);
    return plansOf(db, actor, req.params.id);
  });

  app.post('/projects/:id/plans', { schema: { tags, summary: 'Neue Fassung des Finanzierungsplans', params: idParams, body: planInput, response: { 201: planDto } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { id } = await openProject(db, actor, req.params.id, 'write');
    const planId = await db.transaction().execute((trx) => createPlan(trx, actor, id, req.body));
    return reply.status(201).send(await planOf(db, actor, id, planId));
  });

  app.patch('/plans/:id', { schema: { tags, summary: 'Fassung ändern, solange kein festgeschriebener Nachweis darauf beruht', params: idParams, body: planPatch, response: { 200: planDto } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { id, project_id: projectId } = await openRow(db, actor, 'plan_version', req.params.id, 'write');
    await db.transaction().execute(async (trx) => {
      await trx.selectFrom('project').select('id').where('id', '=', projectId).forNoKeyUpdate().execute();
      const plans = await plansOf(trx, actor, projectId);
      const before = plans.find((p) => p.id === id)!;
      if (before.fixed) throw REFUSALS.plan_fixed!();
      const { approvedOn, letterId, note, lines } = req.body;
      if (approvedOn) await notFuture(trx, actor, 'approvedOn', approvedOn);
      if (letterId) await letterOfProject(trx, projectId, letterId);
      const diff = diffOf(before as unknown as Record<string, unknown>, { approvedOn, letterId, note });
      if (Object.keys(diff).length) await trx.updateTable('plan_version').set({ approved_on: approvedOn, letter_id: letterId, note }).where('id', '=', id).execute();
      if (lines) await writePlanLines(trx, actor, projectId, id, lines, plans[0]!.id === id);
      const brief = (l: { kind: string; label: string; cents: number }) => ({ kind: l.kind, label: l.label, cents: l.cents });
      await audit(trx, actor.organizationId, actor, { action: 'plan.updated', entityType: 'plan_version', entityId: id, diff: { ...diff, ...(lines ? { lines: [before.lines.map(brief), lines.map(brief)] } : {}) } });
    });
    return planOf(db, actor, projectId, id);
  });
};
