import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { bySource, objectState, type Proof } from '../../../src/shared/vn/proofs.ts';
import { config } from '../../../src/server/config.ts';
import { reset, testApp } from '../../helpers.ts';
import { addAccess, addCondition, addExample, addReceipt, agentTokens, setAgentScope, vnOrg, type Example, type VnOrg } from '../fixtures.ts';
import { pdfPages, unzip } from './read.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'vn-proof-'));
const ctx = await testApp();
afterAll(() => ctx.close());

let org: VnOrg;
let ex: Example;
const setup = async (options: Parameters<typeof addExample>[2]) => { await reset(ctx.db); org = await vnOrg(ctx); ex = await addExample(ctx.db, org.organizationId, options); };
const staff = () => org.as('staff');
const url = (p: Proof, rest = '') => `/proofs/${p.id}${rest}`;
/** Any file of the API as bytes. */
const bytes = async (path: string, who: keyof VnOrg['cookies'] = 'staff') => ctx.app.inject({ url: `/api/v1${path}`, headers: { cookie: org.cookies[who] } });
async function draft(body: object = { kind: 'final', from: '2026-03-01', to: '2026-12-31' }, funding = ex.bund.fundingId): Promise<Proof> {
  const r = await staff().post(`/fundings/${funding}/proofs`, body);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
}
/** Reads every notice and explains every line above the plan, as a person does before freezing. */
async function ready(p: Proof): Promise<Proof> {
  const explanations = Object.fromEntries(p.lines.filter((l) => l.kind === 'expense' && l.actualCents > (l.plannedCents ?? 0)).map((l) => [l.lineId, 'Zwei Veranstaltungen mehr als geplant.']));
  const r = await staff().patch(url(p), { seen: p.notices.map((n) => n.key), explanations, report: 'Es gab zwölf Abende mit Jörg und Käthe.' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}
const freeze = (p: Proof) => staff().post(url(p, '/freeze'), { figuresHash: p.figuresHash, confirmed: true });
async function frozen(): Promise<Proof> {
  const r = await freeze(await ready(await draft()));
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}
async function filed(): Promise<Proof> {
  const p = await frozen();
  const r = await staff().post(url(p, '/file'), { filedOn: '2026-12-01', alreadyFiled: true, how: 'per Post' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

describe('worked example', () => {
  beforeEach(() => setup({ step: 2, proofs: true }));

  it('says the same totals in API, PDF, XLSX and CSV', async () => {
    const p = await draft();
    expect(p.lines.filter((l) => l.kind === 'expense').map((l) => [l.label, l.actualCents])).toEqual([['1 Personal', 610_000], ['2 Honorare', 238_000], ['3 Sachkosten', 52_231]]);
    expect(p).toMatchObject({ expensesCents: 900_231, incomeCents: 900_000, differenceCents: -231, points: [], leftOut: 1, mayManage: true });
    const pages = await pdfPages((await bytes(url(p, '.pdf'))).rawPayload);
    for (const s of ['6.100,00', '2.380,00', '522,31', '9.002,31', '9.000,00', '\u22122,31', 'Käthe Müster', 'Bewilligungszeitraum 01.03.2026 bis 31.12.2026', 'Zuwendungsbescheid 10.02.2026']) expect(pages.join(' '), s).toContain(s);
    expect(pages.join(' ')).not.toContain('\ufffd');
    const sheets = unzip((await bytes(url(p, '.xlsx'))).rawPayload);
    const text = [...sheets].filter(([n]) => n.includes('worksheets/')).map(([, b]) => b.toString()).join('');
    for (const s of ['6100', '2380', '522.31', '9002.31', '9000']) expect(text, s).toMatch(new RegExp(`<v>${s.replace('.', '\\.')}(\\.0+)?</v>`));
    const csv = (await bytes(url(p, '/transfer.csv'))).body;
    expect(csv).toContain('Ausgaben;3 Sachkosten;1000,00;522,31;-477,69');
    expect(csv).toContain('Ausgaben;Zusammen;9000,00;9002,31;2,31');
    expect(csv).toContain('Einnahmen nach Herkunft;Zuwendung;7200,00;7200,00;0,00');
  });

  it('marks every page as a draft until it is frozen, and carries the check sum afterwards', async () => {
    const p = await ready(await draft());
    const before = await pdfPages((await bytes(url(p, '.pdf'))).rawPayload);
    for (const [i, page] of before.entries()) { expect(page).toMatch(/Entwurf, Fassung 1/); expect(page).toContain(`Seite ${i + 1} von ${before.length}`); expect(page).toContain('kein amtlicher Vordruck'); }
    const sheet = unzip((await bytes(url(p, '.xlsx'))).rawPayload).get('xl/workbook.xml')!.toString();
    expect([...sheet.matchAll(/<sheet name="([^"]*)"/g)].every((m) => m[1]!.startsWith('Entwurf'))).toBe(true);
    const f = (await freeze(p)).body as Proof;
    expect(f).toMatchObject({ frozenAt: expect.any(String), sha256: p.figuresHash, figuresHash: null, expensesCents: 900_231, changedSince: null });
    const after = await pdfPages((await bytes(url(f, '.pdf'))).rawPayload);
    expect(after.join(' ')).not.toContain('Entwurf');
    expect(after.join(' ')).toContain(f.sha256);
    // The stored file, byte for byte.
    expect((await bytes(url(f, '.pdf'))).rawPayload.equals((await bytes(url(f, '.pdf'))).rawPayload)).toBe(true);
  });

  it('freezes only what was read and explained', async () => {
    const p = await draft();
    expect(p.notices.map((n) => n.code).sort()).toEqual(expect.arrayContaining(['difference', 'unconfirmed']));
    expect((await freeze(p)).body.type).toContain('notices-unread');
    const seen = (await staff().patch(url(p), { seen: p.notices.map((n) => n.key) })).body as Proof;
    expect((await freeze(seen)).body.type).toContain('explanation-missing');
    const r = await ready(seen);
    // Someone counts another receipt meanwhile: what was read is no longer what would be frozen.
    await addReceipt(ctx.db, org.organizationId, { own_no: 'R11', payee: 'Neu', reason: 'Kabel', invoice_on: '2026-08-01', paid_on: '2026-08-02', amount_cents: 1_000, payment_proof: 'paper', state: 'counted', shares: [{ projectId: ex.bund.projectId, lineId: ex.lines.B3, cents: 1_000 }] });
    expect(await freeze(r)).toMatchObject({ status: 409, body: { type: expect.stringContaining('figures-changed') } });
    // The difference and the shift have new amounts, so their ticks are gone.
    const now = (await staff().get(url(p))).body as Proof;
    expect(now.expensesCents).toBe(901_231);
    expect(now.notices.find((n) => n.code === 'difference')!.key).not.toBe(p.notices.find((n) => n.code === 'difference')!.key);
    expect(now.seen).toEqual(p.notices.filter((n) => !['difference', 'shift'].includes(n.code)).map((n) => n.key));
  });

  it('a missing proof of payment stops it until the reason is given, and the list says it', async () => {
    const id = ex.receipts.R01!;
    await ctx.db.updateTable('receipt').set({ payment_proof: null }).where('id', '=', id).execute();
    const p = await ready(await draft());
    expect((await freeze(p)).status).toBe(409);
    expect((await staff().put(`/receipts/${id}/reasons/payment`, { reason: 'Quittung beim Umzug verloren' })).status).toBe(200);
    const f = await freeze(await ready((await staff().get(url(p))).body));
    expect(f.status, JSON.stringify(f.body)).toBe(200);
    expect((await pdfPages((await bytes(url(f.body, '.pdf'))).rawPayload)).join(' ').replace(/\s+/g, ' ')).toContain('Zahlungsnachweis fehlt: Quittung beim Umzug verloren');
    expect((await staff().del(`/receipts/${id}/reasons/payment`)).status).toBe(409);
  });

  it('goes back to a draft until it is filed, and is corrected afterwards', async () => {
    const f = await frozen();
    const back = await staff().post(url(f, '/unfreeze'), {});
    expect(back).toMatchObject({ status: 200, body: { frozenAt: null, sha256: null, expensesCents: 900_231 } });
    expect(await ctx.db.selectFrom('proof_row').selectAll().execute()).toHaveLength(0);
    expect((await freeze(back.body)).status).toBe(200);
    expect((await staff().post(url(f, '/correct'), { reason: 'Zu früh' })).status).toBe(409);
    expect((await staff().post(url(f, '/file'), { filedOn: '2099-01-01', how: 'per Post' })).status).toBe(422);
    expect((await staff().post(url(f, '/file'), { filedOn: '2026-12-01', alreadyFiled: true, how: 'per Post' })).status).toBe(200);
    expect((await staff().post(url(f, '/unfreeze'), {})).status).toBe(409);
    expect((await staff().del(url(f))).status).toBe(409);
    expect((await staff().put(url(f, '/outcome'), { on: '2026-12-10', text: 'Anerkannt' })).body.outcome).toBe('Anerkannt');
    const c = await staff().post(url(f, '/correct'), { reason: 'Rechenfehler beim Honorar' });
    expect(c, JSON.stringify(c.body)).toMatchObject({ status: 201, body: { version: 2, replacesId: f.id, report: f.report, seen: [], frozenAt: null } });
    expect((await staff().post(url(f, '/correct'), { reason: 'Noch einmal' })).status).toBe(409);
    // The filed version keeps its figures.
    expect((await staff().get(url(f))).body).toMatchObject({ expensesCents: 900_231, reopenedAt: expect.any(String) });
    // A deleted draft of the correction can be started again.
    expect((await staff().del(url(c.body))).status).toBe(204);
    expect((await staff().post(url(f, '/correct'), { reason: 'Neu' })).body.version).toBe(2);
    expect((await staff().post(`/fundings/${ex.bund.fundingId}/proofs`, { kind: 'final', from: '2026-03-01', to: '2026-12-31' })).status).toBe(409);
  });

  it('says how the project moved on since it was frozen', async () => {
    const f = await filed();
    expect(f.changedSince).toBeNull();
    await addReceipt(ctx.db, org.organizationId, { own_no: 'R11', payee: 'Neu', reason: 'Kabel', invoice_on: '2026-08-01', paid_on: '2026-08-02', amount_cents: 1_000, payment_proof: 'paper', state: 'counted', shares: [{ projectId: ex.bund.projectId, lineId: ex.lines.B3, cents: 1_000 }] });
    expect((await staff().get(url(f))).body).toMatchObject({ expensesCents: 900_231, changedSince: { added: 1, removed: 0, cents: 1_000 } });
  });

  it('keeps single salaries from whoever may not see them, in the page and in the files', async () => {
    const p = await draft();
    await addAccess(ctx.db, org.organizationId, org.users.lead, ex.bund.projectId);
    const seen = (await org.as('lead').get(url(p))).body as Proof;
    expect(seen).toMatchObject({ expensesCents: 900_231, mayManage: false, figuresHash: null });
    expect(seen.rows!.filter((r) => r.withheld === 'staff')).toHaveLength(2);
    expect(JSON.stringify(seen.rows!.filter((r) => r.side === 'expense'))).not.toMatch(/300000|310000|Käthe/);
    expect((await bytes(url(p, '.pdf'), 'lead')).statusCode).toBe(403);
    expect((await bytes(url(p, '.xlsx'), 'lead')).statusCode).toBe(403);
    expect((await bytes(url(p, '/transfer.csv'), 'lead')).statusCode).toBe(200);
    expect((await org.as('lead').patch(url(p), { report: 'x' })).status).toBe(403);
  });

  it('never lets an agent freeze, file or correct', async () => {
    const p = await ready(await draft());
    await setAgentScope(ctx.db, org.organizationId, 'names');
    const { agent, apiKey } = await agentTokens(org);
    const { client } = await import('../../helpers.ts');
    for (const token of [agent, apiKey]) {
      const a = client(ctx.app, { token });
      expect((await a.post(url(p, '/freeze'), { figuresHash: p.figuresHash, confirmed: true })).status).toBe(403);
      expect((await a.post(url(p, '/file'), { filedOn: '2026-12-01', how: 'x' })).status).toBe(403);
      expect((await a.patch(url(p), { report: 'x' })).status).toBe(403);
      expect((await a.get(url(p))).body.figuresHash).toBeNull();
    }
  });

  it('refuses a stale save and keeps texts of other lines', async () => {
    const p = await draft();
    const save = (version: string, body: object) => ctx.app.inject({ method: 'PATCH', url: `/api/v1${url(p)}`, headers: { cookie: org.cookies.staff, 'if-match': `"${version}"` }, payload: body });
    expect((await save(p.recordVersion, { explanations: { [ex.lines.B1]: 'Eins' } })).statusCode).toBe(200);
    expect((await save(p.recordVersion, { report: 'alt' })).statusCode).toBe(412);
    const r = await staff().patch(url(p), { explanations: { [ex.lines.B2]: 'Zwei' } });
    expect(r.body.lines.map((l: Proof['lines'][number]) => l.explanation).filter(Boolean)).toEqual(['Eins', 'Zwei']);
    expect((await staff().patch(url(p), { explanations: { [ex.lines.S1]: 'fremd' } })).status).toBe(422);
    // Saved while typing: one entry in the log, without the text.
    const log = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'proof.updated').execute();
    expect(log).toHaveLength(1);
    expect(JSON.stringify(log)).not.toContain('Eins');
  });

  it('gives figures without a list where the funder wants none', async () => {
    await addCondition(ctx.db, org.organizationId, ex.bund.fundingId, ex.bund.letterId, 'layout', { kind: 'portal', name: 'Förderportal Muster', list: false });
    const p = await draft();
    expect(p).toMatchObject({ layout: 'portal', layoutName: 'Förderportal Muster', list: false });
    const text = (await pdfPages((await bytes(url(p, '.pdf'))).rawPayload)).join(' ');
    expect(text).toContain('Zahlen zum Übertragen');
    expect(text).toContain('Einnahmen nach Herkunft');
    expect(text).not.toContain('Belegliste');
    expect(text).not.toContain('Käthe');
    expect(text).not.toContain('Verwendungsnachweis');
  });

  it('counts one calendar year in an interim proof', async () => {
    const wrong = await staff().post(`/fundings/${ex.bund.fundingId}/proofs`, { kind: 'interim', from: '2026-03-01', to: '2027-02-01' });
    expect(wrong.status).toBe(422);
    const p = await draft({ kind: 'interim', from: '2026-03-01', to: '2026-05-31' });
    // R01, R02, R03; first payment of the grant.
    expect(p).toMatchObject({ expensesCents: 848_000, incomeCents: 300_000, shift: null });
    expect((await pdfPages((await bytes(url(p, '.pdf'))).rawPayload)).join(' ')).toContain('Zwischennachweis');
    expect((await staff().post(`/fundings/${ex.bund.fundingId}/proofs`, { kind: 'interim', from: '2026-06-01', to: '2026-12-31' })).status).toBe(409);
  });
});

it('names what is open, prints it on the draft and does not freeze', async () => {
  await setup({ step: 1 });
  const p = await draft({ kind: 'final', from: '2026-05-01', to: '2026-08-31' }, ex.stadt.fundingId);
  expect(p.points.map((x) => x.ownNo)).toEqual(expect.arrayContaining(['R06', 'R07', 'R10']));
  expect(p.expensesCents).toBe(97_192);
  expect(await freeze(p)).toMatchObject({ status: 409, body: { type: expect.stringContaining('points-open'), detail: expect.stringContaining('R07') } });
  const text = (await pdfPages((await bytes(url(p, '.pdf'))).rawPayload)).join(' ');
  expect(text).toContain('Offene Punkte');
  expect(text).toMatch(/R07 .*Tag der Zahlung fehlt/);
  // The other grant stays unnamed.
  expect(text).not.toContain('Offene Bühne');
});

it('repeats head and carry-over in a long list and adds up', async () => {
  await setup({ step: 2, proofs: true });
  for (let i = 0; i < 120; i++) await addReceipt(ctx.db, org.organizationId, { own_no: `L${i}`, payee: 'Papier Probe e. K.', reason: `Material ${i}`, invoice_on: '2026-08-01', paid_on: '2026-08-02', amount_cents: 101, payment_proof: 'paper', state: 'counted', shares: [{ projectId: ex.bund.projectId, lineId: ex.lines.B3, cents: 101 }] });
  const p = await draft();
  const pages = await pdfPages((await bytes(url(p, '.pdf'))).rawPayload);
  expect(pages[0]).toMatch(/124 Belege, Seite \d+ bis \d+/);
  expect(pages.filter((x) => x.includes('Übertrag') && x.includes('Hier gezählt')).length).toBeGreaterThan(2);
  expect(pages.join(' ')).toContain('643,51');
});

it('decides the value of a thing only with every fact', () => {
  const net = { overCents: 80_000, basis: 'net' as const };
  const gross = { overCents: 80_000, basis: 'cost' as const };
  const say = (grossCents: number, netCents: number | null, count: number | null, limit: Parameters<typeof objectState>[1], vat: Parameters<typeof objectState>[2] = 'gross') => { const r = objectState({ grossCents, netCents, count }, limit, vat); return [r.state, ...r.missing]; };
  expect(say(150_000, 126_050, 1, net)).toEqual(['outside']);
  expect(say(150_000, 126_050, 2, net)).toEqual(['unknown', 'object_value']);
  expect(say(150_000, 126_050, null, net)).toEqual(['unknown', 'object_count']);
  expect(say(90_000, null, 1, net)).toEqual(['unknown', 'net']);
  expect(say(80_000, null, null, net)).toEqual(['inside']);
  expect(say(80_001, null, 1, gross)).toEqual(['outside']);
  expect(say(90_000, 75_000, 1, null)).toEqual(['unknown', 'inventory']);
  expect(bySource([{ kind: 'income', source: 'own', plannedCents: 5, actualCents: 7 }, { kind: 'income', source: null, plannedCents: null, actualCents: 1 }, { kind: 'expense', source: null, plannedCents: 9, actualCents: 9 }])).toEqual([{ source: 'own', plannedCents: 5, actualCents: 7 }, { source: null, plannedCents: 0, actualCents: 1 }]);
});
