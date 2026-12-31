import type { UiLang } from '../../shared/lang.ts';
import { randomBytes } from 'node:crypto';
import { appUrlFor } from '../tenant.ts';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  apiToken,
  apiTokenCreate,
  auditEvent,
  auditQuery,
  effectivePermissions,
  grantInput,
  inviteResult,
  role,
  roleCreate,
  user,
  userCreate,
  userPatch,
} from '../../shared/access.ts';
import { revokeAllTokens } from '../agents/tokens.ts';
import { audit } from '../audit.ts';
import { assertCanAdd } from '../limits.ts';
import { sendSystemMail } from '../mail/system.ts';
import { requireActor, sha256 } from '../auth/session.ts';
import type { Db, Level } from '../db.ts';
import { CONSTRAINT_MESSAGES, forbidden, notFound, Problem } from '../http/problem.ts';
import { maskCustom, maskDiff, visibleDiffKeys } from '../persons/custom.ts';
import { overviewCounts } from '../../shared/auth.ts';
import { everStaff, hidesStaff } from '../vn/access.ts';
import { grantCounts } from '../vn/overview.ts';
import { type Actor, AUDIT_MODULES, can, fieldModule, hiddenFields, level, loadGrants, MODULES, requirePermission, requireStepUp, RESTRICTABLE_FIELDS, restrictedFields, requirePerson } from '../policy.ts';
import { patchOf } from '../../shared/patch.ts';

CONSTRAINT_MESSAGES.role_organization_id_name_key = 'Eine Rolle mit diesem Namen gibt es schon.';

const idParam = z.object({ id: z.uuid() });
const INVITE_DAYS = 7;

const RANK: Record<Level, number> = { none: 0, read: 1, write: 2 };

const normalisePermissions = (p: Record<string, Level>) => Object.fromEntries(MODULES.map((m) => [m, p[m] ?? 'none'])) as Record<string, Level>;

