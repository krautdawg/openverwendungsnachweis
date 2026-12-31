import { readdir, readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Inventory, Proof } from '../../../src/shared/vn/proofs.ts';
import { config } from '../../../src/server/config.ts';
import { extensions } from '../../../src/server/extensions.ts';
import { Problem } from '../../../src/server/http/problem.ts';
import { getBlob, sha256Of } from '../../../src/server/files/store.ts';
import { processJobs } from '../../../src/server/jobs/worker.ts';
import { reset, testApp } from '../../helpers.ts';
import { addAccess, addCondition, addExample, addReceipt, vnOrg, type Example, type VnOrg } from '../fixtures.ts';
import { pdfPages, unzip } from './read.ts';

/** The dates belong to lane l5; here only what this lane makes of them. */
const kept = vi.hoisted(() => ({ end: null as string | null, mayPurge: false }));
vi.mock('../../../src/shared/vn/deadlines.ts', async (original) => ({
  ...(await original<object>()),
  retentionOf: (facts: { id: string }) => ({ projectId: facts.id, state: kept.end ? 'outside' : 'unknown', missing: kept.end ? [] : ['filed'], dates: [], notes: [], ...kept }),
}));
config.filesDir = await mkdtemp(join(tmpdir(), 'vn-papers-'));
const ctx = await testApp();
afterAll(() => ctx.close());

let org: VnOrg;
let ex: Example;
beforeEach(async () => {
  await reset(ctx.db);
  Object.assign(kept, { end: null, mayPurge: false });
  org = await vnOrg(ctx);
  ex = await addExample(ctx.db, org.organizationId, { step: 2, proofs: true });
});
const staff = () => org.as('staff');
const raw = (path: string, who: keyof VnOrg['cookies'] = 'staff') => ctx.app.inject({ url: `/api/v1${path}`, headers: { cookie: org.cookies[who] } });

/** Freezes and files the final proof of a funding. */
async function file(fundingId: string, from: string, to: string) {
  let p = (await staff().post(`/fundings/${fundingId}/proofs`, { kind: 'final', from, to })).body as Proof;
  p = (await staff().patch(`/proofs/${p.id}`, { seen: p.notices.map((n) => n.key), report: 'Bericht', explanations: Object.fromEntries(p.lines.filter((l) => l.kind === 'expense').map((l) => [l.lineId, 'Weil.'])) })).body;
  const f = await staff().post(`/proofs/${p.id}/freeze`, { figuresHash: p.figuresHash, confirmed: true });
  expect(f.status, JSON.stringify(f.body)).toBe(200);
  expect((await staff().post(`/proofs/${p.id}/file`, { filedOn: '2026-12-01', alreadyFiled: true, how: 'per Post' })).status).toBe(200);
  return f.body as Proof;
}

