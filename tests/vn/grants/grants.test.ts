import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../../../src/server/config.ts';
import type { ConditionDto, Letter, PlanDto, Project } from '../../../src/shared/vn/grants.ts';
import { TEMPLATES } from '../../../src/shared/vn/templates.ts';
import { reset, testApp } from '../../helpers.ts';
import { addAccess, addExample, addFunding, addProject, agentTokens, setAgentScope, vnOrg, type VnOrg } from '../fixtures.ts';

/** Lane l1: grants, rules, letters, plans and access through the API, against the worked example of design.md §8. */
config.rateLimitPerMinute = 1_000_000;
config.filesDir = await mkdtemp(join(tmpdir(), 'vn-grants-'));
const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());
let o: VnOrg;
let staff: ReturnType<VnOrg['as']>;
beforeEach(async () => {
  await reset(db);
  o = await vnOrg(ctx);
  staff = o.as('staff');
});

const type = (r: { body: { type?: string } }) => String(r.body.type).split('/').at(-1);
const FUNDING = { funder: 'Bundesamt Beispiel', funderKind: 'federal', reference: 'BB-2026-17', financing: 'share', amountCents: 720_000 };
const PERIOD = { from: '2026-03-01', to: '2026-12-31', place: 'Seite 2, Nr. 3' };
const rule = (r: { body: { conditions: ConditionDto[] } }, key: string) => r.body.conditions.find((c) => c.key === key)!;
const states = async (projectId: string) => Object.fromEntries((await db.selectFrom('receipt as r').innerJoin('allocation as a', 'a.receipt_id', 'r.id').select(['r.own_no', 'r.state']).where('a.project_id', '=', projectId).execute()).map((r) => [r.own_no, r.state]));
const actions = async () => (await db.selectFrom('audit_event').select('action').orderBy('id').execute()).map((a) => a.action);

describe('a new grant', () => {
  it('needs name, funder, amount and letter; the period counts as compared because its place is named', async () => {
    const small = await staff.post('/projects', { name: 'Lesefest', funding: { funder: 'Stiftung Muster', funderKind: 'foundation', amountCents: 50_000 }, letterOn: '2026-02-10' });
    expect(small.status).toBe(201);
    expect(small.body).toMatchObject({ name: 'Lesefest', vatBasis: null, completedOn: null, mayManage: true, reopened: [], fundings: [{ funder: 'Stiftung Muster', reference: null, financing: null }] });
    expect(rule(await staff.get(`/fundings/${small.body.fundings[0].id}/conditions`), 'period')).toMatchObject({ state: 'missing', value: null });

    const full = await staff.post('/projects', { name: 'Offene Bühne', vatBasis: 'gross', funding: FUNDING, letterOn: '2026-02-10', period: PERIOD, template: 'bund-2026', lines: [{ kind: 'expense', label: '1 Personal', cents: 600_000 }, { kind: 'income', label: 'Zuwendung', cents: 720_000, source: 'grant' }] });
    expect(full.status).toBe(201);
    const list = await staff.get(`/fundings/${full.body.fundings[0].id}/conditions`);
    expect(rule(list, 'period')).toMatchObject({ state: 'confirmed', value: { from: '2026-03-01', to: '2026-12-31' }, place: 'Seite 2, Nr. 3', letterOn: '2026-02-10', confirmedBy: 'Kassenführung Test' });
    expect(rule(list, 'overrun')).toMatchObject({ state: 'unconfirmed', value: { rule: 'percent', percent: 20 }, template: 'bund-2026' });
    const [plan] = (await staff.get(`/projects/${full.body.id}/plans`)).body as PlanDto[];
    expect(plan).toMatchObject({ version: 1, approvedOn: '2026-02-10', fixed: false, lines: [{ label: '1 Personal', cents: 600_000 }, { label: 'Zuwendung', source: 'grant' }] });
    expect(plan!.letterId).toBe(((await staff.get(`/fundings/${full.body.fundings[0].id}/letters`)).body as Letter[])[0]!.id);
  });

  it('is refused as a whole: nothing is left of it', async () => {
    const send = (more: object) => staff.post('/projects', { name: 'X', funding: FUNDING, letterOn: '2026-02-10', ...more });
    expect((await send({ period: { from: '2026-03-01', to: '2026-02-01', place: 'S. 1' } })).status).toBe(400);
    expect((await send({ template: 'sachsen' })).body).toMatchObject({ status: 422, errors: [{ field: 'key', message: 'Diese Vorlage gibt es nicht.' }] });
    expect((await send({ lines: [{ kind: 'expense', label: 'Miete', cents: 1 }, { kind: 'expense', label: ' miete ', cents: 2 }] })).body.errors).toEqual([{ field: 'lines.1.label', message: 'Diese Position steht schon da.' }]);
    expect((await send({ funding: { ...FUNDING, funder: 'x'.repeat(201) } })).status).toBe(400);
    expect((await staff.get('/projects')).body.items).toEqual([]);
  });

  it('changes only against the version that was read, and goes only while it is empty', async () => {
    const x = await addExample(db, o.organizationId);
    const url = `/projects/${x.stadt.projectId}`;
    const patch = (version: string) => ctx.app.inject({ method: 'PATCH', url: `/api/v1${url}`, headers: { cookie: o.cookies.staff, 'if-match': `"${version}"` }, payload: { completedOn: '2026-08-31', note: 'Fest vorbei' } });
    const before = (await staff.get(url)).body as Project;
    expect((await patch(before.version)).json()).toMatchObject({ completedOn: '2026-08-31', note: 'Fest vorbei', reopened: [] });
    expect((await patch(before.version)).statusCode).toBe(412);
    expect(type(await staff.del(url))).toBe('project-used');

    const empty = (await staff.post('/projects', { name: 'Leer', funding: FUNDING, letterOn: '2026-02-10', period: PERIOD, template: 'bund-2026', lines: [{ kind: 'expense', label: 'A', cents: 1 }] })).body as Project;
    const letter = ((await staff.get(`/fundings/${empty.fundings[0]!.id}/letters`)).body as Letter[])[0]!;
    await put(letter.id, 'bescheid.pdf', '%PDF-1.7 leer');
    expect((await staff.del(`/projects/${empty.id}`)).status).toBe(204);
    expect((await staff.get(`/projects/${empty.id}`)).status).toBe(404);
    expect(await db.selectFrom('file').select('id').execute()).toEqual([]);
  });
});

