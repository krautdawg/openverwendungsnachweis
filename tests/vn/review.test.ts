import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../../src/server/config.ts';
import type { Proof } from '../../src/shared/vn/proofs.ts';
import type { PointList, Receipt } from '../../src/shared/vn/receiptForms.ts';
import { client, reset, testApp, userWithRole } from '../helpers.ts';
import { addAccess, addCondition, addExample, addFunding, addReceipt, agentTokens, vnOrg, type Example, type VnOrg } from './fixtures.ts';
import { pdfPages } from './proof/read.ts';

/** What the two reviews of December 2026 found, each as the way it went wrong. */
config.filesDir = await mkdtemp(join(tmpdir(), 'vn-review-'));
config.rateLimitPerMinute = 1_000_000;
const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());
let o: VnOrg;
let x: Example;
let staff: ReturnType<VnOrg['as']>;
const setup = async (options: Parameters<typeof addExample>[2] = {}) => { await reset(db); o = await vnOrg(ctx); x = await addExample(db, o.organizationId, options); staff = o.as('staff'); };
const type = (r: { body: { type?: string } }) => r.body.type?.split('/').at(-1);
const gross = (lineId: string, cents: number) => ({ lineId, basis: 'gross', cents });
const receipt = async (id: string) => (await staff.get(`/receipts/${id}`)).body as Receipt;
const PERIOD = { kind: 'final', from: '2026-03-01', to: '2026-12-31' };
async function draft(fundingId: string, body: object = PERIOD): Promise<Proof> {
  const r = await staff.post(`/fundings/${fundingId}/proofs`, body);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
}
async function ready(p: Proof): Promise<Proof> {
  const explanations = Object.fromEntries(p.lines.filter((l) => l.kind === 'expense' && l.actualCents > (l.plannedCents ?? 0)).map((l) => [l.lineId, 'Mehr als geplant.']));
  return (await staff.patch(`/proofs/${p.id}`, { seen: p.notices.map((n) => n.key), explanations, report: 'Bericht.' })).body;
}
const freeze = (p: Proof) => staff.post(`/proofs/${p.id}/freeze`, { figuresHash: p.figuresHash, confirmed: true });

describe('a duplicate never takes a counted receipt out of a project', () => {
  beforeEach(() => setup());

  it('not by an older receipt that is changed to look the same, and not in a project the person cannot see', async () => {
    const lead = o.as('lead');
    await addAccess(db, o.organizationId, o.users.lead, x.stadt.projectId);
    // Older than the salary-free receipt R99 of the other project that it will copy.
    const mine = (await lead.post('/receipts', { payee: 'Anders', reason: 'Deko', paidOn: '2026-06-02', amountCents: 500, allocations: [gross(x.lines.S2, 500)] })).body as Receipt;
    const theirs = (await staff.post('/receipts', { ownNo: 'R99', payee: 'Notenverlag Muster', reason: 'Noten', paidOn: '2026-06-10', amountCents: 7_000, allocations: [gross(x.lines.B3, 7_000)] })).body as Receipt;
    expect([mine.state, theirs.state]).toEqual(['counted', 'counted']);
    const same = (await lead.patch(`/receipts/${mine.id}`, { payee: 'Notenverlag Muster', paidOn: '2026-06-10', amountCents: 7_000 })).body as Receipt;
    expect([same.state, same.points[0]]).toMatchObject(['open', { code: 'duplicate', facts: {} }]);
    expect((await receipt(theirs.id)).state).toBe('counted');
    // Another change leaves it as it is; the original out of the way lets it count, with an entry in its own log.
    expect(((await lead.patch(`/receipts/${mine.id}`, { note: 'x' })).body as Receipt).state).toBe('open');
    await staff.post(`/receipts/${theirs.id}/leave-out`, { reason: 'doppelt' });
    expect((await receipt(mine.id)).state).toBe('counted');
    const log = await db.selectFrom('audit_event').select(['action', 'diff']).where('entity_id', '=', mine.id).orderBy('at', 'desc').limit(1).executeTakeFirstOrThrow();
    expect(log).toEqual({ action: 'receipt.settled', diff: { state: ['open', 'counted'], because: [null, theirs.id] } });
  });

  it('a counted receipt that is changed into a duplicate opens, whichever of the two is older', async () => {
    const other = (await staff.post('/receipts', { payee: 'Noten', reason: 'Noten', paidOn: '2026-06-10', amountCents: 33_333, allocations: [gross(x.lines.B3, 33_333)] })).body as Receipt;
    expect(other.state).toBe('counted');
    const changed = (await staff.patch(`/receipts/${other.id}`, { payee: 'Druckhaus Muster GmbH', paidOn: '2026-07-01' })).body as Receipt;
    expect([changed.state, changed.points[0]!.code]).toEqual(['open', 'duplicate']);
    expect((await receipt(x.receipts.R05)).state).toBe('counted');
  });
});

