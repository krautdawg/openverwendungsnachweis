import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { idParams } from '../../../shared/vn/common.ts';
import { accessInput, accessParams, accessRow, fundingAnswer, fundingInput, fundingPatch, project, projectInput, projectList, projectPatch, projectQuery } from '../../../shared/vn/grants.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { assertCanAdd } from '../../limits.ts';
import { withOwnGrants } from '../../policy.ts';
import { notFuture, openProject, openRow, requireOffice } from '../../vn/access.ts';
import { createFunding, createPlan, dropFiles, fillTemplate, fundingDto, listProjects, projectDto } from '../../vn/projects.ts';
import { inOneGo, settleProject } from '../../vn/receipts.ts';

/** Projects, access and fundings (design §2, lane l1). */
const tags = ['projects'];

/** Every active user whose role sees grants, with the access to this project. */
async function accessOf(db: Db, organizationId: string, projectId: string) {
  const rows = await db.selectFrom('app_user as u').innerJoin('role_grant as g', 'g.user_id', 'u.id').innerJoin('role as r', 'r.id', 'g.role_id').leftJoin('project_access as a', (j) => j.onRef('a.user_id', '=', 'u.id').on('a.project_id', '=', projectId))
    .select(['u.id', 'u.name', 'r.permissions', 'a.project_id', 'a.until']).where('u.organization_id', '=', organizationId).where('u.status', '=', 'active').orderBy('u.name').orderBy('u.id').execute();
  const sees = (id: string, module: 'grants' | 'own_grants') => rows.some((r) => r.id === id && (withOwnGrants(r.permissions)[module] ?? 'none') !== 'none');
  return [...new Map(rows.map((r) => [r.id, r])).values()].filter((r) => sees(r.id, 'own_grants')).map((r) => ({ userId: r.id, name: r.name, has: r.project_id !== null, until: r.until, every: sees(r.id, 'grants') }));
}

