import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import type { Db } from '../src/server/db.ts';
import { hashPassword } from '../src/server/auth/password.ts';
import { deviceLabel } from '../src/server/auth/webauthn.ts';
import { createOrganization } from '../src/server/routes/auth.ts';
import { client, enrollTotp, reset, setupOrganization, testApp, totpNow, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

const PASSWORD = 'ein-sehr-langes-passwort';
const ADMIN = { email: 'erika@example.org', password: 'korrekt-pferd-batterie' };
const KIM = 'kim@example.org';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const b64 = (b: Uint8Array | string) => Buffer.from(b).toString('base64url');
const sha = (v: string | Buffer) => createHash('sha256').update(v).digest();

/** A software authenticator with one ES256 key. `counter` is the value the next answer carries; null = always 0. */
function authenticator(host = 'localhost') {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const rawId = randomBytes(16);
  const id = b64(rawId);
  const key = {
    id,
    counter: 1 as number | null,
    verified: true,
    origin: `http://${host}`,
    rpId: host,
    authData(attested?: Buffer) {
      const counter = Buffer.alloc(4);
      counter.writeUInt32BE(key.counter ?? 0);
      if (key.counter !== null) key.counter += 1;
      return Buffer.concat([sha(key.rpId), Buffer.from([0x01 | (key.verified ? 0x04 : 0) | (attested ? 0x40 : 0)]), counter, attested ?? Buffer.alloc(0)]);
    },
    clientData: (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin: key.origin, crossOrigin: false })),
    create(challenge: string) {
      const cose = new Map<number, number | Uint8Array>([[1, 2], [3, -7], [-1, 1], [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))], [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))]]);
      const attested = Buffer.concat([Buffer.alloc(16), Buffer.from([0, rawId.length]), rawId, isoCBOR.encode(cose)]);
      const attestation = new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', new Uint8Array(key.authData(attested))]]);
      return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64(key.clientData('webauthn.create', challenge)), attestationObject: b64(isoCBOR.encode(attestation as never)), transports: ['internal'] } };
    },
    get(challenge: string) {
      const authData = key.authData();
      const clientData = key.clientData('webauthn.get', challenge);
      return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64(clientData), authenticatorData: b64(authData), signature: b64(sign('sha256', Buffer.concat([authData, sha(clientData)]), privateKey)) } };
    },
  };
  return key;
}
type Key = ReturnType<typeof authenticator>;

const post = (url: string, payload: object, cookies: (string | undefined)[] = [], host?: string) =>
  ctx.app.inject({ method: 'POST', url: `/api/v1/auth${url}`, headers: { cookie: cookies.filter(Boolean).join('; '), 'user-agent': UA, ...(host ? { host } : {}) }, payload });
const cookieOf = (res: Awaited<ReturnType<typeof post>>, name: string) => {
  const c = res.cookies.find((x) => x.name === name);
  return c && `${name}=${c.value}`;
};

/** Options, then the answer of `key`, then verify: `use` gets a chance to change the world in between. */
async function ceremony(path: string, answer: (challenge: string) => object, opts: { session?: string; options?: object; verify?: object; host?: string; between?: () => Promise<unknown> } = {}) {
  const o = await post(`${path}/options`, opts.options ?? {}, [opts.session], opts.host);
  expect(o.statusCode, o.body).toBe(200);
  const response = answer(o.json().challenge);
  await opts.between?.();
  const flow = cookieOf(o, 'ov_wa');
  const send = () => post(`${path}/verify`, { ...opts.verify, response }, [opts.session, flow], opts.host);
  return { options: o, send, res: await send() };
}
const register = async (session: string, key: Key, password?: string, label?: string) => (await ceremony('/passkeys/register', key.create, { session, options: { password }, verify: { label } })).res;
const login = async (key: Key, ticket?: string, host?: string) => (await ceremony('/passkey', key.get, { options: { ticket }, verify: { ticket }, host })).res;
const stepUp = async (session: string, key: Key) => (await ceremony('/step-up/passkey', key.get, { session })).res;
const ticketOf = async (email = KIM, password = PASSWORD) => (await post('/login', { email, password })).json().ticket as string;

