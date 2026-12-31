import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ImportPreview, ImportRowDto } from '../../../src/shared/vn/imports.ts';
import { decode, parseAmount, readCsv } from '../../../src/server/vn/import/text.ts';
import { reset, testApp } from '../../helpers.ts';
import { addProject, addReceipt, EXAMPLE_COUNTED, EXAMPLE_RECEIPTS, vnOrg, type VnOrg } from '../fixtures.ts';
import { sample } from '../import/files.ts';

/** The three invented files of one season, read through the real routes and checked against erwartung.csv, which was calculated by hand (design §8). */
const ctx = await testApp();
afterAll(() => ctx.close());
let o: VnOrg;
let bund: Awaited<ReturnType<typeof addProject>>;
let stadt: typeof bund;
beforeEach(async () => {
  await reset(ctx.db);
  o = await vnOrg(ctx);
  bund = await addProject(ctx.db, o.organizationId, {
    name: 'Offene Bühne', financing: 'share', amountCents: 720_000, conditions: { period: { from: '2026-03-01', to: '2026-12-31' } },
    lines: [{ label: '1 Personal', cents: 600_000 }, { label: '2 Honorare', cents: 200_000 }, { label: '3 Sachkosten', cents: 100_000 }],
  });
  stadt = await addProject(ctx.db, o.organizationId, {
    name: 'Sommerfest', funder: 'Stadt Musterau', funderKind: 'municipal', amountCents: 150_000, conditions: { period: { from: '2026-05-01', to: '2026-08-31' } },
    lines: [{ label: '1 Technik', cents: 150_000 }, { label: '2 Werbung', cents: 50_000 }],
  });
});

/** Plan, counted cents and receipts per line, from the file and from the database. */
const expected = (step: '1' | '2') => {
  const [, ...rows] = readCsv(decode(sample('erwartung.csv')), ';');
  return rows.filter((r) => r.cells[0] === step).map(({ cells: [, , line, plan, cents, receipts] }) => ({ line, plan: parseAmount(plan!), cents: parseAmount(cents!), receipts }));
};
async function counted() {
  const rows = await ctx.db.selectFrom('budget_line as l').innerJoin('plan_amount as p', 'p.line_id', 'l.id').select(['l.id', 'l.label', 'p.cents']).orderBy('l.label').execute();
  const shares = await ctx.db.selectFrom('allocation as a').innerJoin('receipt as r', 'r.id', 'a.receipt_id').select(['a.line_id', 'a.cents', 'r.own_no']).where('r.state', '=', 'counted').orderBy('r.own_no').execute();
  return rows.map((l) => { const own = shares.filter((s) => s.line_id === l.id); return { line: l.label, plan: l.cents, cents: own.reduce((n, s) => n + s.cents, 0), receipts: own.map((s) => s.own_no).join(' ') }; });
}
const sorted = (rows: { line?: string }[]) => [...rows].sort((a, b) => (a.line! < b.line! ? -1 : 1));
const start = async (which: 'table' | 'bank' | 'datev') => {
  const r = await o.as('staff').post('/imports/sample', { sample: which });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as ImportPreview;
};
const upload = async (name: string) => {
  const r = await ctx.app.inject({ method: 'POST', url: '/api/v1/imports', headers: { cookie: o.cookies.staff, 'content-type': 'application/octet-stream', 'x-file-name': name }, payload: sample(name) });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as ImportPreview;
};
const rows = async (id: string) => (await o.as('staff').get(`/imports/${id}/rows?limit=100`)).body.items as ImportRowDto[];
const commit = async (p: ImportPreview) => {
  const now = (await o.as('staff').get(`/imports/${p.id}`)).body as ImportPreview;
  const r = await o.as('staff').post(`/imports/${p.id}/commit`, { expected: now.counts });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
};

