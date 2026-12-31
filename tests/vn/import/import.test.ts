import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ImportPreview, ImportRowDto } from '../../../src/shared/vn/imports.ts';
import { pruneImports } from '../../../src/server/vn/gdpr.ts';
import { reset, testApp } from '../../helpers.ts';
import { addExample, addProject, addReceipt, agentTokens, setAgentScope, vnOrg, type Example, type VnOrg } from '../fixtures.ts';
import { sample, xlsx } from './files.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
let o: VnOrg;
let x: Example;
beforeEach(async () => {
  await reset(ctx.db);
  o = await vnOrg(ctx);
  x = await addExample(ctx.db, o.organizationId);
});

type Who = keyof VnOrg['cookies'];
const send = (file: Buffer | string, { name = 'liste.csv', who = 'staff' as Who, query = '' } = {}) =>
  ctx.app.inject({ method: 'POST', url: `/api/v1/imports${query}`, headers: { cookie: o.cookies[who], 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name) }, payload: Buffer.from(file as string) });
const upload = async (file: Buffer | string, name?: string) => { const r = await send(file, { name }); expect(r.statusCode, r.body).toBe(201); return r.json() as ImportPreview; };
const look = async (id: string) => (await o.as('staff').get(`/imports/${id}`)).body as ImportPreview;
const rows = async (id: string, query = '') => (await o.as('staff').get(`/imports/${id}/rows?limit=100${query}`)).body.items as ImportRowDto[];
const decide = (id: string, rowNo: number, body: object) => o.as('staff').patch(`/imports/${id}/rows/${rowNo}`, body);
const commit = async (id: string) => o.as('staff').post(`/imports/${id}/commit`, { expected: (await look(id)).counts });
const undo = (id: string) => o.as('staff').post(`/imports/${id}/undo`, {});
const receipt = (own_no: string) => ctx.db.selectFrom('receipt').selectAll().where('own_no', '=', own_no).executeTakeFirst();
const type = (r: { body: { type?: string } }) => r.body.type?.split('/').at(-1)?.split(':').at(-1);
/** Everything a receipt says, for a comparison before and after. */
const all = async () => ({
  receipts: await ctx.db.selectFrom('receipt').select(['id', 'own_no', 'payee', 'paid_on', 'amount_cents', 'payment_proof', 'state', 'import_run_id']).orderBy('id').execute(),
  shares: await ctx.db.selectFrom('allocation').select(['receipt_id', 'line_id', 'cents']).orderBy('receipt_id').orderBy('line_id').execute(),
  incomes: await ctx.db.selectFrom('income').select(['id', 'cents', 'received_on']).orderBy('id').execute(),
});
const LIST = 'Nummer;Wer;Wann;Euro;Werbung\nN1;Anna Fiktiv;20.06.2026;100,00;40,00\nN2;Bernd Fiktiv;21.06.2026;50,00;\nN3;;22.06.2026;ca. 5;\n';
const COLUMNS = { ownNo: 'Nummer', payee: 'Wer', paidOn: 'Wann', amount: 'Euro' };
const statement = (...entries: [amount: string, side: 'DBIT' | 'CRDT', day: string, name: string, purpose: string][]) =>
  `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt>${entries.map(([a, s, d, n, p]) => `<Ntry><Amt Ccy="EUR">${a}</Amt><CdtDbtInd>${s}</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>${d}</Dt></BookgDt><NtryDtls><TxDtls><RltdPties><${s === 'CRDT' ? 'Dbtr' : 'Cdtr'}><Nm>${n}</Nm></${s === 'CRDT' ? 'Dbtr' : 'Cdtr'}></RltdPties><RmtInf><Ustrd>${p}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`).join('')}</Stmt></BkToCstmrStmt></Document>`;

