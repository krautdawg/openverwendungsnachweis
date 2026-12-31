import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../../../src/server/config.ts';
import { figuresOf, openOf } from '../../../src/server/vn/figures.ts';
import type { PointList, Receipt } from '../../../src/shared/vn/receiptForms.ts';
import { reset, testApp } from '../../helpers.ts';
import { addAccess, addExample, agentTokens, EXAMPLE_COUNTED, setAgentScope, vnOrg, type Example, type ReceiptNo, type VnOrg } from '../fixtures.ts';

/** Lane l2 through its routes: receipts, shares, reasons, files, the list and the open points (design §8, step 2). */
config.filesDir = await mkdtemp(join(tmpdir(), 'vn-receipts-'));
config.rateLimitPerMinute = 1_000_000;
const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());
let o: VnOrg;
let x: Example;
let staff: ReturnType<VnOrg['as']>;
let lead: ReturnType<VnOrg['as']>;
beforeEach(async () => {
  await reset(db);
  o = await vnOrg(ctx);
  x = await addExample(db, o.organizationId);
  staff = o.as('staff');
  lead = o.as('lead');
  await addAccess(db, o.organizationId, o.users.lead, x.stadt.projectId);
});

const read = async (no: ReceiptNo) => (await staff.get(`/receipts/${x.receipts[no]}`)).body as Receipt;
const codes = (r: Receipt) => r.points.map((p) => p.code);
const gross = (lineId: string, cents: number) => ({ lineId, basis: 'gross', cents });
const typeOf = (a: { body: { type: string } }) => a.body.type.split('/').at(-1);
/** A write with any header, for If-Match and raw bytes. */
const send = async (method: 'PUT' | 'PATCH' | 'POST', url: string, payload: object | Buffer, headers: Record<string, string> = {}, who: keyof VnOrg['cookies'] = 'staff') => {
  const res = await ctx.app.inject({ method, url: `/api/v1${url}`, headers: { cookie: o.cookies[who], ...headers }, payload });
  return { status: res.statusCode, body: res.json() };
};
const split = (id: string, allocations: object[], version = '*') => send('PUT', `/receipts/${id}/allocations`, { allocations }, { 'if-match': version === '*' ? '*' : `"${version}"` });
const upload = (id: string, role: string, name: string, bytes = '%PDF-1.7 x', who: keyof VnOrg['cookies'] = 'staff') => send('POST', `/receipts/${id}/files?role=${role}`, Buffer.from(bytes), { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name) }, who);

