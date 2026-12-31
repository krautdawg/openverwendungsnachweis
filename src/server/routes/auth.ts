import type { UiLang } from '../../shared/lang.ts';
import { BRAND } from '../../shared/brand.ts';
import { randomBytes } from 'node:crypto';
import { generateAuthenticationOptions, generateRegistrationOptions } from '@simplewebauthn/server';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { acceptInviteBody, loginBody, loginTicket, me, passwordChangeBody, passwordForgotBody, passwordResetBody, setupBody, totpCode, overviewLayout } from '../../shared/auth.ts';
import { revokeAllTokens } from '../agents/tokens.ts';
import { config } from '../config.ts';
import { DEMO_SEED_KEY } from '../demo/login.ts';
import { audit } from '../audit.ts';
import { hashPassword, passwordProblem, verifyPassword } from '../auth/password.ts';
import { destroySession, insertSession, requireActor, setSessionCookie, sha256 } from '../auth/session.ts';
import type { AppUser, Db } from '../db.ts';
import { Problem, unauthorized } from '../http/problem.ts';
import { blindIndex, decrypt, encrypt } from '../crypto.ts';
import { type Actor, level, loadGrants, mfaRequired, MODULES, remindAgainAt, remindFactor, requireStepUp, type Grant, hiddenFields, requirePerson } from '../policy.ts';
import { newSecret, otpauthUri, recoveryCodes, verifyCode } from '../auth/totp.ts';
import { deviceLabel, keysOf, rpIdOf, storeChallenge, takeChallenge, usePasskey, verifyNewPasskey } from '../auth/webauthn.ts';
import { sendSystemMail } from '../mail/system.ts';
import { appUrlOf } from '../tenant.ts';


const MAX_FAILS = 5;
const RESET_MINUTES = 60;
// A real hash so unknown e-mails, locked accounts and wrong passwords all cost one Argon2 verification.
const dummyHash = await hashPassword('openapp-timing-equaliser');
const invalidCredentials = () => new Problem(401, 'invalid-credentials', 'E-Mail oder Passwort stimmen nicht.');
const publicRoute = { security: [] };

async function meOf(db: Db, user: AppUser, grants?: Grant[], session?: Actor['mfa']) {
  const org = await db.selectFrom('organization').selectAll().where('id', '=', user.organization_id).executeTakeFirstOrThrow();
  const g = grants ?? (await loadGrants(db, user.id));
  const actor = { kind: 'user' as const, id: user.id, userId: user.id, name: user.name, organizationId: org.id, grants: g };
  // This session's second factor may come from the identity provider (#140) instead of TOTP or a passkey.
  const enrolled = config.demoMode || org.is_demo || !!user.totp_enabled_at || user.passkey_count > 0 || !!session?.oidc;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    organization: { id: org.id, name: org.name, isDemo: org.is_demo },
    permissions: Object.fromEntries(MODULES.map((m) => [m, level(actor, m)])),
    roles: g.map((x) => x.roleName),
    restricted: hiddenFields(actor),
    mfa: { required: !config.demoMode && !org.is_demo && mfaRequired(g), enrolled, oidc: !!session?.oidc, totp: !!user.totp_enabled_at, passkey: user.passkey_count > 0, password: !!user.password_hash, remind: remindFactor(enrolled, user.mfa_remind_after) },
    overviewLayout: user.overview_layout as { order: string[]; hidden: string[] },
    uiLanguage: user.ui_language,
  };
}

// Sign-in ticket between password and code: user id and expiry, signed. Valid five minutes.
const TICKET_MS = 5 * 60_000;
export const ticketFor = (userId: string) => {
  const exp = Date.now() + TICKET_MS;
  return `${userId}.${exp}.${blindIndex(`login-ticket:${userId}:${exp}`).slice(0, 32)}`;
};
function userOfTicket(ticket: string) {
  const [id, exp, mac] = ticket.split('.');
  if (!id || !exp || !mac || Number(exp) < Date.now()) return null;
  return blindIndex(`login-ticket:${id}:${exp}`).slice(0, 32) === mac ? id : null;
}
// A ticket issued before the last password change or reset proves a password that no longer counts.
const ticketStale = (user: { password_changed_at: Date | null }, ticket: string) => !!user.password_changed_at && user.password_changed_at.getTime() >= Number(ticket.split('.')[1]) - TICKET_MS;

/** Second factor passed: clears the failed attempts, records the sign-in and opens a session. */
async function enter(tx: Db, req: FastifyRequest, user: AppUser, action: string) {
  await tx.updateTable('app_user').set({ failed_logins: 0, locked_until: null, last_login_at: new Date() }).where('id', '=', user.id).execute();
  await audit(tx, user.organization_id, userActor(user), { action, entityType: 'app_user', entityId: user.id });
  return { user, token: await insertSession(tx, user.id, req.headers['user-agent'], true) };
}

/** Checks a TOTP code (no replay of the same step) or burns a recovery code. Returns what matched. */
export async function checkSecondFactor(tx: Db, user: AppUser, code: string): Promise<'totp' | 'recovery' | null> {
  if (/^\d{6}$/.test(code)) {
    if (!user.totp_enabled_at || !user.totp_secret_encrypted) return null;
    const step = verifyCode(decrypt(user.totp_secret_encrypted), code);
    if (step === null) return null;
    const r = await tx
      .updateTable('app_user')
      .set({ totp_last_step: step })
      .where('id', '=', user.id)
      .where((eb) => eb.or([eb('totp_last_step', 'is', null), eb('totp_last_step', '<', step)]))
      .executeTakeFirst();
    return r.numUpdatedRows ? 'totp' : null;
  }
  const r = await tx
    .updateTable('totp_recovery_code')
    .set({ used_at: new Date() })
    .where('user_id', '=', user.id)
    .where('code_hash', '=', blindIndex(`recovery:${code.toLowerCase()}`))
    .where('used_at', 'is', null)
    .executeTakeFirst();
  return r.numUpdatedRows ? 'recovery' : null;
}