describe('a credit note without a share in the project', () => {
  beforeEach(() => setup({ step: 2, proofs: true }));

  it.each(['nowhere', 'elsewhere'])('assigned %s: the project says so, and the proof cannot be frozen, not even past the page', async (where) => {
    const whole = where === 'nowhere' ? [] : [gross(x.lines.S1, -11_900)];
    expect((await staff.patch(`/receipts/${x.receipts.R09}`, { allocations: whole })).status).toBe(200);
    const list = (await staff.get(`/points?projectId=${x.bund.projectId}`)).body as PointList;
    expect(list.projects[0]!.receipts).toMatchObject([{ id: x.receipts.R09, points: expect.arrayContaining([expect.objectContaining({ code: 'credit_short', cents: 3_570, projectId: x.bund.projectId })]) }]);
    expect(((await staff.get('/projects')).body.items as { id: string; points: number }[]).find((p) => p.id === x.bund.projectId)!.points).toBe(1);
    const p = await ready(await draft(x.bund.fundingId));
    expect(p.expensesCents).toBe(903_801);
    expect(p.points).toMatchObject([{ receiptId: x.receipts.R09, points: expect.arrayContaining([expect.objectContaining({ code: 'credit_short' })]) }]);
    expect(await freeze(p)).toMatchObject({ status: 409, body: { type: expect.stringContaining('points-open') } });
    await expect(db.updateTable('proof').set({ frozen_at: new Date(), sha256: 'a'.repeat(64), plan_version_id: x.bund.planId, pdf_file_id: x.bund.planId, xlsx_file_id: x.bund.planId }).where('id', '=', p.id).execute()).rejects.toMatchObject({ constraint: 'proof_credit_open' });
    // Given back in both, both can be closed; left out with a reason, it is a decision.
    await staff.patch(`/receipts/${x.receipts.R09}`, { allocations: [gross(x.lines.B3, -3_570), gross(x.lines.S1, -8_330)] });
    const now = await ready((await staff.get(`/proofs/${p.id}`)).body);
    expect([now.points, now.expensesCents]).toEqual([[], 900_231]);
    expect((await freeze(now)).status).toBe(200);
  });

  it('an interim proof looks at the credit notes of its days', async () => {
    await staff.patch(`/receipts/${x.receipts.R09}`, { allocations: [] });
    expect((await draft(x.bund.fundingId, { kind: 'interim', from: '2026-03-01', to: '2026-06-30' })).points).toEqual([]);
  });
});

