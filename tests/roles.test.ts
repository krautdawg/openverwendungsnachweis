import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

type Role = { id: string; name: string; builtin: boolean; permissions: Record<string, string>; restrictedFields: string[] };
let cookie: string;
let admin: ReturnType<typeof client>;
beforeEach(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie });
});

const create = async (name: string, permissions: Record<string, string> = { persons: 'read' }, restrictedFields: string[] = []) => (await admin.post('/roles', { name, permissions, restrictedFields })).body as Role;
const all = async () => (await admin.get('/roles')).body as Role[];
const events = (action: string) => ctx.db.selectFrom('audit_event').selectAll().where('action', '=', action).execute();

describe('changing own roles', () => {
  it('changes only what was sent, normalises rights and drops unknown fields', async () => {
    const role = await create('Küche', { persons: 'read' }, ['note']);
    const renamed = await admin.patch(`/roles/${role.id}`, { name: 'Küche kalt' });
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
    expect(renamed.body).toEqual({ ...role, name: 'Küche kalt' });
    const changed = await admin.patch(`/roles/${role.id}`, { permissions: { documents: 'write' }, restrictedFields: ['email', 'erfunden'] });
    expect(changed.body).toMatchObject({ name: 'Küche kalt', restrictedFields: ['email'], permissions: { documents: 'write', persons: 'none', settings: 'none' } });
    expect((await all()).find((r) => r.id === role.id)).toEqual(changed.body);
    const [first, second] = await events('role.updated');
    expect(first).toMatchObject({ entity_type: 'role', entity_id: role.id, diff: { name: ['Küche', 'Küche kalt'], restrictedFields: [['note'], ['note']] } });
    expect((second!.diff as { permissions: Role['permissions'][] }).permissions.map((p) => p.documents)).toEqual(['none', 'write']);
  });

  it('refuses unknown, built-in and foreign roles, duplicate names and a stale second factor', async () => {
    const role = await create('Küche');
    const builtin = (await all()).find((r) => r.builtin)!;
    expect((await admin.patch(`/roles/${crypto.randomUUID()}`, { name: 'Neu' })).body).toMatchObject({ status: 404, title: 'Rolle nicht gefunden.' });
    expect((await admin.del(`/roles/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await admin.patch(`/roles/${builtin.id}`, { name: 'Neu' })).body).toMatchObject({ status: 409, title: 'Eingebaute Rollen lassen sich nicht ändern. Lege eine Kopie an.' });
    const refused = await admin.del(`/roles/${builtin.id}`);
    expect(refused.body).toMatchObject({ status: 409, title: 'Eingebaute Rollen lassen sich nicht löschen.' });
    expect(refused.body.type).toMatch(/builtin-role$/);
    expect((await admin.patch(`/roles/${role.id}`, { name: builtin.name })).body).toMatchObject({ status: 409, detail: 'Eine Rolle mit diesem Namen gibt es schon.' });
    await ctx.db.updateTable('session').set({ mfa_at: new Date(Date.now() - 25 * 60_000) }).execute();
    expect((await admin.patch(`/roles/${role.id}`, { name: 'Neu' })).body.type).toMatch(/step-up-required$/);
    expect((await admin.del(`/roles/${role.id}`)).body.type).toMatch(/step-up-required$/);
  });

  it('lets nobody touch or create a role above their own rights', async () => {
    const strong = await create('Stark', { documents: 'write' });
    const seesNotes = await create('Sieht Notizen', { persons: 'read' });
    const weak = await create('Schwach', { persons: 'read' }, ['note']);
    await create('Verwaltung', { settings: 'write', persons: 'read' }, ['note']);
    const manager = await userWithRole(ctx.app, cookie, 'Verwaltung');
    // Critical actions need a second factor; here only its result matters.
    await ctx.db.updateTable('app_user').set({ totp_enabled_at: new Date() }).where('email', '=', 'verwaltung@example.org').execute();
    await ctx.db.updateTable('session').set({ mfa_at: new Date() }).execute();
    const m = client(ctx.app, { cookie: manager });
    expect((await m.patch(`/roles/${strong.id}`, { permissions: {} })).status).toBe(403);
    expect((await m.del(`/roles/${strong.id}`)).status).toBe(403);
    expect((await m.patch(`/roles/${seesNotes.id}`, { name: 'Anders' })).status).toBe(403);
    expect((await m.patch(`/roles/${weak.id}`, { permissions: { documents: 'read' } })).status).toBe(403);
    expect((await m.patch(`/roles/${weak.id}`, { restrictedFields: [] })).status).toBe(403);
    expect((await m.patch(`/roles/${weak.id}`, { name: 'Schwächer' })).status).toBe(200);
    expect((await m.del(`/roles/${weak.id}`)).status).toBe(204);
    const reader = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Prüfung') });
    expect((await reader.patch(`/roles/${strong.id}`, { name: 'Anders' })).status).toBe(403);
  });
});

describe('deleting own roles', () => {
  it('deletes an unused role', async () => {
    const role = await create('Küche');
    expect((await admin.del(`/roles/${role.id}`)).status).toBe(204);
    expect((await all()).some((r) => r.id === role.id)).toBe(false);
    expect((await events('role.deleted'))[0]).toMatchObject({ entity_id: role.id, diff: { name: ['Küche', null] } });
  });

  it('refuses while a user or a live key has it, and clears dead keys away', async () => {
    const role = await create('Küche');
    const inUse = async () => {
      const r = await admin.del(`/roles/${role.id}`);
      expect(r.body).toMatchObject({ status: 409, title: 'Die Rolle ist noch Zugängen oder API-Schlüsseln zugewiesen.' });
      expect(r.body.type).toMatch(/role-in-use$/);
    };
    const user = (await admin.post('/users', { name: 'Kim Koch', email: 'kim@example.org', grants: [{ roleId: role.id }] })).body.user;
    await inUse();
    const other = (await all()).find((r) => r.builtin)!;
    expect((await admin.patch(`/users/${user.id}`, { grants: [{ roleId: other.id }] })).status).toBe(200);
    const revoked = (await admin.post('/api-tokens', { name: 'widerrufen', roleId: role.id })).body.apiToken;
    const expired = (await admin.post('/api-tokens', { name: 'abgelaufen', roleId: role.id })).body.apiToken;
    await inUse();
    await admin.post(`/api-tokens/${revoked.id}/revoke`);
    await inUse();
    // A refusal keeps the dead key.
    expect(await ctx.db.selectFrom('api_token').select('id').execute()).toHaveLength(2);
    await ctx.db.updateTable('api_token').set({ expires_at: new Date(Date.now() - 1000) }).where('id', '=', expired.id).execute();
    expect((await admin.del(`/roles/${role.id}`)).status).toBe(204);
    expect(await ctx.db.selectFrom('api_token').select('id').execute()).toHaveLength(0);
    expect((await events('role.deleted'))[0]!.diff).toEqual({ name: ['Küche', null], deadApiKeys: [2, 0] });
  });

  it.each(['grant', 'token'] as const)('waits for a %s being added at the same moment', async (kind) => {
    const role = await create('Küche');
    const u = await ctx.db.selectFrom('app_user').select(['id', 'organization_id']).executeTakeFirstOrThrow();
    let deletion!: ReturnType<typeof admin.del>;
    await ctx.db.transaction().execute(async (tx) => {
      if (kind === 'grant') await tx.insertInto('role_grant').values({ organization_id: u.organization_id, user_id: u.id, role_id: role.id }).execute();
      else await tx.insertInto('api_token').values({ organization_id: u.organization_id, name: 'x', prefix: 'x', token_hash: 'x', role_id: role.id, expires_at: new Date(Date.now() + 60_000) }).execute();
      deletion = admin.del(`/roles/${role.id}`);
      void deletion.catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
    });
    expect((await deletion).body.type).toMatch(/role-in-use$/);
  });
});
