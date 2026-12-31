import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../../src/server/config.ts';
import { IDEMPOTENT_ROUTES } from '../../src/server/http/idempotency.ts';
import { AGENT_HIDDEN_PATHS, AGENT_NAMES, AGENT_WRITES } from '../../src/server/policy.ts';
import { AGENT_FIGURES, VN_TAGS } from '../../src/server/vn/agentGate.ts';
import { names } from '../agents/helpers.ts';
import { client, enrollTotp, testApp, userWithRole } from '../helpers.ts';
import { addAccess, addExample, agentTokens, EXAMPLE_RECEIPTS, setAgentScope, vnOrg, type Example, type VnOrg } from './fixtures.ts';

/**
 * Attack suite of the product's routes: every route of the OpenAPI document with a valid request, as another organisation,
 * as each role, without a fresh confirmation, and as an agent in each scope. RIGHTS is the table of design.md §2.
 *
 * First the right: `read` / `write` = the project or an assigned one, `office` = every project (write), `office:read`,
 * `settings`, `admin`. Then the marks: S = fresh confirmation, H = hidden from agents, N = agents only with names,
 * A = an agent may write it, I = idempotency key, R = raw bytes. A new route needs a line here, and one in `bodies` if it takes a body.
 */
config.rateLimitPerMinute = 1_000_000;
config.filesDir = await mkdtemp(join(tmpdir(), 'vn-attack-'));
const ctx = await testApp();
afterAll(() => ctx.close());

const RIGHTS: Record<string, string> = {
  getGrantSettings: 'settings:read',
  patchGrantSettings: 'settings:write',
  putGrantSettingsAgents: 'admin S',
  getGrantFilesId: 'read H',
  getProjects: 'read',
  postProjects: 'office I',
  getProjectsId: 'read',
  patchProjectsId: 'office',
  deleteProjectsId: 'office',
  // Names of colleagues: for agents only with names.
  getProjectsIdAccess: 'office:read N',
  putProjectsIdAccessUserId: 'office',
  deleteProjectsIdAccessUserId: 'office',
  postProjectsIdFundings: 'office I',
  patchFundingsId: 'office',
  deleteFundingsId: 'office',
  getFundingsIdLetters: 'read',
  postFundingsIdLetters: 'office I',
  patchLettersId: 'office',
  putLettersIdFile: 'office R',
  getGrantTemplates: 'read',
  postFundingsIdTemplate: 'office',
  getFundingsIdConditions: 'read',
  putFundingsIdConditionsKey: 'office',
  postFundingsIdConditionsConfirm: 'office',
  postProjectsIdPlansParse: 'office',
  getProjectsIdPlans: 'read',
  postProjectsIdPlans: 'office I',
  patchPlansId: 'office',
  getReceipts: 'read N',
  postReceipts: 'write AIN',
  getReceiptsId: 'read N',
  patchReceiptsId: 'write',
  deleteReceiptsId: 'write',
  putReceiptsIdAllocations: 'write',
  postReceiptsIdConfirm: 'write',
  postReceiptsIdLeaveOut: 'write',
  postReceiptsIdRestore: 'write',
  putReceiptsIdReasonsRule: 'write',
  deleteReceiptsIdReasonsRule: 'write',
  postReceiptsIdFiles: 'write R',
  deleteReceiptsIdFilesFileId: 'write',
  postReceiptsPaymentProof: 'write',
  // Without names it answers only the counts.
  getPoints: 'read',
  getReceiptsCsv: 'read H',
  getIncomes: 'read N',
  postIncomes: 'write I',
  patchIncomesId: 'write',
  deleteIncomesId: 'write',
  getImports: 'office:read',
  getImportsId: 'office:read',
  postImports: 'office R',
  postImportsSample: 'office I',
  putImportsIdMapping: 'office',
  getImportsIdRows: 'office:read H',
  getImportsIdErrorsCsv: 'office:read H',
  patchImportsIdRowsRowNo: 'office',
  postImportsIdCommit: 'office',
  postImportsIdUndo: 'office',
  deleteImportsId: 'office',
  getFundingsIdProofs: 'read',
  postFundingsIdProofs: 'office I',
  // Without names it answers no rows.
  getProofsId: 'read',
  patchProofsId: 'office',
  getProofsIdPdf: 'read H',
  getProofsIdXlsx: 'read H',
  getProofsIdTransferCsv: 'read H',
  postProofsIdFreeze: 'office S',
  postProofsIdUnfreeze: 'office',
  postProofsIdFile: 'office S',
  postProofsIdCorrect: 'office S',
  putProofsIdOutcome: 'office',
  deleteProofsId: 'office',
  // What was bought and from whom: for agents only with names.
  getProjectsIdInventory: 'read N',
  getProjectsIdInventoryPdf: 'read H',
  getProjectsIdInventoryCsv: 'read H',
  postProjectsIdExport: 'office',
  getProjectsIdRetention: 'read',
  postProjectsIdPurge: 'office S',
  getProjectsIdBudget: 'read',
  getOverviewGrants: 'read',
  getDeadlines: 'read',
  getFundingsIdPayouts: 'read',
  putPayoutsIncomeIdSpent: 'office',
};
const right = (op: string) => { const [need, marks = ''] = RIGHTS[op]!.split(' '); return { need: need!, marks }; };