describe('two funders with different periods', () => {
  let second: string;
  let letterId: string;
  beforeEach(async () => {
    await setup({ step: 2, proofs: true });
    ({ fundingId: second, letterId } = await db.transaction().execute((tx) => addFunding(tx, o.organizationId, x.bund.projectId, { funder: 'Stiftung Muster', funderKind: 'foundation', conditions: { period: { from: '2026-03-01', to: '2027-03-31' } } })));
    // Paid after the end of the first funder's period, and before that of the second.
    await db.transaction().execute((tx) => addCondition(tx, o.organizationId, x.bund.fundingId, x.bund.letterId, 'period', { from: '2026-03-01', to: '2026-08-31' }));
    await db.updateTable('receipt').set({ paid_on: '2026-10-15', invoice_on: '2026-10-01' }).where('id', '=', x.receipts.R08).execute();
    await staff.post(`/receipts/${x.receipts.R08}/restore`);
  });
  const reason = (fundingId: string) => staff.put(`/receipts/${x.receipts.R08}/reasons/period`, { fundingId, reason: 'Laut Schreiben anerkannt' });

  it('a reason answers one funder; the proof prints it only for that one', async () => {
    expect((await receipt(x.receipts.R08)).points).toMatchObject([{ code: 'outside', fundingId: x.bund.fundingId }]);
    expect((await reason(second)).body.state).toBe('open');
    expect((await reason(x.bund.fundingId)).body.state).toBe('counted');
    const text = async (id: string) => (await pdfPages((await ctx.app.inject({ url: `/api/v1/proofs/${id}.pdf`, headers: { cookie: o.cookies.staff } })).rawPayload)).join(' ');
    expect(await text((await draft(x.bund.fundingId)).id)).toContain('Laut Schreiben anerkannt');
    const other = await text((await draft(second)).id);
    expect(other).toContain('Dokumentation');
    expect(other).not.toContain('Laut Schreiben anerkannt');
  });

  it('a shorter period of the other funder asks again, and so does another end of the same one', async () => {
    await reason(x.bund.fundingId);
    const period = (fundingId: string, letter: string, to: string) => staff.put(`/fundings/${fundingId}/conditions/period`, { value: { from: '2026-03-01', to }, letterId: letter, place: 'Nr. 1', confirmed: true });
    expect((await period(second, letterId, '2026-09-30')).body.reopened).toMatchObject([{ receiptId: x.receipts.R08, codes: ['outside'] }]);
    expect((await reason(second)).body.state).toBe('counted');
    expect((await period(x.bund.fundingId, x.bund.letterId, '2026-07-31')).body.reopened).toMatchObject([{ receiptId: x.receipts.R08 }]);
    expect((await receipt(x.receipts.R08)).reasons).toMatchObject([{ fundingId: second }]);
  });

  it('the database asks each funder too', async () => {
    await reason(x.bund.fundingId);
    await expect(db.updateTable('receipt_reason').set({ funding_id: second }).execute()).rejects.toMatchObject({ constraint: 'receipt_period' });
  });
});