export const accessRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function rolesById(actor: Actor) {
    const rows = await db.selectFrom('role').selectAll().where('organization_id', '=', actor.organizationId).execute();
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** No escalation: nobody hands out (or defines) more than they hold themselves, module by module and field by field. */
  function assertNotAbove(actor: Actor, permissions: Record<string, Level>, restricted?: string[]) {
    if (restricted) {
      // A field only matters to a role that reads its module.
      const hidden = hiddenFields(actor).filter((f) => !restricted.includes(f) && RANK[permissions[fieldModule(f)] ?? 'none'] > 0);
      if (hidden.length) throw forbidden(`persons.field.${hidden[0]} (Feld, das Du selbst nicht siehst)`);
    }
    for (const m of MODULES) {
      const wanted = permissions[m] ?? 'none';
      if (RANK[wanted] > RANK[level(actor, m)]) throw forbidden(`${m}:${wanted} (mehr Rechte, als Du selbst hast)`);
    }
  }

  async function checkGrants(actor: Actor, grants: z.infer<typeof grantInput>[]) {
    const roles = await rolesById(actor);
    for (const g of grants) {
      const role = roles.get(g.roleId);
      if (!role) throw notFound('Rolle');
      assertNotAbove(actor, role.permissions, role.restricted_fields);
    }
  }

  /** Accounts and role definitions are managed by people: a leaked API key must not create accounts or roles. */
  function assertHuman(actor: Actor) {
    requirePerson(actor);
  }

  /** Acting on another user (role change, lock, invite) needs at least that user's current rights. */
  async function assertCanManage(actor: Actor, targetId: string) {
    for (const g of await loadGrants(db, targetId)) assertNotAbove(actor, g.permissions as Record<string, Level>, g.restricted);
  }

  /** Serialises user and role changes per organisation, so two parallel demotions cannot remove the last admin. */
  const lockOrg = (tx: Db, organizationId: string) => tx.selectFrom('organization').select('id').where('id', '=', organizationId).forUpdate().execute();

  async function userDto(id: string) {
    const u = await db.selectFrom('app_user').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
    const grants = await db
      .selectFrom('role_grant')
      .innerJoin('role', 'role.id', 'role_grant.role_id')
      .select(['role_grant.id', 'role_grant.role_id', 'role.name'])
      .where('role_grant.user_id', '=', id)
      .orderBy('role.name')
      .execute();
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      status: u.status,
      invited: !u.password_hash,
      lastLoginAt: u.last_login_at?.toISOString() ?? null,
      totpEnabled: !!u.totp_enabled_at || u.passkey_count > 0,
      grants: grants.map((g) => ({ id: g.id, roleId: g.role_id, roleName: g.name })),
    };
  }

  async function loadUser(actor: Actor, id: string) {
    const u = await db.selectFrom('app_user').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!u) throw notFound('Zugang');
    return u;
  }

  /** At least one active user must keep the Admin role. */
  async function assertAdminRemains(tx: Db, organizationId: string) {
    const n = await tx
      .selectFrom('role_grant')
      .innerJoin('role', 'role.id', 'role_grant.role_id')
      .innerJoin('app_user', 'app_user.id', 'role_grant.user_id')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('role.organization_id', '=', organizationId)
      .where('role.builtin_key', '=', 'admin')
      .where('app_user.status', '=', 'active')
      .where('app_user.password_hash', 'is not', null)
      .executeTakeFirstOrThrow();
    if (n.n === 0) throw new Problem(409, 'last-admin', 'Mindestens ein aktiver Zugang muss die Rolle Vorstand behalten.');
  }

  async function newInvite(tx: Db, userId: string) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
    await tx.updateTable('app_user').set({ invite_token_hash: sha256(token), invite_expires_at: expiresAt, updated_at: new Date() }).where('id', '=', userId).execute();
    return { inviteToken: token, expiresAt: expiresAt.toISOString() };
  }

  /** Mails the invitation link; when no mail server works, the admin passes the shown link on by hand. */
  /** In the inviter's language: the new account has no language of its own yet. */
  async function sendInvite(actor: Actor, email: string, name: string, token: string, lang: UiLang) {
    return sendSystemMail(db, actor.organizationId, 'invitation', email, { name, vorname: name.split(' ')[0], link: `${await appUrlFor(db, actor.organizationId)}/einladung#${token}` }, [], lang);
  }

  // ---------- Roles ----------

  app.get('/roles', { schema: { tags: ['access'], summary: 'Rollen (eingebaute und eigene)', response: { 200: z.array(role) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'read');
    const rows = await db.selectFrom('role').selectAll().where('organization_id', '=', actor.organizationId).orderBy(sql`builtin_key is null`).orderBy('name').execute();
    return rows.map((r) => ({ id: r.id, name: r.name, builtin: r.builtin_key !== null, permissions: normalisePermissions(r.permissions), restrictedFields: r.restricted_fields }));
  });

  app.post('/roles', { schema: { tags: ['access'], summary: 'Eigene Rolle anlegen (z. B. als Kopie einer eingebauten)', body: roleCreate, response: { 201: role } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    assertHuman(actor);
    const fields = req.body.restrictedFields.filter((f) => (RESTRICTABLE_FIELDS as readonly string[]).includes(f));
    assertNotAbove(actor, req.body.permissions, fields);
    const r = await db.transaction().execute(async (tx) => {
      const r = await tx
        .insertInto('role')
        .values({ organization_id: actor.organizationId, name: req.body.name, permissions: JSON.stringify(normalisePermissions(req.body.permissions)) as never, restricted_fields: fields })
        .returningAll()
        .executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'role.created', entityType: 'role', entityId: r.id, diff: { name: [null, r.name], permissions: [null, r.permissions] } });
      return r;
    });
    reply.status(201);
    return { id: r.id, name: r.name, builtin: false, permissions: normalisePermissions(r.permissions), restrictedFields: r.restricted_fields };
  });

  /** An own role, locked for a change; nobody touches a role above their own rights. */
  async function lockOwnRole(tx: Db, actor: Actor, id: string, builtinMessage: string) {
    const r = await tx.selectFrom('role').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
    if (!r) throw notFound('Rolle');
    if (r.builtin_key !== null) throw new Problem(409, 'builtin-role', builtinMessage);
    assertNotAbove(actor, r.permissions, r.restricted_fields);
    return r;
  }

  app.patch('/roles/:id', { schema: { tags: ['access'], summary: 'Eigene Rolle ändern: Name, Rechte, ausgeblendete Felder', params: idParam, body: patchOf(roleCreate), response: { 200: role } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    assertHuman(actor);
    return db.transaction().execute(async (tx) => {
      await lockOrg(tx, actor.organizationId);
      const r = await lockOwnRole(tx, actor, req.params.id, 'Eingebaute Rollen lassen sich nicht ändern. Lege eine Kopie an.');
      const old = { name: r.name, permissions: normalisePermissions(r.permissions), restrictedFields: r.restricted_fields };
      const next = {
        name: req.body.name ?? old.name,
        permissions: req.body.permissions ? normalisePermissions(req.body.permissions) : old.permissions,
        restrictedFields: req.body.restrictedFields?.filter((f) => (RESTRICTABLE_FIELDS as readonly string[]).includes(f)) ?? old.restrictedFields,
      };
      assertNotAbove(actor, next.permissions, next.restrictedFields);
      await tx.updateTable('role').set({ name: next.name, permissions: JSON.stringify(next.permissions) as never, restricted_fields: next.restrictedFields }).where('id', '=', r.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'role.updated', entityType: 'role', entityId: r.id, diff: { name: [old.name, next.name], permissions: [old.permissions, next.permissions], restrictedFields: [old.restrictedFields, next.restrictedFields] } });
      await assertAdminRemains(tx, actor.organizationId);
      return { id: r.id, builtin: false, ...next };
    });
  });

  app.delete('/roles/:id', { schema: { tags: ['access'], summary: 'Eigene Rolle löschen (nur solange sie niemandem zugewiesen ist)', params: idParam, body: z.object({}).optional(), response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    assertHuman(actor);
    await db.transaction().execute(async (tx) => {
      await lockOrg(tx, actor.organizationId);
      // The row lock waits for grants and tokens being added right now (their foreign keys hold the role), so the checks below see them.
      const r = await lockOwnRole(tx, actor, req.params.id, 'Eingebaute Rollen lassen sich nicht löschen.');
      const dead = await tx.deleteFrom('api_token').where('role_id', '=', r.id).where((eb) => eb.or([eb('revoked_at', 'is not', null), eb('expires_at', '<=', new Date())])).executeTakeFirst();
      const grant = await tx.selectFrom('role_grant').select('id').where('role_id', '=', r.id).executeTakeFirst();
      const token = await tx.selectFrom('api_token').select('id').where('role_id', '=', r.id).executeTakeFirst();
      if (grant || token) throw new Problem(409, 'role-in-use', 'Die Rolle ist noch Zugängen oder API-Schlüsseln zugewiesen.');
      await tx.deleteFrom('role').where('id', '=', r.id).execute();
      const n = Number(dead.numDeletedRows);
      await audit(tx, actor.organizationId, actor, { action: 'role.deleted', entityType: 'role', entityId: r.id, diff: { name: [r.name, null], ...(n ? { deadApiKeys: [n, 0] } : {}) } });
    });
    reply.status(204);
    return null;
  });

  // ---------- Users ----------

  app.get('/users', { schema: { tags: ['access'], summary: 'Zugänge zur Verwaltung', response: { 200: z.array(user) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'read');
    const ids = await db.selectFrom('app_user').select('id').where('organization_id', '=', actor.organizationId).orderBy('name').execute();
    return Promise.all(ids.map((u) => userDto(u.id)));
  });

  app.post('/users', { schema: { tags: ['access'], summary: 'Zugang anlegen und Einladungslink erzeugen (Link wird nur einmal angezeigt)', body: userCreate, response: { 201: inviteResult } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    assertHuman(actor);
    await checkGrants(actor, req.body.grants);
    const result = await db.transaction().execute(async (tx) => {
      await assertCanAdd(tx, actor.organizationId, 'invitation');
      const u = await tx.insertInto('app_user').values({ organization_id: actor.organizationId, email: req.body.email, name: req.body.name, password_hash: null }).returningAll().executeTakeFirstOrThrow();
      for (const g of req.body.grants) {
        await tx.insertInto('role_grant').values({ organization_id: actor.organizationId, user_id: u.id, role_id: g.roleId }).execute();
      }
      await audit(tx, actor.organizationId, actor, { action: 'user.created', entityType: 'app_user', entityId: u.id, diff: { email: [null, u.email], grants: [null, req.body.grants] } });
      return { id: u.id, invite: await newInvite(tx, u.id) };
    });
    reply.status(201);
    return { user: await userDto(result.id), ...result.invite, mailed: await sendInvite(actor, req.body.email, req.body.name, result.invite.inviteToken, req.uiLang) };
  });

  app.post('/users/:id/invite', { schema: { tags: ['access'], summary: 'Neuen Einladungslink erzeugen (der alte wird ungültig)', params: idParam, body: z.object({}).optional(), response: { 200: inviteResult } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    assertHuman(actor);
    const u = await loadUser(actor, req.params.id);
    // An invitation is not a password reset: once the user has set a password, no new link.
    if (u.password_hash) throw new Problem(409, 'already-active', 'Der Zugang ist schon eingerichtet.');
    await assertCanManage(actor, u.id);
    const invite = await db.transaction().execute(async (tx) => {
      await assertCanAdd(tx, actor.organizationId, 'invitation');
      const invite = await newInvite(tx, u.id);
      await audit(tx, actor.organizationId, actor, { action: 'user.invited', entityType: 'app_user', entityId: u.id });
      return invite;
    });
    return { user: await userDto(u.id), ...invite, mailed: await sendInvite(actor, u.email, u.name, invite.inviteToken, req.uiLang) };
  });

  app.post('/users/:id/totp/reset', { schema: { tags: ['access'], summary: 'Zweiten Faktor eines Zugangs zurücksetzen (Authenticator-App, Passkeys, Wiederherstellungscodes); beendet seine Anmeldungen und Agenten-Tokens', params: idParam, body: z.object({}).optional(), response: { 200: user } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    assertHuman(actor);
    const u = await loadUser(actor, req.params.id);
    if (u.id === actor.userId) throw new Problem(409, 'self-reset', 'Deinen eigenen zweiten Faktor richtest Du unter Sicherheit neu ein.');
    await assertCanManage(actor, u.id);
    await db.transaction().execute(async (tx) => {
      // The user row first: it is the lock every passkey route works under.
      await tx.updateTable('app_user').set({ totp_secret_encrypted: null, totp_pending_secret_encrypted: null, totp_enabled_at: null, totp_last_step: null, passkey_count: 0, updated_at: new Date() }).where('id', '=', u.id).execute();
      await tx.deleteFrom('webauthn_credential').where('user_id', '=', u.id).execute();
      await tx.deleteFrom('totp_recovery_code').where('user_id', '=', u.id).execute();
      await tx.deleteFrom('session').where('user_id', '=', u.id).execute();
      await revokeAllTokens(tx, { organizationId: actor.organizationId, userId: u.id }, actor, 'secondFactorReset');
      await audit(tx, actor.organizationId, actor, { action: 'auth.totp_reset', entityType: 'app_user', entityId: u.id });
    });
    return userDto(u.id);
  });

  app.patch('/users/:id', { schema: { tags: ['access'], summary: 'Zugang ändern: Name, sperren/entsperren, Rollen', params: idParam, body: userPatch, response: { 200: user } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    assertHuman(actor);
    const u = await loadUser(actor, req.params.id);
    await assertCanManage(actor, u.id);
    if (req.body.status === 'disabled' && u.id === actor.userId) throw new Problem(409, 'self-disable', 'Du kannst Deinen eigenen Zugang nicht sperren.');
    if (req.body.grants) await checkGrants(actor, req.body.grants);
    await db.transaction().execute(async (tx) => {
      await lockOrg(tx, actor.organizationId);
      const before = await userDto(u.id);
      if (req.body.name || req.body.status) {
        await tx.updateTable('app_user').set({ ...(req.body.name ? { name: req.body.name } : {}), ...(req.body.status ? { status: req.body.status } : {}), updated_at: new Date() }).where('id', '=', u.id).execute();
      }
      if (req.body.status === 'disabled') {
        await tx.deleteFrom('session').where('user_id', '=', u.id).execute();
      }
      if (req.body.grants) {
        await tx.deleteFrom('role_grant').where('user_id', '=', u.id).execute();
        for (const g of req.body.grants) {
          await tx.insertInto('role_grant').values({ organization_id: actor.organizationId, user_id: u.id, role_id: g.roleId }).execute();
        }
      }
      await audit(tx, actor.organizationId, actor, { action: 'user.updated', entityType: 'app_user', entityId: u.id, diff: { name: [before.name, req.body.name ?? before.name], status: [before.status, req.body.status ?? before.status], grants: [before.grants, req.body.grants ?? before.grants] } });
      await assertAdminRemains(tx, actor.organizationId);
    });
    return userDto(u.id);
  });

  app.get('/users/:id/permissions', { schema: { tags: ['access'], summary: 'Effektive Rechte eines Zugangs prüfen', params: idParam, response: { 200: effectivePermissions } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'read');
    const u = await loadUser(actor, req.params.id);
    const subject: Actor = { kind: 'user', id: u.id, userId: u.id, name: u.name, organizationId: u.organization_id, grants: await loadGrants(db, u.id) };
    return {
      modules: MODULES.map((m) => ({ module: m, level: level(subject, m) })),
      restrictedFields: hiddenFields(subject),
    };
  });

  // ---------- API tokens ----------

  const tokenDto = async (actor: Actor) => {
    const rows = await db
      .selectFrom('api_token')
      .innerJoin('role', 'role.id', 'api_token.role_id')
      .select(['api_token.id', 'api_token.name', 'api_token.prefix', 'api_token.role_id', 'role.name as role_name', 'api_token.expires_at', 'api_token.last_used_at', 'api_token.revoked_at'])
      .where('api_token.organization_id', '=', actor.organizationId)
      .orderBy('api_token.created_at', 'desc')
      .execute();
    return rows.map((t) => ({
      id: t.id,
      name: t.name,
      prefix: t.prefix,
      roleId: t.role_id,
      roleName: t.role_name,
      expiresAt: t.expires_at.toISOString(),
      lastUsedAt: t.last_used_at?.toISOString() ?? null,
      revoked: t.revoked_at !== null,
    }));
  };

  app.get('/api-tokens', { schema: { tags: ['access'], summary: 'API-Schlüssel', response: { 200: z.array(apiToken) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'api', 'read');
    requirePerson(actor);
    return tokenDto(actor);
  });

  app.post(
    '/api-tokens',
    { schema: { tags: ['access'], summary: 'API-Schlüssel mit einer Rolle erstellen (wird nur einmal angezeigt)', body: apiTokenCreate, response: { 201: z.object({ token: z.string(), apiToken }) } } },
    async (req, reply) => {
      const actor = requireActor(req);
      requirePermission(actor, 'api', 'write');
      requireStepUp(actor);
      requirePermission(actor, 'settings', 'write');
      // Tokens cannot create tokens: a leaked key must not be able to mint more keys.
      requirePerson(actor);
      await checkGrants(actor, [{ roleId: req.body.roleId }]);
      const prefix = randomBytes(4).toString('hex');
      const token = `ov_${prefix}_${randomBytes(32).toString('base64url')}`;
      const id = await db.transaction().execute(async (tx) => {
        const t = await tx
          .insertInto('api_token')
          .values({
            organization_id: actor.organizationId,
            name: req.body.name,
            prefix,
            token_hash: sha256(token),
            role_id: req.body.roleId,
            created_by: actor.userId,
            expires_at: new Date(Date.now() + req.body.expiresInDays * 86_400_000),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action: 'api_token.created', entityType: 'api_token', entityId: t.id, diff: { name: [null, req.body.name], roleId: [null, req.body.roleId] } });
        return t.id;
      });
      reply.status(201);
      return { token, apiToken: (await tokenDto(actor)).find((t) => t.id === id)! };
    },
  );

  app.post('/api-tokens/:id/revoke', { schema: { tags: ['access'], summary: 'API-Schlüssel widerrufen', params: idParam, body: z.object({}).optional(), response: { 200: apiToken } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'api', 'write');
    requirePerson(actor);
    const res = await db.transaction().execute(async (tx) => {
      const r = await tx.updateTable('api_token').set({ revoked_at: new Date() }).where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).where('revoked_at', 'is', null).executeTakeFirst();
      if (Number(r.numUpdatedRows) > 0) await audit(tx, actor.organizationId, actor, { action: 'api_token.revoked', entityType: 'api_token', entityId: req.params.id });
      return r;
    });
    const t = (await tokenDto(actor)).find((x) => x.id === req.params.id);
    if (!t || (Number(res.numUpdatedRows) === 0 && !t.revoked)) throw notFound('API-Schlüssel');
    return t;
  });

  // ---------- Audit log ----------

  app.get('/audit-events', { schema: { tags: ['access'], summary: 'Änderungsprotokoll (neueste zuerst)', querystring: auditQuery, response: { 200: z.object({ items: z.array(auditEvent), nextCursor: z.number().nullable() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'audit', 'read');
    let q = db.selectFrom('audit_event').selectAll().where('organization_id', '=', actor.organizationId);
    if (req.query.entityType) q = q.where('entity_type', '=', req.query.entityType);
    if (req.query.entityId) q = q.where('entity_id', '=', req.query.entityId);
    if (req.query.action) q = q.where('action', 'like', `${req.query.action.replace(/[%_]/g, '')}%`);
    if (req.query.cursor) q = q.where('id', '<', req.query.cursor);
    const rows = await q.orderBy('id', 'desc').limit(req.query.limit).execute();
    const hidden = restrictedFields(actor);
    const customKeys = await visibleDiffKeys(db, actor);
    const readable = (r: { action: string; entity_type: string; person_id: string | null }) => [AUDIT_MODULES[r.action] ?? AUDIT_MODULES[r.action.split('.')[0]!] ?? AUDIT_MODULES[r.entity_type], r.person_id ? 'persons' as const : undefined].every((m) => !m || can(actor, m, 'read'));
    const salaries = hidesStaff(actor) ? await everStaff(db, rows.flatMap((r) => (r.entity_type === 'receipt' && r.entity_id ? [r.entity_id] : []))) : new Set<string>();
    return {
      items: rows.map((r) => ({ id: r.id, at: r.at.toISOString(), actor: r.actor_label, action: r.action, entityType: r.entity_type, entityId: r.entity_id, diff: readable(r) && !(r.entity_type === 'receipt' && salaries.has(r.entity_id ?? '')) ? maskCustom(maskDiff(r.diff, hidden), customKeys) : null })),
      nextCursor: rows.length === req.query.limit ? rows[rows.length - 1]!.id : null,
    };
  });

  // ---------- Overview ----------

  app.get(
    '/overview/counts',
    { schema: { tags: ['system'], summary: 'Wartende Arbeit für Übersicht und Navigation; null, wo der Zugang das Modul nicht lesen darf', response: { 200: overviewCounts } } },
    async (req) => {
      const actor = requireActor(req);
      const org = actor.organizationId;
      const n = (q: { executeTakeFirstOrThrow: () => Promise<{ n: number }> }) => q.executeTakeFirstOrThrow().then((r) => r.n);
      const count = sql<number>`count(*)::int`.as('n');
      const o = await db.selectFrom('organization').select(['street', 'postal_code', 'city', 'email']).where('id', '=', org).executeTakeFirstOrThrow();
      const some = (q: { executeTakeFirst: () => Promise<unknown> }) => q.executeTakeFirst().then(Boolean);
      const office = can(actor, 'grants', 'write');
      const [persons, myTasks, openTasks, users, grants, project, rules, receipts] = await Promise.all([
        can(actor, 'persons', 'read') ? n(db.selectFrom('person').select(count).where('organization_id', '=', org).where('status', '=', 'active')) : null,
        actor.userId ? n(db.selectFrom('task').select(count).where('organization_id', '=', org).where('assignee_user_id', '=', actor.userId).where('done_at', 'is', null)) : 0,
        n(db.selectFrom('task').select(count).where('organization_id', '=', org).where('done_at', 'is', null)),
        level(actor, 'settings') === 'write' ? n(db.selectFrom('app_user').select(count).where('organization_id', '=', org).where('status', '=', 'active')) : null,
        grantCounts(db, actor),
        office ? some(db.selectFrom('project').select('id').where('organization_id', '=', org)) : null,
        // The period is entered with the grant; comparing the notice starts with any other value.
        office ? some(db.selectFrom('funding_condition').select('id').where('organization_id', '=', org).where('key', '!=', 'period').where('confirmed_at', 'is not', null)) : null,
        office ? some(db.selectFrom('receipt').select('id').where('organization_id', '=', org)) : null,
      ]);
      return {
        persons,
        myTasks,
        openTasks,
        grants,
        // Recommended to everyone who signs in; null while the person put it off (POST /auth/second-factor/postpone).
        setup: { mfa: actor.mfa?.enrolled ? true : actor.mfa?.required || actor.mfa?.remind ? false : null, orgDetails: !!(o.street && o.postal_code && o.city && o.email), users: users === null ? null : users > 1, project, rules, receipts },
      };
    },
  );
};