const NOBODY = '00000000-0000-4000-8000-000000000001';
const HASH = 'a'.repeat(64);
/** Real ids by first path segment: `/fundings/{id}` gets a funding. */
let ids: Record<string, string>;
let x: Example;
/** A valid body per operation; operations without a line get `{}`. */
const bodies = (): Record<string, unknown> => ({
  patchGrantSettings: { digestMail: true },
  putGrantSettingsAgents: { scope: 'figures', understood: true },
  postProjects: { name: 'Angriff', funding: { funder: 'X', funderKind: 'other', amountCents: 1 }, letterOn: '2026-01-01' },
  patchProjectsId: { name: 'Angriff' },
  putProjectsIdAccessUserId: {},
  postProjectsIdFundings: { funder: 'X', funderKind: 'other', amountCents: 1, letterOn: '2026-01-01', period: { from: '2026-01-01', to: '2026-12-31', place: 'x' } },
  patchFundingsId: { funder: 'Angriff' },
  postFundingsIdLetters: { kind: 'other', letterOn: '2026-01-01' },
  patchLettersId: { note: 'Angriff' },
  postFundingsIdTemplate: { key: 'bund-2026' },
  putFundingsIdConditionsKey: { value: { years: 5 }, confirmed: false },
  postFundingsIdConditionsConfirm: { items: [{ key: 'retention', letterId: ids.letters, place: 'x' }] },
  postProjectsIdPlansParse: { text: 'Angriff\t1' },
  postProjectsIdPlans: { approvedOn: '2026-01-01', lines: [{ kind: 'expense', label: 'Angriff', cents: 1 }] },
  patchPlansId: { note: 'Angriff' },
  postReceipts: { amountCents: 100 },
  patchReceiptsId: { note: 'Angriff' },
  putReceiptsIdAllocations: { allocations: [] },
  postReceiptsIdLeaveOut: { reason: 'Angriff' },
  putReceiptsIdReasonsRule: { reason: 'Angriff' },
  postReceiptsPaymentProof: { ids: [ids.receipts], kind: 'paper' },
  postIncomes: { projectId: ids.projects, lineId: x.bund.lines.Zuwendung, receivedOn: '2026-05-01', cents: 1, payer: 'X', reason: 'Angriff' },
  patchIncomesId: { reason: 'Angriff' },
  postImportsSample: { sample: 'table' },
  putImportsIdMapping: { columns: {} },
  patchImportsIdRowsRowNo: { decision: 'skip' },
  postImportsIdCommit: { expected: { new: 0, match: 0, income: 0, skip: 0 } },
  postFundingsIdProofs: { kind: 'final', from: '2026-03-01', to: '2026-12-31' },
  patchProofsId: { report: 'Angriff' },
  postProofsIdFreeze: { figuresHash: HASH, confirmed: true },
  postProofsIdFile: { filedOn: '2027-01-01', how: 'Post' },
  postProofsIdCorrect: { reason: 'Angriff' },
  putProofsIdOutcome: { on: '2027-01-01', text: 'Angriff' },
  postProjectsIdPurge: { name: 'Angriff' },
  putPayoutsIncomeIdSpent: { spentOn: '2026-05-01' },
});
const query = (): Record<string, string> => ({ postReceiptsIdFiles: '?role=bill' });
/** Payees of the receipts: nobody without the right may ever read one, nor an agent without the scope "with names". */
const PEOPLE = new RegExp([...new Set(Object.values(EXAMPLE_RECEIPTS).map((r) => r.payee))].join('|'));