describe('money of a funder names the funder', () => {
  beforeEach(() => setup({ step: 2, proofs: true }));
  const second = () => db.transaction().execute((tx) => addFunding(tx, o.organizationId, x.bund.projectId, { funder: 'Stiftung Muster', funderKind: 'foundation', conditions: { period: { from: '2026-03-01', to: '2026-12-31' }, spend: { procedure: 'request', weeks: 6 } } }));
  const payout = () => ({ projectId: x.bund.projectId, lineId: x.bund.lines.Zuwendung!, receivedOn: '2026-07-01', cents: 5_000, payer: 'Förderer', reason: 'Auszahlung' });

  it('filled in while there is one, asked for when there are several', async () => {
    expect((await staff.post('/incomes', payout())).body.fundingId).toBe(x.bund.fundingId);
    const { fundingId } = await second();
    const refused = await staff.post('/incomes', payout());
    expect([refused.status, refused.body.errors]).toMatchObject([422, [{ field: 'fundingId' }]]);
    expect((await staff.post('/incomes', { ...payout(), fundingId })).body.fundingId).toBe(fundingId);
    expect((await staff.patch(`/incomes/${x.incomes.june}`, { fundingId: null })).status).toBe(422);
    expect((await staff.post('/incomes', { ...payout(), lineId: x.bund.lines.Eigenmittel })).status).toBe(201);
  });

  it('one that is stored without it is a deadline of its own, on the overview and in the list', async () => {
    await second();
    await db.updateTable('income').set({ funding_id: null }).where('id', '=', x.incomes.june).execute();
    const rows = (await staff.get(`/deadlines?projectId=${x.bund.projectId}`)).body.items as { kind: string; subjectId: string; missing: string[]; on: null }[];
    expect(rows.filter((d) => d.missing.includes('payout_funder'))).toMatchObject([{ kind: 'payout', subjectId: x.incomes.june, on: null, state: 'unknown' }]);
    expect((await staff.get('/overview/grants')).body.waiting).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'deadline', deadline: 'payout', on: null, path: `/foerderungen/${x.bund.projectId}/belege` })]));
  });

  it('an import asks too, and offers the funders to choose from', async () => {
    const { fundingId } = await second();
    const file = '<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Ntry><Amt Ccy="EUR">50.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-07-01</Dt></BookgDt><NtryDtls><TxDtls><RltdPties><Dbtr><Nm>Stiftung Muster</Nm></Dbtr></RltdPties><RmtInf><Ustrd>Rate 1</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry></Stmt></BkToCstmrStmt></Document>';
    const run = (await ctx.app.inject({ method: 'POST', url: '/api/v1/imports', headers: { cookie: o.cookies.staff, 'content-type': 'application/octet-stream', 'x-file-name': 'konto.xml' }, payload: file })).json();
    const line = run.lines.find((l: { id: string }) => l.id === x.bund.lines.Zuwendung);
    expect(line.funders.map((f: { funder: string }) => f.funder).sort()).toEqual(['Bundesamt Beispiel', 'Stiftung Muster']);
    const decide = (body: object) => staff.patch(`/imports/${run.id}/rows/1`, { decision: 'income', lineId: line.id, ...body });
    expect((await decide({})).body.errors).toMatchObject([{ field: 'fundingId' }]);
    expect((await decide({ fundingId: x.stadt.fundingId })).status).toBe(404);
    expect((await decide({ fundingId })).body).toMatchObject({ lineId: line.id, fundingId });
    expect((await staff.post(`/imports/${run.id}/commit`, { expected: (await staff.get(`/imports/${run.id}`)).body.counts })).status).toBe(200);
    expect(await db.selectFrom('income').select('funding_id').where('import_run_id', '=', run.id).execute()).toEqual([{ funding_id: fundingId }]);
  });
});

describe('receipts without a line', () => {
  beforeEach(() => setup({ step: 2, proofs: true }));
  const loose = (over: object = {}) => addReceipt(db, o.organizationId, { payee: 'Baumarkt Muster', reason: 'Farbe', paid_on: '2026-07-05', amount_cents: 12_345, ...over });

  it('are named beside the budget, keep the shift unknown and stand in the draft with count and amount', async () => {
    const budget = async (who: 'staff' | 'lead' = 'staff') => (await o.as(who).get(`/projects/${x.bund.projectId}/budget`)).body;
    expect((await budget()).unassignedReceipts).toBe(0);
    await loose();
    await loose({ paid_on: null, amount_cents: 1_000 });
    // Before the period of the only funder: not of this project.
    await loose({ paid_on: '2026-02-01' });
    const b = await budget();
    expect(b.unassignedReceipts).toBe(2);
    expect(b.shifts[0]).toMatchObject({ state: 'unknown', missing: expect.arrayContaining(['unassigned_receipts']) });
    const p = await draft(x.bund.fundingId);
    expect(p.notices.find((n) => n.code === 'unassigned')!.facts).toEqual({ count: 2, cents: 13_345 });
    // Somebody with this project alone, or without the right to see salaries, learns the number, not the sum.
    await addAccess(db, o.organizationId, o.users.lead, x.bund.projectId);
    expect(((await o.as('lead').get(`/proofs/${p.id}`)).body as Proof).notices.find((n) => n.code === 'unassigned')!.facts).toEqual({ count: 2 });
  });

  it('a missed payout day is not certain while one of them is open', async () => {
    await db.updateTable('income').set({ cents: 720_000 }).where('id', '=', x.incomes.march).execute();
    const march = async () => (await staff.get(`/fundings/${x.bund.fundingId}/payouts`)).body.items[0];
    expect((await march()).state).toBe('outside');
    await loose({ paid_on: '2026-04-01' });
    expect(await march()).toMatchObject({ state: 'unknown', missing: ['unassigned_receipts', 'spent_on'] });
  });
});