const userRow = (email = KIM) => ctx.db.selectFrom('app_user').selectAll().where('email', '=', email).executeTakeFirstOrThrow();
/** Without the password confirmation of the helper that made Kim's account. */
const actions = async (prefix: string) => (await ctx.db.selectFrom('audit_event').select(['action', 'diff', 'entity_id']).where('action', 'like', `${prefix}%`).where('action', '<>', 'auth.step_up_password').orderBy('id').execute());
const staleSessions = () => ctx.db.updateTable('session').set({ mfa_at: new Date(Date.now() - 25 * 60_000) }).execute();
const problem = (res: Awaited<ReturnType<typeof post>>, status: number, type: string, title?: string) => {
  expect(res.statusCode, res.body).toBe(status);
  expect(res.json().type).toMatch(new RegExp(`/${type}$`));
  if (title) expect(res.json().title).toBe(title);
};
/** Keeps the user row locked while `work` is already waiting for it, changes it, then lets go. */
async function whileLocked<T>(email: string, work: () => Promise<T>, change: (tx: Db, userId: string) => Promise<unknown>) {
  let result!: Promise<T>;
  await ctx.db.transaction().execute(async (tx) => {
    const { id } = await tx.selectFrom('app_user').select('id').where('email', '=', email).forUpdate().executeTakeFirstOrThrow();
    result = work();
    void result.catch(() => {});
    await new Promise((r) => setTimeout(r, 300));
    await change(tx, id);
  });
  return result;
}

let adminCookie: string;
let admin: ReturnType<typeof client>;
let adminSecret: string;
let kim: string;
beforeEach(async () => {
  config.multiTenant = false;
  config.demoMode = false;
  await reset(ctx.db);
  const s = await setupOrganization(ctx.app);
  adminCookie = s.cookie;
  adminSecret = s.totp.secret;
  admin = client(ctx.app, { cookie: adminCookie });
  // Kim starts without a second factor.
  kim = await userWithRole(ctx.app, adminCookie, 'Kassenführung', KIM);
});

