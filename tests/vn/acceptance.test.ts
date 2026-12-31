import { readdirSync, readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { config } from '../../src/server/config.ts';
import type { Budget } from '../../src/shared/vn/budget.ts';
import type { ImportPreview } from '../../src/shared/vn/imports.ts';
import type { Proof } from '../../src/shared/vn/proofs.ts';
import { client, testApp } from '../helpers.ts';
import { vnOrg, type VnOrg } from './fixtures.ts';
import { pdfPages, unzip } from './proof/read.ts';

/**
 * The worked example of design.md §8 from the first grant to the corrected proof, only through the public API. Every
 * amount below was worked out by hand there; nothing in this file is computed by the app.
 */
config.filesDir = await mkdtemp(join(tmpdir(), 'vn-acceptance-'));
const ctx = await testApp();
afterAll(() => ctx.close());

let o: VnOrg;
let api: ReturnType<typeof client>;
beforeAll(async () => { o = await vnOrg(ctx); api = o.as('staff'); });

/* eslint-disable @typescript-eslint/no-explicit-any -- answers of many routes */
async function ok(call: Promise<{ status: number; body: any }>): Promise<any> {
  const r = await call;
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  return r.body;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
const expense = (label: string, cents: number) => ({ kind: 'expense', label, cents });
const grant = (body: object) => ok(api.post('/projects', { vatBasis: 'gross', ...body }));
const receipts = async () => (await ok(api.get('/receipts?limit=200'))).items as { id: string; ownNo: string; state: string; points: { code: string; class: string }[] }[];
const id = async (no: string) => (await receipts()).find((r) => r.ownNo === no)!.id;
const sample = (name: string) => ok(api.post('/imports/sample', { sample: name })) as Promise<ImportPreview>;
/** The statement comes as an upload: the samples are only offered while there is no receipt. */
const upload = (path: string) => ok(ctx.app.inject({ method: 'POST', url: '/api/v1/imports', headers: { cookie: o.cookies.staff, 'content-type': 'application/octet-stream', 'x-file-name': 'auszug.xml' }, payload: readFileSync(join(import.meta.dirname, '../../src/server/vn/import/samples', path)) }).then((r) => ({ status: r.statusCode, body: r.json() }))) as Promise<ImportPreview>;
const commit = (p: ImportPreview) => ok(api.post(`/imports/${p.id}/commit`, { expected: p.counts }));
const file = async (url: string) => {
  const r = await ctx.app.inject({ url: `/api/v1${url}`, headers: { cookie: o.cookies.staff } });
  expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
  return r.rawPayload;
};
const spent = (b: Budget) => b.lines.filter((l) => l.kind === 'expense').map((l) => [l.label, l.countedCents, l.openCents]);

it('from the first grant to the corrected proof with 9.002,31', async () => {
  // 1. Two grants, each with its notice, its period and its plan.
  const bund = await grant({
    name: 'Offene Bühne', letterOn: '2026-02-10', period: { from: '2026-03-01', to: '2026-12-31', place: 'Nr. 2' }, funding: { funder: 'Bundesamt Beispiel', funderKind: 'federal', financing: 'share', amountCents: 720_000 },
    lines: [expense('1 Personal', 600_000), expense('2 Honorare', 200_000), expense('3 Sachkosten', 100_000), { kind: 'income', label: 'Zuwendung', cents: 720_000, source: 'grant' }, { kind: 'income', label: 'Eigenmittel', cents: 180_000, source: 'own' }],
  });
  const stadt = await grant({ name: 'Sommerfest', letterOn: '2026-04-20', period: { from: '2026-05-01', to: '2026-08-31', place: 'Seite 1' }, funding: { funder: 'Stadt Musterau', funderKind: 'municipal', amountCents: 150_000 }, lines: [expense('1 Technik', 150_000), expense('2 Werbung', 50_000)] });
  const funding = bund.fundings[0].id as string;
  const budget = () => ok(api.get(`/projects/${bund.id}/budget`)) as Promise<Budget>;

  // 2. The template fills in, and proves nothing until a person has compared it with the notice.
  await ok(api.post(`/fundings/${funding}/template`, { key: 'bund-2026' }));
  const rules = async () => (await ok(api.get(`/fundings/${funding}/conditions`))).conditions as { key: string; state: string; value: object; place: string }[];
  expect((await rules()).find((c) => c.key === 'overrun')).toMatchObject({ state: 'unconfirmed', value: { rule: 'percent', percent: 20 } });
  expect((await rules()).find((c) => c.key === 'spend')).toMatchObject({ state: 'missing' });
  expect((await budget()).shifts[0]).toMatchObject({ state: 'unknown', missing: expect.arrayContaining(['overrun']) });
  const [letter] = await ok(api.get(`/fundings/${funding}/letters`));
  await ok(api.post(`/fundings/${funding}/conditions/confirm`, { items: (await rules()).filter((c) => c.state === 'unconfirmed').map((c) => ({ key: c.key, letterId: letter.id, place: c.place })) }));
  await ok(api.put(`/fundings/${funding}/conditions/spend`, { value: { procedure: 'request', weeks: 6 }, letterId: letter.id, place: 'Nr. 3', confirmed: true }));

  // 3. Income of the federal grant.
  const plan = (await ok(api.get(`/projects/${bund.id}/plans`)))[0].lines as { id: string; label: string }[];
  const line = (label: string) => plan.find((l) => l.label === label)!.id;
  for (const [label, receivedOn, cents, payer] of [['Zuwendung', '2026-03-10', 300_000, 'Bundesamt Beispiel'], ['Zuwendung', '2026-06-01', 420_000, 'Bundesamt Beispiel'], ['Eigenmittel', '2026-06-01', 180_000, 'Kulturverein Musterau e. V.']] as const)
    await ok(api.post('/incomes', { projectId: bund.id, lineId: line(label), ...(label === 'Zuwendung' ? { fundingId: funding } : {}), receivedOn, cents, payer, reason: label }));

  // 4. The list from the spreadsheet: six receipts count, four are open, and the shift stays unclear.
  const table = await sample('table');
  expect(table.counts).toEqual({ new: 10, match: 0, income: 0, skip: 0 });
  await commit(table);
  expect(Object.fromEntries((await receipts()).filter((r) => r.state === 'open').map((r) => [r.ownNo, r.points.filter((p) => p.class === 'A' && p.code !== 'future').map((p) => p.code)]))).toEqual({ R06: ['over'], R07: ['payday'], R08: ['outside'], R10: ['duplicate'] });
  expect(spent(await budget())).toEqual([['1 Personal', 610_000, 0], ['2 Honorare', 238_000, 0], ['3 Sachkosten', 43_241, 23_990]]);
  expect(spent(await ok(api.get(`/projects/${stadt.id}/budget`)))).toEqual([['1 Technik', 74_970, 24_000], ['2 Werbung', 22_222, 14_500]]);
  expect((await budget()).shifts[0]).toMatchObject({ state: 'unknown', missing: ['open_receipts'] });
  await ok(api.patch(`/receipts/${await id('R09')}`, { creditOf: await id('R04') }));

  // 5. The bank statement confirms three payments and adds no receipt.
  const bank = await upload('bank-camt053.xml');
  expect(bank.counts).toEqual({ new: 0, match: 3, income: 0, skip: 0 });
  await commit(bank);
  expect(await receipts()).toHaveLength(10);

  // 6. The four open receipts. More than was paid is refused, and nothing is saved.
  const [r06, r07, r08, r10] = [await id('R06'), await id('R07'), await id('R08'), await id('R10')];
  const things = line('3 Sachkosten');
  const share = async (cents: number) => { const now = await api.get(`/receipts/${r06}`); const r = await ctx.app.inject({ method: 'PUT', url: `/api/v1/receipts/${r06}/allocations`, headers: { cookie: o.cookies.staff, 'if-match': String(now.headers.etag) }, payload: { allocations: [{ lineId: things, basis: 'gross', cents }] } }); return { status: r.statusCode, body: r.json() }; };
  expect((await share(8_990)).status).toBe(200);
  expect(await share(8_991)).toMatchObject({ status: 409, body: { type: expect.stringMatching(/over-allocated$/), overCents: 1 } });
  await ok(api.patch(`/receipts/${r07}`, { paidOn: '2026-07-14' }));
  await ok(api.post(`/receipts/${r08}/leave-out`, { reason: 'Bezahlt nach dem Ende des Zeitraums' }));
  await ok(api.post(`/receipts/${r10}/leave-out`, { reason: 'Steht schon als R05 in der Liste' }));
  expect(spent(await budget())).toEqual([['1 Personal', 610_000, 0], ['2 Honorare', 238_000, 0], ['3 Sachkosten', 52_231, 0]]);
  expect(spent(await ok(api.get(`/projects/${stadt.id}/budget`)))).toEqual([['1 Technik', 98_970, 0], ['2 Werbung', 22_222, 0]]);
  expect(await budget()).toMatchObject({ countedCents: 900_231, receivedCents: 900_000, differenceCents: -231, shifts: [{ state: 'outside', failed: ['not_covered'], overCents: 48_000, savedCents: 47_769, uncoveredCents: 231 }] });

  // 7. A missing proof of payment holds up the proof, not the sums. Paper is enough.
  const draft = await ok(api.post(`/fundings/${funding}/proofs`, { kind: 'final', from: '2026-03-01', to: '2026-12-31' })) as Proof;
  expect(draft.points.map((p) => [p.ownNo, p.points.map((x) => x.code)])).toEqual([['R01', ['payment_proof']], ['R02', ['payment_proof']], ['R05', ['payment_proof']], ['R06', ['payment_proof']]]);
  expect(await api.post(`/proofs/${draft.id}/freeze`, { figuresHash: draft.figuresHash, confirmed: true })).toMatchObject({ status: 409, body: { type: expect.stringMatching(/points-open$/) } });
  await ok(api.post('/receipts/payment-proof', { ids: await Promise.all(['R01', 'R02', 'R05', 'R06', 'R07'].map(id)), kind: 'paper' }));

  // 8. A person reads the notices, explains what is above the plan, and freezes.
  const read = await ok(api.get(`/proofs/${draft.id}`)) as Proof;
  expect(read.points).toEqual([]);
  expect(read.notices.map((n) => n.code)).toEqual(expect.arrayContaining(['shift', 'difference']));
  const explained = await ok(api.patch(`/proofs/${draft.id}`, { seen: read.notices.map((n) => n.key), explanations: { [line('1 Personal')]: 'Zwei Proben mehr als geplant.', [line('2 Honorare')]: 'Ein Workshop kam dazu.' }, report: 'Es gab zwölf offene Abende.' })) as Proof;
  const frozen = await ok(api.post(`/proofs/${draft.id}/freeze`, { figuresHash: explained.figuresHash, confirmed: true })) as Proof;

  // 9. The same totals everywhere, and every total is the sum of its receipts.
  expect(frozen).toMatchObject({ expensesCents: 900_231, incomeCents: 900_000, differenceCents: -231 });
  for (const l of frozen.lines) expect(frozen.rows!.filter((r) => r.lineId === l.lineId).reduce((n, r) => n + r.cents!, 0), l.label).toBe(l.actualCents);
  expect(frozen.rows!.filter((r) => r.lineId === things).map((r) => [r.ownNo, r.cents])).toEqual([['R04', 35_700], ['R06', 8_990], ['R05', 11_111], ['R09', -3_570]]);
  const pdf = (await pdfPages(await file(`/proofs/${draft.id}.pdf`))).join(' ');
  for (const s of ['6.100,00', '2.380,00', '522,31', '9.002,31', '9.000,00', '\u22122,31', 'Zwei Proben mehr als geplant.']) expect(pdf, s).toContain(s);
  expect(pdf).not.toMatch(/Entwurf|Sommerfest|Dokumentation/);
  const xlsx = [...unzip(await file(`/proofs/${draft.id}.xlsx`)).values()].join('');
  for (const s of ['6100', '2380', '522\\.31', '9002\\.31']) expect(xlsx, s).toMatch(new RegExp(`<v>${s}(\\.0+)?</v>`));
  expect((await file(`/proofs/${draft.id}/transfer.csv`)).toString()).toContain('Ausgaben;Zusammen;9000,00;9002,31;2,31');

  // 10. Filed: its receipts stay as they are until a correction is begun, and the filed version stays readable.
  await ok(api.post(`/proofs/${draft.id}/file`, { filedOn: '2026-12-28', alreadyFiled: true, how: 'per Post' }));
  expect(await api.patch(`/receipts/${r06}`, { amountCents: 8_000 })).toMatchObject({ status: 409, body: { type: expect.stringMatching(/in-proof$/) } });
  expect(await api.post(`/projects/${bund.id}/purge`, { name: 'Offene Bühne' })).toMatchObject({ status: 409, body: { type: expect.stringMatching(/retention-running$/) } });
  const second = await ok(api.post(`/proofs/${draft.id}/correct`, { reason: 'Bürobedarf war 9,90 € zu hoch' })) as Proof;
  expect(second).toMatchObject({ version: 2, replacesId: draft.id, frozenAt: null, report: 'Es gab zwölf offene Abende.' });
  await ok(api.patch(`/receipts/${r06}`, { amountCents: 8_000, allocations: [{ lineId: things, basis: 'gross', cents: 8_000 }] }));
  const redo = await ok(api.get(`/proofs/${second.id}`)) as Proof;
  const seen = await ok(api.patch(`/proofs/${second.id}`, { seen: redo.notices.map((n) => n.key) })) as Proof;
  expect(await ok(api.post(`/proofs/${second.id}/freeze`, { figuresHash: seen.figuresHash, confirmed: true }))).toMatchObject({ version: 2, expensesCents: 899_241 });
  expect(await ok(api.get(`/proofs/${draft.id}`))).toMatchObject({ version: 1, expensesCents: 900_231, filedOn: '2026-12-28' });
}, 60_000);

it('no part of the product is a stub', () => {
  const root = join(import.meta.dirname, '../../src');
  for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((n) => /\.tsx?$/.test(n))) expect(readFileSync(join(root, f), 'utf8'), f).not.toMatch(/not-built|notBuilt|not_built/);
});