const put = (letterId: string, name: string, text: string, cookie = o.cookies.staff) =>
  ctx.app.inject({ method: 'PUT', url: `/api/v1/letters/${letterId}/file`, headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name) }, payload: Buffer.from(text) });

describe('the VAT question', () => {
  it('without an answer nothing counts; the answer settles every receipt and names those that stop counting', async () => {
    const x = await addExample(db, o.organizationId);
    const url = `/projects/${x.bund.projectId}`;
    const net = await staff.patch(url, { vatBasis: 'net' });
    expect(net.body.reopened.map((r: { ownNo: string }) => r.ownNo).sort()).toEqual(['R01', 'R02', 'R03', 'R04', 'R05', 'R09']);
    expect(net.body.reopened[0].codes).toContain('basis');
    const open = await staff.patch(url, { vatBasis: null });
    expect(open.body).toMatchObject({ vatBasis: null, reopened: [] });
    expect((await staff.get('/projects')).body.items.find((p: { id: string }) => p.id === x.bund.projectId)).toMatchObject({ countedCents: 0 });
    expect((await staff.patch(url, { vatBasis: 'gross' })).body.reopened).toEqual([]);
    expect(await states(x.bund.projectId)).toEqual({ R01: 'counted', R02: 'counted', R03: 'counted', R04: 'counted', R05: 'counted', R06: 'open', R08: 'open', R09: 'counted' });
  });
});