describe('registering a passkey', () => {
  it('needs the password as the first second factor, ends other sessions and hands out ten codes', async () => {
    for (const password of [undefined, 'falsch']) {
      const r = await post('/passkeys/register/options', { password }, [kim]);
      problem(r, 400, 'validation', 'Die Eingaben sind nicht gültig.');
      expect(r.json().errors).toEqual([{ field: 'password', message: 'Bitte bestätige mit Deinem Passwort.' }]);
    }
    const other = cookieOf(await post('/login', { email: KIM, password: PASSWORD }), 'ov_session')!;
    const key = authenticator();
    const { options, res, send } = await ceremony('/passkeys/register', key.create, { session: kim, options: { password: PASSWORD } });
    expect(options.json()).toMatchObject({ rp: { id: 'localhost' }, user: { name: KIM }, attestation: 'none', authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' }, excludeCredentials: [] });
    expect(options.json().pubKeyCredParams[0]).toHaveProperty('alg');
    expect(options.cookies.find((c) => c.name === 'ov_wa')).toMatchObject({ httpOnly: true, sameSite: 'Lax', maxAge: 300 });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().recoveryCodes).toHaveLength(10);
    expect(res.cookies.find((c) => c.name === 'ov_wa')!.value).toBe('');
    problem(await send(), 400, 'invalid-passkey', 'Der Passkey konnte nicht bestätigt werden. Bitte versuch es noch einmal.');

    expect((await client(ctx.app, { cookie: other }).get('/auth/me')).status).toBe(401);
    const me = client(ctx.app, { cookie: kim });
    expect((await me.get('/auth/me')).body.mfa).toMatchObject({ enrolled: true, passkey: true, totp: false });
    expect((await me.get('/auth/passkeys')).body).toEqual([{ id: expect.any(String), label: 'Chrome, Linux', createdAt: expect.any(String), lastUsedAt: null }]);
    expect((await actions('auth.passkey')).map((a) => a.action)).toEqual(['auth.passkey_registered']);

    // The session counts as freshly confirmed, so a second key needs no password; the codes stay.
    const second = authenticator();
    const again = await ceremony('/passkeys/register', second.create, { session: kim, verify: { label: '  Schlüsselbund ' } });
    expect(again.options.json().excludeCredentials).toMatchObject([{ id: key.id, transports: ['internal'] }]);
    expect(again.res.json()).toEqual({});
    expect((await me.get('/auth/passkeys')).body.map((p: { label: string }) => p.label)).toEqual(['Schlüsselbund', 'Chrome, Linux']);
    expect((await userRow()).passkey_count).toBe(2);
    await staleSessions();
    problem(await post('/passkeys/register/options', { password: PASSWORD }, [kim]), 403, 'step-up-required');
  });

  it('adds a key next to TOTP without touching codes or sessions', async () => {
    const other = cookieOf(await post('/login/totp', { ticket: await ticketOf(ADMIN.email, ADMIN.password), code: totpNow(adminSecret, 1) }), 'ov_session')!;
    expect((await register(adminCookie, authenticator())).json()).toEqual({});
    expect((await client(ctx.app, { cookie: other }).get('/auth/me')).status).toBe(200);
  });

  it('refuses a key without user verification, from another site, or already registered', async () => {
    const unverified = authenticator();
    unverified.verified = false;
    problem(await register(kim, unverified, PASSWORD), 400, 'invalid-passkey');
    const foreign = authenticator();
    foreign.origin = 'https://boese.example';
    problem(await register(kim, foreign, PASSWORD), 400, 'invalid-passkey');
    const taken = authenticator();
    expect((await register(adminCookie, taken)).statusCode).toBe(200);
    problem(await register(kim, taken, PASSWORD), 400, 'invalid-passkey');
    expect((await userRow()).passkey_count).toBe(0);
  });

  it('attaches nothing once the session has ended, also when that happens while it waits', async () => {
    const key = authenticator();
    const o = await post('/passkeys/register/options', { password: PASSWORD }, [kim]);
    const response = key.create(o.json().challenge);
    const res = await whileLocked(KIM, () => post('/passkeys/register/verify', { response }, [kim, cookieOf(o, 'ov_wa')]), (tx, id) => tx.deleteFrom('session').where('user_id', '=', id).execute());
    problem(res, 401, 'unauthorized');
    expect(await ctx.db.selectFrom('webauthn_credential').select('id').execute()).toHaveLength(0);
  });

  it('is for people only', async () => {
    expect((await post('/passkeys/register/options', {})).statusCode).toBe(401);
    const role = (await admin.get('/roles')).body.find((r: { name: string }) => r.name === 'Vorstand');
    const { token } = (await admin.post('/api-tokens', { name: 'Skript', roleId: role.id })).body;
    const bot = client(ctx.app, { token });
    expect((await bot.get('/auth/passkeys')).body).toEqual([]);
    for (const path of ['/auth/passkeys/register/options', '/auth/step-up/passkey/options']) expect((await bot.post(path)).body.type).toMatch(/person-required$/);
    expect((await bot.del(`/auth/passkeys/${crypto.randomUUID()}`)).body.type).toMatch(/person-required$/);
  });

  it('names a device from its user agent', () => {
    expect(deviceLabel(UA)).toBe('Chrome, Linux');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1')).toBe('Safari, iOS');
    expect(deviceLabel('curl/8')).toBeNull();
    expect(deviceLabel()).toBeNull();
  });
});

describe('signing in with a passkey', () => {
  let key: Key;
  let codes: string[];
  beforeEach(async () => {
    key = authenticator();
    codes = (await register(kim, key, PASSWORD)).json().recoveryCodes;
  });

  it('works without a password and counts as confirmed', async () => {
    await ctx.db.updateTable('app_user').set({ failed_logins: 3, last_login_at: null }).where('email', '=', KIM).execute();
    const { options, res, send } = await ceremony('/passkey', key.get);
    expect(options.json()).toMatchObject({ rpId: 'localhost', userVerification: 'required' });
    expect(options.json().allowCredentials).toBeUndefined();
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ email: KIM, mfa: { enrolled: true, passkey: true } });
    const session = cookieOf(res, 'ov_session')!;
    expect((await ctx.app.inject({ method: 'DELETE', url: `/api/v1/auth/passkeys/${crypto.randomUUID()}`, headers: { cookie: session }, payload: {} })).statusCode).toBe(404); // past the step-up
    expect(await userRow()).toMatchObject({ failed_logins: 0, locked_until: null, last_login_at: expect.any(Date) });
    expect((await client(ctx.app, { cookie: kim }).get('/auth/passkeys')).body[0].lastUsedAt).toEqual(expect.any(String));
    expect((await actions('auth.login')).at(-1)).toMatchObject({ action: 'auth.login' });
    // The same answer again: the challenge is used up.
    problem(await send(), 401, 'invalid-passkey', 'Der Passkey wurde nicht akzeptiert.');
  });

  it('is the second step after the password, with a ticket and only for that account', async () => {
    const first = await post('/login', { email: KIM, password: PASSWORD });
    expect(first.json()).toEqual({ totpRequired: true, ticket: expect.any(String) });
    expect(cookieOf(first, 'ov_session')).toBeUndefined();
    const ticket = first.json().ticket;
    const { options, res } = await ceremony('/passkey', key.get, { options: { ticket }, verify: { ticket } });
    expect(options.json().allowCredentials).toMatchObject([{ id: key.id }]);
    expect(res.statusCode, res.body).toBe(200);

    const before = (await actions('auth.login_failed')).length;
    const adminKey = authenticator();
    await register(adminCookie, adminKey);
    problem(await login(adminKey, ticket), 401, 'invalid-passkey');
    const failed = await actions('auth.login_failed');
    expect(failed).toHaveLength(before + 1);
    expect(failed.at(-1)).toMatchObject({ entity_id: (await userRow()).id, diff: { method: [null, 'passkey'] } });

    for (const path of ['/passkey/options', '/passkey/verify']) problem(await post(path, { ticket: 'falsch', response: key.get('x') }), 401, 'ticket-expired', 'Die Anmeldung ist abgelaufen. Bitte gib Dein Passwort noch einmal ein.');
    // A password changed since makes the ticket worthless.
    const late = await ceremony('/passkey', key.get, { options: { ticket }, verify: { ticket }, between: () => ctx.db.updateTable('app_user').set({ password_changed_at: new Date() }).where('email', '=', KIM).execute() });
    problem(late.res, 401, 'ticket-expired');
    problem(await post('/passkey/options', { ticket }), 401, 'ticket-expired');
  });

  it('keeps the failure counter after a correct password alone, and skips the second step in demo mode', async () => {
    await ctx.db.updateTable('app_user').set({ failed_logins: 3 }).where('email', '=', KIM).execute();
    expect((await post('/login', { email: KIM, password: PASSWORD })).json().totpRequired).toBe(true);
    expect((await userRow()).failed_logins).toBe(3);
    config.demoMode = true;
    try {
      expect(cookieOf(await post('/login', { email: KIM, password: PASSWORD }), 'ov_session')).toBeDefined();
    } finally {
      config.demoMode = false;
    }
  });

  it('refuses expired, foreign and missing challenges', async () => {
    const expired = await ceremony('/passkey', key.get, { between: () => ctx.db.updateTable('webauthn_challenge').set({ expires_at: new Date(Date.now() - 1000) }).execute() });
    problem(expired.res, 401, 'invalid-passkey');
    expect(await ctx.db.selectFrom('webauthn_challenge').select('id').execute()).toHaveLength(0);
    // Issued for confirming an action, or for another person's second step.
    const confirm = await post('/step-up/passkey/options', {}, [kim]);
    problem(await post('/passkey/verify', { response: key.get(confirm.json().challenge) }, [cookieOf(confirm, 'ov_wa')]), 401, 'invalid-passkey');
    const bound = await post('/passkey/options', { ticket: await ticketOf() });
    problem(await post('/passkey/verify', { response: key.get(bound.json().challenge) }, [cookieOf(bound, 'ov_wa')]), 401, 'invalid-passkey');
    const open = await post('/passkey/options', {});
    const own = await post('/passkey/options', {});
    problem(await post('/passkey/verify', { response: key.get(open.json().challenge) }, [cookieOf(own, 'ov_wa')]), 401, 'invalid-passkey');
    for (const cookie of [undefined, 'ov_wa=kaputt', `ov_wa=${crypto.randomUUID()}`]) problem(await post('/passkey/verify', { response: key.get('x') }, [cookie]), 401, 'invalid-passkey');
  });

  it('uses a challenge up even when the answer was wrong', async () => {
    const o = await post('/passkey/options', {});
    const wrong = key.get('etwas-anderes');
    const right = key.get(o.json().challenge);
    problem(await post('/passkey/verify', { response: wrong }, [cookieOf(o, 'ov_wa')]), 401, 'invalid-passkey');
    problem(await post('/passkey/verify', { response: right }, [cookieOf(o, 'ov_wa')]), 401, 'invalid-passkey');
  });

  it('refuses a missing user verification, another origin, another site and a forged signature', async () => {
    for (const change of [{ verified: false }, { origin: 'https://localhost' }, { rpId: 'boese.example' }]) {
      const before = { verified: key.verified, origin: key.origin, rpId: key.rpId };
      Object.assign(key, change);
      problem(await login(key), 401, 'invalid-passkey');
      Object.assign(key, before);
    }
    const forged = authenticator();
    problem((await ceremony('/passkey', (c) => ({ ...forged.get(c), id: key.id, rawId: key.id }))).res, 401, 'invalid-passkey');
    expect((await login(key)).statusCode).toBe(200);
  });

  it('writes nothing for a key nobody has', async () => {
    const before = (await actions('auth.')).length;
    problem(await login(authenticator()), 401, 'invalid-passkey');
    expect(await actions('auth.')).toHaveLength(before);
  });

  it('wants the counter to move on, allows keys that never count, and lets one of two equal values through', async () => {
    key.counter = 10;
    expect((await login(key)).statusCode).toBe(200);
    for (const counter of [10, 3, 0]) {
      key.counter = counter;
      problem(await login(key), 401, 'invalid-passkey');
    }
    const answer = async () => {
      key.counter = 20;
      const o = await post('/passkey/options', {});
      return { response: key.get(o.json().challenge), flow: cookieOf(o, 'ov_wa') };
    };
    const both = [await answer(), await answer()];
    const statuses = await Promise.all(both.map(async ({ response, flow }) => (await post('/passkey/verify', { response }, [flow])).statusCode));
    expect(statuses.sort()).toEqual([200, 401]);

    const still = authenticator();
    still.counter = null;
    await register(adminCookie, still);
    for (let i = 0; i < 2; i++) expect((await login(still)).statusCode).toBe(200);
  });

  it('lets a proven key in while strangers lock the password, and keeps disabled accounts out', async () => {
    await ctx.db.updateTable('app_user').set({ failed_logins: 9, locked_until: new Date(Date.now() + 60_000) }).where('email', '=', KIM).execute();
    expect((await login(key)).statusCode).toBe(200);
    expect(await userRow()).toMatchObject({ failed_logins: 0, locked_until: null });
    await ctx.db.updateTable('app_user').set({ status: 'disabled' }).where('email', '=', KIM).execute();
    problem(await login(key), 401, 'invalid-passkey');
  });

  it('loses against an admin reset that runs at the same moment', async () => {
    const o = await post('/passkey/options', {});
    const response = key.get(o.json().challenge);
    const res = await whileLocked(KIM, () => post('/passkey/verify', { response }, [cookieOf(o, 'ov_wa')]), (tx, id) => tx.deleteFrom('webauthn_credential').where('user_id', '=', id).execute());
    problem(res, 401, 'invalid-passkey');
  });

  it('accepts the recovery codes of an account without an authenticator app, each once', async () => {
    const finish = async (code: string) => post('/login/totp', { ticket: await ticketOf(), code });
    expect((await finish('123456')).statusCode).toBe(401);
    expect((await finish(codes[0]!.toUpperCase())).statusCode).toBe(200);
    expect((await finish(codes[0]!)).statusCode).toBe(401);
    expect((await actions('auth.login_recovery')).map((a) => a.action)).toEqual(['auth.login_recovery_code']);
    await staleSessions();
    expect((await post('/step-up', { code: codes[1]! }, [kim])).statusCode).toBe(200);
    // Two people with the same code at the same time: one wins.
    const tickets = [await ticketOf(), await ticketOf()];
    const both = await Promise.all(tickets.map(async (ticket) => (await post('/login/totp', { ticket, code: codes[2]! })).statusCode));
    expect(both.sort()).toEqual([200, 401]);
    // Codes belong to one account.
    expect((await post('/step-up', { code: codes[3]! }, [adminCookie])).statusCode).toBe(400);
  });
});

