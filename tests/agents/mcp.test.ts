import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../../src/server/config.ts';
import { BRAND } from '../../src/shared/brand.ts';
import { client, reset, testApp } from '../helpers.ts';
import { agentOrg, allowAgentWrites, type Who } from './fixtures.ts';
import { call, json, listed, names, rpc } from './helpers.ts';

/** Remote MCP server (docs/agents.md): tools are the API operations the token may call, run through the same routes. */
const ctx = await testApp();
afterAll(() => ctx.close());
allowAgentWrites('postPersons', 'postTasks');

let k: Awaited<ReturnType<typeof agentOrg>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await agentOrg(ctx);
});

async function token(who: Who, body: Record<string, unknown> = {}) {
  const r = await k.as(who).post('/personal-tokens', { name: 'Claude', ...body });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.token as string;
}

describe('MCP endpoint', () => {
  it('answers 401 with the way to OAuth without a token, 405 on GET, and refuses batches', async () => {
    const r = await rpc(ctx.app, null, 'initialize');
    expect(r.status).toBe(401);
    expect(r.headers['www-authenticate']).toBe(`Bearer resource_metadata="${config.publicUrl}/.well-known/oauth-protected-resource/mcp"`);
    expect((await ctx.app.inject({ method: 'GET', url: '/mcp' })).statusCode).toBe(405);
    const bad = await rpc(ctx.app, 'ov_pat_00000000_nope', 'initialize');
    expect(bad.status).toBe(401);
    expect(String(bad.headers['www-authenticate'])).toContain('error="invalid_token"');
    const batch = await ctx.app.inject({ method: 'POST', url: '/mcp', headers: { 'content-type': 'application/json', authorization: `Bearer ${await token('owner')}` }, payload: [{ jsonrpc: '2.0', id: 1, method: 'tools/list' }] });
    expect(batch.statusCode).toBe(400);
  });

  it('initializes with the product name and the guide', async () => {
    const init = await rpc(ctx.app, await token('owner', { access: 'read' }), 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect(init.status).toBe(200);
    expect(init.body.result.serverInfo.name).toBe(BRAND.name.toLowerCase());
    expect(init.body.result.instructions).toContain('getAuthMe');
    expect(init.body.result.instructions).toContain('getPersons');
  });
});

describe('tools/list', () => {
  it('lists only what the token may call: read only, module limits, the role, never people-only routes', async () => {
    const read = await names(ctx.app, await token('owner', { access: 'read' }));
    for (const op of ['getAuthMe', 'getPersons', 'getTasks', 'getFolders']) expect(read).toContain(op);
    expect(read.some((n) => /^(post|patch|put|delete)/.test(n))).toBe(false);

    const full = await names(ctx.app, await token('owner', { access: 'write' }));
    expect(full).toContain('postPersons');
    expect(full).toContain('postTasks');
    for (const hidden of ['postPersonalTokens', 'postAuthLogin', 'postSetup', 'putLanguage', 'postFiles', 'getHealth']) expect(full).not.toContain(hidden);

    const personsOnly = await names(ctx.app, await token('owner', { access: 'write', modules: ['persons'] }));
    expect(personsOnly).toContain('getPersons');
    expect(personsOnly).toContain('getAuthMe');
    expect(personsOnly).not.toContain('getFolders');

    // The reader role reaches no writes on persons. Routes outside the modules (tag access) stay listed; the route decides.
    const reader = await names(ctx.app, await token('reader', { access: 'write' }));
    expect(reader).toContain('getPersons');
    expect(reader).not.toContain('postPersons');
    const staff = await names(ctx.app, await token('staff', { access: 'write' }));
    expect(staff).toContain('postPersons');
  });
});

describe('tools/call', () => {
  it('creates a person as the connected user, marked as agent in the audit log', async () => {
    const t = await token('staff', { access: 'write' });
    const r = await call(ctx.app, t, 'postPersons', { body: { firstName: 'Ada', lastName: 'Agent' } });
    expect(r.isError, r.content[0]!.text).toBeFalsy();
    const person = json(r) as unknown as { id: string };
    const ev = await ctx.db.selectFrom('audit_event').select('actor_label').where('entity_id', '=', person.id).executeTakeFirstOrThrow();
    expect(ev.actor_label).toContain('(Agent: Claude)');
    const found = json(await call(ctx.app, await token('owner', { access: 'read' }), 'getPersons', { q: 'Agent' }));
    expect(JSON.stringify(found)).toContain(person.id);
  });

  it('cannot bypass the role or read-only: the route answers 403', async () => {
    const reader = client(ctx.app, { token: await token('reader', { access: 'write' }) });
    expect((await reader.post('/persons', { lastName: 'X' })).status).toBe(403);
    const ro = client(ctx.app, { token: await token('owner', { access: 'read' }) });
    expect((await ro.post('/persons', { lastName: 'X' })).status).toBe(403);
  });

  it('counts the calls and shows them to the owner, and a revoked token stops at once', async () => {
    const t = await token('owner', { access: 'read' });
    await call(ctx.app, t, 'getTasks');
    await client(ctx.app, { token: t }).get('/persons');
    const list = (await k.as('owner').get('/personal-tokens')).body as { id: string; calls24h: number; recentCalls: { operation: string; channel: string; status: number }[] }[];
    expect(list[0]!.calls24h).toBe(2);
    expect(list[0]!.recentCalls).toEqual(expect.arrayContaining([expect.objectContaining({ operation: 'GET /tasks', channel: 'mcp', status: 200 }), expect.objectContaining({ operation: 'GET /persons', channel: 'rest', status: 200 })]));
    expect(JSON.stringify(list[0]!.recentCalls)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    expect((await k.as('owner').post(`/personal-tokens/${list[0]!.id}/revoke`)).status).toBe(200);
    expect((await rpc(ctx.app, t, 'tools/list')).status).toBe(401);
    expect(await listed(ctx.app, await token('owner'))).toBeTruthy();
  });
});