describe('rules', () => {
  it('a template fills but proves nothing, keeps what was compared, and never fills the payout procedure', async () => {
    const x = await addExample(db, o.organizationId);
    const url = `/fundings/${x.stadt.fundingId}`;
    const letterId = x.stadt.letterId;
    await staff.put(`${url}/conditions/retention`, { value: { years: 12 }, letterId, place: 'Nr. 9', confirmed: true });
    const filled = await staff.post(`${url}/template`, { key: 'bund-2026' });
    expect(filled.status).toBe(200);
    expect(rule(filled, 'retention')).toMatchObject({ state: 'confirmed', value: { years: 12 }, template: null });
    for (const key of ['overrun', 'proof_due', 'interim', 'inventory']) expect(rule(filled, key), key).toMatchObject({ state: 'unconfirmed', template: 'bund-2026', confirmedAt: null, letterId: null });
    expect(rule(filled, 'spend').state).toBe('missing');
    expect(rule(filled, 'layout').state).toBe('missing');
    // The same again changes nothing; another one replaces only what nobody compared.
    await staff.post(`${url}/template`, { key: 'bund-2026' });
    expect((await staff.get(`${url}/conditions?history=true`)).body.history).toEqual([]);
    const other = await staff.post(`${url}/template`, { key: 'by-2026' });
    expect(rule(other, 'overrun').value).toEqual({ rule: 'consent' });
    // Bavaria says nothing about an interim proof: the value of the first template stays, with its name.
    expect(rule(other, 'interim')).toMatchObject({ template: 'bund-2026', state: 'unconfirmed' });
    expect((await staff.post(`${url}/template`, { key: 'sachsen' })).status).toBe(422);
  });

  it('several are confirmed at once, each with letter and place, and only what nobody confirmed before', async () => {
    const p = (await staff.post('/projects', { name: 'P', funding: FUNDING, letterOn: '2026-02-10', period: PERIOD, template: 'bund-2026' })).body as Project;
    const url = `/fundings/${p.fundings[0]!.id}`;
    const letterId = ((await staff.get(`${url}/letters`)).body as Letter[])[0]!.id;
    const items = [{ key: 'overrun', letterId, place: 'Seite 3, Nr. 1.2' }, { key: 'proof_due', letterId, place: 'Seite 4, Nr. 6.1' }];
    const done = await staff.post(`${url}/conditions/confirm`, { items });
    expect([rule(done, 'overrun').state, rule(done, 'proof_due').state, rule(done, 'interim').state]).toEqual(['confirmed', 'confirmed', 'unconfirmed']);
    expect(rule(done, 'overrun')).toMatchObject({ place: 'Seite 3, Nr. 1.2', letterOn: '2026-02-10', template: 'bund-2026' });
    // All or nothing: the second item was confirmed already, so the first stays as it is.
    expect(type(await staff.post(`${url}/conditions/confirm`, { items: [{ key: 'interim', letterId, place: 'x' }, items[0]] }))).toBe('condition-changed');
    expect(rule(await staff.get(`${url}/conditions`), 'interim').state).toBe('unconfirmed');
    expect(type(await staff.post(`${url}/conditions/confirm`, { items: [{ key: 'spend', letterId, place: 'x' }] }))).toBe('condition-changed');
    expect((await staff.post(`${url}/conditions/confirm`, { items: [{ key: 'interim', letterId, place: 'x' }, { key: 'interim', letterId, place: 'y' }] })).status).toBe(422);
  });

  it('a wrong value, a letter of another funder and a confirmation without a source are refused', async () => {
    const x = await addExample(db, o.organizationId);
    const url = `/fundings/${x.stadt.fundingId}/conditions`;
    for (const [key, value] of [['overrun', { rule: 'percent', percent: 0 }], ['overrun', { rule: 'frei' }], ['spend', { procedure: 'request' }], ['retention', { years: 5, more: 1 }], ['period', { from: '2026-05-01' }], ['inventory', { overCents: 80_000 }]] as const) {
      const r = await staff.put(`${url}/${key}`, { value, confirmed: false });
      expect([r.status, r.body.errors[0].field.startsWith('value')], `${key} ${JSON.stringify(value)}`).toEqual([422, true]);
      expect(r.body.errors[0].message).not.toMatch(/invalid|expected/i);
    }
    expect((await staff.put(`${url}/period`, { value: { from: '2026-05-01', to: '2026-04-01' }, confirmed: false })).body.errors).toEqual([{ field: 'value.to', message: 'Das Ende liegt vor dem Beginn.' }]);
    expect((await staff.put(`${url}/retention`, { value: { years: 5 }, letterId: x.bund.letterId, place: 'Nr. 1', confirmed: true })).body.errors).toEqual([{ field: 'letterId', message: 'Dieses Schreiben gehört nicht zu dieser Förderung.' }]);
    expect((await staff.put(`${url}/retention`, { value: { years: 5 }, confirmed: true })).status).toBe(400);
    expect((await staff.put(`${url}/farbe`, { value: {}, confirmed: false })).status).toBe(400);
  });

  it('a new period reopens receipts and names them; the old value stays readable; back again and they count', async () => {
    const x = await addExample(db, o.organizationId);
    const url = `/fundings/${x.bund.fundingId}/conditions`;
    const { body: letter } = await staff.post(`/fundings/${x.bund.fundingId}/letters`, { kind: 'extension', letterOn: '2026-06-20', note: 'Verlängerung' });
    const put = (to: string, confirmed = true) => staff.put(`${url}/period`, { value: { from: '2026-03-01', to }, letterId: letter.id, place: 'Absatz 1', confirmed });
    const shorter = await put('2026-06-30');
    expect(shorter.body.reopened).toEqual(expect.arrayContaining([expect.objectContaining({ ownNo: 'R05', codes: ['outside'] }), expect.objectContaining({ ownNo: 'R09', codes: ['outside'] })]));
    expect(shorter.body.reopened).toHaveLength(2);
    const longer = await put('2027-03-31');
    expect(longer.body.reopened).toEqual([]);
    expect(rule(longer, 'period')).toMatchObject({ value: { to: '2027-03-31' }, letterOn: '2026-06-20', place: 'Absatz 1' });
    expect(await states(x.bund.projectId)).toMatchObject({ R05: 'counted', R09: 'counted' });
    const { history } = (await staff.get(`${url}?history=true`)).body as { history: ConditionDto[] };
    expect(history.map((h) => [h.value!.to, h.letterOn])).toEqual([['2026-06-30', '2026-06-20'], ['2026-12-31', '2026-02-10']]);
    expect((await staff.get(url)).body.history).toEqual([]);
    // Taken back to "not compared": then nothing counts in this project.
    const undone = await put('2027-03-31', false);
    expect(undone.body.reopened).toHaveLength(6);
    expect(undone.body.reopened[0].codes).toContain('period_missing');
  });

  it('a change that would open a receipt of a frozen proof is refused, and nothing is saved', async () => {
    const x = await addExample(db, o.organizationId, { step: 2, proofs: true });
    await freeze(x.bund);
    const r = await staff.put(`/fundings/${x.bund.fundingId}/conditions/period`, { value: { from: '2026-03-01', to: '2026-06-30' }, letterId: x.bund.letterId, place: 'Nr. 2', confirmed: true });
    expect([r.status, type(r)]).toEqual([409, 'in-proof']);
    expect(rule(await staff.get(`/fundings/${x.bund.fundingId}/conditions`), 'period').value).toMatchObject({ to: '2026-12-31' });
  });
});