interface Route { op: string; method: string; path: string; tag: string }
interface Answer { status: number; type: string; body: string }
let routes: Route[];
let o: VnOrg;
let tokens: { agent: string; apiKey: string };

beforeAll(async () => {
  o = await vnOrg(ctx);
  const { db } = ctx;
  const own = { organization_id: o.organizationId };
  x = await addExample(db, o.organizationId);
  // The lead and the examiner reach the project of the city only.
  await addAccess(db, o.organizationId, o.users.lead, x.stadt.projectId);
  await addAccess(db, o.organizationId, o.users.reader, x.stadt.projectId);
  const one = async (q: { executeTakeFirstOrThrow: () => Promise<{ id: string }> }) => (await q.executeTakeFirstOrThrow()).id;
  const file = await one(db.insertInto('file').values({ ...own, sha256: HASH, size_bytes: 1, mime_type: 'application/pdf', name: 'bescheid.pdf', purpose: 'grants' }).returning('id'));
  await db.updateTable('funding_letter').set({ file_id: file }).where('id', '=', x.bund.letterId).execute();
  ids = {
    projects: x.bund.projectId, fundings: x.bund.fundingId, letters: x.bund.letterId, plans: x.bund.planId, receipts: x.receipts.R03, incomes: x.incomes.march, payouts: x.incomes.march, 'grant-files': file,
    imports: await one(db.insertInto('import_run').values({ ...own, layout: 'table', file_name: 'x.csv', file_sha256: HASH, mapping: '{}' }).returning('id')),
    proofs: await one(db.insertInto('proof').values({ ...own, funding_id: x.bund.fundingId, kind: 'final', from_on: '2026-03-01', to_on: '2026-12-31', explanations: '{}', seen: '[]' }).returning('id')),
  };
  tokens = await agentTokens(o);
  const doc = ctx.app.swagger() as unknown as { paths: Record<string, Record<string, { operationId: string; tags?: string[] }>> };
  routes = Object.entries(doc.paths).flatMap(([path, ops]) => Object.entries(ops).map(([method, op]) => ({ op: op.operationId, method: method.toUpperCase(), path: path.replace('/api/v1', ''), tag: op.tags?.[0] ?? '' })))
    .filter((r) => VN_TAGS.includes(r.tag) || r.path.startsWith('/grant'));
});

async function hit(r: Route, auth: Record<string, string>, own = ids): Promise<Answer> {
  const first = r.path.split('/')[1]!.split('.')[0]!;
  const url = `/api/v1${r.path}`.replace(/\{(id|incomeId)\}/, own[first] ?? NOBODY).replace('{userId}', o.users.reader).replace('{key}', 'retention').replace('{rule}', 'duplicate').replace('{rowNo}', '1').replace('{fileId}', NOBODY) + (query()[r.op] ?? '');
  const raw = right(r.op).marks.includes('R');
  const res = await ctx.app.inject({
    method: r.method as 'POST',
    url,
    headers: { ...auth, 'if-match': '*', ...(r.method === 'POST' ? { 'idempotency-key': crypto.randomUUID() } : {}), ...(raw ? { 'content-type': 'application/octet-stream', 'x-file-name': 'angriff.pdf' } : {}) },
    ...(r.method === 'GET' ? {} : { payload: raw ? Buffer.from('%PDF-1.4 angriff') : ((bodies()[r.op] ?? {}) as object) }),
  });
  return { status: res.statusCode, type: res.statusCode >= 400 ? String(res.json().type).split('/').at(-1)! : '', body: res.body };
}
/** `operation → status type` for every route whose answer is not the expected one. */
async function unexpected(auth: Record<string, string> | (() => Promise<Record<string, string>>), ok: (r: Route, a: Answer) => boolean, only: (r: Route) => boolean = () => true, own = ids) {
  const out: string[] = [];
  for (const r of routes.filter(only)) {
    const a = await hit(r, typeof auth === 'function' ? await auth() : auth, own);
    if (!ok(r, a)) out.push(`${r.op} → ${a.status} ${a.type}`);
  }
  return out;
}
const writes = (r: Route) => r.method !== 'GET';
const need = (r: Route) => right(r.op).need;
const cookie = (who: keyof VnOrg['cookies']) => ({ cookie: o.cookies[who] });

