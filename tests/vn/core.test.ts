import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reqSerializer } from '../../src/server/app.ts';
import { config } from '../../src/server/config.ts';
import { errorForLog } from '../../src/server/http/problem.ts';
import type { Actor } from '../../src/server/policy.ts';
import { storeGrantFile } from '../../src/server/vn/files.ts';
import { openProject, projectScope } from '../../src/server/vn/access.ts';
import { testApp } from '../helpers.ts';
import { addAccess, addExample, agentTokens, setAgentScope, vnOrg, type Example, type VnOrg } from './fixtures.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'vn-core-'));
const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());
let o: VnOrg;
let x: Example;
beforeAll(async () => {
  o = await vnOrg(ctx);
  x = await addExample(db, o.organizationId);
  await addAccess(db, o.organizationId, o.users.lead, x.stadt.projectId);
});
const person = (userId: string, permissions: Record<string, string>, restricted: string[] = []) => ({ kind: 'user', id: userId, userId, name: 'P', organizationId: o.organizationId, grants: [{ roleId: 'r', roleName: 'R', permissions, restricted }] }) as unknown as Actor;
const get = (url: string, who: keyof VnOrg['cookies']) => ctx.app.inject({ url: `/api/v1${url}`, headers: { cookie: o.cookies[who] } });

describe('settings of the grants', () => {
  it('start with sums only for agents; the scope takes an admin who read what it means, and is logged', async () => {
    expect((await o.as('lead').get('/grant-settings')).body).toMatchObject({ digestMail: true, agentScope: 'figures', agentScopeAt: null });
    const owner = o.as('owner');
    expect((await owner.put('/grant-settings/agents', { scope: 'names' })).status).toBe(400);
    expect((await o.as('staff').put('/grant-settings/agents', { scope: 'names', understood: true })).status).toBe(403);
    expect((await owner.put('/grant-settings/agents', { scope: 'names', understood: true })).body).toMatchObject({ agentScope: 'names', agentScopeAt: expect.stringMatching(/^20/) as string });
    const log = await db.selectFrom('audit_event').select('diff').where('action', '=', 'agents.scope').execute();
    expect(log).toEqual([{ diff: { agent_scope: ['figures', 'names'] } }]);
    expect((await owner.patch('/grant-settings', { digestMail: false })).body.digestMail).toBe(false);
    expect((await ctx.app.inject({ method: 'PATCH', url: '/api/v1/grant-settings', headers: { cookie: o.cookies.owner, 'if-match': '"alt"' }, payload: { digestMail: true } })).statusCode).toBe(412);
  });
});

describe('project scope', () => {
  it('ends after the last day, in German time', async () => {
    const lead = person(o.users.lead, { own_grants: 'write' });
    expect(await projectScope(db, lead)).toEqual({ all: false, ids: [x.stadt.projectId] });
    await expect(openProject(db, lead, x.bund.projectId)).rejects.toMatchObject({ status: 404 });
    const day = (n: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() + n * 86_400_000));
    for (const [until, ids] of [[day(0), [x.stadt.projectId]], [day(-1), []], [null, [x.stadt.projectId]]] as const) {
      await db.updateTable('project_access').set({ until }).execute();
      expect(await projectScope(db, lead)).toEqual({ all: false, ids });
    }
    expect(await projectScope(db, person(o.users.staff, { grants: 'read' }))).toEqual({ all: true });
    await expect(projectScope(db, person(o.users.staff, { persons: 'write' }))).rejects.toMatchObject({ status: 403 });
    await expect(openProject(db, person(o.users.lead, { own_grants: 'read' }), x.stadt.projectId, 'write')).rejects.toMatchObject({ status: 403 });
  });
});

describe('files of a project', () => {
  const office = () => person(o.users.staff, { grants: 'write', own_grants: 'write' });
  const store = (name: string, text: string) => db.transaction().execute((tx) => storeGrantFile(tx, office(), { name, bytes: Buffer.from(text) }));
  const attach = (receiptId: string, fileId: string) => db.insertInto('receipt_file').values({ organization_id: o.organizationId, receipt_id: receiptId, file_id: fileId, role: 'bill' }).execute();

  it('are what their bytes say, never what their name says', async () => {
    expect((await store('rechnung.html', '%PDF-1.7 x')).mime_type).toBe('application/pdf');
    expect((await store('rechnung.xml', '<?xml version="1.0"?><Invoice/>')).mime_type).toBe('application/xml');
    for (const text of ['<html><script>alert(1)</script>', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'MZ', 'PK\u0003\u0004']) await expect(store('rechnung.pdf', text), text).rejects.toMatchObject({ status: 415, type: 'file-kind' });
  });

  it('open only with the right to what they hang on, and never through the documents', async () => {
    const shared = await store('tonanlage.pdf', '%PDF-1.7 shared');
    await attach(x.receipts.R04, shared.id);
    const other = await store('honorar.pdf', '%PDF-1.7 other');
    await attach(x.receipts.R03, other.id);
    const salary = await store('gehalt.pdf', '%PDF-1.7 salary');
    await attach(x.receipts.R01, salary.id);
    const loose = await store('lose.pdf', '%PDF-1.7 loose');
    const status = async (id: string, who: keyof VnOrg['cookies']) => (await get(`/grant-files/${id}`, who)).statusCode;
    expect([await status(shared.id, 'staff'), await status(shared.id, 'lead'), await status(other.id, 'lead'), await status(salary.id, 'staff'), await status(loose.id, 'owner')]).toEqual([200, 200, 404, 200, 404]);
    // The lead gets the other project as well, but still no salaries.
    await addAccess(db, o.organizationId, o.users.lead, x.bund.projectId);
    expect([await status(other.id, 'lead'), await status(salary.id, 'lead')]).toEqual([200, 404]);
    await db.deleteFrom('project_access').where('project_id', '=', x.bund.projectId).execute();
    const file = await get(`/grant-files/${shared.id}?inline=true`, 'staff');
    expect([file.headers['content-type'], file.headers['x-content-type-options'], file.headers['cache-control']]).toEqual(['application/pdf', 'nosniff', 'private, no-store']);
    expect((await get(`/files/${shared.id}/content`, 'owner')).statusCode).toBe(404);
    expect(JSON.stringify((await o.as('owner').get('/files')).body)).not.toContain('tonanlage');
    await setAgentScope(db, o.organizationId, 'names');
    const { agent } = await agentTokens(o);
    expect((await ctx.app.inject({ url: `/api/v1/grant-files/${shared.id}`, headers: { authorization: `Bearer ${agent}` } })).json().type).toMatch(/person-required$/);
  });
});

describe('the log of the server', () => {
  it('holds no search word and no row of the database', () => {
    expect(reqSerializer({ method: 'GET', url: '/api/v1/receipts?search=M%C3%BCster', host: 'x' })).toEqual({ method: 'GET', url: '/api/v1/receipts', host: 'x' });
    const err = Object.assign(new Error('refused'), { code: '23514', constraint: 'receipt_net', detail: 'Failing row contains (Käthe Müster, 300000)', stack: 's' });
    expect(errorForLog(err)).toEqual({ type: 'Error', message: 'refused', code: '23514', constraint: 'receipt_net', stack: 's' });
  });
});
