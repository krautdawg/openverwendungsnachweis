import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, enrollTotp, reset, setupOrganization, testApp, totpNow } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

const EMAIL = 'erika@example.org';
const PASSWORD = 'korrekt-pferd-batterie';
type Client = ReturnType<typeof client>;

/** The second factor is recommended, never required: an account without one works, and confirms with its password. */
let cookie: string;
let admin: Client;
beforeEach(async () => {
  await reset(ctx.db);
  const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/setup', payload: { organizationName: 'Lindenhof', name: 'Erika Mustermann', email: EMAIL, password: PASSWORD } });
  cookie = `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}`;
  admin = client(ctx.app, { cookie });
});

const login = () => ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: EMAIL, password: PASSWORD } });
const signIn = async () => client(ctx.app, { cookie: `ov_session=${(await login()).cookies.find((c) => c.name === 'ov_session')!.value}` });
const stepUp = (who: Client, password = PASSWORD) => who.post('/auth/step-up/password', { password });
const critical = (who: Client, name = 'Einsicht') => who.post('/roles', { name, permissions: {} });
const age = (minutes: number) => ctx.db.updateTable('session').set({ mfa_at: new Date(Date.now() - minutes * 60_000) }).execute();
const audits = async () => (await ctx.db.selectFrom('audit_event').select('action').where('action', 'like', 'auth.step_up%').orderBy('id').execute()).map((a) => a.action);

describe('no second factor: nobody is locked out', () => {
  it('opens every module to each built-in role', async () => {
    expect((await admin.get('/auth/me')).body.mfa).toMatchObject({ required: false, enrolled: false, password: true });
    await stepUp(admin);
    const roles = (await admin.get('/roles')).body as { id: string; name: string }[];
    for (const [i, name] of ['Vorstand', 'Kassenführung', 'Prüfung'].entries()) {
      const made = await admin.post('/users', { name, email: `rolle${i}@example.org`, grants: [{ roleId: roles.find((r) => r.name === name)!.id }] });
      const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: made.body.inviteToken, password: PASSWORD } });
      const who = client(ctx.app, { cookie: `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}` });
      for (const url of name === 'Prüfung' ? ['/projects', '/tasks'] : ['/persons', '/documents', '/tasks']) expect((await who.get(url)).status, `${name} ${url}`).not.toBe(403);
    }
  });
});

describe('critical actions without a second factor', () => {
  it('ask for the password again, for ten minutes and this session only', async () => {
    const other = await signIn();
    const refused = await critical(other);
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ type: expect.stringMatching(/step-up-required$/), via: 'password' });

    const wrong = await stepUp(admin, 'falsch-falsch-falsch');
    expect(wrong.status).toBe(400);
    expect(wrong.body.errors).toEqual([{ field: 'password', message: 'Das Passwort stimmt nicht.' }]);
    expect((await critical(admin)).status).toBe(403);

    expect((await stepUp(admin)).status).toBe(200);
    expect((await critical(admin)).status).toBe(201);
    expect((await critical(other)).status).toBe(403);
    expect(await audits()).toEqual(['auth.step_up_failed', 'auth.step_up_password']);

    await age(9);
    expect((await critical(admin, 'Neun')).status).toBe(201);
    await age(11);
    expect((await critical(admin, 'Elf')).body.type).toMatch(/step-up-required$/);
  });

  it('guard the full export, agent tokens, API keys, accounts and the identity provider', async () => {
    const roleId = ((await admin.get('/roles')).body as { id: string }[])[0]!.id;
    const calls = {
      export: () => admin.post('/exports/full'),
      agent: () => admin.post('/personal-tokens', { name: 'Claude' }),
      key: () => admin.post('/api-tokens', { name: 'Skript', roleId }),
      account: () => admin.post('/users', { name: 'Max', email: 'max@example.org', grants: [{ roleId }] }),
      oidc: () => admin.put('/settings/oidc', { enabled: false, issuer: null, clientId: null, label: null }),
    };
    for (const [name, call] of Object.entries(calls)) expect((await call()).body, name).toMatchObject({ status: 403, via: 'password' });
    await stepUp(admin);
    for (const [name, call] of Object.entries(calls)) expect((await call()).status, name).toBeLessThan(300);
  });

  it('count wrong passwords like wrong sign-ins: the fifth ends the session and locks the account', async () => {
    const other = await signIn();
    for (let i = 0; i < 4; i++) expect((await stepUp(admin, `falsch-${i}`)).status).toBe(400);
    expect((await stepUp(admin, 'falsch-4')).body).toMatchObject({ status: 401, type: expect.stringMatching(/locked$/) });
    expect((await admin.get('/auth/me')).status).toBe(401);
    // Locked: the right password counts neither at the sign-in nor in another session, which stays signed in.
    expect((await login()).statusCode).toBe(401);
    expect((await stepUp(other)).body.type).toMatch(/locked$/);
    expect((await critical(other)).status).toBe(403);
    expect((await other.get('/auth/me')).status).toBe(200);
  });

  it('are not reached by many guesses at the same time', async () => {
    const res = await Promise.all([...Array(8).keys()].map((i) => stepUp(admin, `falsch-${i}`)));
    expect(res.filter((r) => r.status === 400).length).toBeLessThanOrEqual(4);
    expect((await admin.get('/auth/me')).status).toBe(401);
  });

  it('cannot be prepared by guessing the password where a factor is set up or the password is changed', async () => {
    const tries = [
      () => admin.post('/auth/totp/setup', { password: 'falsch' }),
      () => admin.post('/auth/passkeys/register/options', { password: 'falsch' }),
      () => admin.post('/auth/password', { currentPassword: 'falsch', newPassword: 'ein-ganz-neues-passwort' }),
      () => admin.post('/auth/totp/setup', { password: 'falsch' }),
    ];
    for (const t of tries) expect((await t()).status).toBe(400);
    expect((await admin.post('/auth/totp/setup', {})).status).toBe(400); // nothing typed: no guess
    expect((await tries[0]!()).status).toBe(401);
    expect((await admin.get('/auth/me')).status).toBe(401);
  });
});