describe('the routes', () => {
  it('are exactly those of the design, with their marks', () => {
    expect(routes.map((r) => r.op).sort()).toEqual(Object.keys(RIGHTS).sort());
    const marked = (mark: string) => Object.keys(RIGHTS).filter((op) => right(op).marks.includes(mark)).sort();
    const of = (test: (r: Route) => boolean) => routes.filter(test).map((r) => r.op).sort();
    expect(of((r) => r.method === 'POST' && `/api/v1${r.path.replace(/\{(\w+)\}/g, ':$1')}` in IDEMPOTENT_ROUTES)).toEqual(marked('I'));
    expect(AGENT_WRITES.filter((op) => op !== 'postTasks').sort()).toEqual(marked('A'));
    expect(of((r) => AGENT_NAMES.includes(r.op))).toEqual(marked('N'));
    // Writes and uploads are refused to agents as writes.
    expect(of((r) => !writes(r) && AGENT_HIDDEN_PATHS.test(r.path))).toEqual(marked('H'));
    expect([...Object.keys(bodies()), ...Object.keys(query())].filter((op) => !(op in RIGHTS))).toEqual([]);
  });

  it('each read has its place in the table of the agent gate, once', () => {
    const places = (r: Route) => [AGENT_FIGURES.includes(r.op), AGENT_NAMES.includes(r.op), AGENT_HIDDEN_PATHS.test(r.path)].filter(Boolean).length;
    expect(routes.filter((r) => !writes(r) && places(r) !== 1).map((r) => r.op)).toEqual([]);
    expect(AGENT_FIGURES.filter((op) => !(op in RIGHTS))).toEqual([]);
  });
});

