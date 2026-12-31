import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import { setMailer } from '../src/server/mail/transport.ts';
import { client, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
const sent: { to: string; replyTo: { address: string }; subject: string; text: string }[] = [];
let cookie: string;
beforeAll(async () => { cookie = (await setupOrganization(ctx.app)).cookie; });
beforeEach(() => {
  sent.length = 0;
  config.feedbackTo = 'betreiber@example.org';
  setMailer({ sendMail: async (m: never) => (sent.push(m), {}) } as never);
});
afterEach(() => { config.feedbackTo = ''; config.demoMode = false; });
afterAll(() => { setMailer(null); return ctx.close(); });

const MESSAGE = 'Der Export-Knopf klemmt seit gestern.';
const body = { kind: 'problem', message: MESSAGE, wantsReply: true, page: '/personen' };
const send = () => client(ctx.app, { cookie }).post('/feedback', body);
const shown = async () => (await ctx.app.inject('/api/v1/config')).json().feedback;

it('has neither button nor route without an address', async () => {
  config.feedbackTo = '';
  expect(await shown()).toBe(false);
  expect((await send()).status).toBe(404);
});

it('refuses visitors, API keys and agents, and is no agent tool', async () => {
  const me = client(ctx.app, { cookie });
  const roleId = (await me.get('/roles')).body[0].id;
  const key = (await me.post('/api-tokens', { name: 'Skript', roleId })).body;
  const agent = (await me.post('/personal-tokens', { name: 'Claude', access: 'write', days: 30 })).body;
  expect((await client(ctx.app, {}).post('/feedback', body)).status).toBe(401);
  for (const token of [key.token, agent.token]) {
    expect(token).toMatch(/^ov_/);
    expect((await client(ctx.app, { token }).post('/feedback', body)).status).toBe(403);
  }
  const tools = await ctx.app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${agent.token}`, accept: 'application/json, text/event-stream' }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } });
  expect(tools.body).toContain('getOrganization');
  expect(tools.body).not.toMatch(/feedback/i);
  expect(sent).toHaveLength(0);
});

it('sends nothing in the demo and says so', async () => {
  config.demoMode = true;
  expect((await send()).body).toEqual({ sent: false });
  expect(sent).toHaveLength(0);
});

it('mails the operator, stores the message nowhere, and stops after ten in an hour', async () => {
  expect(await shown()).toBe(true);
  expect((await send()).body).toEqual({ sent: true });
  expect(sent[0]).toMatchObject({ to: 'betreiber@example.org', replyTo: { address: 'erika@example.org' }, subject: 'Feedback OpenVerwendungsnachweis: Problem von Erika Mustermann (Antwort erwünscht)'.replace('OpenVerwendungsnachweis', (await import('../src/shared/brand.ts')).BRAND.name) });
  expect(sent[0]!.text).toContain(MESSAGE);
  expect(sent[0]!.text).toContain('Seite: /personen');
  const { rows } = await sql<{ t: string }>`select tablename as t from pg_tables where schemaname = 'public'`.execute(ctx.db);
  for (const { t } of rows) expect((await sql`select 1 from ${sql.table(t)} x where x::text like ${`%${MESSAGE}%`}`.execute(ctx.db)).rows, t).toEqual([]);

  let last = 200;
  for (let i = 0; i < 12 && last === 200; i++) last = (await send()).status;
  expect(last).toBe(429);
  expect(sent.length).toBeLessThanOrEqual(10);
});
