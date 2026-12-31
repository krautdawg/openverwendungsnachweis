import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { idParams } from '../../../shared/vn/common.ts';
import { retention } from '../../../shared/vn/deadlines.ts';
import { purgeInput, purged } from '../../../shared/vn/proofs.ts';
import { jobDto, jobSchema } from '../jobs.ts';
import { requireActor } from '../../auth/session.ts';
import { requireStepUp } from '../../policy.ts';
import { openProject, requireOffice } from '../../vn/access.ts';
import { mayExport } from '../../vn/projectExport.ts';
import { purgeProject, retentionFor } from '../../vn/purge.ts';
import { inOneGo } from '../../vn/receipts.ts';

/** Export, retention and purge of a project (design §2, lane l4). */
const tags = ['proofs'];

export const closingRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.post('/projects/:id/export', { schema: { tags, summary: 'Alle Unterlagen eines Vorhabens als ZIP zusammenstellen (Hintergrundaufgabe)', params: idParams, body: z.object({}).optional(), response: { 202: jobSchema } } }, async (req, reply) => {
    const actor = requireActor(req);
    const project = await mayExport(db, actor, req.params.id);
    const params = JSON.stringify({ projectId: project.id });
    // A second click gets the job that is already on its way.
    const running = await db.selectFrom('job').selectAll().where('organization_id', '=', actor.organizationId).where('kind', '=', 'project_export').where('created_by', '=', actor.userId).where('status', 'in', ['queued', 'running']).where(sql<boolean>`params = ${params}::jsonb`).executeTakeFirst();
    const job = running ?? (await db.insertInto('job').values({ organization_id: actor.organizationId, kind: 'project_export', created_by: actor.userId, params }).returningAll().executeTakeFirstOrThrow());
    reply.status(202);
    return jobDto(job);
  });

  app.get('/projects/:id/retention', { schema: { tags, summary: 'Aufbewahrung: Tage mit Quelle, spätester Tag', params: idParams, response: { 200: retention } } }, async (req) => {
    const actor = requireActor(req);
    await openProject(db, actor, req.params.id);
    return retentionFor(db, actor.organizationId, req.params.id);
  });

  app.post('/projects/:id/purge', { schema: { tags, summary: 'Vorhaben nach Ende der Aufbewahrung endgültig löschen', params: idParams, body: purgeInput, response: { 200: purged } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    requireStepUp(actor);
    await openProject(db, actor, req.params.id, 'write');
    return inOneGo(db, (trx) => purgeProject(trx, actor, req.params.id, req.body.name));
  });
};