describe('an account with a second factor', () => {
  it('never confirms with the password, whichever factor it is', async () => {
    const { secret } = await enrollTotp(ctx.app, cookie, PASSWORD);
    await age(25);
    expect((await critical(admin)).body.via).toBeUndefined();
    expect((await stepUp(admin)).body).toMatchObject({ status: 409, type: expect.stringMatching(/second-factor$/) });
    expect((await critical(admin)).status).toBe(403);
    expect((await admin.post('/auth/totp/setup', { password: PASSWORD })).body.type).toMatch(/step-up-required$/);
    expect((await admin.post('/auth/step-up', { code: totpNow(secret, 1) })).status).toBe(200);
    expect((await critical(admin)).status).toBe(201);

    await ctx.db.updateTable('app_user').set({ totp_enabled_at: null, passkey_count: 1 }).execute();
    await age(25);
    expect((await stepUp(admin)).status).toBe(409);
    expect((await critical(admin, 'Zwei')).status).toBe(403);
  });

  it('ends sessions that were confirmed with the password only', async () => {
    const other = await signIn();
    await stepUp(other);
    await enrollTotp(ctx.app, cookie, PASSWORD);
    expect((await critical(other)).status).toBe(401);
  });
});

describe('agents and API keys', () => {
  it('cannot confirm, and an agent stays refused while its person is confirmed', async () => {
    await stepUp(admin);
    const agent = client(ctx.app, { token: (await admin.post('/personal-tokens', { name: 'Claude', access: 'write' })).body.token });
    const roleId = ((await admin.get('/roles')).body as { id: string; name: string }[]).find((r) => r.name === 'Kassenführung')!.id;
    const key = client(ctx.app, { token: (await admin.post('/api-tokens', { name: 'Skript', roleId })).body.token });
    for (const bot of [agent, key]) expect((await stepUp(bot)).body.type).toMatch(/person-required$/);
    expect((await critical(agent)).body.type).toMatch(/person-required$/);
  });
});

describe('the reminder', () => {
  const state = async () => [(await admin.get('/auth/me')).body.mfa.remind, (await admin.get('/overview/counts')).body.setup.mfa];

  it('shows until it is postponed, returns after 30 days and ends with a factor', async () => {
    expect(await state()).toEqual([true, false]);
    expect((await admin.post('/auth/second-factor/postpone')).body.mfa.remind).toBe(false);
    expect(await state()).toEqual([false, null]);
    const { mfa_remind_after: until } = await ctx.db.selectFrom('app_user').select('mfa_remind_after').executeTakeFirstOrThrow();
    expect(Math.round((until!.getTime() - Date.now()) / 86_400_000)).toBe(30);
    await ctx.db.updateTable('app_user').set({ mfa_remind_after: new Date(Date.now() - 1000) }).execute();
    expect(await state()).toEqual([true, false]);
    await enrollTotp(ctx.app, cookie, PASSWORD);
    expect(await state()).toEqual([false, true]);
  });

  it('never shows to an account that already has a factor', async () => {
    await reset(ctx.db);
    const s = await setupOrganization(ctx.app);
    expect((await client(ctx.app, { cookie: s.cookie }).get('/auth/me')).body.mfa.remind).toBe(false);
  });
});