/** A frozen final proof over what counts, written as rows: the routes belong to lane l4. */
async function freeze(p: { projectId: string; fundingId: string; planId: string }) {
  const own = { organization_id: o.organizationId };
  const { figuresOf } = await import('../../../src/server/vn/figures.ts');
  await db.transaction().execute(async (tx) => {
    const { id } = await tx.insertInto('proof').values({ ...own, funding_id: p.fundingId, kind: 'final', from_on: '2026-03-01', to_on: '2026-12-31', explanations: '{}', seen: '[]' }).returning('id').executeTakeFirstOrThrow();
    for (const [i, r] of (await figuresOf(tx, p.projectId)).rows.entries()) {
      await tx.insertInto('proof_row').values({
        ...own, proof_id: id, position: i + 1, side: r.side, line_id: r.lineId, receipt_id: r.receiptId, income_id: r.incomeId, day: r.day, party: r.party, reason: r.reason, own_no: r.ownNo, invoice_no: r.invoiceNo, invoice_on: r.invoiceOn, payment_cents: r.paymentCents, net_cents: r.netCents, invoice_cents: r.invoiceCents, basis: r.basis, cents: r.cents,
      }).execute();
    }
    const file = async () => (await tx.insertInto('file').values({ ...own, sha256: 'a'.repeat(64), size_bytes: 1, mime_type: 'application/pdf', name: 'nachweis.pdf', purpose: 'grants' }).returning('id').executeTakeFirstOrThrow()).id;
    await tx.updateTable('proof').set({ plan_version_id: p.planId, sha256: 'b'.repeat(64), pdf_file_id: await file(), xlsx_file_id: await file(), frozen_at: new Date() }).where('id', '=', id).execute();
  });
}