describe('attacks', () => {
  it('visitors reach nothing', async () => {
    expect(await unexpected({}, (_, a) => a.status === 401)).toEqual([]);
  });

  it('another organisation finds nothing, whatever its rights', async () => {
    const { createOrganization } = await import('../../src/server/routes/auth.ts');
    const { hashPassword } = await import('../../src/server/auth/password.ts');
    const passwordHash = await hashPassword('ein-sehr-langes-passwort');
    await ctx.db.transaction().execute((tx) => createOrganization(tx, { name: 'Andere Organisation', isDemo: false, hostname: null, admin: { email: 'fremd@example.org', name: 'Fremder Vorstand', passwordHash } }));
    const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'fremd@example.org', password: 'ein-sehr-langes-passwort' } });
    const foreign = String(login.headers['set-cookie']).split(';')[0]!;
    await enrollTotp(ctx.app, foreign);
    // 404 on each: a 400 would mean the request never reached the check, so `bodies` needs a line.
    expect(await unexpected({ cookie: foreign }, (_, a) => a.status === 404, (r) => /\{(id|incomeId)\}/.test(r.path))).toEqual([]);
    expect(await unexpected({ cookie: foreign }, (_, a) => !PEOPLE.test(a.body) && !a.body.includes(ids.projects!), (r) => !writes(r) && !r.path.includes('{id}'))).toEqual([]);
  });

  it('every role reaches what its rights allow, and nothing else', async () => {
    // What each role may do with projects it reaches; `other` = the same request for a project it does not reach.
    const allowed: Record<'staff' | 'lead' | 'reader', string[]> = { staff: ['read', 'write', 'office', 'office:read'], lead: ['read', 'write'], reader: ['read'] };
    const city = { ...ids, projects: x.stadt.projectId, fundings: x.stadt.fundingId, letters: x.stadt.letterId, plans: x.stadt.planId, receipts: x.receipts.R07, incomes: NOBODY, payouts: NOBODY, proofs: NOBODY, 'grant-files': NOBODY };
    for (const who of ['staff', 'lead', 'reader'] as const) {
      const may = (r: Route) => allowed[who].includes(need(r)) || (r.op === 'getGrantSettings');
      const own = who === 'staff' ? ids : city;
      expect(await unexpected(cookie(who), (_, a) => a.status === 403 || (a.status === 404 && own !== ids), (r) => !may(r), own), who).toEqual([]);
      expect(await unexpected(cookie(who), (_, a) => a.type !== 'forbidden' && a.type !== 'person-required', (r) => may(r) && !writes(r), own), who).toEqual([]);
      if (who !== 'staff') expect(await unexpected(cookie(who), (_, a) => a.status === 404 || a.status === 403, (r) => /\{(id|incomeId)\}/.test(r.path)), `${who}, other project`).toEqual([]);
    }
    await o.as('owner').post('/roles', { name: 'Ablage', permissions: { documents: 'write', communication: 'write' } });
    const other = await userWithRole(ctx.app, o.cookies.owner, 'Ablage', 'ablage@example.org');
    expect(await unexpected({ cookie: other }, (_, a) => a.status === 403)).toEqual([]);
  });

  it('a lead does not touch a receipt that also belongs to another project, and loses everything after the last day', async () => {
    const city: Route = { op: 'patchReceiptsId', method: 'PATCH', path: '/receipts/{id}', tag: 'receipts' };
    // R04 is shared by both projects, R03 belongs to the other one alone, R07 is the lead's own.
    expect((await hit(city, cookie('lead'), { ...ids, receipts: x.receipts.R04 })).type).toBe('shared-receipt');
    expect((await hit(city, cookie('lead'), { ...ids, receipts: x.receipts.R03 })).status).toBe(404);
    expect((await hit(city, cookie('lead'), { ...ids, receipts: x.receipts.R07 })).status).not.toBe(403);
    await ctx.db.updateTable('project_access').set({ until: '2026-01-31' }).where('user_id', '=', o.users.lead).execute();
    try {
      expect((await hit(city, cookie('lead'), { ...ids, receipts: x.receipts.R07 })).status).toBe(404);
      expect((await o.as('lead').get(`/projects/${x.stadt.projectId}`)).status).toBe(404);
    } finally {
      await ctx.db.updateTable('project_access').set({ until: null }).execute();
    }
  });

  it('critical actions ask for a fresh confirmation', async () => {
    await ctx.db.updateTable('session').set({ mfa_at: new Date(Date.now() - 3_600_000) }).execute();
    try {
      const critical = (r: Route) => right(r.op).marks.includes('S');
      expect(await unexpected(cookie('owner'), (_, a) => a.type === 'step-up-required', critical)).toEqual([]);
      expect(await unexpected(cookie('owner'), (_, a) => a.type !== 'step-up-required', (r) => !critical(r) && !writes(r))).toEqual([]);
    } finally {
      await ctx.db.updateTable('session').set({ mfa_at: new Date() }).execute();
    }
  });
});

