import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { flag, idParams } from '../../../shared/vn/common.ts';
import { agentScopeInput, grantSettings, grantSettingsPatch, type GrantSettings } from '../../../shared/vn/settings.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { blobStream, getBlob } from '../../files/store.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { forbidden } from '../../http/problem.ts';
import { sendFile } from '../../http/upload.ts';
import { can, isAdmin, requirePermission, requireStepUp } from '../../policy.ts';
import { openGrantFile } from '../../vn/files.ts';

/** Settings of the grants, the scope of agents, and the papers of a project (design §2). */

/** The row of the organisation, created on first use. */
async function settingsRow(tx: Db, organizationId: string, lock = false) {
  await tx.insertInto('vn_settings').values({ organization_id: organizationId }).onConflict((oc) => oc.doNothing()).execute();
  const q = tx.selectFrom('vn_settings').selectAll().where('organization_id', '=', organizationId);
  return (lock ? q.forUpdate() : q).executeTakeFirstOrThrow();
}
const dto = (r: Awaited<ReturnType<typeof settingsRow>>): GrantSettings => ({ digestMail: r.digest_mail, agentScope: r.agent_scope, agentScopeAt: r.agent_scope_at?.toISOString() ?? null, updatedAt: r.updated_at.toISOString(), version: versionOf(r.updated_at) });

export const coreRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/grant-settings', { schema: { tags: ['settings'], summary: 'Einstellungen zu Fördermitteln: Montagsmail und Zugriff für Agenten', response: { 200: grantSettings } } }, async (req, reply) => {
    const actor = requireActor(req);
    if (!can(actor, 'own_grants', 'read')) requirePermission(actor, 'settings', 'read');
    const r = await settingsRow(db, actor.organizationId);
    setETag(reply, versionOf(r.updated_at));
    return dto(r);
  });

  app.patch('/grant-settings', { schema: { tags: ['settings'], summary: 'Einstellungen zu Fördermitteln ändern (If-Match)', body: grantSettingsPatch, response: { 200: grantSettings } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    const r = await db.transaction().execute(async (tx) => {
      const before = await settingsRow(tx, actor.organizationId, true);
      assertIfMatch(req, versionOf(before.updated_at));
      const set = { digest_mail: req.body.digestMail };
      const diff = diffOf(before as unknown as Record<string, unknown>, set);
      if (!Object.keys(diff).length) return before;
      const after = await tx.updateTable('vn_settings').set(set).where('organization_id', '=', actor.organizationId).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'grant_settings.updated', entityType: 'vn_settings', entityId: actor.organizationId, diff });
      return after;
    });
    setETag(reply, versionOf(r.updated_at));
    return dto(r);
  });

  app.put('/grant-settings/agents', { schema: { tags: ['settings'], summary: 'Festlegen, was Agenten und API-Schlüssel lesen: nichts, Summen und Fristen, oder auch Namen und Belege', body: agentScopeInput, response: { 200: grantSettings } } }, async (req) => {
    const actor = requireActor(req);
    if (!isAdmin(actor)) throw forbidden('admin');
    requireStepUp(actor);
    const { scope } = req.body;
    const r = await db.transaction().execute(async (tx) => {
      const before = await settingsRow(tx, actor.organizationId, true);
      if (before.agent_scope === scope) return before;
      const after = await tx.updateTable('vn_settings').set({ agent_scope: scope, agent_scope_by: actor.userId, agent_scope_at: new Date() }).where('organization_id', '=', actor.organizationId).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'agents.scope', entityType: 'vn_settings', entityId: actor.organizationId, diff: { agent_scope: [before.agent_scope, scope] } });
      return after;
    });
    return dto(r);
  });

  app.get('/grant-files/:id', { schema: { tags: ['receipts'], summary: 'Datei eines Vorhabens: Schreiben, Rechnung, Zahlungsnachweis oder festgeschriebener Nachweis', params: idParams, querystring: z.object({ inline: flag }) } }, async (req, reply) => {
    const f = await openGrantFile(db, requireActor(req), req.params.id);
    // The papers of a project can be larger than the memory; uploads are never a ZIP.
    const zip = f.mime_type === 'application/zip' ? await blobStream(f.sha256) : null;
    if (zip) return sendFile(reply.header('content-length', zip.size), f, zip.stream);
    return sendFile(reply, f, await getBlob(f.sha256), req.query.inline);
  });
};