describe('step 2 of the worked example', () => {
  it('four decisions lead to the figures by hand, and the list shows the same as figuresOf', async () => {
    expect([codes(await read('R06'))[0], codes(await read('R07'))[0], codes(await read('R10'))[0]]).toEqual(['over', 'payday', 'duplicate']);
    expect(codes(await read('R08'))).toContain('outside');
    expect((await split(x.receipts.R06, [gross(x.lines.B3, 8_990)])).body.state).toBe('counted');
    expect((await staff.patch(`/receipts/${x.receipts.R07}`, { paidOn: '2026-07-14' })).body.state).toBe('counted');
    for (const no of ['R08', 'R10'] as const) expect((await staff.post(`/receipts/${x.receipts[no]}/leave-out`, { reason: 'Wird nicht abgerechnet' })).body).toMatchObject({ state: 'left_out', leftOutReason: 'Wird nicht abgerechnet', points: [] });

    const want = EXAMPLE_COUNTED[2];
    const lines = async (id: string) => Object.fromEntries((await figuresOf(db, id)).lines.map((l) => [l.id, l.cents]));
    expect(await lines(x.bund.projectId)).toMatchObject({ [x.lines.B1]: want.B1, [x.lines.B2]: want.B2, [x.lines.B3]: want.B3 });
    expect(await lines(x.stadt.projectId)).toMatchObject({ [x.lines.S1]: want.S1, [x.lines.S2]: want.S2 });
    expect((await staff.get(`/receipts?projectId=${x.bund.projectId}`)).body).toMatchObject({ countedCents: 900_231, openCents: 0 });
    expect((await staff.get(`/receipts?lineId=${x.lines.B3}`)).body).toMatchObject({ countedCents: 52_231 });
    expect((await staff.get('/receipts')).body).toMatchObject({ total: 10, countedCents: 1_021_423, openCents: 0 });

    // And back: the receipt is open again for the same reason as before.
    const back = (await staff.post(`/receipts/${x.receipts.R10}/restore`)).body as Receipt;
    expect([back.state, back.leftOutReason, codes(back)[0]]).toEqual(['open', null, 'duplicate']);
  });

  it('step 1: totals of every filter are those of figuresOf and openOf', async () => {
    for (const p of [x.bund, x.stadt]) {
      const [f, open] = [await figuresOf(db, p.projectId), await openOf(db, p.projectId)];
      expect((await staff.get(`/receipts?projectId=${p.projectId}&limit=1`)).body).toMatchObject({ countedCents: f.expenses, openCents: [...open.lines.values()].reduce((a, b) => a + b, 0) });
      for (const l of f.lines.filter((l) => l.kind === 'expense')) expect((await staff.get(`/receipts?projectId=${p.projectId}&lineId=${l.id}`)).body, l.label).toMatchObject({ countedCents: l.cents, openCents: open.lines.get(l.id) ?? 0 });
      const part = await figuresOf(db, p.projectId, '2026-06-01', '2026-07-01');
      expect((await staff.get(`/receipts?projectId=${p.projectId}&from=2026-06-01&to=2026-07-01`)).body.countedCents).toBe(part.expenses);
    }
    // Over all projects the open receipts stand with their whole payment: 89.90 + 240.00 + 150.00 + 333.33.
    expect((await staff.get('/receipts')).body).toMatchObject({ countedCents: 988_433, openCents: 81_323 });
  });
});

describe('at most 100 %', () => {
  it('refuses one cent too much on create, on the split and on a lower amount, says how much, and saves nothing', async () => {
    const before = await read('R04');
    const tries = [
      await split(x.receipts.R04, [gross(x.lines.B3, 35_700), gross(x.lines.S1, 83_301)]),
      await staff.patch(`/receipts/${x.receipts.R04}`, { amountCents: 118_999 }),
      await staff.post('/receipts', { amountCents: 10_000, allocations: [gross(x.lines.B3, 6_000), gross(x.lines.S1, 4_001)] }),
    ];
    for (const t of tries) expect([t.status, typeOf(t), t.body.overCents]).toEqual([409, 'over-allocated', 1]);
    expect(await read('R04')).toEqual(before);
    expect((await staff.get('/receipts')).body.total).toBe(10);
  });

  it('gross and net in one receipt: exactly 100 % pass, one cent more does not', async () => {
    const net = { lineId: x.lines.S1, basis: 'net', cents: 6_000 };
    const made = (await staff.post('/receipts', { amountCents: 11_900, netCents: 10_000, allocations: [net, gross(x.lines.B3, 4_760)] })).body as Receipt;
    expect(made.allocations.map((a) => [a.basis, a.cents])).toEqual([['net', 6_000], ['gross', 4_760]]);
    expect(typeOf(await split(made.id, [net, gross(x.lines.B3, 4_761)]))).toBe('over-allocated');
  });

  it('two people who assign the same receipt at once: one is saved, the other hears of it', async () => {
    const r = (await staff.post('/receipts', { amountCents: 10_000, payee: 'E', reason: 'G', paidOn: '2026-06-01' })).body as Receipt;
    const both = await Promise.all([split(r.id, [gross(x.lines.B3, 6_000)], r.version), split(r.id, [gross(x.lines.S1, 6_000)], r.version)]);
    expect(both.map((b) => b.status).sort()).toEqual([200, 412]);
    expect((await staff.get(`/receipts/${r.id}`)).body.allocations).toHaveLength(1);
    expect((await send('PUT', `/receipts/${r.id}/allocations`, { allocations: [] })).status).toBe(428);
    expect((await send('PATCH', `/receipts/${r.id}`, { note: 'x' }, { 'if-match': `"${r.version}"` })).status).toBe(412);
  });

  it('parts of 30 and 70 % of 100.01 are 30.00 and 70.01, and the key stays with its reason', async () => {
    const r = (await staff.post('/receipts', { amountCents: 10_001, splitNote: 'nach Einsatztagen', allocations: [{ lineId: x.lines.B3, basis: 'gross', shareBp: 3_000 }, { lineId: x.lines.S1, basis: 'gross', shareBp: 7_000 }] })).body as Receipt;
    expect([r.splitNote, r.allocations.map((a) => [a.project, a.cents, a.shareBp])]).toEqual(['nach Einsatztagen', [['Offene Bühne', 3_000, 3_000], ['Sommerfest', 7_001, 7_000]]]);
  });
});