describe('managed hosting', () => {
  it('accepts a key only on the host name of its organisation', async () => {
    const host = 'kunde-a.example.org';
    const passwordHash = await hashPassword(PASSWORD);
    const { org } = await ctx.db.transaction().execute((tx) => createOrganization(tx, { name: 'Organisation A', isDemo: false, hostname: host, admin: { email: 'ada@example.org', name: 'Ada Admin', passwordHash } }));
    config.multiTenant = true;
    const session = cookieOf(await post('/login', { email: 'ada@example.org', password: PASSWORD }, [], host), 'ov_session')!;
    const key = authenticator(host);
    const made = await ceremony('/passkeys/register', key.create, { session, options: { password: PASSWORD }, host: 'Kunde-A.example.org:80' });
    expect(made.res.statusCode, made.res.body).toBe(200);
    expect(made.options.json().rp.id).toBe(host);
    expect((await login(key, undefined, host)).statusCode).toBe(200);
    // The key answers correctly for the host asked, but the organisation lives elsewhere by now.
    await ctx.db.updateTable('organization').set({ hostname: 'kunde-b.example.org' }).where('id', '=', org.id).execute();
    problem(await login(key, undefined, host), 401, 'invalid-passkey');
  });
});

describe('confirming a critical action with a passkey', () => {
  it('refreshes the session, with own keys only', async () => {
    const kims = authenticator();
    await register(kim, kims, PASSWORD);
    const key = authenticator();
    await register(adminCookie, key);
    await staleSessions();
    await ctx.db.updateTable('app_user').set({ failed_logins: 2 }).execute();
    expect((await admin.post('/roles', { name: 'Neu', permissions: {} })).body.type).toMatch(/step-up-required$/);
    await ctx.db.updateTable('session').set({ mfa_oidc: true }).execute();
    config.oidcTrustMfa = true;
    try {
      // Kim's key confirms nothing for the admin.
      problem(await stepUp(adminCookie, kims), 400, 'invalid-passkey', 'Der Passkey wurde nicht akzeptiert.');
      expect((await actions('auth.step_up'))[0]).toMatchObject({ action: 'auth.step_up_failed', diff: { method: [null, 'passkey'] } });
      const ok = await ceremony('/step-up/passkey', key.get, { session: adminCookie });
      expect(ok.options.json().allowCredentials).toMatchObject([{ id: key.id }]);
      expect(ok.res.json()).toEqual({ ok: true });
      problem(await ok.send(), 400, 'invalid-passkey');
    } finally {
      config.oidcTrustMfa = false;
    }
    // Still valid with trust in the provider off: the session no longer rests on it.
    expect((await admin.post('/roles', { name: 'Neu', permissions: {} })).status).toBe(201);
    expect((await userRow(ADMIN.email)).failed_logins).toBe(0);
    expect((await actions('auth.step_up')).map((a) => a.action)).toEqual(['auth.step_up_failed', 'auth.step_up', 'auth.step_up_failed']);
  });

  it('fails when the key is removed at the same moment', async () => {
    const key = authenticator();
    await register(kim, key, PASSWORD);
    const o = await post('/step-up/passkey/options', {}, [kim]);
    const response = key.get(o.json().challenge);
    const res = await whileLocked(KIM, () => post('/step-up/passkey/verify', { response }, [kim, cookieOf(o, 'ov_wa')]), (tx, id) => tx.deleteFrom('webauthn_credential').where('user_id', '=', id).execute());
    problem(res, 400, 'invalid-passkey');
  });
});