describe('several funders of one plan', () => {
  it('the second brings its own period, and what lies outside it stops counting', async () => {
    const x = await addExample(db, o.organizationId);
    const url = `/projects/${x.bund.projectId}/fundings`;
    const second = { funder: 'Landkreis Beispiel', funderKind: 'municipal', amountCents: 100_000, letterOn: '2026-04-01' };
    expect((await staff.post(url, second)).status).toBe(400);
    const r = await staff.post(url, { ...second, period: { from: '2026-04-01', to: '2026-12-31', place: 'Seite 1' } });
    expect(r.status).toBe(201);
    expect(r.body.reopened).toEqual([expect.objectContaining({ ownNo: 'R01', codes: ['outside'] })]);
    const p = (await staff.get(`/projects/${x.bund.projectId}`)).body as Project;
    expect(p.fundings.map((f) => f.funder)).toEqual(['Bundesamt Beispiel', 'Landkreis Beispiel']);
    // Every receipt still counts once in the project.
    expect((await staff.get('/projects')).body.items.find((i: { id: string }) => i.id === p.id).countedCents).toBe(891_241 - 300_000);

    expect((await staff.del(`/fundings/${r.body.id}`)).status).toBe(204);
    expect(await states(x.bund.projectId)).toMatchObject({ R01: 'counted' });
    expect(type(await staff.del(`/fundings/${x.bund.fundingId}`))).toBe('funding-last');
  });

  it('a funder with payouts stays; one without goes with its rules and letters, and the plan forgets the letter', async () => {
    const x = await addExample(db, o.organizationId);
    await staff.post(`/projects/${x.bund.projectId}/fundings`, { funder: 'Kreis', funderKind: 'municipal', amountCents: 1, letterOn: '2026-02-10', period: { from: '2026-03-01', to: '2026-12-31', place: 'Seite 1' } });
    expect(type(await staff.del(`/fundings/${x.bund.fundingId}`))).toBe('funding-used');
    const p = await addProject(db, o.organizationId, { name: 'Q', conditions: { retention: { years: 5 } }, lines: [{ label: 'A', cents: 1 }] });
    await addFunding(db, o.organizationId, p.projectId, { funder: 'Kreis' });
    expect((await staff.del(`/fundings/${p.fundingId}`)).status).toBe(204);
    expect((await staff.get(`/projects/${p.projectId}/plans`)).body[0]).toMatchObject({ letterId: null });
  });

  it('a funding changes against the version that was read', async () => {
    const x = await addExample(db, o.organizationId);
    const r = await staff.patch(`/fundings/${x.stadt.fundingId}`, { financing: 'fixed', reference: 'K-7', duties: 'Logo der Stadt zeigen' });
    expect(r.body).toMatchObject({ financing: 'fixed', reference: 'K-7', duties: 'Logo der Stadt zeigen', reopened: [] });
    expect((await ctx.app.inject({ method: 'PATCH', url: `/api/v1/fundings/${x.stadt.fundingId}`, headers: { cookie: o.cookies.staff, 'if-match': '"alt"' }, payload: { reference: null } })).statusCode).toBe(412);
  });
});