describe('objects paid in parts', () => {
  beforeEach(() => setup({ step: 2, proofs: true }));
  it('the instalments of one bill are one purchase, also without its total', async () => {
    await addCondition(db, o.organizationId, x.bund.fundingId, x.bund.letterId, 'inventory', { overCents: 80_000, basis: 'cost' });
    for (const [paid_on, invoice_no] of [['2026-07-05', 'RE-7'], ['2026-08-05', 're-7 ']] as const) {
      await addReceipt(db, o.organizationId, { payee: 'Technik Muster', reason: 'Scheinwerfer', invoice_no, invoice_on: '2026-07-01', paid_on, amount_cents: 50_000, payment_proof: 'paper', state: 'counted', shares: [{ projectId: x.bund.projectId, lineId: x.lines.B3, cents: 50_000 }] });
    }
    const items = (await staff.get(`/projects/${x.bund.projectId}/inventory`)).body.items as { payee: string; valueCents: number; perFunding: object[] }[];
    expect(items.filter((i) => i.payee === 'Technik Muster')).toMatchObject([{ valueCents: 100_000, perFunding: [{ state: 'unknown', missing: ['object_count'] }] }]);
    const p = await draft(x.bund.fundingId);
    expect(p.notices.filter((n) => n.code === 'object_value' && n.facts.cents === 100_000)).toHaveLength(1);
  });
});

describe('days that decide', () => {
  beforeEach(() => setup({ step: 2, proofs: true }));

  it('a proof is not filed before the letter or its start, and before the freezing only on a person\'s word; a wrong day is corrected with a reason', async () => {
    const p = (await freeze(await ready(await draft(x.bund.fundingId)))).body as Proof;
    const file = (body: object) => staff.post(`/proofs/${p.id}/file`, { how: 'per Post', ...body });
    for (const filedOn of ['2016-12-01', '2026-02-20']) expect((await file({ filedOn, alreadyFiled: true })).body.errors, filedOn).toMatchObject([{ field: 'filedOn' }]);
    expect((await file({ filedOn: '2026-12-01' })).body.errors[0].message).toContain('vor dem Festschreiben');
    expect((await file({ filedOn: '2026-12-01', alreadyFiled: true })).body.filedOn).toBe('2026-12-01');
    expect(type(await file({ filedOn: '2026-12-02', alreadyFiled: true }))).toBe('proof-fixed');
    expect((await file({ filedOn: '2026-12-02', alreadyFiled: true, reason: 'Tippfehler' })).body).toMatchObject({ filedOn: '2026-12-02', expensesCents: 900_231 });
    expect(await db.selectFrom('audit_event').select('diff').where('action', '=', 'proof.filed').orderBy('id', 'desc').limit(1).executeTakeFirst()).toEqual({ diff: { filedOn: ['2026-12-01', '2026-12-02'], alreadyFiled: true, reason: 'Tippfehler' } });
    await expect(db.updateTable('proof').set({ filed_on: null, filed_how: null }).where('id', '=', p.id).execute()).rejects.toMatchObject({ constraint: 'proof_fixed' });
  });

  it('a plan is not approved in the future', async () => {
    const lines = [{ kind: 'expense', label: '1 Personal', cents: 100 }];
    expect((await staff.post(`/projects/${x.stadt.projectId}/plans`, { approvedOn: '2099-01-01', lines })).body.errors).toMatchObject([{ field: 'approvedOn' }]);
    expect((await staff.patch(`/plans/${x.stadt.planId}`, { approvedOn: '2099-01-01' })).body.errors).toMatchObject([{ field: 'approvedOn' }]);
    expect((await staff.post('/projects', { name: 'Neu', funding: { funder: 'Amt', funderKind: 'state', amountCents: 100 }, letterOn: '2099-01-01', lines })).body.errors).toMatchObject([{ field: 'letterOn' }]);
  });

  it('an interim proof answers for the whole year when the rule is yearly', async () => {
    await addCondition(db, o.organizationId, x.bund.fundingId, x.bund.letterId, 'interim', { rule: 'yearly', months: 4 });
    expect((await staff.post(`/fundings/${x.bund.fundingId}/proofs`, { kind: 'interim', from: '2026-03-01', to: '2026-06-30' })).body.errors).toMatchObject([{ field: 'to' }]);
    await draft(x.bund.fundingId, { kind: 'interim', from: '2026-03-01', to: '2026-12-31' });
  });
});