describe('incomplete receipts and reasons', () => {
  it('an amount is enough to save; the answer says what is missing', async () => {
    const r = await staff.post('/receipts', { amountCents: 24_000 });
    expect([r.status, r.body.state, codes(r.body)]).toEqual([201, 'open', ['payday', 'payee', 'reason', 'unassigned', 'payment_proof']]);
    expect((await staff.post('/receipts', { payee: 'E' })).status).toBe(400);
    expect((await staff.post('/receipts', { amountCents: 0 })).status).toBe(400);
  });

  it('a day outside counts after a reason of the office, and is open again when the amount changes', async () => {
    const id = x.receipts.R08;
    await staff.patch(`/receipts/${id}`, { paidOn: '2026-02-20' });
    const reason = { fundingId: x.bund.fundingId, reason: 'Schreiben vom 12.02.2026' };
    expect((await lead.put(`/receipts/${id}/reasons/period`, reason)).status).toBe(403);
    const ok = (await staff.put(`/receipts/${id}/reasons/period`, reason)).body as Receipt;
    expect([ok.state, ok.reasons]).toEqual(['counted', [{ rule: 'period', ...reason, funder: 'Bundesamt Beispiel' }]]);
    const changed = (await staff.patch(`/receipts/${id}`, { amountCents: 15_001 })).body as Receipt;
    expect([changed.state, changed.reasons, codes(changed)[0]]).toEqual(['open', [], 'outside']);
    // Taken back by hand as well.
    await staff.put(`/receipts/${x.receipts.R10}/reasons/duplicate`, { reason: 'Zweite Auflage' });
    expect((await read('R10')).state).toBe('counted');
    expect((await staff.del(`/receipts/${x.receipts.R10}/reasons/duplicate`)).body.state).toBe('open');
  });

  it('two instalments are two rows of one bill; above the bill there is a point until someone explains it', async () => {
    const pay = async (paidOn: string, amountCents: number) => (await staff.post('/receipts', { payee: 'Zeltverleih Fiktiv', reason: 'Bühne', invoiceNo: 'RE 77', invoiceCents: 100_000, paidOn, amountCents, allocations: [gross(x.lines.S1, amountCents)] })).body as Receipt;
    expect(codes(await pay('2026-06-01', 50_000))).toEqual(['payment_proof']);
    expect(codes(await pay('2026-07-01', 50_000))).toEqual(['payment_proof']);
    const third = await pay('2026-07-15', 1);
    expect(third.points.find((p) => p.code === 'invoice_over')).toMatchObject({ class: 'B', cents: 1, facts: { paidCents: 100_001, invoiceCents: 100_000 } });
    expect(third.state).toBe('counted');
    expect(codes((await staff.put(`/receipts/${third.id}/reasons/invoice`, { reason: 'Mahngebühr' })).body)).toEqual(['payment_proof']);
  });

  it('a credit note that leaves out a project has a point there', async () => {
    const r = (await staff.patch(`/receipts/${x.receipts.R09}`, { allocations: [gross(x.lines.B3, -11_900)] })).body as Receipt;
    expect(r.points).toEqual([expect.objectContaining({ code: 'credit_short', projectId: x.stadt.projectId, cents: 8_330 })]);
    expect((await staff.del(`/receipts/${x.receipts.R04}`)).status).toBe(409);
    expect((await staff.del(`/receipts/${x.receipts.R09}`)).status).toBe(204);
    expect((await staff.del(`/receipts/${x.receipts.R04}`)).status).toBe(204);
  });
});