describe('inventory', () => {
  const thing = (own_no: string, cents: number, more: Partial<Parameters<typeof addReceipt>[2]> = {}) => addReceipt(ctx.db, org.organizationId, {
    own_no, payee: 'Technik Muster', reason: `Gerät ${own_no}`, invoice_on: '2026-08-01', paid_on: '2026-08-02', amount_cents: cents, payment_proof: 'paper', state: 'counted', shares: [{ projectId: ex.bund.projectId, lineId: ex.lines.B3, cents }], ...more,
  });
  const list = async () => ((await staff().get(`/projects/${ex.bund.projectId}/inventory`)).body as Inventory).items;

  it('states three answers per funder and takes instalments as one purchase', async () => {
    // Nothing recorded: things are listed, the limit is unclear.
    await thing('G1', 150_000, { net_cents: 126_050, object_count: 1, object_place: 'Lager', object_until: '2031-12-31' });
    expect((await list()).map((i) => [i.what, i.perFunding[0]!.state, i.perFunding[0]!.missing])).toEqual([['Gerät G1', 'unknown', ['inventory']]]);
    await addCondition(ctx.db, org.organizationId, ex.bund.fundingId, ex.bund.letterId, 'inventory', { overCents: 80_000, basis: 'net' });
    await thing('G2', 75_000, { object_count: 1, invoice_no: 'RE 7', invoice_cents: 150_000 });
    await thing('G3', 75_000, { invoice_no: 're 7', invoice_cents: 150_000, paid_on: '2026-09-02' });
    await thing('G4', 2_000, { object_count: 0 });
    await thing('G5', 50_000, { object_count: 2 });
    const items = Object.fromEntries((await list()).map((i) => [i.what, i]));
    expect(Object.keys(items)).toEqual(expect.arrayContaining(['Gerät G1', 'Gerät G2', 'Gerät G5']));
    expect(items['Gerät G3']).toBeUndefined();
    expect(items['Gerät G4']).toBeUndefined();
    expect(items['Gerät G1']).toMatchObject({ valueCents: 150_000, place: 'Lager', until: '2031-12-31', perFunding: [{ state: 'outside', limitCents: 80_000 }] });
    expect(items['Gerät G2']).toMatchObject({ valueCents: 150_000, count: 1, perFunding: [{ state: 'unknown', missing: ['net'] }] });
    expect(items['Gerät G5']).toMatchObject({ eachCents: 25_000, perFunding: [{ state: 'inside' }] });
    // A counted bill above the limit that nobody answered for is asked about, a small one is not.
    expect(items['Miete Tonanlage']).toMatchObject({ count: null, perFunding: [{ state: 'unknown' }] });
    expect(items.Plakate).toBeUndefined();
    const csv = (await raw(`/projects/${ex.bund.projectId}/inventory.csv`)).body;
    expect(csv).toContain('01.08.2026;Gerät G1;Technik Muster;1;1500,00;Lager;31.12.2031;Bundesamt Beispiel: über 800,00');
    const pdf = (await pdfPages((await raw(`/projects/${ex.bund.projectId}/inventory.pdf`)).rawPayload)).join(' ');
    expect(pdf).toContain('Gerät G1');
    expect(pdf).toContain('Nettowert fehlt');
  });

  it('never lets a text start as a formula', async () => {
    await thing('G1', 10_000, { object_count: 1, reason: '=HYPERLINK("x")' });
    expect((await raw(`/projects/${ex.bund.projectId}/inventory.csv`)).body).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

it('exports every paper with its check sum, for the office only', async () => {
  const proof = await file(ex.bund.fundingId, '2026-03-01', '2026-12-31');
  await addAccess(ctx.db, org.organizationId, org.users.lead, ex.bund.projectId);
  expect((await org.as('lead').post(`/projects/${ex.bund.projectId}/export`)).status).toBe(403);
  const job = await staff().post(`/projects/${ex.bund.projectId}/export`);
  expect(job.status, JSON.stringify(job.body)).toBe(202);
  // A second click gets the same job.
  expect((await staff().post(`/projects/${ex.bund.projectId}/export`)).body.id).toBe(job.body.id);
  expect(await processJobs(ctx.db)).toBe(1);
  const done = (await staff().get(`/jobs/${job.body.id}`)).body;
  expect(done, JSON.stringify(done)).toMatchObject({ status: 'done' });
  const download = async (who: keyof VnOrg['cookies']) => (await ctx.app.inject({ url: `/api/v1/grant-files/${done.resultFileId}`, headers: { cookie: org.cookies[who] } })).statusCode;
  expect([await download('staff'), await download('lead')]).toEqual([200, 403]);
  const stored = await ctx.db.selectFrom('file').select(['sha256', 'temporary_since']).where('id', '=', done.resultFileId).executeTakeFirstOrThrow();
  expect(stored.temporary_since).not.toBeNull();
  const files = unzip(await getBlob(stored.sha256));
  expect([...files.keys()]).toEqual(expect.arrayContaining(['belege.csv', 'aufteilung.csv', 'einnahmen.csv', 'plan.csv', 'regeln.csv', 'nachweise.csv', 'verzeichnis.csv']));
  expect([...files.keys()].filter((n) => n.startsWith('nachweise/'))).toHaveLength(2);
  const index = files.get('verzeichnis.csv')!.toString();
  for (const [name, data] of files) if (name !== 'verzeichnis.csv') { expect(index).toContain(name); expect(index).toContain(sha256Of(data)); }
  expect(files.get('nachweise.csv')!.toString()).toContain(proof.sha256);
  expect(files.get('aufteilung.csv')!.toString()).toContain('Gezählt zusammen;;;9002,31');
  // What else a shared receipt pays for is a sum, not a name.
  expect([...files.values()].map(String).join('')).not.toContain('Sommerfest');
});

it('a full storage stops an upload, but neither a proof nor the papers of a project', async () => {
  const refuse = { name: 'test', limits: { assertCanAdd: async ({ what }: { what: string }) => { if (what === 'file') throw new Problem(402, 'limit', 'Grenze erreicht.'); } } };
  extensions.push(refuse);
  try {
    const upload = await ctx.app.inject({ method: 'POST', url: `/api/v1/receipts/${ex.receipts.R03}/files?role=bill`, headers: { cookie: org.cookies.staff, 'content-type': 'application/octet-stream', 'x-file-name': 'a.pdf' }, payload: Buffer.from('%PDF-1.4') });
    expect(upload.statusCode, upload.body).toBe(402);
    await file(ex.bund.fundingId, '2026-03-01', '2026-12-31');
    const job = await staff().post(`/projects/${ex.bund.projectId}/export`);
    await processJobs(ctx.db);
    const done = (await staff().get(`/jobs/${job.body.id}`)).body;
    expect(done).toMatchObject({ status: 'done' });
    const zip = await raw(`/grant-files/${done.resultFileId}`);
    expect([zip.statusCode, zip.headers['content-length']]).toEqual([200, String(zip.rawPayload.length)]);
    expect(unzip(zip.rawPayload).has('verzeichnis.csv')).toBe(true);
  } finally {
    extensions.splice(extensions.indexOf(refuse), 1);
  }
});

it('a stored file that is gone stops the export instead of leaving it out', async () => {
  await file(ex.bund.fundingId, '2026-03-01', '2026-12-31');
  const { sha256 } = await ctx.db.selectFrom('file').select('sha256').where('mime_type', '=', 'application/pdf').executeTakeFirstOrThrow();
  await rm(join(config.filesDir, sha256.slice(0, 2), sha256));
  const job = await staff().post(`/projects/${ex.bund.projectId}/export`);
  await processJobs(ctx.db);
  expect((await staff().get(`/jobs/${job.body.id}`)).body).toMatchObject({ status: 'failed', resultFileId: null });
});

describe('purge', () => {
  const purge = (name = 'Offene Bühne') => staff().post(`/projects/${ex.bund.projectId}/purge`, { name });

  it('waits for the filed proof, the retention and legal holds', async () => {
    expect(await purge()).toMatchObject({ status: 409, body: { type: expect.stringContaining('retention-running') } });
    Object.assign(kept, { end: '2026-01-01', mayPurge: true });
    // The dates have passed, but nothing was filed.
    expect((await purge()).status).toBe(409);
    expect((await staff().get(`/projects/${ex.bund.projectId}/retention`)).body.mayPurge).toBe(false);
    await file(ex.bund.fundingId, '2026-03-01', '2026-12-31');
    Object.assign(kept, { end: '2099-01-01' });
    expect((await purge()).status).toBe(409);
    Object.assign(kept, { end: '2026-01-01' });
    expect((await staff().get(`/projects/${ex.bund.projectId}/retention`)).body.mayPurge).toBe(true);
    const { id } = await ctx.db.insertInto('person').values({ organization_id: org.organizationId, first_name: 'Jörg', last_name: 'Beispiel', legal_hold_reason: 'Streit' } as never).returning('id').executeTakeFirstOrThrow();
    expect(await purge()).toMatchObject({ status: 409, body: { type: expect.stringContaining('legal-hold') } });
    await ctx.db.updateTable('person').set({ legal_hold_reason: null }).where('id', '=', id).execute();
    expect((await purge('Offene Buehne')).status).toBe(422);
    expect((await org.as('reader').post(`/projects/${ex.bund.projectId}/purge`, { name: 'Offene Bühne' })).status).toBe(403);
  });

  it('takes the project and leaves shared receipts, the other project and a log without names', async () => {
    await file(ex.bund.fundingId, '2026-03-01', '2026-12-31');
    // Something in the log that names a payee.
    await ctx.db.insertInto('audit_event').values({ organization_id: org.organizationId, actor_label: 'Test', action: 'receipt.updated', entity_type: 'receipt', entity_id: ex.receipts.R03, diff: JSON.stringify({ payee: [null, 'Jörg Beispiel'] }) }).execute();
    Object.assign(kept, { end: '2026-01-01', mayPurge: true });
    const before = await ctx.db.selectFrom('allocation').select(['id', 'cents']).where('project_id', '=', ex.stadt.projectId).orderBy('id').execute();
    const r = await purge();
    expect(r, JSON.stringify(r.body)).toMatchObject({ status: 200, body: { proofs: 1, files: 2 } });
    expect(await ctx.db.selectFrom('project').select('id').execute()).toEqual([{ id: ex.stadt.projectId }]);
    for (const table of ['funding', 'budget_line', 'plan_version', 'income', 'allocation'] as const) expect(await ctx.db.selectFrom(table).select('id').where('project_id', '=', ex.bund.projectId).execute(), table).toEqual([]);
    expect(await ctx.db.selectFrom('proof').select('id').execute()).toEqual([]);
    expect(await ctx.db.selectFrom('proof_row').selectAll().execute()).toHaveLength(0);
    expect(await ctx.db.selectFrom('allocation').select(['id', 'cents']).where('project_id', '=', ex.stadt.projectId).orderBy('id').execute()).toEqual(before);
    const left = (await ctx.db.selectFrom('receipt').select('own_no').orderBy('own_no').execute()).map((x) => x.own_no);
    expect(left).toEqual(expect.arrayContaining(['R04', 'R05', 'R07', 'R09', 'R10']));
    for (const no of ['R01', 'R02', 'R03', 'R08']) expect(left).not.toContain(no);
    const { rows: log } = await sql<{ t: string }>`select action || coalesce(diff::text, '') as t from audit_event`.execute(ctx.db);
    expect(log.map((x) => x.t).join('\n')).not.toMatch(/Jörg|Käthe|Honorar/);
    expect(log.map((x) => x.t).join('\n')).toMatch(/project\.purged.*900231/);
    expect((await staff().get(`/projects/${ex.stadt.projectId}/retention`)).status).toBe(200);
  });

  it('is the only place that may lift the protection of filed proofs', async () => {
    const dir = new URL('../../../src/server/', import.meta.url);
    const hits: string[] = [];
    for (const f of await readdir(dir, { recursive: true })) if (f.endsWith('.ts') && /set_config\('vn\.purge'/.test(await readFile(new URL(f, dir), 'utf8'))) hits.push(f);
    expect(hits).toEqual(['vn/purge.ts']);
  });
});