describe('a table', () => {
  it('unknown headers are mapped by a person once and remembered for the same headers', async () => {
    const p = await upload(LIST);
    expect(p).toMatchObject({ mappingFrom: null, rows: 3, errors: 3, counts: { new: 0, skip: 3 } });
    const mapping = { columns: COLUMNS, lineColumns: { Werbung: x.lines.S2 } };
    const mapped = await o.as('staff').put(`/imports/${p.id}/mapping`, mapping);
    expect(mapped.body, JSON.stringify(mapped.body)).toMatchObject({ mapping, errors: 1, counts: { new: 2, skip: 1 }, effect: [{ lineId: x.lines.S2, countedCents: 0, openCents: 4_000 }] });
    expect((await rows(p.id)).map((r) => [r.rowNo, r.decision, r.shares.map((s) => s.cents), r.errors.map((e) => e.column)])).toEqual([[2, 'new', [4_000], []], [3, 'new', [], []], [4, 'skip', [], ['Euro']]]);
    // Not remembered before it was used.
    expect((await upload(LIST)).mappingFrom).toBeNull();
    expect((await commit(p.id)).status).toBe(200);
    expect(await receipt('N1')).toMatchObject({ payee: 'Anna Fiktiv', paid_on: '2026-06-20', amount_cents: 10_000, state: 'open', import_run_id: p.id, import_row: 2 });
    const next = await upload(`${LIST}N9;Clara Fiktiv;23.06.2026;1,00;1,00\n`);
    expect(next).toMatchObject({ mappingFrom: 'last_time', mapping, counts: { new: 1, skip: 3 }, sameFile: null });
    // A line that is gone leaves the memory without an error.
    await ctx.db.updateTable('import_mapping').set({ mapping: JSON.stringify({ columns: COLUMNS, lineColumns: { Werbung: x.bund.projectId } }) }).execute();
    expect((await upload(LIST)).mapping).toEqual({ columns: COLUMNS, lineColumns: {} });
  });

  it('refuses a column, a sheet and a line that do not exist', async () => {
    const p = await upload(LIST);
    const put = async (body: object) => (await o.as('staff').put(`/imports/${p.id}/mapping`, body)).status;
    expect(await put({ columns: { amount: 'Dollar' } })).toBe(422);
    expect(await put({ lineColumns: { Werbung: x.bund.projectId } })).toBe(422);
    expect(await put({ lineColumns: { Werbung: x.bund.lines.Zuwendung } })).toBe(422);
    expect(await put({ sheet: 'Gibt es nicht' })).toBe(422);
    expect(await put({ costCentres: { A: { projectId: x.bund.projectId, lineId: x.lines.S1 } } })).toBe(422);
    expect(await look(p.id)).toMatchObject({ mapping: {} });
  });

  it('a cost centre sends the whole amount to a line', async () => {
    const p = await upload('Beleg;Betrag;Kostenstelle\nK1;-10,00;100\nK2;20,00;200\n');
    expect(p.costCentres).toEqual(['100', '200']);
    const m = await o.as('staff').put(`/imports/${p.id}/mapping`, { ...p.mapping, costCentres: { 100: { projectId: x.bund.projectId, lineId: x.lines.B3 } } });
    expect(m.body.effect).toMatchObject([{ lineId: x.lines.B3, countedCents: 0, openCents: -1_000 }]);
    expect((await rows(p.id)).map((r) => r.lineId)).toEqual([x.lines.B3, null]);
  });

  it('another sheet can be chosen without the file', async () => {
    const p = await upload(xlsx({ Mai: [['Beleg', 'Betrag'], ['M1', 1]], Juni: [['Beleg', 'Betrag'], ['J1', 2], ['J2', 3]] }), 'liste.xlsx');
    expect(p).toMatchObject({ sheets: ['Mai', 'Juni'], rows: 1, mapping: { sheet: 'Mai' } });
    const june = await o.as('staff').put(`/imports/${p.id}/mapping`, { sheet: 'Juni' });
    expect(june.body).toMatchObject({ rows: 2, mapping: { sheet: 'Juni', columns: { ownNo: 'Beleg', amount: 'Betrag' } }, counts: { new: 2 } });
    expect((await rows(p.id)).map((r) => [r.rowNo, r.ownNo])).toEqual([[2, 'J1'], [3, 'J2']]);
    expect((await commit(p.id)).body).toMatchObject({ rows: 2 });
    expect(await ctx.db.selectFrom('import_row').select('row_no').execute()).toHaveLength(2);
    expect(await receipt('M1')).toBeUndefined();
  });

  it('the errors as CSV: line, reason, the cells as they were, and no formula that starts', async () => {
    const p = await upload('Beleg;Empfänger;Betrag\nF1;=cmd|calc;x\nF2;@SUM(1);-5,0,0\nF3;gut;5,00\nF4;"Meier; Anna";""\n');
    const r = await ctx.app.inject({ url: `/api/v1/imports/${p.id}/errors.csv`, headers: { cookie: o.cookies.staff } });
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(r.body.split('\r\n')).toEqual(['\ufeffZeile;Was fehlt;Beleg;Empfänger;Betrag', "2;Betrag: Das ist kein lesbarer Betrag. Schreib ihn wie 1.234,56.;F1;'=cmd|calc;x", "3;Betrag: Das ist kein lesbarer Betrag. Schreib ihn wie 1.234,56.;F2;'@SUM(1);-5,0,0", '5;Betrag: Der Betrag fehlt.;F4;"Meier; Anna";', '']);
    const en = await ctx.app.inject({ url: `/api/v1/imports/${p.id}/errors.csv`, headers: { cookie: `${o.cookies.staff}; ui_lang=en` } });
    expect(en.body).toContain('The amount is missing.');
    // A row that cannot be read is never taken over by a decision.
    expect((await decide(p.id, 2, { decision: 'new' })).status).toBe(422);
    expect(await rows(p.id, '&errors=true')).toHaveLength(3);
  });

  it('the same receipt again stays out, the same file again as a whole', async () => {
    const p = await upload(sample('excel-belegliste.csv'));
    // All ten receipts are there already: number, day, payee and amount are equal.
    expect(p).toMatchObject({ rows: 10, counts: { new: 0, skip: 10 }, sameFile: null });
    expect((await rows(p.id)).map((r) => r.candidates.map((c) => c.ownNo))).toEqual(Array.from({ length: 10 }, (_, i) => [`R${String(i + 1).padStart(2, '0')}`]));
    const list = 'Beleg;Empfänger;Zahlung am;Betrag\nR04;Bühnentechnik Muster GmbH;12.06.2026;1190,01\nZ1;Zoe Fiktiv;01.06.2026;5\n';
    const first = await upload(list);
    expect(first.counts).toMatchObject({ new: 2 });
    await commit(first.id);
    const again = await upload(list);
    expect(again).toMatchObject({ sameFile: { id: first.id }, counts: { new: 0, skip: 2 } });
    await undo(first.id);
    expect((await look(again.id)).sameFile).toBeNull();
  });
});