describe('the table of receipts', () => {
  it('erwartung.csv: the preview says what the commit does, and both give the sums calculated by hand', async () => {
    const p = await start('table');
    expect(p).toMatchObject({ layout: 'table', fileName: 'excel-belegliste.csv', rows: 10, errors: 0, counts: { new: 10, match: 0, income: 0, skip: 0 }, mappingFrom: 'file' });
    // The remark of the receipt is no line of the plan; the five shares are.
    expect(p.mapping.columns).toMatchObject({ ownNo: 'Beleg', paidOn: 'Zahlung am', invoiceOn: 'Rechnung vom', payee: 'Empfänger', reason: 'Zweck', amount: 'Betrag', note: 'Bemerkung' });
    expect(p.mapping.lineColumns).toEqual({ 'Bund 1 Personal': bund.lines['1 Personal'], 'Bund 2 Honorare': bund.lines['2 Honorare'], 'Bund 3 Sachkosten': bund.lines['3 Sachkosten'], 'Stadt 1 Technik': stadt.lines['1 Technik'], 'Stadt 2 Werbung': stadt.lines['2 Werbung'] });
    const want = expected('1');
    expect(sorted(p.effect.map((e) => ({ line: e.line, cents: e.countedCents })))).toEqual(sorted(want.map(({ line, cents }) => ({ line, cents }))));
    const before = await rows(p.id);
    await commit(p);
    expect(sorted(await counted())).toEqual(sorted(want));
    expect(Object.values(EXAMPLE_COUNTED[1]).reduce((a, b) => a + b, 0)).toBe(want.reduce((n, r) => n + r.cents!, 0));
    // Every row had the points its receipt has now.
    const after = await rows(p.id);
    const points = (list: ImportRowDto[]) => list.map((r) => [r.ownNo, r.points.map((x) => x.code).sort()]);
    expect(points(after)).toEqual(points(before));
    // Until 15 January 2027 the day of R08 also lies in the future.
    const why = Object.fromEntries(after.map((r) => [r.ownNo!, r.points.filter((x) => x.class === 'A' && x.code !== 'future').map((x) => x.code)]));
    expect(why).toEqual({ R01: [], R02: [], R03: [], R04: [], R05: [], R06: ['over'], R07: ['payday'], R08: ['outside'], R09: [], R10: ['duplicate'] });
    const saved = await ctx.db.selectFrom('receipt').select(['own_no', 'kind', 'payee', 'reason', 'paid_on', 'invoice_on', 'amount_cents', 'split_note']).orderBy('own_no').execute();
    expect(saved.map((r) => [r.own_no, r.payee, r.reason, r.paid_on, r.invoice_on, r.amount_cents])).toEqual(Object.entries(EXAMPLE_RECEIPTS).map(([no, r]) => [no, r.payee, r.reason, r.paidOn, r.invoiceOn, r.cents]));
    expect(saved.filter((r) => r.kind === 'staff').map((r) => r.own_no)).toEqual(['R01', 'R02']);
    expect(saved[3]!.split_note).toBe('30 % Bund, 70 % Stadt, nach Einsatztagen');
  });

  it('then the bank statement: R03, R04 and R09 get day and proof, without a second receipt', async () => {
    await commit(await start('table'));
    const p = await upload('bank-camt053.xml');
    expect(p).toMatchObject({ layout: 'bank', rows: 3, counts: { new: 0, match: 3, income: 0, skip: 0 } });
    const list = await rows(p.id);
    expect(list.map((r) => [r.amountCents, r.day, r.candidates[0]?.ownNo])).toEqual([[-238_000, '2026-05-20', 'R03'], [-119_000, '2026-06-12', 'R04'], [11_900, '2026-07-02', 'R09']]);
    await commit(p);
    expect(await ctx.db.selectFrom('receipt').select('own_no').where('payment_proof', '=', 'statement').orderBy('own_no').execute()).toEqual([{ own_no: 'R03' }, { own_no: 'R04' }, { own_no: 'R09' }]);
    expect(await ctx.db.selectFrom('receipt').select('id').execute()).toHaveLength(10);
    expect(sorted(await counted())).toEqual(sorted(expected('1')));
  });

  it('then DATEV: R04 stands there twice and is counted once, and nothing is taken over a second time', async () => {
    await commit(await start('table'));
    const p = await upload('datev-buchungsstapel.csv');
    // Nobody named a bank account yet, so nothing is a payment.
    expect(p).toMatchObject({ layout: 'datev', rows: 4, counts: { new: 0, skip: 4 }, accounts: expect.arrayContaining(['1200']) });
    expect(p.accounts[0]).toBe('1200');
    const named = await o.as('staff').put(`/imports/${p.id}/mapping`, { bankAccounts: ['1200'] });
    expect(named.body, JSON.stringify(named.body)).toMatchObject({ counts: { new: 0, skip: 4 } });
    expect((await rows(p.id)).map((r) => [r.ownNo, r.candidates.map((c) => c.ownNo)])).toEqual([['R01', ['R01']], ['R03', ['R03']], ['R04', []], ['R04', ['R04']]]);
  });
});