export const projectsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/projects', { schema: { tags, summary: 'Vorhaben mit Förderern, Summen, offenen Punkten und nächster Frist', querystring: projectQuery, response: { 200: projectList } } }, async (req) => {
    return listProjects(db, requireActor(req), req.query);
  });

  app.post('/projects', { schema: { tags, summary: 'Vorhaben mit erster Förderung, Schreiben und Plan anlegen', body: projectInput, response: { 201: project } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const b = req.body;
    const row = await db.transaction().execute(async (trx) => {
      await assertCanAdd(trx, actor.organizationId, 'project');
      const p = await trx.insertInto('project').values({ organization_id: actor.organizationId, name: b.name, vat_basis: b.vatBasis ?? null, completed_on: b.completedOn ?? null }).returningAll().executeTakeFirstOrThrow();
      await audit(trx, actor.organizationId, actor, { action: 'project.created', entityType: 'project', entityId: p.id, diff: { name: [null, p.name], vat_basis: [null, p.vat_basis], completed_on: [null, p.completed_on] } });
      const { row: f, letterId } = await createFunding(trx, actor, p.id, b.funding, b.letterOn, b.period);
      if (b.template) await fillTemplate(trx, actor, f.id, b.template);
      if (b.lines?.length) await notFuture(trx, actor, 'letterOn', b.letterOn);
      if (b.lines?.length) await createPlan(trx, actor, p.id, { approvedOn: b.letterOn, letterId, lines: b.lines });
      return p;
    });
    return reply.status(201).send(await projectDto(db, actor, row));
  });

  app.get('/projects/:id', { schema: { tags, summary: 'Ein Vorhaben mit seinen Förderungen', params: idParams, response: { 200: project } } }, async (req, reply) => {
    const actor = requireActor(req);
    const dto = await projectDto(db, actor, await openProject(db, actor, req.params.id));
    setETag(reply, dto.version);
    return dto;
  });

  app.patch('/projects/:id', { schema: { tags, summary: 'Vorhaben ändern (If-Match); Umsatzsteuer und Tag des Abschlusses werden neu verrechnet', params: idParams, body: projectPatch, response: { 200: project } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { id } = await openProject(db, actor, req.params.id, 'write');
    const { row, reopened } = await inOneGo(db, async (trx) => {
      const before = await trx.selectFrom('project').selectAll().where('id', '=', id).forNoKeyUpdate().executeTakeFirst();
      if (!before) throw notFound('Vorhaben');
      assertIfMatch(req, versionOf(before.updated_at));
      const { name, vatBasis, completedOn, note } = req.body;
      const diff = diffOf(before as unknown as Record<string, unknown>, { name, vat_basis: vatBasis, completed_on: completedOn, note });
      if (!Object.keys(diff).length) return { row: before, reopened: [] };
      const row = await trx.updateTable('project').set({ name, vat_basis: vatBasis, completed_on: completedOn, note }).where('id', '=', id).returningAll().executeTakeFirstOrThrow();
      await audit(trx, actor.organizationId, actor, { action: 'project.updated', entityType: 'project', entityId: id, diff });
      return { row, reopened: diff.vat_basis ? (await settleProject(trx, actor.organizationId, id)).reopened : [] };
    });
    setETag(reply, versionOf(row.updated_at));
    return projectDto(db, actor, row, reopened);
  });

  app.delete('/projects/:id', { schema: { tags, summary: 'Leeres Vorhaben löschen', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { id, name } = await openProject(db, actor, req.params.id, 'write');
    await db.transaction().execute(async (trx) => {
      await trx.selectFrom('project').select('id').where('id', '=', id).forUpdate().execute();
      const fundings = trx.selectFrom('funding').select('id').where('project_id', '=', id);
      const used = (await trx.selectFrom('allocation').select('id').where('project_id', '=', id).limit(1).executeTakeFirst()) ?? (await trx.selectFrom('income').select('id').where('project_id', '=', id).limit(1).executeTakeFirst())
        ?? (await trx.selectFrom('proof').select('id').where('funding_id', 'in', fundings).limit(1).executeTakeFirst());
      if (used) throw new Problem(409, 'project-used', 'Zu dieser Förderung gibt es Belege, Einnahmen oder einen Nachweis.', 'Löschen geht nur, solange sie leer ist. Danach bleiben die Unterlagen bis zum Ende der Aufbewahrung.');
      const files = (await trx.selectFrom('funding_letter').select('file_id').where('funding_id', 'in', fundings).execute()).map((l) => l.file_id);
      await trx.deleteFrom('plan_version').where('project_id', '=', id).execute();
      await trx.deleteFrom('budget_line').where('project_id', '=', id).execute();
      await trx.deleteFrom('funding').where('project_id', '=', id).execute();
      await trx.deleteFrom('project').where('id', '=', id).execute();
      await dropFiles(trx, files);
      await audit(trx, actor.organizationId, actor, { action: 'project.deleted', entityType: 'project', entityId: id, diff: { name: [name, null] } });
    });
    return reply.status(204).send(null);
  });

  // ---------- Access ----------

  app.get('/projects/:id/access', { schema: { tags, summary: 'Wer dieses Vorhaben sieht, mit letztem Tag', params: idParams, response: { 200: z.array(accessRow) } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor, 'read');
    await openProject(db, actor, req.params.id);
    return accessOf(db, actor.organizationId, req.params.id);
  });

  app.put('/projects/:id/access/:userId', { schema: { tags, summary: 'Zugang zu einem Vorhaben geben oder befristen', params: accessParams, body: accessInput, response: { 200: z.array(accessRow) } } }, async (req) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { id } = await openProject(db, actor, req.params.id, 'write');
    const { userId } = req.params;
    const until = req.body.until ?? null;
    return db.transaction().execute(async (trx) => {
      const before = (await accessOf(trx, actor.organizationId, id)).find((u) => u.userId === userId);
      if (!before) {
        if (!(await trx.selectFrom('app_user').select('id').where('id', '=', userId).where('organization_id', '=', actor.organizationId).where('status', '=', 'active').executeTakeFirst())) throw notFound('Zugang');
        throw new Problem(409, 'role-without-grants', 'Die Rolle dieser Person sieht keine Förderungen.', 'Gib ihr unter Einstellungen → Zugänge zuerst eine passende Rolle, zum Beispiel Projektleitung oder Prüfung.');
      }
      if (!before.has || before.until !== until) {
        await trx.insertInto('project_access').values({ organization_id: actor.organizationId, user_id: userId, project_id: id, until }).onConflict((oc) => oc.columns(['user_id', 'project_id']).doUpdateSet({ until })).execute();
        await audit(trx, actor.organizationId, actor, { action: 'project_access.updated', entityType: 'project_access', entityId: id, diff: { user: [null, userId], until: [before.until, until] } });
      }
      return accessOf(trx, actor.organizationId, id);
    });
  });

  app.delete('/projects/:id/access/:userId', { schema: { tags, summary: 'Zugang zu einem Vorhaben nehmen', params: accessParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { id } = await openProject(db, actor, req.params.id, 'write');
    await db.transaction().execute(async (trx) => {
      const gone = await trx.deleteFrom('project_access').where('project_id', '=', id).where('user_id', '=', req.params.userId).where('organization_id', '=', actor.organizationId).returning('until').executeTakeFirst();
      if (!gone) throw notFound('Zugang');
      await audit(trx, actor.organizationId, actor, { action: 'project_access.removed', entityType: 'project_access', entityId: id, diff: { user: [req.params.userId, null], until: [gone.until, null] } });
    });
    return reply.status(204).send(null);
  });

  // ---------- Fundings ----------

  app.post('/projects/:id/fundings', { schema: { tags, summary: 'Weitere Förderung zum selben Plan, mit Zeitraum', params: idParams, body: fundingInput, response: { 201: fundingAnswer } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { id } = await openProject(db, actor, req.params.id, 'write');
    const { letterOn, period, ...f } = req.body;
    const answer = await inOneGo(db, async (trx) => {
      const { row } = await createFunding(trx, actor, id, f, letterOn, period);
      return { ...fundingDto(row, actor), reopened: (await settleProject(trx, actor.organizationId, id)).reopened };
    });
    return reply.status(201).send(answer);
  });

  app.patch('/fundings/:id', { schema: { tags, summary: 'Förderung ändern (If-Match)', params: idParams, body: fundingPatch, response: { 200: fundingAnswer } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const { id } = await openRow(db, actor, 'funding', req.params.id, 'write');
    const row = await db.transaction().execute(async (trx) => {
      const before = await trx.selectFrom('funding').selectAll().where('id', '=', id).forNoKeyUpdate().executeTakeFirst();
      if (!before) throw notFound('Förderung');
      assertIfMatch(req, versionOf(before.updated_at));
      const { funder, funderKind, reference, financing, amountCents, duties } = req.body;
      const set = { funder, funder_kind: funderKind, reference, financing, amount_cents: amountCents, duties };
      const diff = diffOf(before as unknown as Record<string, unknown>, set);
      if (!Object.keys(diff).length) return before;
      await audit(trx, actor.organizationId, actor, { action: 'funding.updated', entityType: 'funding', entityId: id, diff });
      return trx.updateTable('funding').set(set).where('id', '=', id).returningAll().executeTakeFirstOrThrow();
    });
    setETag(reply, versionOf(row.updated_at));
    // No field of a funding decides whether a receipt counts; the period is a rule.
    return { ...fundingDto(row, actor), reopened: [] };
  });

  app.delete('/fundings/:id', { schema: { tags, summary: 'Förderung ohne Nachweis löschen, wenn sie nicht die letzte ist', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireOffice(actor);
    const f = await openRow(db, actor, 'funding', req.params.id, 'write');
    await inOneGo(db, async (trx) => {
      // The project lock keeps two people from deleting the last two at once.
      await trx.selectFrom('project').select('id').where('id', '=', f.project_id).forNoKeyUpdate().execute();
      if (!(await trx.selectFrom('funding').select('id').where('project_id', '=', f.project_id).where('id', '<>', f.id).executeTakeFirst())) throw new Problem(409, 'funding-last', 'Das ist der einzige Förderer.', 'Lösche stattdessen die ganze Förderung, wenn sie noch leer ist.');
      const used = (await trx.selectFrom('proof').select('id').where('funding_id', '=', f.id).limit(1).executeTakeFirst()) ?? (await trx.selectFrom('income').select('id').where('funding_id', '=', f.id).limit(1).executeTakeFirst());
      if (used) throw new Problem(409, 'funding-used', 'Zu diesem Förderer gibt es Auszahlungen oder einen Nachweis.', 'Deshalb lässt er sich nicht mehr löschen.');
      const letters = await trx.selectFrom('funding_letter').select(['id', 'file_id']).where('funding_id', '=', f.id).execute();
      if (letters.length) await trx.updateTable('plan_version').set({ letter_id: null }).where('project_id', '=', f.project_id).where('letter_id', 'in', letters.map((l) => l.id)).execute();
      await trx.deleteFrom('funding').where('id', '=', f.id).execute();
      await dropFiles(trx, letters.map((l) => l.file_id));
      await audit(trx, actor.organizationId, actor, { action: 'funding.deleted', entityType: 'funding', entityId: f.id, diff: { projectId: [f.project_id, null], funder: [f.funder, null], amountCents: [f.amount_cents, null] } });
      // Its period no longer binds the receipts of the project.
      await settleProject(trx, actor.organizationId, f.project_id);
    });
    return reply.status(204).send(null);
  });
};