describe('agents and API keys', () => {
  let calls = 0;
  /** A personal token takes a limited number of calls a minute, and that stays so here: a fresh one every 40 calls. */
  const agent = async () => {
    if (++calls % 40 === 0) tokens = await agentTokens(o);
    return { authorization: `Bearer ${tokens.agent}` };
  };
  const both = () => [agent, async () => ({ authorization: `Bearer ${tokens.apiKey}` })];
  const has = (mark: string) => (r: Route) => right(r.op).marks.includes(mark);

  it('scope "off": every route and the people behind it are closed, and no tool is offered', async () => {
    await setAgentScope(ctx.db, o.organizationId, 'off');
    for (const auth of both()) {
      expect(await unexpected(auth, (_, a) => a.type === 'agents-disabled')).toEqual([]);
      for (const url of ['/persons', '/tasks', '/audit-events', '/overview/counts']) expect((await ctx.app.inject({ url: `/api/v1${url}`, headers: await auth() })).json().type, url).toMatch(/agents-disabled$/);
    }
    expect(await names(ctx.app, tokens.agent)).toEqual([]);
  });

  it('scope "figures", the default: sums and rules pass, names, files and every write do not', async () => {
    await ctx.db.deleteFrom('vn_settings').execute();
    for (const auth of both()) {
      expect(await unexpected(auth, (_, a) => a.type === 'person-required', (r) => (writes(r) && !AGENT_WRITES.includes(r.op)) || has('H')(r))).toEqual([]);
      expect(await unexpected(auth, (_, a) => a.type === 'agent-scope', has('N'))).toEqual([]);
      expect(await unexpected(auth, (_, a) => a.status !== 403 && !PEOPLE.test(a.body), (r) => !writes(r) && !has('N')(r) && !has('H')(r))).toEqual([]);
      expect((await ctx.app.inject({ url: '/api/v1/audit-events', headers: await auth() })).json().type).toMatch(/agent-scope$/);
      expect((await ctx.app.inject({ method: 'PATCH', url: '/api/v1/organization', headers: { ...(await auth()), 'if-match': '*' }, payload: {} })).json().type).toMatch(/person-required$/);
      expect((await ctx.app.inject({ url: '/api/v1/organization', headers: await auth() })).statusCode).toBe(200);
    }
    const tools = await names(ctx.app, tokens.agent);
    expect(tools).toEqual(expect.arrayContaining(['getProjects', 'getDeadlines', 'getPoints']));
    expect(tools.filter((t) => t in RIGHTS && /[NH]/.test(right(t).marks))).toEqual([]);
  });

  it('scope "names": receipts too, but still no file and no write except drafts', async () => {
    await setAgentScope(ctx.db, o.organizationId, 'names');
    for (const auth of both()) {
      expect(await unexpected(auth, (_, a) => a.type === 'person-required', (r) => (writes(r) && !AGENT_WRITES.includes(r.op)) || has('H')(r))).toEqual([]);
      expect(await unexpected(auth, (_, a) => a.status !== 403 && !/Käthe Müster|Gehalt/.test(a.body), (r) => (writes(r) ? AGENT_WRITES.includes(r.op) : !has('H')(r)))).toEqual([]);
    }
    const tools = await names(ctx.app, tokens.agent);
    expect(tools.filter((t) => /^(post|patch|put|delete)/.test(t)).sort()).toEqual([...AGENT_WRITES].sort());
    expect(tools).toEqual(expect.arrayContaining(['getReceipts', 'getReceiptsId', 'getIncomes']));
    expect(tools.filter((t) => t in RIGHTS && right(t).marks.includes('H'))).toEqual([]);
  });

  it('a role with only "every project" and a lead both see their tools, repeat a request safely and keep the hidden field', async () => {
    // One tag asks one module: without own_grants being raised, the first role would see nothing.
    await o.as('owner').post('/roles', { name: 'Nur Vorhaben', permissions: { grants: 'write' }, restrictedFields: ['staff'] });
    const only = await userWithRole(ctx.app, o.cookies.owner, 'Nur Vorhaben', 'nur@example.org');
    for (const auth of [only, o.cookies.lead]) {
      const who = client(ctx.app, { cookie: auth });
      const { token } = (await who.post('/personal-tokens', { name: 'Agent', access: 'write', expiresInDays: 30 })).body as { token: string };
      expect(await names(ctx.app, token)).toEqual(expect.arrayContaining(['getProjects', 'getReceipts', 'postReceipts', 'getDeadlines']));
      const key = crypto.randomUUID();
      const send = async (payload: object) => (await ctx.app.inject({ method: 'POST', url: '/api/v1/receipts', headers: { cookie: auth, 'idempotency-key': key }, payload })).statusCode;
      const first = await send({ amountCents: 100 });
      expect(first).not.toBe(403);
      // The same key with another body: refused only because the first one was remembered.
      if (first < 500) expect(await send({ amountCents: 101 })).toBe(422);
      expect((await who.get('/auth/me')).body).toMatchObject({ permissions: { own_grants: 'write' } });
    }
    const hidden = async (id: string) => (await o.as('owner').get(`/users/${id}/permissions`)).body.restrictedFields as string[];
    expect(await hidden(o.users.lead)).toContain('staff');
    expect(await hidden(o.users.staff)).not.toContain('staff');
  });
});
