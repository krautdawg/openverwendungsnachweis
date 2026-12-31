import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { grantBlockers, grantSections, nameHits, pruneImports } from '../../src/server/vn/gdpr.ts';
import { config } from '../../src/server/config.ts';
import { buildFullExport } from '../../src/server/exports/full.ts';
import { purgeTenant } from '../../src/server/tenantPurge.ts';
import { testApp } from '../helpers.ts';
import { addExample, addReceipt, vnOrg, type VnOrg } from './fixtures.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'vn-gdpr-'));
const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());
let o: VnOrg;
const HASH = 'b'.repeat(64);
const person = async (first_name: string | null, last_name: string | null, company_name: string | null = null) =>
  (await db.insertInto('person').values({ organization_id: o.organizationId, kind: company_name ? 'organisation' : 'natural', first_name, last_name, company_name }).returning('id').executeTakeFirstOrThrow()).id;

beforeAll(async () => {
  o = await vnOrg(ctx);
  await addExample(db, o.organizationId);
});

describe('data protection', () => {
  it('finds a person by name in receipts and income, in any spelling, and says that a person has to check', async () => {
    const kaethe = await person('Käthe', 'Müster');
    await addReceipt(db, o.organizationId, { amount_cents: 100, payee: ' müster,  KÄTHE', reason: 'Auslagen' });
    const hits = await nameHits(db, o.organizationId, kaethe);
    expect(hits.map((h) => [h.table, h.cents, h.projects])).toEqual([['receipt', 300_000, ['Offene Bühne']], ['receipt', 310_000, ['Offene Bühne']], ['receipt', 100, []]]);
    const sections = Object.fromEntries(await grantSections(db, o.organizationId, kaethe));
    expect(sections['Belege (nach Name gefunden, bitte prüfen)']).toHaveLength(3);
    expect(await nameHits(db, o.organizationId, await person(null, null, 'Bühnentechnik Muster GmbH'))).toHaveLength(2);
    expect(await nameHits(db, o.organizationId, await person('Karla', 'Müster'))).toEqual([]);
    // The page shows the hits before anything is downloaded.
    expect((await o.as('owner').get(`/persons/${kaethe}/export?check=true`)).body).toMatchObject({ ready: true, hits: [{ name: 'Käthe Müster' }, {}, {}] });
  });

  it('refuses to erase a name that stands in stored receipts, in both languages, and names the project', async () => {
    const joerg = await person('Jörg', 'Beispiel');
    expect(await grantBlockers(db, o.organizationId, joerg)).toEqual(['Ihr Name steht in Belegen zu „Offene Bühne“. Das Ende der Aufbewahrung steht noch nicht fest.']);
    const en = await ctx.app.inject({ url: `/api/v1/persons/${joerg}/privacy`, headers: { cookie: `${o.cookies.owner}; ui_lang=en` } });
    expect(en.json().blockers).toEqual(['The name stands on receipts of “Offene Bühne”. The end of retention is not known yet.']);
    expect((await o.as('owner').post(`/persons/${joerg}/anonymise`)).status).toBe(409);
    expect((await db.selectFrom('person').select('last_name').where('id', '=', joerg).executeTakeFirstOrThrow()).last_name).toBe('Beispiel');
  });

  it('erases rows of finished imports and the log with the name, and leaves the rest', async () => {
    const paula = await person('Paula', 'Probe');
    const run = async (status: 'preview' | 'committed') => (await db.insertInto('import_run').values({ organization_id: o.organizationId, layout: 'table', file_name: 'x.csv', file_sha256: HASH, mapping: '{}', status, finished_at: status === 'preview' ? null : new Date() }).returning('id').executeTakeFirstOrThrow()).id;
    const row = (run_id: string, row_no: number, name: string) => db.insertInto('import_row').values({ organization_id: o.organizationId, run_id, row_no, raw: JSON.stringify([name, 'Honorar']), errors: '[]' }).execute();
    const done = await run('committed');
    await row(done, 1, 'Paula  Probe');
    await row(done, 2, 'Andere Person');
    await db.insertInto('audit_event').values(['Paula Probe', 'Andere Person'].map((payee) => ({ organization_id: o.organizationId, actor_user_id: o.users.owner, actor_label: 'A', action: 'receipt.updated', entity_type: 'receipt', entity_id: HASH.slice(0, 8), diff: JSON.stringify({ payee: [null, payee] }) }))).execute();
    const erased = await o.as('owner').post(`/persons/${paula}/anonymise`);
    expect(erased.status, JSON.stringify(erased.body)).toBe(200);
    const left = JSON.stringify([await db.selectFrom('import_row').selectAll().execute(), await db.selectFrom('audit_event').select('diff').where('entity_type', '=', 'receipt').execute()]);
    expect(left).not.toMatch(/Paula/);
    expect(left.match(/Andere Person/g)).toHaveLength(2);
  });

  it('drops previews after 14 days and rows of finished imports after 90, but keeps the run', async () => {
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
    const add = async (status: 'preview' | 'committed', at: Date) => {
      const { id } = await db.insertInto('import_run').values({ organization_id: o.organizationId, layout: 'bank', file_name: 'y.xml', file_sha256: HASH, mapping: '{}', status, created_at: at, finished_at: status === 'preview' ? null : at }).returning('id').executeTakeFirstOrThrow();
      await db.insertInto('import_row').values({ organization_id: o.organizationId, run_id: id, row_no: 1, raw: '[]', errors: '[]' }).execute();
      return id;
    };
    const ids = [await add('preview', ago(15)), await add('preview', ago(13)), await add('committed', ago(91)), await add('committed', ago(89))];
    await pruneImports(db);
    const runs = (await db.selectFrom('import_run').select('id').execute()).map((r) => r.id);
    const rows = (await db.selectFrom('import_row').select('run_id').execute()).map((r) => r.run_id);
    expect(ids.map((id) => [runs.includes(id), rows.includes(id)])).toEqual([[false, false], [true, true], [true, false], [true, true]]);
  });

  it('the full export holds every grant, and leaving the installation deletes it, frozen proofs included', async () => {
    const { manifest } = await buildFullExport(db, o.organizationId);
    for (const t of ['vn_settings', 'digest_sent', 'project', 'project_access', 'funding', 'funding_letter', 'funding_condition', 'budget_line', 'plan_version', 'plan_amount', 'import_run', 'receipt', 'allocation', 'receipt_reason', 'receipt_file', 'income', 'import_row', 'import_mapping', 'proof', 'proof_row']) expect(Object.keys(manifest.counts)).toContain(t);
    const deleted = await purgeTenant(db, o.organizationId);
    expect(deleted).toMatchObject({ project: 2, funding: 2, receipt: 11, income: 3 });
    expect(await db.selectFrom('allocation').select('id').execute()).toEqual([]);
  });
});