describe('files and proof of payment', () => {
  it('a file proves the payment, and without it the point is back', async () => {
    const id = x.receipts.R05;
    expect((await upload(id, 'bill', 'plakate.pdf')).body).toMatchObject({ paymentProof: null, files: [{ name: 'plakate.pdf', role: 'bill' }] });
    const r = (await upload(id, 'payment', 'überweisung.pdf')).body as Receipt;
    expect([r.paymentProof, r.points, r.files.length]).toEqual(['file', [], 2]);
    expect((await staff.patch(`/receipts/${id}`, { paymentProof: null })).body.errors[0].field).toBe('paymentProof');
    expect((await upload(id, 'bill', 'seite.html', '<html>')).status).toBe(415);
    const paid = r.files.find((f) => f.role === 'payment')!.id;
    expect((await ctx.app.inject({ url: `/api/v1/grant-files/${paid}`, headers: { cookie: o.cookies.staff } })).statusCode).toBe(200);
    expect((await staff.del(`/receipts/${x.receipts.R03}/files/${paid}`)).status).toBe(404);
    expect((await staff.del(`/receipts/${id}/files/${paid}`)).status).toBe(204);
    expect([(await read('R05')).paymentProof, codes(await read('R05'))]).toEqual([null, ['payment_proof']]);
    expect(await db.selectFrom('file').select('id').where('id', '=', paid).executeTakeFirst()).toBeUndefined();
  });

  it('paper for five at once: the points are gone, the log names person and time, a mark can be taken back', async () => {
    const ids = (['R01', 'R02', 'R05', 'R06', 'R07', 'R03'] as const).map((no) => x.receipts[no]);
    // R03 is proven by a statement already and stays so.
    expect((await staff.post('/receipts/payment-proof', { ids, kind: 'paper' })).body).toEqual({ changed: 5 });
    expect([(await read('R01')).paymentProof, (await read('R03')).paymentProof]).toEqual(['paper', 'statement']);
    const log = await db.selectFrom('audit_event').select(['actor_label', 'at']).where('action', '=', 'receipt.updated').execute();
    expect([log.length, new Set(log.map((l) => l.actor_label)).size, log.every((l) => l.at)]).toEqual([5, 1, true]);
    const back = (await staff.patch(`/receipts/${x.receipts.R05}`, { paymentProof: null })).body as Receipt;
    expect([back.paymentProof, codes(back)]).toEqual([null, ['payment_proof']]);
    // It is missing for good: only the treasurer says why, and a proof that turns up takes the reason away.
    const why = `/receipts/${x.receipts.R05}/reasons/payment`;
    expect((await lead.put(why, { reason: 'Quittung verloren' })).status).toBe(403);
    expect(codes((await staff.put(why, { reason: 'Quittung verloren' })).body)).toEqual([]);
    expect((await staff.put(`/receipts/${x.receipts.R01}/reasons/payment`, { reason: 'Quittung verloren' })).status).toBe(422);
    await staff.post('/receipts/payment-proof', { ids: [x.receipts.R05], kind: 'paper' });
    expect((await read('R05')).reasons).toEqual([]);
    // One foreign id refuses all.
    expect((await lead.post('/receipts/payment-proof', { ids: [x.receipts.R10, x.receipts.R03], kind: 'paper' })).status).toBe(404);
    expect((await read('R10')).paymentProof).toBeNull();
  });
});