describe('DATEV into an empty app', () => {
  it('three payments, no day of payment, the day of the document as a hint', async () => {
    const p = await start('datev');
    const named = (await o.as('staff').put(`/imports/${p.id}/mapping`, { bankAccounts: ['1200'], costCentres: { BUND: { projectId: bund.projectId, lineId: bund.lines['2 Honorare'] } } })).body as ImportPreview;
    expect(named.counts).toEqual({ new: 3, match: 0, income: 0, skip: 1 });
    expect(named.costCentres).toEqual(['BUND']);
    const list = await rows(p.id);
    expect(list.map((r) => [r.rowNo, r.ownNo, r.decision, r.day, r.hint, r.lineId])).toEqual([[3, 'R01', 'new', '2026-03-15', 'document_date', bund.lines['2 Honorare']], [4, 'R03', 'new', '2026-05-20', 'document_date', bund.lines['2 Honorare']], [5, 'R04', 'skip', '2026-06-02', 'document_date', null], [6, 'R04', 'new', '2026-06-12', 'document_date', null]]);
    const refused = await o.as('staff').patch(`/imports/${p.id}/rows/5`, { decision: 'new' });
    expect(refused.status).toBe(422);
    await commit(named);
    const saved = await ctx.db.selectFrom('receipt').select(['own_no', 'paid_on', 'payee', 'amount_cents', 'state']).orderBy('own_no').execute();
    expect(saved).toEqual([{ own_no: 'R01', paid_on: null, payee: null, amount_cents: 300_000, state: 'open' }, { own_no: 'R03', paid_on: null, payee: null, amount_cents: 238_000, state: 'open' }, { own_no: 'R04', paid_on: null, payee: null, amount_cents: 119_000, state: 'open' }]);
  });
});

it('a statement into an empty app: each payment can become a receipt', async () => {
  const p = await start('bank');
  expect(p.counts).toEqual({ new: 0, match: 0, income: 0, skip: 3 });
  const r = await o.as('staff').patch(`/imports/${p.id}/rows/1`, { decision: 'new', projectId: bund.projectId, lineId: bund.lines['2 Honorare'] });
  expect(r.body, JSON.stringify(r.body)).toMatchObject({ decision: 'new', amountCents: -238_000, points: [], shares: [{ line: '2 Honorare', cents: 238_000 }] });
  await commit(p);
  expect(await ctx.db.selectFrom('receipt').select(['payee', 'paid_on', 'amount_cents', 'payment_proof', 'state']).execute()).toEqual([{ payee: 'Jörg Beispiel', paid_on: '2026-05-20', amount_cents: 238_000, payment_proof: 'statement', state: 'counted' }]);
});

it('the samples do not mix with real receipts', async () => {
  await addReceipt(ctx.db, o.organizationId, { amount_cents: 1 });
  expect((await o.as('staff').post('/imports/sample', { sample: 'table' })).body).toMatchObject({ type: expect.stringMatching(/sample-not-now$/) });
});