describe('letters', () => {
  it('hold their file; a new one takes the place of the old; what is not a document is refused', async () => {
    const x = await addExample(db, o.organizationId);
    const first = await put(x.stadt.letterId, 'Bescheid Müller.pdf', '%PDF-1.7 eins');
    expect(first.json()).toMatchObject({ file: { name: 'Bescheid Müller.pdf', sizeBytes: 13 } });
    const second = (await put(x.stadt.letterId, 'neu.pdf', '%PDF-1.7 zwei!')).json() as Letter;
    expect((await staff.get(`/grant-files/${first.json().file.id}`)).status).toBe(404);
    expect((await ctx.app.inject({ url: `/api/v1/grant-files/${second.file!.id}`, headers: { cookie: o.cookies.staff } })).body).toBe('%PDF-1.7 zwei!');
    expect((await put(x.stadt.letterId, 'x.pdf', '<html>')).statusCode).toBe(415);
    expect((await put(x.stadt.letterId, 'leer.pdf', '')).statusCode).toBe(400);
    expect((await staff.patch(`/letters/${x.stadt.letterId}`, { note: 'Kopie', letterOn: '2026-04-21' })).body).toMatchObject({ kind: 'notice', letterOn: '2026-04-21', note: 'Kopie', file: { name: 'neu.pdf' } });
    // The rule that rests on it shows the day of the letter as it is now.
    expect(rule(await staff.get(`/fundings/${x.stadt.fundingId}/conditions`), 'period').letterOn).toBe('2026-04-21');
  });
});

describe('the plan', () => {
  const lines = (p: PlanDto) => p.lines.map((l) => `${l.kind[0]}${l.position} ${l.label}: ${l.cents}`);
  const input = (p: PlanDto) => p.lines.map(({ id, kind, label, source, cents }) => ({ id, kind, label, source, cents }));

  it('a consent becomes a new version; the old one stays as it was', async () => {
    const x = await addExample(db, o.organizationId);
    const url = `/projects/${x.bund.projectId}/plans`;
    const { body: letter } = await staff.post(`/fundings/${x.bund.fundingId}/letters`, { kind: 'consent', letterOn: '2026-07-01' });
    // Pasted lines have no ids: the same name is the same line.
    const next = [{ kind: 'expense', label: '1 Personal', cents: 610_000 }, { kind: 'expense', label: '2 honorare', cents: 238_000 }, { kind: 'expense', label: '3 Sachkosten', cents: 52_000 }, { kind: 'income', label: 'Zuwendung', cents: 720_000 }, { kind: 'income', label: 'Eigenmittel', cents: 180_000 }];
    const r = await staff.post(url, { approvedOn: '2026-07-01', letterId: letter.id, note: 'Umschichtung', lines: next });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ version: 2, letterId: letter.id, fixed: false });
    expect(r.body.lines.map((l: { id: string }) => l.id).sort()).toEqual([...Object.values(x.bund.lines)].sort());
    expect(r.body.lines.find((l: { label: string }) => l.label === 'Eigenmittel').source).toBe('own');
    const [v2, v1] = (await staff.get(url)).body as PlanDto[];
    expect([v2!.version, v1!.version]).toEqual([2, 1]);
    expect(v1!.lines.map((l) => l.cents)).toEqual([600_000, 200_000, 100_000, 720_000, 180_000]);
    expect((await staff.get('/projects')).body.items.find((i: { id: string }) => i.id === x.bund.projectId)).toMatchObject({ approvedCents: 900_000, countedCents: 891_241 });
    expect((await staff.post(url, { approvedOn: '2026-07-01', letterId: x.stadt.letterId, lines: next })).body.errors[0].field).toBe('letterId');
  });

  it('a line with receipts or income stays; one without goes and comes back; names can change places', async () => {
    const x = await addExample(db, o.organizationId);
    const [v1] = (await staff.get(`/projects/${x.stadt.projectId}/plans`)).body as PlanDto[];
    const all = input(v1!);
    const save = (l: object[]) => staff.patch(`/plans/${v1!.id}`, { lines: l });
    const gone = await save(all.filter((l) => l.label !== '2 Werbung'));
    expect([gone.status, type(gone), gone.body.lineId]).toEqual([409, 'line-used', x.lines.S2]);
    expect(gone.body.title).toBe('Zu „2 Werbung“ gibt es Belege oder Einnahmen.');
    expect(lines((await save(all.filter((l) => l.label !== 'Eigenmittel'))).body)).toEqual(['e1 1 Technik: 150000', 'e2 2 Werbung: 50000', 'i1 Zuwendung: 150000']);
    expect(await db.selectFrom('budget_line').select('id').where('id', '=', x.stadt.lines.Eigenmittel!).execute()).toEqual([]);
    const [a, b, grant] = all;
    const swapped = await save([{ ...a!, label: '2 Werbung' }, { ...b!, label: '1 Technik' }, { ...grant! }, { kind: 'income', label: 'Spenden', cents: 50_000, source: 'third' }]);
    expect(swapped.status).toBe(200);
    expect(swapped.body.lines.map((l: { id: string; label: string }) => [l.id === x.lines.S1, l.label])).toEqual([[true, '2 Werbung'], [false, '1 Technik'], [false, 'Zuwendung'], [false, 'Spenden']]);
    expect((await save([{ ...a!, kind: 'income' }, b!, grant!])).body.errors[0].field).toBe('lines.0.kind');
    expect((await save([a!, b!, { ...grant!, id: x.bund.lines.Zuwendung }])).status).toBe(404);
    expect((await save([{ ...a!, source: 'own' }, b!, grant!])).status).toBe(422);
    expect((await save([])).status).toBe(400);
  });

  it('under a frozen proof it stays, with the names of its lines; a new version takes the change', async () => {
    const x = await addExample(db, o.organizationId, { step: 2, proofs: true });
    await freeze(x.bund);
    const url = `/projects/${x.bund.projectId}/plans`;
    const [v1] = (await staff.get(url)).body as PlanDto[];
    expect(v1!.fixed).toBe(true);
    expect(type(await staff.patch(`/plans/${v1!.id}`, { note: 'x' }))).toBe('plan-fixed');
    const renamed = input(v1!).map((l) => (l.label === '2 Honorare' ? { ...l, label: 'Honorare neu' } : l));
    expect(type(await staff.post(url, { approvedOn: '2026-07-01', lines: renamed }))).toBe('plan-fixed');
    expect((await staff.post(url, { approvedOn: '2026-07-01', lines: [...input(v1!), { kind: 'expense', label: '4 Neu', cents: 0 }] })).body).toMatchObject({ version: 2, fixed: false });
  });

  it('pasted text is read without saving anything, in the language of the reader', async () => {
    const x = await addExample(db, o.organizationId);
    const url = `/projects/${x.stadt.projectId}/plans`;
    const r = await staff.post(`${url}/parse`, { text: 'Miete\t500,00\nSumme\t500,00' });
    expect(r.body).toEqual({ lines: [{ kind: 'expense', label: 'Miete', cents: 50_000 }], errors: [{ line: 2, text: 'Summe | 500,00', message: 'Das ist eine Summe. Sie wird aus den Positionen gerechnet.' }] });
    expect((await staff.get(url)).body).toHaveLength(1);
  });

  it('two people at once get two versions', async () => {
    const x = await addExample(db, o.organizationId);
    const url = `/projects/${x.stadt.projectId}/plans`;
    const [v1] = (await staff.get(url)).body as PlanDto[];
    const both = await Promise.all([1, 2].map(() => staff.post(url, { approvedOn: '2026-07-01', lines: input(v1!) })));
    expect(both.map((r) => r.body.version).sort()).toEqual([2, 3]);
  });
});