export const userActor = (u: AppUser) => ({ userId: u.id, name: u.name });

/** Sets `passkey_count` to the keys there are; the caller holds the lock on the user row. */
async function countPasskeys(tx: Db, userId: string) {
  const { passkey_count } = await tx
    .updateTable('app_user')
    .set((eb) => ({ passkey_count: eb.selectFrom('webauthn_credential').select(sql<number>`count(*)::int`.as('n')).where('user_id', '=', userId) }))
    .where('id', '=', userId)
    .returning('passkey_count')
    .executeTakeFirstOrThrow();
  return passkey_count;
}

/** Options and answers of the browser's passkey API: nested objects the server library reads, so nothing is stripped. */
const passkeyOptions = z.looseObject({ challenge: z.string() });
const passkeyResponse = z.looseObject({ id: z.string().regex(/^[\w-]+$/).max(1400), response: z.looseObject({ clientDataJSON: z.string() }) });
const ticketExpired = () => new Problem(401, 'ticket-expired', 'Die Anmeldung ist abgelaufen. Bitte gib Dein Passwort noch einmal ein.');

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const limited = { config: { rateLimit: { max: app.authRateLimit, timeWindow: '1 minute' } } };

  app.get(
    '/setup',
    { schema: { ...publicRoute, tags: ['auth'], summary: 'Ob die Ersteinrichtung noch aussteht', response: { 200: z.object({ needsSetup: z.boolean() }) } } },
    async () => ({ needsSetup: !config.multiTenant && !(await db.selectFrom('organization').select('id').executeTakeFirst()) }),
  );

  app.post(
    '/setup',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Organisation und erstes Admin-Konto anlegen (nur einmal möglich)', body: setupBody, response: { 201: me } } },
    async (req, reply) => {
      const alreadySetUp = () => new Problem(409, 'already-set-up', 'Die Organisation ist bereits eingerichtet.');
      // On a public demo, a visitor must never get to create the organisation between a reset and the reseed.
      const demoSeed = req.headers['x-demo-seed'] === DEMO_SEED_KEY;
      if (config.demoMode && !demoSeed) throw new Problem(403, 'demo', 'In der Demo ist das gesperrt.');
      // Under managed hosting the operator creates organisations; nobody may set one up through the open setup page.
      if (config.multiTenant) throw new Problem(403, 'operator', 'Neue Organisationen legt der Betreiber an.');
      // Cheap check before the expensive hash; the authoritative check runs under the lock below.
      if (await db.selectFrom('organization').select('id').executeTakeFirst()) throw alreadySetUp();
      const pwProblem = passwordProblem(req.body.password);
      if (pwProblem) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', pwProblem, { errors: [{ field: 'password', message: pwProblem }] });
      const passwordHash = await hashPassword(req.body.password);
      const { user, token } = await db.transaction().execute(async (tx) => {
        await sql`select pg_advisory_xact_lock(4711)`.execute(tx);
        if (await tx.selectFrom('organization').select('id').executeTakeFirst()) throw alreadySetUp();
        const { org, user } = await createOrganization(tx, { name: req.body.organizationName, isDemo: demoSeed, hostname: null, admin: { email: req.body.email, name: req.body.name, passwordHash } });
        await audit(tx, org.id, userActor(user), { action: 'organization.setup', entityType: 'organization', entityId: org.id });
        return { user, token: await insertSession(tx, user.id, req.headers['user-agent']) };
      });
      setSessionCookie(reply, token);
      reply.status(201);
      return meOf(db, user);
    },
  );

  /** Under managed hosting an access signs in and resets its password only on its own organisation's host name; the same address may have one at another. */
  const orgOfHost = (hostname: string) => db.selectFrom('organization').select('id').where('hostname', '=', hostname.toLowerCase().replace(/:\d+$/, ''));

  app.post(
    '/auth/login',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Mit E-Mail und Passwort anmelden (mit zweitem Faktor: erst ein Ticket, dann /auth/login/totp)', body: loginBody, response: { 200: z.union([me, loginTicket]) } } },
    async (req, reply) => {
      // One transaction with the account row locked: concurrent guesses are serialised, so the
      // lockout counts every attempt. Failures commit their counter before the 401 is thrown.
      const outcome = await db.transaction().execute(async (tx) => {
        const user = await tx
          .selectFrom('app_user')
          .selectAll()
          .where((eb) => eb(eb.fn('lower', ['email']), '=', req.body.email))
          .$if(config.multiTenant, (q) => q.where('organization_id', 'in', orgOfHost(req.hostname)))
          .forUpdate()
          .executeTakeFirst();
        const usable = user && user.status === 'active' && user.password_hash;
        const ok = await verifyPassword(usable ? user.password_hash : dummyHash, req.body.password);
        if (!user || !usable) return null;
        const locked = user.locked_until !== null && user.locked_until > new Date();
        if (!ok || locked) {
          // While the lock runs nothing counts, or a stranger could prolong it at will.
          if (!locked) {
            const fails = user.failed_logins + 1;
            // Progressive lockout from the 5th failure: 1, 2, 4 … minutes, capped at one hour.
            const lockedUntil = fails >= MAX_FAILS ? new Date(Date.now() + Math.min(60, 2 ** (fails - MAX_FAILS)) * 60_000) : user.locked_until;
            await tx.updateTable('app_user').set({ failed_logins: fails, locked_until: lockedUntil }).where('id', '=', user.id).execute();
          }
          await audit(tx, user.organization_id, null, { action: locked ? 'auth.login_locked' : 'auth.login_failed', entityType: 'app_user', entityId: user.id });
          return null;
        }
        // With a second factor the password alone proves nothing yet: no session, and the failure counter stays.
        if ((user.totp_enabled_at || user.passkey_count > 0) && !config.demoMode) return { user, ticket: ticketFor(user.id), token: null };
        await tx.updateTable('app_user').set({ failed_logins: 0, locked_until: null, last_login_at: new Date() }).where('id', '=', user.id).execute();
        await audit(tx, user.organization_id, userActor(user), { action: 'auth.login', entityType: 'app_user', entityId: user.id });
        return { user, ticket: null, token: await insertSession(tx, user.id, req.headers['user-agent']) };
      });
      // Locked, unknown and wrong-password attempts get the same answer.
      if (!outcome) throw invalidCredentials();
      if (outcome.ticket) return { totpRequired: true as const, ticket: outcome.ticket };
      setSessionCookie(reply, outcome.token!);
      return meOf(db, outcome.user);
    },
  );

  app.post(
    '/auth/login/totp',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Anmeldung mit Code aus der Authenticator-App (oder Wiederherstellungscode) abschließen', body: z.object({ ticket: z.string().max(200), code: totpCode }), response: { 200: me } } },
    async (req, reply) => {
      const userId = userOfTicket(req.body.ticket);
      if (!userId) throw new Problem(401, 'ticket-expired', 'Die Anmeldung ist abgelaufen. Bitte gib Dein Passwort noch einmal ein.');
      const outcome = await db.transaction().execute(async (tx) => {
        const user = await tx.selectFrom('app_user').selectAll().where('id', '=', userId).where('status', '=', 'active').forUpdate().executeTakeFirst();
        if (!user) return null;
        if (ticketStale(user, req.body.ticket)) throw new Problem(401, 'ticket-expired', 'Die Anmeldung ist abgelaufen. Bitte gib Dein Passwort noch einmal ein.');
        if (user.locked_until && user.locked_until > new Date()) return null;
        const used = await checkSecondFactor(tx, user, req.body.code);
        if (!used) {
          // Wrong codes count toward the same progressive lockout as wrong passwords.
          const fails = user.failed_logins + 1;
          const lockedUntil = fails >= MAX_FAILS ? new Date(Date.now() + Math.min(60, 2 ** (fails - MAX_FAILS)) * 60_000) : user.locked_until;
          await tx.updateTable('app_user').set({ failed_logins: fails, locked_until: lockedUntil }).where('id', '=', user.id).execute();
          await audit(tx, user.organization_id, null, { action: 'auth.totp_failed', entityType: 'app_user', entityId: user.id });
          return null;
        }
        return enter(tx, req, user, used === 'recovery' ? 'auth.login_recovery_code' : 'auth.login');
      });
      if (!outcome) throw new Problem(401, 'invalid-code', 'Der Code stimmt nicht.');
      setSessionCookie(reply, outcome.token);
      return meOf(db, outcome.user);
    },
  );

  // ---------- Second factor of the signed-in user ----------

  const currentSession = (req: { cookies: Record<string, string | undefined> }) => sha256(req.cookies.ov_session ?? '');

  /** A wrong code or password beside a session counts like a wrong sign-in: a stolen session cannot guess its way on. */
  async function wrongProof(tx: Db, req: FastifyRequest, user: AppUser) {
    const fails = user.failed_logins + 1;
    if (fails >= MAX_FAILS) {
      await tx.updateTable('app_user').set({ failed_logins: fails, locked_until: new Date(Date.now() + Math.min(60, 2 ** (fails - MAX_FAILS)) * 60_000) }).where('id', '=', user.id).execute();
      await tx.deleteFrom('session').where('token_hash', '=', currentSession(req)).execute();
      return 'locked' as const;
    }
    await tx.updateTable('app_user').set({ failed_logins: fails }).where('id', '=', user.id).execute();
    return 'wrong' as const;
  }
  const signedOut = () => new Problem(401, 'locked', 'Zu viele Fehlversuche. Du wurdest abgemeldet; melde Dich später wieder an.');

  /** Checks the signed-in person's password under the row lock; `check` may refuse first, `then` runs in the same transaction. */
  async function provePassword(req: FastifyRequest, actor: Actor, password: string, wrong: { field: string; message: string }, on: { check?: (user: AppUser) => void; then?: (tx: Db) => Promise<unknown> } = {}) {
    const outcome = await db.transaction().execute(async (tx) => {
      const user = await tx.selectFrom('app_user').selectAll().where('id', '=', actor.id).forUpdate().executeTakeFirstOrThrow();
      on.check?.(user);
      // As at the sign-in, the right password does not count while the account is locked.
      if (user.locked_until && user.locked_until > new Date()) throw new Problem(429, 'locked', 'Dieses Konto ist vorübergehend gesperrt. Bitte versuch es später erneut.');
      if (await verifyPassword(user.password_hash, password)) {
        await tx.updateTable('app_user').set({ failed_logins: 0, locked_until: null }).where('id', '=', user.id).execute();
        await on.then?.(tx);
        return 'ok' as const;
      }
      await audit(tx, actor.organizationId, actor, { action: 'auth.step_up_failed', entityType: 'app_user', entityId: user.id, diff: { method: [null, 'password'] } });
      return wrongProof(tx, req, user);
    });
    if (outcome === 'locked') throw signedOut();
    if (outcome === 'wrong') throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [wrong] });
  }

  /** With a factor, only the factor confirms: the password must never replace it. */
  const noFactorYet = (user: AppUser) => {
    if (user.totp_enabled_at || user.passkey_count > 0) throw new Problem(409, 'second-factor', 'Bestätige mit Deinem zweiten Faktor.');
  };

  /**
   * Before a factor is set up or replaced, so a stolen session alone cannot attach the attacker's phone or key: a fresh
   * confirmation with the factor there is, the password for the first one, or a fresh provider sign-in without a password.
   */
  async function proveForFactor(req: FastifyRequest, actor: Actor, password: string | undefined) {
    if (actor.mfa?.enrolled || !actor.mfa?.password) return requireStepUp(actor);
    const wrong = { field: 'password', message: 'Bitte bestätige mit Deinem Passwort.' };
    if (!password) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [wrong] });
    await provePassword(req, actor, password, wrong, { check: noFactorYet });
  }

  app.post('/auth/totp/setup', { ...limited, schema: { tags: ['auth'], summary: 'Zweiten Faktor einrichten: neues Geheimnis für die Authenticator-App (noch nicht aktiv). Beim ersten Mal mit Passwort.', body: z.object({ password: z.string().max(128).optional() }).optional(), response: { 200: z.object({ secret: z.string(), uri: z.string() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    await proveForFactor(req, actor, req.body?.password);
    const user = await db.selectFrom('app_user').innerJoin('organization', 'organization.id', 'app_user.organization_id').select(['app_user.email', 'organization.name as org']).where('app_user.id', '=', actor.id).executeTakeFirstOrThrow();
    const secret = newSecret();
    // Stored as pending: the active secret keeps working until /auth/totp/enable confirms a code for the new one.
    await db.updateTable('app_user').set({ totp_pending_secret_encrypted: encrypt(secret) }).where('id', '=', actor.id).execute();
    return { secret, uri: otpauthUri(secret, user.email, `${BRAND.name} ${user.org}`) };
  });

  app.post('/auth/totp/enable', { schema: { tags: ['auth'], summary: 'Zweiten Faktor mit einem Code bestätigen; gibt zehn Wiederherstellungscodes einmalig aus', body: z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Sechs Ziffern aus der App.') }), response: { 200: z.object({ recoveryCodes: z.array(z.string()) }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const codes = recoveryCodes();
    await db.transaction().execute(async (tx) => {
      const user = await tx.selectFrom('app_user').selectAll().where('id', '=', actor.id).forUpdate().executeTakeFirstOrThrow();
      if (!user.totp_pending_secret_encrypted) throw new Problem(409, 'no-setup', 'Starte die Einrichtung zuerst.');
      const secret = decrypt(user.totp_pending_secret_encrypted);
      const step = verifyCode(secret, req.body.code);
      if (step === null) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'code', message: 'Der Code stimmt nicht. Prüf die Uhrzeit auf dem Handy.' }] });
      await tx.updateTable('app_user').set({ totp_secret_encrypted: encrypt(secret), totp_pending_secret_encrypted: null, totp_enabled_at: new Date(), totp_last_step: step }).where('id', '=', user.id).execute();
      // Sessions that only ever passed the password end here; this one is now confirmed.
      await tx.deleteFrom('session').where('user_id', '=', user.id).where('token_hash', '!=', currentSession(req)).execute();
      await tx.deleteFrom('totp_recovery_code').where('user_id', '=', user.id).execute();
      await tx.insertInto('totp_recovery_code').values(codes.map((c) => ({ user_id: user.id, code_hash: blindIndex(`recovery:${c}`) }))).execute();
      await tx.updateTable('session').set({ mfa_at: new Date(), mfa_oidc: false }).where('token_hash', '=', currentSession(req)).execute();
      await audit(tx, actor.organizationId, actor, { action: 'auth.totp_enabled', entityType: 'app_user', entityId: user.id });
    });
    return { recoveryCodes: codes };
  });

  app.post('/auth/step-up', { ...limited, schema: { tags: ['auth'], summary: 'Kritische Aktion mit Code bestätigen (gilt zehn Minuten)', body: z.object({ code: totpCode }), response: { 200: z.object({ ok: z.boolean() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const ok = await db.transaction().execute(async (tx) => {
      const user = await tx.selectFrom('app_user').selectAll().where('id', '=', actor.id).forUpdate().executeTakeFirstOrThrow();
      const used = await checkSecondFactor(tx, user, req.body.code);
      await audit(tx, actor.organizationId, actor, { action: used ? `auth.step_up${used === 'recovery' ? '_recovery_code' : ''}` : 'auth.step_up_failed', entityType: 'app_user', entityId: user.id });
      if (used) {
        await tx.updateTable('app_user').set({ failed_logins: 0 }).where('id', '=', user.id).execute();
        await tx.updateTable('session').set({ mfa_at: new Date(), mfa_oidc: false }).where('token_hash', '=', currentSession(req)).execute();
        return 'ok' as const;
      }
      return wrongProof(tx, req, user);
    });
    if (ok === 'locked') throw signedOut();
    if (ok === 'wrong') throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'code', message: 'Der Code stimmt nicht.' }] });
    return { ok: true };
  });

  app.post('/auth/step-up/password', { ...limited, schema: { tags: ['auth'], summary: 'Kritische Aktion mit dem Passwort bestätigen, nur für Zugänge ohne zweiten Faktor (gilt zehn Minuten)', body: z.object({ password: z.string().min(1).max(128) }), response: { 200: z.object({ ok: z.literal(true) }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    // Also covers a session whose factor is the provider's (oidc) and, where a factor is mandatory, the missing one.
    if (actor.mfa?.enrolled || actor.mfa?.required) throw new Problem(409, 'second-factor', 'Bestätige mit Deinem zweiten Faktor.');
    await provePassword(req, actor, req.body.password, { field: 'password', message: 'Das Passwort stimmt nicht.' }, {
      check: noFactorYet,
      then: async (tx) => {
        await tx.updateTable('session').set({ mfa_at: new Date() }).where('token_hash', '=', currentSession(req)).execute();
        await audit(tx, actor.organizationId, actor, { action: 'auth.step_up_password', entityType: 'app_user', entityId: actor.id });
      },
    });
    return { ok: true as const };
  });

  app.post('/auth/second-factor/postpone', { schema: { tags: ['auth'], summary: 'Erinnerung an den zweiten Faktor für 30 Tage ausblenden', body: z.object({}).optional(), response: { 200: me } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const u = await db.updateTable('app_user').set({ mfa_remind_after: remindAgainAt() }).where('id', '=', actor.id).returningAll().executeTakeFirstOrThrow();
    return meOf(db, u, actor.grants, actor.mfa);
  });

  // ---------- Passkeys ----------

  app.post('/auth/passkeys/register/options', { ...limited, schema: { tags: ['auth'], summary: 'Passkey einrichten: Optionen für den Browser. Beim ersten zweiten Faktor mit Passwort.', body: z.object({ password: z.string().max(128).optional() }).optional(), response: { 200: passkeyOptions } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    await proveForFactor(req, actor, req.body?.password);
    const user = await db.selectFrom('app_user').select(['email', 'name']).where('id', '=', actor.id).executeTakeFirstOrThrow();
    const options = await generateRegistrationOptions({
      rpName: BRAND.name,
      rpID: rpIdOf(req),
      userID: new TextEncoder().encode(actor.id),
      userName: user.email,
      userDisplayName: user.name,
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      excludeCredentials: await keysOf(db, actor.id),
    });
    await storeChallenge(db, reply, 'register', actor.id, options.challenge);
    return { ...options };
  });

  app.post('/auth/passkeys/register/verify', { ...limited, schema: { tags: ['auth'], summary: 'Passkey speichern; als erster zweiter Faktor gibt er zehn Wiederherstellungscodes einmalig aus', body: z.object({ response: passkeyResponse, label: z.string().trim().min(1).max(80).optional() }), response: { 200: z.object({ recoveryCodes: z.array(z.string()).optional() }) } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const invalid = () => new Problem(400, 'invalid-passkey', 'Der Passkey konnte nicht bestätigt werden. Bitte versuch es noch einmal.');
    const key = await verifyNewPasskey(req, req.body.response, await takeChallenge(db, req, reply, 'register', actor.id));
    if (!key) throw invalid();
    return db.transaction().execute(async (tx) => {
      const user = await tx.selectFrom('app_user').selectAll().where('id', '=', actor.id).forUpdate().executeTakeFirstOrThrow();
      // An admin reset or a new password ends the session: then this request must not attach a key any more.
      const session = await tx.updateTable('session').set({ mfa_at: new Date(), mfa_oidc: false }).where('token_hash', '=', currentSession(req)).where('user_id', '=', user.id).executeTakeFirst();
      if (!session.numUpdatedRows) throw unauthorized();
      const added = await tx
        .insertInto('webauthn_credential')
        .values({ user_id: user.id, credential_id: key.credential.id, public_key: Buffer.from(key.credential.publicKey), counter: key.credential.counter, transports: key.credential.transports ?? null, backed_up: key.credentialBackedUp, device_label: req.body.label ?? deviceLabel(req.headers['user-agent']) })
        .onConflict((oc) => oc.column('credential_id').doNothing())
        .executeTakeFirst();
      if (!added.numInsertedOrUpdatedRows) throw invalid();
      await countPasskeys(tx, user.id);
      await audit(tx, actor.organizationId, actor, { action: 'auth.passkey_registered', entityType: 'app_user', entityId: user.id });
      if (user.totp_enabled_at || user.passkey_count > 0) return {};
      // The first second factor: sessions that only ever passed the password end here.
      await tx.deleteFrom('session').where('user_id', '=', user.id).where('token_hash', '!=', currentSession(req)).execute();
      const codes = recoveryCodes();
      await tx.deleteFrom('totp_recovery_code').where('user_id', '=', user.id).execute();
      await tx.insertInto('totp_recovery_code').values(codes.map((c) => ({ user_id: user.id, code_hash: blindIndex(`recovery:${c}`) }))).execute();
      return { recoveryCodes: codes };
    });
  });

  app.get('/auth/passkeys', { schema: { tags: ['auth'], summary: 'Meine Passkeys', response: { 200: z.array(z.object({ id: z.string(), label: z.string().nullable(), createdAt: z.string(), lastUsedAt: z.string().nullable() })) } } }, async (req) => {
    const actor = requireActor(req);
    if (actor.kind !== 'user') return [];
    const iso = (d: Date) => d.toISOString();
    const keys = await db.selectFrom('webauthn_credential').selectAll().where('user_id', '=', actor.id).orderBy('created_at', 'desc').execute();
    return keys.map((k) => ({ id: k.id, label: k.device_label, createdAt: iso(k.created_at), lastUsedAt: k.last_used_at && iso(k.last_used_at) }));
  });

  app.delete('/auth/passkeys/:id', { ...limited, schema: { tags: ['auth'], summary: 'Eigenen Passkey entfernen', params: z.object({ id: z.uuid() }), body: z.object({}).optional(), response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    requireStepUp(actor);
    await db.transaction().execute(async (tx) => {
      const user = await tx.selectFrom('app_user').select(['id', 'totp_enabled_at']).where('id', '=', actor.id).forUpdate().executeTakeFirstOrThrow();
      const r = await tx.deleteFrom('webauthn_credential').where('id', '=', req.params.id).where('user_id', '=', user.id).executeTakeFirst();
      if (!r.numDeletedRows) throw new Problem(404, 'not-found', 'Diesen Passkey gibt es nicht.');
      const left = await countPasskeys(tx, user.id);
      if (!left && !user.totp_enabled_at) await tx.deleteFrom('totp_recovery_code').where('user_id', '=', user.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'auth.passkey_removed', entityType: 'app_user', entityId: user.id });
    });
    reply.status(204);
    return null;
  });

  app.post('/auth/passkey/options', { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Anmeldung mit Passkey beginnen: ohne Passwort, oder mit Ticket als zweiter Schritt nach dem Passwort', body: z.object({ ticket: z.string().max(200).optional() }).optional(), response: { 200: passkeyOptions } } }, async (req, reply) => {
    const ticket = req.body?.ticket;
    let userId: string | null = null;
    if (ticket !== undefined) {
      userId = userOfTicket(ticket);
      const user = userId && (await db.selectFrom('app_user').select('password_changed_at').where('id', '=', userId).where('status', '=', 'active').executeTakeFirst());
      if (!user || ticketStale(user, ticket)) throw ticketExpired();
    }
    const options = await generateAuthenticationOptions({ rpID: rpIdOf(req), userVerification: 'required', allowCredentials: userId ? await keysOf(db, userId) : undefined });
    await storeChallenge(db, reply, 'login', userId, options.challenge);
    return { ...options };
  });

  app.post('/auth/passkey/verify', { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Anmeldung mit Passkey abschließen; gilt als mit zweitem Faktor bestätigt', body: z.object({ ticket: z.string().max(200).optional(), response: passkeyResponse }), response: { 200: me } } }, async (req, reply) => {
    const { ticket, response } = req.body;
    const ticketUser = ticket === undefined ? null : userOfTicket(ticket);
    const challenge = await takeChallenge(db, req, reply, 'login', ticketUser);
    if (ticket !== undefined && !ticketUser) throw ticketExpired();
    const outcome = await db.transaction().execute(async (tx) => {
      const userId = ticketUser ?? (await tx.selectFrom('webauthn_credential').select('user_id').where('credential_id', '=', response.id).executeTakeFirst())?.user_id;
      const user = userId && (await tx.selectFrom('app_user').selectAll().where('id', '=', userId).where('status', '=', 'active').forUpdate().executeTakeFirst());
      if (!user) return null;
      if (ticket !== undefined && ticketStale(user, ticket)) throw ticketExpired();
      // As for the password: under managed hosting only on the organisation's own host name.
      if (config.multiTenant && (await tx.selectFrom('organization').select('hostname').where('id', '=', user.organization_id).executeTakeFirst())?.hostname !== rpIdOf(req)) return null;
      if (!(await usePasskey(tx, req, user.id, response, challenge))) {
        // Returned, not thrown: the event must outlast the refusal.
        await audit(tx, user.organization_id, null, { action: 'auth.login_failed', entityType: 'app_user', entityId: user.id, diff: { method: [null, 'passkey'] } });
        return null;
      }
      // A lock after wrong passwords or codes does not hold here: the key has proved who is asking.
      return enter(tx, req, user, 'auth.login');
    });
    if (!outcome) throw new Problem(401, 'invalid-passkey', 'Der Passkey wurde nicht akzeptiert.');
    setSessionCookie(reply, outcome.token);
    return meOf(db, outcome.user);
  });

  app.post('/auth/step-up/passkey/options', { ...limited, schema: { tags: ['auth'], summary: 'Kritische Aktion mit Passkey bestätigen: Optionen für den Browser', body: z.object({}).optional(), response: { 200: passkeyOptions } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const options = await generateAuthenticationOptions({ rpID: rpIdOf(req), userVerification: 'required', allowCredentials: await keysOf(db, actor.id) });
    await storeChallenge(db, reply, 'step_up', actor.id, options.challenge);
    return { ...options };
  });

  app.post('/auth/step-up/passkey/verify', { ...limited, schema: { tags: ['auth'], summary: 'Kritische Aktion mit Passkey bestätigen (gilt zehn Minuten)', body: z.object({ response: passkeyResponse }), response: { 200: z.object({ ok: z.literal(true) }) } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const challenge = await takeChallenge(db, req, reply, 'step_up', actor.id);
    const ok = await db.transaction().execute(async (tx) => {
      await tx.selectFrom('app_user').select('id').where('id', '=', actor.id).forUpdate().executeTakeFirstOrThrow();
      if (!(await usePasskey(tx, req, actor.id, req.body.response, challenge))) {
        await audit(tx, actor.organizationId, actor, { action: 'auth.step_up_failed', entityType: 'app_user', entityId: actor.id, diff: { method: [null, 'passkey'] } });
        return false;
      }
      await tx.updateTable('app_user').set({ failed_logins: 0 }).where('id', '=', actor.id).execute();
      await tx.updateTable('session').set({ mfa_at: new Date(), mfa_oidc: false }).where('token_hash', '=', currentSession(req)).execute();
      await audit(tx, actor.organizationId, actor, { action: 'auth.step_up', entityType: 'app_user', entityId: actor.id });
      return true;
    });
    if (!ok) throw new Problem(400, 'invalid-passkey', 'Der Passkey wurde nicht akzeptiert.');
    return { ok: true as const };
  });

  app.get('/auth/sessions', { schema: { tags: ['auth'], summary: 'Meine aktiven Anmeldungen', response: { 200: z.array(z.object({ id: z.string(), current: z.boolean(), userAgent: z.string().nullable(), createdAt: z.string(), lastSeenAt: z.string() })) } } }, async (req) => {
    const actor = requireActor(req);
    if (actor.kind !== 'user') return [];
    const rows = await db.selectFrom('session').select(['token_hash', 'user_agent', 'created_at', 'last_seen_at']).where('user_id', '=', actor.id).where('expires_at', '>', new Date()).$if(!config.oidcTrustMfa, (qb) => qb.where('mfa_oidc', '=', false)).orderBy('last_seen_at', 'desc').execute();
    return rows.map((r) => ({ id: r.token_hash.slice(0, 12), current: r.token_hash === currentSession(req), userAgent: r.user_agent, createdAt: r.created_at.toISOString(), lastSeenAt: r.last_seen_at.toISOString() }));
  });

  app.post('/auth/sessions/revoke-others', { schema: { tags: ['auth'], summary: 'Alle anderen Anmeldungen beenden', body: z.object({}).optional(), response: { 200: z.object({ revoked: z.number() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const revoked = await db.transaction().execute(async (tx) => {
      const r = await tx.deleteFrom('session').where('user_id', '=', actor.id).where('token_hash', '!=', currentSession(req)).executeTakeFirst();
      await audit(tx, actor.organizationId, actor, { action: 'auth.sessions_revoked', entityType: 'app_user', entityId: actor.id });
      return Number(r.numDeletedRows);
    });
    return { revoked };
  });

  app.post(
    '/auth/logout',
    { schema: { tags: ['auth'], summary: 'Abmelden', body: z.object({}).optional(), response: { 204: z.null() } } },
    async (req, reply) => {
      await destroySession(db, req, reply);
      reply.status(204);
      return null;
    },
  );

  app.get('/auth/me', { schema: { tags: ['auth'], summary: 'Das angemeldete Konto mit seinen effektiven Rechten', response: { 200: me } } }, async (req) => {
    const actor = requireActor(req);
    if (actor.kind !== 'user') throw new Problem(400, 'not-a-user', 'API-Schlüssel haben kein Benutzerkonto.');
    return meOf(db, await db.selectFrom('app_user').selectAll().where('id', '=', actor.id).executeTakeFirstOrThrow(), actor.grants, actor.mfa);
  });

  app.put('/auth/me/overview', { schema: { tags: ['auth'], summary: 'Eigene Übersicht anordnen: Reihenfolge und ausgeblendete Abschnitte', body: overviewLayout, response: { 200: me } } }, async (req) => {
    const actor = requireActor(req);
    if (actor.kind !== 'user') throw new Problem(400, 'not-a-user', 'API-Schlüssel haben kein Benutzerkonto.');
    const u = await db.updateTable('app_user').set({ overview_layout: JSON.stringify({ order: [...new Set(req.body.order)], hidden: [...new Set(req.body.hidden)] }) }).where('id', '=', actor.id).returningAll().executeTakeFirstOrThrow();
    return meOf(db, u, actor.grants, actor.mfa);
  });

  // ---------- Forgotten and changed passwords ----------

  const invalidPassword = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', message, { errors: [{ field, message }] });
  const okBody = z.object({ ok: z.literal(true) });

  /** Stores a fresh reset token (hash only) and mails the link; at most one link per account and five minutes. */
  async function issueReset(email: string, hostname: string, requestLanguage: UiLang) {
    const user = await db
      .selectFrom('app_user')
      .innerJoin('organization', 'organization.id', 'app_user.organization_id')
      .select(['app_user.id', 'app_user.name', 'app_user.email', 'app_user.organization_id', 'app_user.ui_language', 'organization.hostname'])
      .where((eb) => eb(eb.fn('lower', ['app_user.email']), '=', email))
      .where('app_user.status', '=', 'active')
      .where('app_user.password_hash', 'is not', null)
      .$if(config.multiTenant, (q) => q.where('app_user.organization_id', 'in', orgOfHost(hostname)))
      .executeTakeFirst();
    if (!user) return;
    const token = randomBytes(32).toString('base64url');
    const issued = await db.transaction().execute(async (tx) => {
      const r = await tx
        .updateTable('app_user')
        .set({ reset_token_hash: sha256(token), reset_expires_at: new Date(Date.now() + RESET_MINUTES * 60_000) })
        .where('id', '=', user.id)
        .where((eb) => eb.or([eb('reset_expires_at', 'is', null), eb('reset_expires_at', '<', new Date(Date.now() + (RESET_MINUTES - 5) * 60_000))]))
        .executeTakeFirst();
      if (!r.numUpdatedRows) return false;
      await audit(tx, user.organization_id, null, { action: 'auth.password_reset_requested', entityType: 'app_user', entityId: user.id });
      return true;
    });
    if (issued) await sendSystemMail(db, user.organization_id, 'password_reset', user.email, { name: user.name, vorname: user.name.split(' ')[0], link: `${appUrlOf(user)}/passwort-neu#${token}` }, [], user.ui_language ?? requestLanguage);
  }

  app.post(
    '/auth/password/forgot',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Link zum Zurücksetzen des Passworts per E-Mail anfordern (antwortet immer gleich, damit niemand Adressen ausprobieren kann)', body: passwordForgotBody, response: { 200: okBody } } },
    async (req) => {
      // Not awaited: the answer takes as long for known as for unknown addresses. The public demo sends no mail.
      if (!config.demoMode) void issueReset(req.body.email, req.hostname, req.uiLang).catch((err: unknown) => req.log.error(err, 'password reset failed'));
      return { ok: true as const };
    },
  );

  app.post(
    '/auth/password/reset',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Neues Passwort mit dem Link aus der E-Mail setzen; beendet alle Anmeldungen und Agenten-Tokens, danach normal anmelden (mit zweitem Faktor, falls eingerichtet)', body: passwordResetBody, response: { 200: okBody } } },
    async (req) => {
      const pwProblem = passwordProblem(req.body.password);
      if (pwProblem) throw invalidPassword('password', pwProblem);
      const passwordHash = await hashPassword(req.body.password);
      await db.transaction().execute(async (tx) => {
        const u = await tx
          .updateTable('app_user')
          .set({ password_hash: passwordHash, reset_token_hash: null, reset_expires_at: null, password_changed_at: new Date(), updated_at: new Date() })
          .where('reset_token_hash', '=', sha256(req.body.token))
          .where('reset_expires_at', '>', new Date())
          .where('status', '=', 'active')
          .returningAll()
          .executeTakeFirst();
        if (!u) throw new Problem(400, 'invalid-reset', 'Der Link ist ungültig oder abgelaufen.', 'Fordere auf der Anmeldeseite einen neuen an.');
        // The mailed link proves who is asking, so wrong passwords of a stranger no longer keep the person out. Wrong codes
        // still do: only somebody with the password gets that far, and a mailbox must not buy more guesses at the second factor.
        const codes = await tx.selectFrom('audit_event').select('id').where('organization_id', '=', u.organization_id).where('entity_id', '=', u.id).where('action', '=', 'auth.totp_failed').where('at', '>', new Date(Date.now() - 86_400_000)).limit(1).executeTakeFirst();
        if (!codes) await tx.updateTable('app_user').set({ failed_logins: 0, locked_until: null }).where('id', '=', u.id).execute();
        // No session here: the sign-in afterwards still asks for the second factor.
        await tx.deleteFrom('session').where('user_id', '=', u.id).execute();
        await revokeAllTokens(tx, { organizationId: u.organization_id, userId: u.id }, userActor(u));
        await audit(tx, u.organization_id, userActor(u), { action: 'auth.password_reset', entityType: 'app_user', entityId: u.id });
      });
      return { ok: true as const };
    },
  );

  app.post('/auth/password', { ...limited, schema: { tags: ['auth'], summary: 'Eigenes Passwort ändern (mit dem bisherigen); beendet alle anderen Anmeldungen und die eigenen Agenten-Tokens', body: passwordChangeBody, response: { 200: okBody } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const row = await db.selectFrom('app_user').select('password_hash').where('id', '=', actor.id).executeTakeFirstOrThrow();
    await provePassword(req, actor, req.body.currentPassword, { field: 'currentPassword', message: 'Das bisherige Passwort stimmt nicht.' });
    const pwProblem = passwordProblem(req.body.newPassword);
    if (pwProblem) throw invalidPassword('newPassword', pwProblem);
    const passwordHash = await hashPassword(req.body.newPassword);
    await db.transaction().execute(async (tx) => {
      // Only if the password is still the one just checked and this session still exists: a reset in between wins.
      // The user row first, then sessions, in the same order as the reset (no deadlock).
      const r = await tx.updateTable('app_user').set({ password_hash: passwordHash, reset_token_hash: null, reset_expires_at: null, password_changed_at: new Date(), updated_at: new Date() }).where('id', '=', actor.id).where('password_hash', '=', row.password_hash).executeTakeFirst();
      const alive = Number(r.numUpdatedRows) > 0 && (await tx.selectFrom('session').select('token_hash').where('token_hash', '=', currentSession(req)).where('user_id', '=', actor.id).forUpdate().executeTakeFirst());
      if (!alive) throw new Problem(409, 'password-changed', 'Das Passwort wurde inzwischen geändert.', 'Melde Dich neu an und versuch es noch einmal.');
      await tx.deleteFrom('session').where('user_id', '=', actor.id).where('token_hash', '!=', currentSession(req)).execute();
      await revokeAllTokens(tx, { organizationId: actor.organizationId, userId: actor.id }, actor);
      await audit(tx, actor.organizationId, actor, { action: 'auth.password_changed', entityType: 'app_user', entityId: actor.id });
    });
    return { ok: true as const };
  });

  app.post(
    '/auth/accept-invite',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Einladung annehmen und Passwort setzen', body: acceptInviteBody, response: { 200: me } } },
    async (req, reply) => {
      const pwProblem = passwordProblem(req.body.password);
      if (pwProblem) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', pwProblem, { errors: [{ field: 'password', message: pwProblem }] });
      const passwordHash = await hashPassword(req.body.password);
      const { user, token } = await db.transaction().execute(async (tx) => {
        const u = await tx
          .updateTable('app_user')
          .set({ password_hash: passwordHash, invite_token_hash: null, invite_expires_at: null, failed_logins: 0, locked_until: null, updated_at: new Date() })
          .where('invite_token_hash', '=', sha256(req.body.token))
          .where('invite_expires_at', '>', new Date())
          .where('status', '=', 'active')
          .where('password_hash', 'is', null)
          .returningAll()
          .executeTakeFirst();
        if (!u) throw new Problem(400, 'invalid-invite', 'Der Einladungslink ist ungültig oder abgelaufen.');
        await tx.deleteFrom('session').where('user_id', '=', u.id).execute();
        await audit(tx, u.organization_id, userActor(u), { action: 'auth.invite_accepted', entityType: 'app_user', entityId: u.id });
        return { user: u, token: await insertSession(tx, u.id, req.headers['user-agent']) };
      });
      setSessionCookie(reply, token);
      return meOf(db, user);
    },
  );
};


/** An organisation with its built-in roles and a first admin (setup, or the operator under managed hosting). */
export async function createOrganization(tx: Db, v: { name: string; isDemo: boolean; hostname: string | null; admin: { email: string; name: string; passwordHash: string | null } }) {
  const org = await tx.insertInto('organization').values({ name: v.name, is_demo: v.isDemo, hostname: v.hostname }).returningAll().executeTakeFirstOrThrow();
  const user = await tx
    .insertInto('app_user')
    .values({ organization_id: org.id, email: v.admin.email, name: v.admin.name, password_hash: v.admin.passwordHash })
    .returningAll()
    .executeTakeFirstOrThrow();
  await sql`select ov_seed_builtin_roles(${org.id}::uuid)`.execute(tx);
  const admin = await tx.selectFrom('role').select('id').where('organization_id', '=', org.id).where('builtin_key', '=', 'admin').executeTakeFirstOrThrow();
  await tx.insertInto('role_grant').values({ organization_id: org.id, user_id: user.id, role_id: admin.id }).execute();
  return { org, user };
}
