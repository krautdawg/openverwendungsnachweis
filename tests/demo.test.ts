import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import { demoMonths, moveDay, moveDays } from '../src/server/demo/days.ts';
import { DEMO_LOGIN, DEMO_STAFF_LOGIN } from '../src/server/demo/login.ts';
import { seedDemo, wipe } from '../src/server/demo/seed.ts';
import { migrate } from '../src/server/migrate.ts';
import { testDbUrl } from './global-setup.ts';
import { client, reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

describe('demo mode', () => {
  it('loads the demo organisation, refuses a second load without reset, and never touches real data', async () => {
    const r = await seedDemo(ctx.db, { persons: 12 });
    expect(r.persons).toBe(12);
    expect((await ctx.db.selectFrom('organization').select('is_demo').executeTakeFirstOrThrow()).is_demo).toBe(true);
    expect((await ctx.db.selectFrom('task').select('id').execute()).length).toBeGreaterThan(0);
    await expect(seedDemo(ctx.db, { persons: 12 })).rejects.toThrow(/schon geladen/);
    await seedDemo(ctx.db, { reset: true, persons: 5 });
    expect(await ctx.db.selectFrom('person').select('id').execute()).toHaveLength(5);
    // Both public accounts sign in after a reset: an admin and a normal user.
    for (const [login, role] of [[DEMO_LOGIN, 'Vorstand'], [DEMO_STAFF_LOGIN, 'Projektleitung']] as const) {
      const me = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: login });
      expect(me.statusCode, me.body).toBe(200);
      expect(me.json().roles).toEqual([role]);
    }

    await reset(ctx.db);
    await setupOrganization(ctx.app);
    await expect(seedDemo(ctx.db, { reset: true })).rejects.toThrow(/echte Daten/);
  }, 120_000);

  it('a visitor reads the statement, solves the four open receipts and gets 9.002,31; the lead sees one project', async () => {
    const { bund, receipts } = await seedDemo(ctx.db);
    const as = async (login: object) => client(ctx.app, { cookie: String((await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: login })).headers['set-cookie']).split(';')[0]! });
    const admin = await as(DEMO_LOGIN);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
    const list = (await admin.get('/receipts?limit=200')).body.items as { ownNo: string; state: string; paidOn: string | null; paymentProof: string | null }[];
    expect(list.filter((r) => r.state === 'open').map((r) => r.ownNo).sort()).toEqual(['R06', 'R07', 'R08', 'R10']);
    expect(list.every((r) => r.paidOn === null || r.paidOn < today)).toBe(true);
    const due = (await admin.get(`/deadlines?projectId=${bund}`)).body.items.find((d: { kind: string }) => d.kind === 'proof');
    expect(due.on).toBe(moveDay('2027-06-30', demoMonths(today)));
    expect(due.on > today).toBe(true);
    const last = (await admin.get('/projects')).body.items.find((p: { name: string }) => p.name === 'Theaterwerkstatt');
    const funding = (await admin.get(`/projects/${last.id}`)).body.fundings[0].id;
    expect((await admin.get(`/fundings/${funding}/proofs`)).body).toMatchObject([{ version: 1, filedOn: today }]);

    const bank = (await admin.post('/imports/sample', { sample: 'bank' })).body;
    expect(bank.counts).toEqual({ new: 0, match: 3, income: 0, skip: 0 });
    expect((await admin.post(`/imports/${bank.id}/commit`, { expected: bank.counts })).status).toBe(200);
    expect((await admin.post('/imports/sample', { sample: 'table' })).body.counts).toEqual({ new: 0, match: 0, income: 0, skip: 10 });
    expect((await admin.post('/imports/sample', { sample: 'datev' })).body).toMatchObject({ layout: 'datev', rows: 4, errors: 0 });
    const line = (await admin.get(`/projects/${bund}/plans`)).body[0].lines.find((l: { label: string }) => l.label === '3 Sachkosten').id;
    expect((await admin.patch(`/receipts/${receipts.R06}`, { allocations: [{ lineId: line, basis: 'gross', cents: 8_990 }] })).status).toBe(200);
    expect((await admin.patch(`/receipts/${receipts.R07}`, { paidOn: moveDay('2026-07-14', demoMonths(today)) })).status).toBe(200);
    for (const no of ['R08', 'R10']) expect((await admin.post(`/receipts/${receipts[no]}/leave-out`, { reason: 'Zählt hier nicht' })).status).toBe(200);
    const project = (await admin.get(`/projects/${bund}`)).body;
    const draft = await admin.post(`/fundings/${project.fundings[0].id}/proofs`, { kind: 'final', from: '2026-01-01', to: '2026-12-31' });
    expect(draft.body).toMatchObject({ expensesCents: 900_231, incomeCents: 900_000 });
    expect((await admin.get(`/proofs/${draft.body.id}.pdf`)).status).toBe(200);

    const lead = await as(DEMO_STAFF_LOGIN);
    expect((await lead.get('/projects')).body.items.map((p: { name: string }) => p.name)).toEqual(['Sommerfest']);
    expect((await lead.get(`/projects/${bund}`)).status).toBe(404);
  }, 60_000);

  it('moves every day of the example by whole months, in the sample files too', () => {
    expect(demoMonths('2026-12-29')).toBe(-2);
    expect(demoMonths('2027-02-01')).toBe(0);
    expect([moveDay('2026-12-31', -2), moveDay('2026-06-30', 2), moveDay('2026-02-28', 1), moveDay('2026-06-28', -4), moveDay('2027-01-15', -2)]).toEqual(['2026-10-31', '2026-08-31', '2026-03-31', '2026-02-28', '2026-11-15']);
    expect(['März', 'Maerz', 'April'].map((m) => moveDays(`Gehalt ${m} mit Abgaben`, -3))).toEqual(['Gehalt Dezember mit Abgaben', 'Gehalt Dezember mit Abgaben', 'Gehalt Januar mit Abgaben']);
    expect(moveDays('R08;15.01.2027;20.12.2026;150,00', -2)).toBe('R08;15.11.2026;20.10.2026;150,00');
    expect(moveDays('<CreDtTm>2026-08-01T08:00:00</CreDtTm><Dt>2026-05-20</Dt>', 3)).toBe('<CreDtTm>2026-11-01T08:00:00</CreDtTm><Dt>2026-08-20</Dt>');
    expect(moveDays('"EXTF";700;21;12;20260801000000000;1001;20260101;4;20260301;20260731;"x"\n1190,00;"S";1200;;1206;"R04"', 1)).toBe('"EXTF";700;21;12;20260901000000000;1001;20260201;4;20260401;20260831;"x"\n1190,00;"S";1200;;1207;"R04"');
  });

  it('locks account and upload routes in the public demo', async () => {
    const cookie = (await setupOrganization(ctx.app)).cookie;
    const admin = client(ctx.app, { cookie });
    config.demoMode = true;
    try {
      expect((await admin.post('/api-tokens', { name: 'x', roleId: '01a00000-0000-7000-8000-000000000000' })).status).toBe(403);
      expect((await admin.post('/users', { name: 'X', email: 'x@example.org', grants: [] })).status).toBe(403);
      // The demo password is public: nobody may change it for everyone else.
      expect((await admin.post('/auth/password', { currentPassword: 'x', newPassword: 'ein-ganz-neues-passwort' })).status).toBe(403);
      expect((await admin.get('/users')).status).toBe(200);
      // Every byte upload is locked, whatever its route (Codex review of #11).
      const raw = (url: string, type = 'application/octet-stream') => ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie, 'content-type': type, 'x-file-name': 'a.pdf' }, payload: 'x' });
      expect((await raw('/files')).statusCode).toBe(403);
      // A route DEMO_LOCKED does not name, and the media type in another spelling.
      for (const type of ['application/octet-stream', 'Application/Octet-Stream', 'APPLICATION/OCTET-STREAM; x=1', ' application/octet-stream']) expect((await raw('/persons/01a00000-0000-7000-8000-000000000000/files', type)).json().type, type).toMatch(/\/demo$/);
      // The uploads of grants are named as well: a second lock, whatever the media type says.
      const post = (method: 'POST' | 'PUT', url: string) => ctx.app.inject({ method, url: `/api/v1${url}`, headers: { cookie, 'content-type': 'application/json' }, payload: '{}' });
      for (const [method, url] of [['POST', '/receipts/01a00000-0000-7000-8000-000000000000/files'], ['PUT', '/letters/01a00000-0000-7000-8000-000000000000/file'], ['POST', '/imports']] as const) expect((await post(method, url)).json().type, url).toMatch(/\/demo$/);
      expect((await post('POST', '/imports/sample')).json().type).not.toMatch(/\/demo$/);
      // Percent-encoded paths route to the same handler and must hit the same lock.
      expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/%75sers', headers: { cookie }, payload: { name: 'X', email: 'x@example.org', grants: [] } })).statusCode).toBe(403);
      // Nobody but the demo seed may run setup on a demo instance.
      await reset(ctx.db);
      expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/setup', payload: { organizationName: 'Fremd', name: 'X Y', email: 'x@example.org', password: 'ein-langes-passwort' } })).statusCode).toBe(403);
    } finally {
      config.demoMode = false;
    }
  });

  it('tells the web app about the demo (both accounts, reset interval) only in demo mode', async () => {
    const off = (await ctx.app.inject({ url: '/api/v1/config' })).json();
    expect(off).toMatchObject({ demo: false, demoLogins: null, demoResetHours: null, language: 'de', languages: ['de', 'en'] });
    config.demoMode = true;
    try {
      const on = (await ctx.app.inject({ url: '/api/v1/config' })).json();
      expect(on.demo).toBe(true);
      expect(on.demoLogins.map((l: { role: string }) => l.role)).toEqual(['Vorstand', 'Projektleitung']);
      expect(on.demoResetHours).toBe(config.demoResetHours);
    } finally {
      config.demoMode = false;
    }
  });

  it('keeps the migration ledger when wiping', async () => {
    await wipe(ctx.db);
    await expect(migrate(testDbUrl, () => {})).resolves.not.toThrow();
  });

  it('validates the reset interval and keeps the last reset across restarts', async () => {
    const { demoResetHours } = await import('../src/server/config.ts');
    expect(demoResetHours(undefined)).toBe(24);
    expect(demoResetHours('0')).toBe(0);
    expect(() => demoResetHours('24h')).toThrow(/ganze Zahl/);
    expect(() => demoResetHours('1000')).toThrow();
    const { markDemoReset, resetDemoIfDue } = await import('../src/server/demo/reset.ts');
    await markDemoReset(ctx.db);
    expect(await resetDemoIfDue(ctx.db, 24)).toBe(false);
    expect(await resetDemoIfDue(ctx.db, 0)).toBe(false);
  });
});