describe('access', () => {
  const day = (n: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() + n * 86_400_000));

  it('is given per project with a last day, and ends by itself', async () => {
    const x = await addExample(db, o.organizationId);
    const url = `/projects/${x.stadt.projectId}`;
    const before = (await staff.get(`${url}/access`)).body as { userId: string; has: boolean; every: boolean }[];
    expect(Object.fromEntries(before.map((u) => [u.userId, [u.every, u.has]]))).toEqual({ [o.users.owner]: [true, false], [o.users.staff]: [true, false], [o.users.lead]: [false, false], [o.users.reader]: [false, false] });
    const reader = o.as('reader');
    expect((await reader.get(url)).status).toBe(404);
    expect((await staff.put(`${url}/access/${o.users.reader}`, { until: day(0) })).body).toContainEqual({ userId: o.users.reader, name: 'Prüfung Test', has: true, until: day(0), every: false });
    expect((await reader.get(url)).body).toMatchObject({ mayWrite: false, mayManage: false });
    for (const path of ['conditions?history=true', 'letters']) expect((await reader.get(`/fundings/${x.stadt.fundingId}/${path}`)).status, path).toBe(200);
    await staff.put(`${url}/access/${o.users.reader}`, { until: day(-1) });
    for (const path of [url, `${url}/plans`, `/fundings/${x.stadt.fundingId}/conditions`, `/fundings/${x.stadt.fundingId}/letters`]) expect((await reader.get(path)).status, path).toBe(404);
    expect((await staff.del(`${url}/access/${o.users.reader}`)).status).toBe(204);
    expect((await staff.del(`${url}/access/${o.users.reader}`)).status).toBe(404);
    expect((await actions()).filter((a) => a.startsWith('project_access'))).toEqual(['project_access.updated', 'project_access.updated', 'project_access.removed']);
  });

  it('is of no use to a role that sees no grants, and says so', async () => {
    const x = await addExample(db, o.organizationId);
    const { userWithRole } = await import('../../helpers.ts');
    await o.as('owner').post('/roles', { name: 'Ablage', permissions: { documents: 'write' } });
    await userWithRole(ctx.app, o.cookies.owner, 'Ablage', 'ablage@example.org');
    const { id } = await db.selectFrom('app_user').select('id').where('email', '=', 'ablage@example.org').executeTakeFirstOrThrow();
    const url = `/projects/${x.stadt.projectId}/access`;
    expect((await staff.get(url)).body.map((u: { userId: string }) => u.userId)).not.toContain(id);
    expect(type(await staff.put(`${url}/${id}`, {}))).toBe('role-without-grants');
    expect((await staff.put(`${url}/${x.stadt.projectId}`, {})).status).toBe(404);
  });

  it('a lead reads rules, letters and plan of the own project, and changes none of them', async () => {
    const x = await addExample(db, o.organizationId);
    await addAccess(db, o.organizationId, o.users.lead, x.stadt.projectId);
    const lead = o.as('lead');
    expect((await lead.get(`/projects/${x.stadt.projectId}`)).body).toMatchObject({ mayWrite: true, mayManage: false });
    expect((await lead.put(`/fundings/${x.stadt.fundingId}/conditions/retention`, { value: { years: 5 }, confirmed: false })).status).toBe(403);
    expect((await put(x.stadt.letterId, 'x.pdf', '%PDF-1.7', o.cookies.lead)).statusCode).toBe(403);
    expect((await lead.get(`/projects/${x.stadt.projectId}/access`)).status).toBe(403);
  });
});