describe('removing passkeys', () => {
  const codesLeft = async (email: string) => (await ctx.db.selectFrom('totp_recovery_code').select('id').where('user_id', '=', (await userRow(email)).id).execute()).length;

  it('removes own keys only and drops the recovery codes with the last factor', async () => {
    await register(kim, authenticator(), PASSWORD);
    await register(kim, authenticator());
    const me = client(ctx.app, { cookie: kim });
    const [a, b] = (await me.get('/auth/passkeys')).body as { id: string }[];
    expect((await admin.del(`/auth/passkeys/${a!.id}`)).body).toMatchObject({ status: 404, title: 'Diesen Passkey gibt es nicht.' });
    expect((await me.del(`/auth/passkeys/${a!.id}`)).status).toBe(204);
    expect((await userRow()).passkey_count).toBe(1);
    expect(await codesLeft(KIM)).toBe(10);
    await staleSessions();
    expect((await me.del(`/auth/passkeys/${b!.id}`)).body.type).toMatch(/step-up-required$/);
    await ctx.db.updateTable('session').set({ mfa_at: new Date() }).execute();
    expect((await me.del(`/auth/passkeys/${b!.id}`)).status).toBe(204);
    expect((await userRow()).passkey_count).toBe(0);
    expect(await codesLeft(KIM)).toBe(0);
    expect((await me.get('/auth/me')).body.mfa.enrolled).toBe(false);
    expect((await actions('auth.passkey_removed'))).toHaveLength(2);
  });

  it('keeps the codes while an authenticator app remains', async () => {
    await register(adminCookie, authenticator());
    const [p] = (await admin.get('/auth/passkeys')).body as { id: string }[];
    expect((await admin.del(`/auth/passkeys/${p!.id}`)).status).toBe(204);
    expect(await codesLeft(ADMIN.email)).toBe(10);
  });
});