describe('the list and the open points', () => {
  it('filters by state, point, day, word and amount, page by page', async () => {
    const nos = async (q: string) => ((await staff.get(`/receipts?${q}`)).body.items as Receipt[]).map((r) => r.ownNo).sort();
    expect(await nos('state=open')).toEqual(['R06', 'R07', 'R08', 'R10']);
    expect(await nos('point=duplicate')).toEqual(['R10']);
    expect(await nos('from=2026-07-01&to=2026-07-02')).toEqual(['R05', 'R09', 'R10']);
    expect(await nos('search=plakate')).toEqual(['R05', 'R10']);
    expect(await nos(`search=${encodeURIComponent('333,33')}`)).toEqual(['R05', 'R10']);
    expect(await nos('search=119,00')).toEqual(['R09']);
    expect(await nos('search=%25')).toEqual([]);
    const seen: string[] = [];
    for (let cursor = ''; ; ) {
      const page = (await staff.get(`/receipts?limit=3${cursor}`)).body as { items: Receipt[]; nextCursor: string | null; total: number };
      expect(page.total).toBe(10);
      seen.push(...page.items.map((r) => r.id));
      if (!page.nextCursor) break;
      cursor = `&cursor=${page.nextCursor}`;
    }
    expect(new Set(seen).size).toBe(10);
  });

  it('points stand by project with what to do first; a split receipt in each project it concerns', async () => {
    const all = (await staff.get('/points')).body as PointList;
    const byProject = Object.fromEntries(all.projects.map((p) => [p.project, p.receipts.filter((r) => r.points.some((q) => q.class === 'A')).map((r) => [r.ownNo, r.solve])]));
    expect(byProject).toEqual({ 'Offene Bühne': [['R06', 'over'], ['R08', expect.stringMatching(/future|outside/)]], Sommerfest: [['R06', 'over'], ['R10', 'duplicate'], ['R07', 'payday']] });
    expect(all.counts).toContainEqual({ projectId: x.stadt.projectId, code: 'duplicate', receipts: 1 });
    const loose = (await staff.post('/receipts', { amountCents: 100 })).body as Receipt;
    const more = (await staff.get('/points')).body as PointList;
    expect(more.projects[0]).toMatchObject({ projectId: null, receipts: [{ id: loose.id, solve: 'payday' }] });
    expect(((await staff.get(`/points?projectId=${x.bund.projectId}`)).body as PointList).projects.map((p) => p.project)).toEqual(['Offene Bühne']);
  });

  it('CSV: every share once, every payment once, no formula, and the log names the filter but not the word', async () => {
    await staff.patch(`/receipts/${x.receipts.R05}`, { reason: '=SUMME(A1)' });
    const { body, headers } = await staff.get('/receipts.csv?search=muster');
    expect(headers['content-type']).toContain('text/csv');
    const rows = String(body).replace(/^\ufeff/, '').trim().split('\r\n').map((l) => l.split(';'));
    const col = (name: string) => rows[0]!.indexOf(name);
    const sum = (name: string) => rows.slice(1).reduce((n, r) => n + Math.round(Number(r[col(name)]!.replace(',', '.')) * 100), 0);
    expect(rows.slice(1).map((r) => r[0])).toEqual(expect.arrayContaining(['R04', 'R04', 'R05', 'R05', 'R09', 'R09']));
    expect(sum('Zahlung')).toBe(119_000 + 33_333 + 15_000 - 11_900 + 33_333);
    expect(rows.find((r) => r[0] === 'R05')![col('Zweck')]).toBe("'=SUMME(A1)");
    expect((await db.selectFrom('audit_event').select('diff').where('action', '=', 'receipt.exported').execute()).map((e) => e.diff)).toEqual([{ receipts: 5, filter: ['search'] }]);
  });
});

