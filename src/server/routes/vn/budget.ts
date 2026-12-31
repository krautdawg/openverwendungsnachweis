import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { budget, budgetOf, overviewGrants } from '../../../shared/vn/budget.ts';
import { idParams } from '../../../shared/vn/common.ts';
import { requireActor } from '../../auth/session.ts';
import { orgToday } from '../../tenant.ts';
import { openProject } from '../../vn/access.ts';
import { overviewOf } from '../../vn/overview.ts';
import { projectFacts } from '../../vn/projectFacts.ts';

/** Budget and overrun (design §2, lane l5). */
const tags = ['budget'];

export const budgetRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/projects/:id/budget', { schema: { tags, summary: 'Finanzierungsplan mit bewilligten, gezählten und offenen Beträgen je Position', params: idParams, response: { 200: budget } } }, async (req) => {
    const actor = requireActor(req);
    const p = await openProject(db, actor, req.params.id);
    return budgetOf(await projectFacts(db, actor.organizationId, p.id), await orgToday(db, actor.organizationId));
  });

  app.get('/overview/grants', { schema: { tags, summary: 'Vorhaben und was jetzt dran ist', response: { 200: overviewGrants } } }, async (req) => overviewOf(db, requireActor(req)));
};