describe('agents and templates', () => {
  it('an agent reads the rules, but who confirmed them only with names', async () => {
    const x = await addExample(db, o.organizationId);
    await staff.put(`/fundings/${x.stadt.fundingId}/conditions/retention`, { value: { years: 5 }, letterId: x.stadt.letterId, place: 'Nr. 9', confirmed: true });
    const { agent } = await agentTokens(o);
    const read = async () => rule({ body: (await ctx.app.inject({ url: `/api/v1/fundings/${x.stadt.fundingId}/conditions`, headers: { authorization: `Bearer ${agent}` } })).json() }, 'retention');
    expect(await read()).toMatchObject({ value: { years: 5 }, place: 'Nr. 9', confirmedBy: null });
    await setAgentScope(db, o.organizationId, 'names');
    expect((await read()).confirmedBy).toBe('Kassenführung Test');
  });

  it('the templates come with place, address and day read, in both languages; the payout time is only an offer', async () => {
    const de = (await staff.get('/grant-templates')).body as { key: string; name: string; url: string; readOn: string; values: { key: string; place: string }[]; spend: object | null }[];
    expect(de.map((t) => t.key)).toEqual(TEMPLATES.map((t) => t.key));
    for (const t of de) {
      expect([t.url.startsWith('https://'), /^\d{4}-\d\d-\d\d$/.test(t.readOn), t.values.every((v) => /^Nr\. \d/.test(v.place)), t.values.some((v) => v.key === 'spend')]).toEqual([true, true, true, false]);
    }
    expect(de.find((t) => t.key === 'by-2026')!.spend).toBeNull();
    const en = await ctx.app.inject({ url: '/api/v1/grant-templates', headers: { cookie: `${o.cookies.staff}; ui_lang=en` } });
    expect(en.json()[0].name).toBe('Federal government, ANBest-P');
  });
});