describe('a lead', () => {
  it('sees a shared receipt without the name of the other project, and nothing about it in the points', async () => {
    const r = (await lead.get(`/receipts/${x.receipts.R04}`)).body as Receipt;
    expect([r.allocations.map((a) => a.project), r.elsewhereCents, r.mayWrite]).toEqual([['Sommerfest'], 35_700, false]);
    for (const url of [`/receipts/${x.receipts.R04}`, '/receipts', '/points', '/receipts.csv']) expect(JSON.stringify((await lead.get(url)).body), url).not.toMatch(/Offene Bühne|Bundesamt|Käthe|Jörg/);
    expect(String((await lead.get('/receipts.csv')).body)).toContain('anderswo zugeordnet;;357,00');
    // Neither can the other project be asked for through a filter.
    expect((await lead.get(`/receipts?lineId=${x.lines.B3}`)).status).toBe(404);
    expect((await lead.get(`/receipts?projectId=${x.bund.projectId}`)).status).toBe(404);
    // R05 is the twin of R10 and in reach, so its number may stand there.
    expect(((await lead.get(`/receipts/${x.receipts.R10}`)).body as Receipt).points[0]!.facts.ownNo).toBe('R05');
    await split(x.receipts.R05, [gross(x.lines.B3, 100)]);
    expect(((await lead.get(`/receipts/${x.receipts.R10}`)).body as Receipt).points[0]).toMatchObject({ code: 'duplicate', facts: {} });
    // What the lead enters stays in reach, also without a line.
    const own = (await lead.post('/receipts', { amountCents: 500 })).body as Receipt;
    expect((await lead.get(`/receipts/${own.id}`)).body.mayWrite).toBe(true);
    expect((await lead.post('/receipts', { amountCents: 500, allocations: [gross(x.lines.B3, 500)] })).status).toBe(404);
  });

  it('sees of staff costs the line and its sum, not by search, day, change or credit note', async () => {
    await addAccess(db, o.organizationId, o.users.lead, x.bund.projectId);
    const list = (await lead.get(`/receipts?lineId=${x.lines.B1}`)).body as { items: Receipt[]; countedCents: number };
    expect(list.countedCents).toBe(610_000);
    expect(list.items.map((r) => [r.withheld, r.payee, r.reason, r.amountCents, r.ownNo, r.paidOn, r.points.length, r.mayWrite, r.allocations.map((a) => [a.line, a.cents])])).toEqual(Array(2).fill(['staff', null, null, null, null, null, 0, false, [['1 Personal', 0]]]));
    for (const q of ['search=M%C3%BCster', 'search=3000,00', 'from=2026-03-15&to=2026-03-15', 'point=payment_proof&to=2026-04-30']) expect((await lead.get(`/receipts?${q}`)).body, q).toMatchObject({ total: 0, countedCents: 0 });
    expect(JSON.stringify([(await lead.get('/points')).body, (await lead.get('/receipts.csv')).body])).not.toMatch(/Käthe|Gehalt|3\.?100|R01/);
    const id = x.receipts.R01;
    const tries = [await lead.patch(`/receipts/${id}`, { kind: 'bill' }), await lead.post(`/receipts/${id}/leave-out`, { reason: 'weg damit' }), await lead.del(`/receipts/${id}`), await lead.post('/receipts/payment-proof', { ids: [id], kind: 'paper' }), await lead.post('/receipts', { amountCents: -1, creditOf: id }), await lead.post('/receipts', { amountCents: 1, kind: 'staff' }), await upload(id, 'bill', 'x.pdf', undefined, 'lead')];
    expect(tries.map((t) => [t.status, typeOf(t)])).toEqual(Array(7).fill([403, 'staff-hidden']));
    expect((await staff.get(`/receipts/${id}`)).body).toMatchObject({ payee: 'Käthe Müster', amountCents: 300_000, state: 'counted' });
  });
});