describe('an admin resets the second factor', () => {
  it('removes app, passkeys, codes, sessions and agent tokens, and shows in the account list', async () => {
    await enrollTotp(ctx.app, kim);
    const key = authenticator();
    await register(kim, key);
    const { id } = await userRow();
    // Either kind counts as a second factor in the list.
    await ctx.db.updateTable('app_user').set({ totp_enabled_at: null }).where('id', '=', id).execute();
    const listed = async () => ((await admin.get('/users')).body as { id: string; totpEnabled: boolean }[]).find((u) => u.id === id)!.totpEnabled;
    expect(await listed()).toBe(true);

    const made = await client(ctx.app, { cookie: kim }).post('/personal-tokens', { name: 'Claude', access: 'read' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);

    const res = await admin.post(`/users/${id}/totp/reset`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ id, totpEnabled: false });
    expect(await userRow()).toMatchObject({ totp_secret_encrypted: null, totp_pending_secret_encrypted: null, totp_enabled_at: null, totp_last_step: null, passkey_count: 0 });
    for (const table of ['webauthn_credential', 'totp_recovery_code', 'session'] as const) expect(await ctx.db.selectFrom(table).select('user_id').where('user_id', '=', id).execute(), table).toHaveLength(0);
    expect((await actions('auth.totp_reset'))[0]!.entity_id).toBe(id);
    expect((await client(ctx.app, { token: made.body.token }).get('/auth/me')).status).toBe(401);
    expect(await actions('personal_token.revoked')).toHaveLength(1);
    problem(await login(key), 401, 'invalid-passkey');
    expect(cookieOf(await post('/login', { email: KIM, password: PASSWORD }), 'ov_session')).toBeDefined();
  });

  it('is not for the own account, strangers, or a stale confirmation', async () => {
    const self = (await userRow(ADMIN.email)).id;
    expect((await admin.post(`/users/${self}/totp/reset`)).body).toMatchObject({ status: 409, title: 'Deinen eigenen zweiten Faktor richtest Du unter Sicherheit neu ein.' });
    expect((await admin.post(`/users/${crypto.randomUUID()}/totp/reset`)).status).toBe(404);
    expect((await client(ctx.app, { cookie: kim }).post(`/users/${self}/totp/reset`)).status).toBe(403);
    await staleSessions();
    expect((await admin.post(`/users/${(await userRow()).id}/totp/reset`)).body.type).toMatch(/step-up-required$/);
  });
});