describe('commit and undo', () => {
  it('everything or nothing, only what the person saw, and once', async () => {
    const p = await upload('Beleg;Empfänger;Zahlung am;Betrag;2 Werbung\nU1;Uwe Fiktiv;01.06.2026;5;5\nU2;Uwe Fiktiv;02.06.2026;6;\n');
    const before = await all();
    expect(type(await o.as('staff').post(`/imports/${p.id}/commit`, { expected: { ...p.counts, new: 1 } }))).toBe('import-changed');
    expect(await all()).toEqual(before);
    const [a, b] = await Promise.all([commit(p.id), commit(p.id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await all()).receipts).toHaveLength(12);
    expect(type(await decide(p.id, 2, { decision: 'skip' }))).toBe('import-done');
    expect((await o.as('staff').del(`/imports/${p.id}`)).status).toBe(409);
    expect((await undo(p.id)).body).toMatchObject({ status: 'undone', counts: { new: 2 } });
    expect(await all()).toEqual(before);
    expect(type(await undo(p.id))).toBe('import-done');
  });

  it('nothing is taken back once a receipt was changed', async () => {
    const p = await upload('Beleg;Empfänger;Zahlung am;Betrag;Bund 3 Sachkosten\nU1;Uwe Fiktiv;01.06.2026;5;5\nU2;Uwe Fiktiv;02.06.2026;6;6\n');
    await commit(p.id);
    const u2 = (await receipt('U2'))!;
    await ctx.db.updateTable('receipt').set({ note: 'angesehen' }).where('id', '=', u2.id).execute();
    const after = await all();
    const r = await undo(p.id);
    expect(type(r)).toBe('import-used');
    expect(r.body).toMatchObject({ row: 3, receiptId: u2.id, detail: expect.stringContaining('Beleg U2') });
    expect(await all()).toEqual(after);
    await ctx.db.updateTable('receipt').set({ note: null }).where('id', '=', u2.id).execute();
    expect((await undo(p.id)).status).toBe(200);
  });

  it('nor when a receipt stands in a frozen proof', async () => {
    const own = await addProject(ctx.db, o.organizationId, { name: 'Lesereise', conditions: { period: { from: '2026-01-01', to: '2026-12-31' } }, lines: [{ label: '1 Reise', cents: 10_000 }] });
    const p = await upload(statement(['80.00', 'DBIT', '2026-07-01', 'Bahn Fiktiv', 'Fahrkarten'], ['7.00', 'DBIT', '2026-07-02', 'Kiosk Fiktiv', 'Getraenke']));
    for (const row of [1, 2]) expect((await decide(p.id, row, { decision: 'new', ...(row === 1 && { lineId: own.lines['1 Reise'] }) })).status).toBe(200);
    await commit(p.id);
    const { id } = await ctx.db.insertInto('proof').values({ organization_id: o.organizationId, funding_id: own.fundingId, kind: 'final', from_on: '2026-01-01', to_on: '2026-12-31', created_by: o.users.owner }).returning('id').executeTakeFirstOrThrow();
    await sql`insert into proof_row (organization_id, proof_id, side, position, line_id, receipt_id, day, party, reason, payment_cents, basis, cents)
      select ${o.organizationId}, ${id}, 'expense', 1, line_id, receipt_id, day, party, reason, payment_cents, basis, cents from vn_counting(${own.projectId}, null, null)`.execute(ctx.db);
    const file = (await ctx.db.insertInto('file').values({ organization_id: o.organizationId, name: 'nachweis.pdf', mime_type: 'application/pdf', size_bytes: 1, purpose: 'grants', sha256: 'a'.repeat(64) }).returning('id').executeTakeFirstOrThrow()).id;
    await ctx.db.updateTable('proof').set({ frozen_at: new Date(), sha256: 'a'.repeat(64), plan_version_id: own.planId, pdf_file_id: file, xlsx_file_id: file }).where('id', '=', id).execute();
    const after = await all();
    expect(type(await undo(p.id))).toBe('in-proof');
    expect(await all()).toEqual(after);
  });

  it('a receipt deleted by hand does not stop the rest', async () => {
    const p = await upload('Beleg;Betrag\nU1;5\nU2;6\n');
    await commit(p.id);
    await ctx.db.deleteFrom('receipt').where('own_no', '=', 'U1').execute();
    expect((await undo(p.id)).status).toBe(200);
    expect(await receipt('U2')).toBeUndefined();
  });

  it('a preview can be thrown away; finished rows go after 90 days and the run stays', async () => {
    const p = await upload('Beleg;Betrag;1 Technik\nU1;5;5\n');
    expect((await o.as('staff').del(`/imports/${p.id}`)).status).toBe(204);
    expect((await o.as('staff').get(`/imports/${p.id}`)).status).toBe(404);
    const q = await upload('Beleg;Betrag;1 Technik\nU1;5;5\n');
    const { effect } = await look(q.id);
    expect(effect).toHaveLength(1);
    await commit(q.id);
    await ctx.db.updateTable('import_run').set({ finished_at: new Date(Date.now() - 91 * 86_400_000) }).where('id', '=', q.id).execute();
    await pruneImports(ctx.db);
    expect(await ctx.db.selectFrom('import_row').select('row_no').execute()).toEqual([]);
    expect(await look(q.id)).toMatchObject({ status: 'committed', rows: 1, counts: { new: 1 }, effect });
    expect(await rows(q.id)).toEqual([]);
    expect(type(await undo(q.id))).toBe('import-too-old');
  });
});

describe('a bank statement', () => {
  it('gives an open receipt its day, and the preview shows the money that then counts', async () => {
    const before = await all();
    const p = await upload(statement(['240.00', 'DBIT', '2026-07-14', 'Zeltverleih Fiktiv', 'Pavillon R07'], ['7.00', 'DBIT', '2026-07-15', 'Kiosk Fiktiv', 'Getraenke']), 'auszug.xml');
    expect(p).toMatchObject({ counts: { match: 1, skip: 1 }, effect: [{ lineId: x.lines.S1, countedCents: 24_000, openCents: -24_000 }] });
    expect((await commit(p.id)).status).toBe(200);
    expect(await receipt('R07')).toMatchObject({ paid_on: '2026-07-14', payment_proof: 'statement', state: 'counted' });
    expect((await undo(p.id)).status).toBe(200);
    expect(await all()).toEqual(before);
  });

  it('offers a match only when one receipt is meant, and never the same receipt twice', async () => {
    const add = (own_no: string, payee: string) => addReceipt(ctx.db, o.organizationId, { own_no, payee, amount_cents: 1_000 });
    await add('M1', 'Maler Fiktiv');
    const m2 = await add('M2', 'Maler Fiktiv');
    const p = await upload(statement(['10.00', 'DBIT', '2026-07-01', 'Maler Fiktiv', 'Rechnung'], ['10.00', 'DBIT', '2026-07-02', 'Maler Fiktiv', 'Beleg M2'], ['10.00', 'DBIT', '2026-07-03', 'Sonst wer', 'M22']));
    const list = await rows(p.id);
    expect(list.map((r) => [r.decision, r.candidates.map((c) => c.ownNo)])).toEqual([['skip', ['M1', 'M2']], ['skip', expect.arrayContaining(['M1', 'M2'])], ['skip', expect.arrayContaining(['M1', 'M2'])]]);
    expect((await decide(p.id, 1, { decision: 'match', matchId: m2 })).body).toMatchObject({ decision: 'match', matchId: m2 });
    expect(type(await decide(p.id, 2, { decision: 'match', matchId: m2 }))).toBe('invalid');
    expect(type(await decide(p.id, 3, { decision: 'match', matchId: x.receipts.R03 }))).toBe('invalid');
    // Somebody pays the receipt in between: the preview no longer holds.
    await ctx.db.updateTable('receipt').set({ amount_cents: 2_000 }).where('id', '=', m2).execute();
    expect(type(await commit(p.id))).toBe('import-changed');
  });

  it('a credit becomes income on a line for income, once', async () => {
    const file = statement(['1500.00', 'CRDT', '2026-06-05', 'Stadt Musterau', 'Auszahlung Sommerfest'], ['5.00', 'CRDT', '2026-06-05', '', '']);
    const p = await upload(file);
    const zuwendung = x.stadt.lines.Zuwendung!;
    expect((await decide(p.id, 1, { decision: 'income' })).status).toBe(422);
    expect((await decide(p.id, 1, { decision: 'income', lineId: x.lines.S1 })).status).toBe(422);
    expect((await decide(p.id, 2, { decision: 'income', lineId: zuwendung })).status).toBe(422);
    expect((await decide(p.id, 1, { decision: 'income', projectId: x.stadt.projectId, lineId: zuwendung })).body).toMatchObject({ decision: 'income', lineId: zuwendung, amountCents: 150_000 });
    expect((await commit(p.id)).body).toMatchObject({ counts: { income: 1, skip: 1 } });
    expect(await ctx.db.selectFrom('income').select(['cents', 'funding_id', 'line_id', 'received_on', 'payer']).where('import_run_id', '=', p.id).execute()).toEqual([{ cents: 150_000, funding_id: x.stadt.fundingId, line_id: zuwendung, received_on: '2026-06-05', payer: 'Stadt Musterau' }]);
    const q = await upload(`${file}\n`);
    expect((await decide(q.id, 1, { decision: 'income', lineId: zuwendung })).body.errors[0].message).toContain('schon erfasst');
    await undo(p.id);
    expect(await ctx.db.selectFrom('income').select('id').where('import_run_id', '=', p.id).execute()).toEqual([]);
  });

  it('a pending booking stays out', async () => {
    const p = await upload(statement(['5.00', 'DBIT', '2026-07-01', 'Kiosk Fiktiv', 'x']).replace('BOOK', 'PDNG'));
    expect(p).toMatchObject({ errors: 1, counts: { skip: 1 } });
    expect((await decide(p.id, 1, { decision: 'new' })).status).toBe(422);
  });
});

describe('who may do and see what', () => {
  it('only the office: neither the lead nor the examiner', async () => {
    const p = await upload(LIST);
    for (const who of ['lead', 'reader'] as const) {
      expect((await send(LIST, { who })).statusCode, who).toBe(403);
      for (const path of ['', `/${p.id}`, `/${p.id}/rows`, `/${p.id}/errors.csv`]) expect((await o.as(who).get(`/imports${path}`)).status, `${who} ${path}`).toBe(403);
      expect((await o.as(who).post(`/imports/${p.id}/commit`, { expected: p.counts })).status, who).toBe(403);
    }
  });

  it('an agent gets figures and no word of the file', async () => {
    await setAgentScope(ctx.db, o.organizationId, 'figures');
    const { agent } = await agentTokens(o);
    const p = await upload('Beleg;Empfänger;Gehalt Anna Fiktiv\nA1;Anna Fiktiv;5\n', 'Gehalt Anna Fiktiv.csv');
    const get = (path: string) => ctx.app.inject({ url: `/api/v1${path}`, headers: { authorization: `Bearer ${agent}` } });
    for (const path of ['/imports', `/imports/${p.id}`]) {
      const r = await get(path);
      expect(r.statusCode, r.body).toBe(200);
      expect(r.body).not.toMatch(/Anna|Gehalt/);
    }
    expect((await get(`/imports/${p.id}/rows`)).statusCode).toBeGreaterThanOrEqual(403);
  });

  it('no name of the file or its rows reaches the log', async () => {
    const p = await upload(LIST, 'Geheim.csv');
    await o.as('staff').del(`/imports/${p.id}`);
    expect(JSON.stringify(await ctx.db.selectFrom('audit_event').selectAll().where('entity_type', '=', 'import_run').execute())).not.toMatch(/Geheim|Fiktiv/);
  });

  it('lists the runs in pages, newest first', async () => {
    const ids = [];
    for (const n of [1, 2, 3]) ids.unshift((await upload(`Beleg;Betrag\nL${n};1\n`)).id);
    const first = (await o.as('staff').get('/imports?limit=2')).body;
    expect(first.items.map((r: { id: string }) => r.id)).toEqual(ids.slice(0, 2));
    const second = (await o.as('staff').get(`/imports?limit=2&cursor=${first.nextCursor}`)).body;
    expect([second.items.map((r: { id: string }) => r.id), second.nextCursor]).toEqual([ids.slice(2), null]);
  });
});