describe('who reads what', () => {
  beforeEach(() => setup({ step: 2, proofs: true }));

  it('the log keeps back a receipt that became a salary, with all its earlier entries', async () => {
    const made = (await staff.post('/receipts', { payee: 'Lea Fiktiv', reason: 'Lohn Mai', paidOn: '2026-05-31', amountCents: 123_400, allocations: [gross(x.lines.B1, 123_400)] })).body as Receipt;
    expect((await staff.patch(`/receipts/${made.id}`, { kind: 'staff' })).status).toBe(200);
    await o.as('owner').post('/roles', { name: 'Revision', permissions: { audit: 'read', grants: 'read' }, restrictedFields: ['staff'] });
    const examiner = client(ctx.app, { cookie: await userWithRole(ctx.app, o.cookies.owner, 'Revision', 'revision@example.org') });
    const log = async () => JSON.stringify((await examiner.get('/audit-events?limit=100&entityType=receipt')).body);
    expect(await log()).toContain(made.id);
    expect(await log()).not.toMatch(/Lea Fiktiv|123400/);
    // Turned back, the entries still speak of a salary.
    await db.updateTable('receipt').set({ kind: 'bill' }).where('id', '=', made.id).execute();
    expect(await log()).not.toMatch(/Lea Fiktiv|123400/);
    expect(JSON.stringify((await staff.get('/receipts')).body)).toContain('Lea Fiktiv');
  });

  it('an agent in the scope "figures" finds no name on any route, in any free text', async () => {
    const NAME = 'Zacharias Geheim';
    const file = await db.insertInto('file').values({ organization_id: o.organizationId, sha256: 'a'.repeat(64), size_bytes: 1, mime_type: 'application/pdf', name: `${NAME}.pdf`, purpose: 'grants' }).returning('id').executeTakeFirstOrThrow();
    const person = await o.as('owner').post('/persons', { firstName: 'Zacharias', lastName: 'Geheim' });
    expect(person.status, JSON.stringify(person.body)).toBe(201);
    expect((await o.as('owner').post('/tasks', { title: `${NAME} anrufen` })).status).toBe(201);
    await db.updateTable('app_user').set({ name: NAME }).where('organization_id', '=', o.organizationId).execute();
    await db.updateTable('project').set({ note: NAME }).execute();
    await db.updateTable('funding').set({ duties: NAME }).execute();
    await db.updateTable('funding_letter').set({ note: NAME, file_id: file.id }).execute();
    await db.updateTable('plan_version').set({ note: NAME }).execute();
    await draft(x.bund.fundingId);
    const ids = [x.bund.projectId, x.bund.fundingId, x.receipts.R03, person.body.id as string, o.users.staff];
    const doc = (await ctx.app.inject({ url: '/api/v1/openapi.json' })).json() as { paths: Record<string, { get?: object }> };
    const tokens = await agentTokens(o);
    for (const token of [tokens.apiKey, tokens.agent]) {
      const told: string[] = [];
      let read = 0;
      for (const path of Object.entries(doc.paths).filter(([p, ops]) => ops.get && !p.startsWith('/api/v1/auth')).map(([p]) => p)) {
        for (const id of path.includes('{') ? ids : ['']) {
          const r = await ctx.app.inject({ url: path.replace(/\{\w+\}/g, id), headers: { authorization: `Bearer ${token}` } });
          if (r.statusCode === 200) read++;
          if (/Zacharias|Geheim|Käthe Müster|Jörg Beispiel/.test(r.body)) told.push(path);
        }
      }
      expect(told).toEqual([]);
      if (token === tokens.apiKey) expect(read).toBeGreaterThan(12);
    }
    expect((await staff.get(`/projects/${x.bund.projectId}`)).body.note).toBe(NAME);
  });
});
