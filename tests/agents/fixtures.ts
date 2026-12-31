import { AGENT_WRITES } from '../../src/server/policy.ts';
import { client, setupOrganization, userWithRole, type testApp } from '../helpers.ts';
import { setAgentScope } from '../vn/fixtures.ts';

type Ctx = Awaited<ReturnType<typeof testApp>>;
export type Who = 'owner' | 'staff' | 'reader';

/**
 * Lets agents write through these chassis routes for one test file. The product allows only drafts and tasks
 * (AGENT_WRITES); the chassis tests of the tokens still need a write to prove idempotency, limits and the audit entry.
 */
export const allowAgentWrites = (...operationIds: string[]) => void (AGENT_WRITES as string[]).push(...operationIds);

/** An organisation with one account per built-in role: Vorstand (owner), Kassenführung (staff), and a role that reads people and documents (reader). */
export async function agentOrg(ctx: Ctx) {
  const { cookie: owner, me } = await setupOrganization(ctx.app);
  await ctx.app.inject({ method: 'POST', url: '/api/v1/roles', headers: { cookie: owner }, payload: { name: 'Lesen', permissions: { persons: 'read', documents: 'read' }, restrictedFields: [] } });
  // The chassis reads (persons, tasks, folders) are open to agents only in the scope "names"; the default is tested in tests/vn/attacks.test.ts.
  await setAgentScope(ctx.db, (await ctx.db.selectFrom('organization').select('id').executeTakeFirstOrThrow()).id, 'names');
  const cookies: Record<Who, string> = {
    owner,
    staff: await userWithRole(ctx.app, owner, 'Kassenführung', 'staff@example.org'),
    reader: await userWithRole(ctx.app, owner, 'Lesen', 'reader@example.org'),
  };
  const userId = async (email: string) => (await ctx.db.selectFrom('app_user').select('id').where('email', '=', email).executeTakeFirstOrThrow()).id;
  const users: Record<Who, string> = { owner: me.id as string, staff: await userId('staff@example.org'), reader: await userId('reader@example.org') };
  return { cookies, users, as: (who: Who) => client(ctx.app, { cookie: cookies[who] }) };
}