describe('an agent', () => {
  const as = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const { agent } = await agentTokens(o, 'staff');
    const res = await ctx.app.inject({ method, url: `/api/v1${url}`, headers: { authorization: `Bearer ${agent}`, 'idempotency-key': crypto.randomUUID() }, ...(payload ? { payload } : {}) });
    return { status: res.statusCode, body: res.json() };
  };

  it('drafts a receipt that counts only after a person took it over', async () => {
    await setAgentScope(db, o.organizationId, 'names');
    const r = await as('POST', '/receipts', { amountCents: 5_000, payee: 'Papier Probe e. K.', reason: 'Mappen', paidOn: '2026-06-10', allocations: [gross(x.lines.S2, 5_000)] });
    expect([r.status, r.body.state, r.body.agentDraft, codes(r.body)]).toEqual([201, 'open', true, ['agent', 'payment_proof']]);
    expect(((await staff.get('/points')).body as PointList).projects.flatMap((p) => p.receipts).find((q) => q.id === r.body.id)!.solve).toBe('agent');
    expect((await staff.post(`/receipts/${r.body.id}/confirm`)).body).toMatchObject({ state: 'counted', agentDraft: false });
    expect((await as('POST', '/receipts', { amountCents: 1, kind: 'staff' })).status).toBe(403);
    expect((await as('GET', `/receipts/${x.receipts.R01}`)).body).toMatchObject({ withheld: 'staff', payee: null, amountCents: null, mayWrite: false });
  });

  it('gets only the counts without names', async () => {
    await setAgentScope(db, o.organizationId, 'figures');
    const { body } = await as('GET', '/points');
    expect(body.projects).toEqual([]);
    expect(body.counts).toContainEqual({ projectId: x.bund.projectId, code: 'over', receipts: 1 });
  });
});

describe('a frozen proof', () => {
  it('keeps the figures of its receipts and their files', async () => {
    const own = { organization_id: o.organizationId };
    const file = (await upload(x.receipts.R07, 'payment', 'zahlung.pdf')).body.files[0].id as string;
    await staff.patch(`/receipts/${x.receipts.R07}`, { paidOn: '2026-07-14' });
    await db.connection().execute(async (c) => {
      // Straight into the tables: freezing itself is lane l4.
      const { id } = await c.insertInto('proof').values({ ...own, funding_id: x.stadt.fundingId, kind: 'final', from_on: '2026-05-01', to_on: '2026-08-31', explanations: '{}', seen: '[]' }).returning('id').executeTakeFirstOrThrow();
      await c.insertInto('proof_row').values({ ...own, proof_id: id, side: 'expense', position: 1, line_id: x.lines.S1, receipt_id: x.receipts.R07, day: '2026-07-14', party: 'Z', reason: 'P', payment_cents: 24_000, basis: 'gross', cents: 24_000 }).execute();
      const { sql } = await import('kysely');
      await c.transaction().execute(async (tx) => {
        await sql`set local session_replication_role = replica`.execute(tx);
        await tx.updateTable('proof').set({ frozen_at: new Date(), plan_version_id: x.stadt.planId, sha256: 'a'.repeat(64), pdf_file_id: file, xlsx_file_id: file }).where('id', '=', id).execute();
      });
    });
    expect((await read('R07')).proofs).toHaveLength(1);
    for (const t of [await staff.patch(`/receipts/${x.receipts.R07}`, { amountCents: 25_000 }), await staff.del(`/receipts/${x.receipts.R07}/files/${file}`), await staff.post(`/receipts/${x.receipts.R07}/leave-out`, { reason: 'doch nicht' }), await staff.del(`/receipts/${x.receipts.R07}`)]) expect([t.status, typeOf(t)]).toEqual([409, 'in-proof']);
    expect((await staff.patch(`/receipts/${x.receipts.R07}`, { note: 'geht' })).status).toBe(200);
  });
});
