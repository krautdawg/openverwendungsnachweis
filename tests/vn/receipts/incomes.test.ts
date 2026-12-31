import { afterAll, beforeAll, expect, it } from 'vitest';
import { figuresOf } from '../../../src/server/vn/figures.ts';
import type { Income } from '../../../src/shared/vn/receiptForms.ts';
import { testApp } from '../../helpers.ts';
import { addAccess, addExample, vnOrg, type Example, type VnOrg } from '../fixtures.ts';

/** Lane l2: money received and paid back. */
const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());
let o: VnOrg;
let x: Example;
beforeAll(async () => {
  o = await vnOrg(ctx);
  x = await addExample(db, o.organizationId);
  await addAccess(db, o.organizationId, o.users.lead, x.stadt.projectId);
});
const list = async (q = '', who: keyof VnOrg['cookies'] = 'staff') => (await o.as(who).get(`/incomes?${q}`)).body as { items: Income[]; total: number; sumCents: number };

it('own funds that are only planned are not received', async () => {
  expect(await list(`projectId=${x.stadt.projectId}`)).toEqual({ items: [], nextCursor: null, total: 0, sumCents: 0 });
});

it('payout, own funds, third parties and a repayment add up as in figuresOf', async () => {
  const staff = o.as('staff');
  const base = { projectId: x.bund.projectId, lineId: x.bund.lines.Zuwendung, receivedOn: '2026-07-01', payer: 'Bundesamt Beispiel', reason: 'Zu viel abgerufen' };
  const back = await staff.post('/incomes', { ...base, fundingId: x.bund.fundingId, cents: -5_000 });
  expect([back.status, back.body.funder, back.body.line]).toEqual([201, 'Bundesamt Beispiel', 'Zuwendung']);
  const own = (await staff.post('/incomes', { ...base, lineId: x.bund.lines.Eigenmittel, cents: 12_345, payer: 'Spender', reason: 'Spende' })).body as Income;
  expect(own.fundingId).toBeNull();
  const bund = await list(`projectId=${x.bund.projectId}`);
  expect([bund.total, bund.sumCents]).toEqual([5, 907_345]);
  expect((await figuresOf(db, x.bund.projectId)).income).toBe(907_345);
  expect((await list(`lineId=${x.bund.lines.Eigenmittel}&from=2026-07-01`)).sumCents).toBe(12_345);

  const stale = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/incomes/${own.id}`, headers: { cookie: o.cookies.staff, 'if-match': '"alt"' }, payload: { cents: 1 } });
  expect(stale.statusCode).toBe(412);
  expect((await staff.patch(`/incomes/${own.id}`, { cents: 12_000 })).body.cents).toBe(12_000);
  expect((await staff.patch(`/incomes/${own.id}`, { lineId: x.lines.B1 })).body.errors[0].field).toBe('lineId');
  expect((await staff.del(`/incomes/${own.id}`)).status).toBe(204);
  expect((await list(`projectId=${x.bund.projectId}`)).sumCents).toBe(895_000);
});

it('a lead reads and writes only in the own project', async () => {
  const lead = o.as('lead');
  expect((await list('', 'lead')).items).toEqual([]);
  const body = { receivedOn: '2026-06-01', cents: 100, payer: 'Stadt Musterau', reason: 'Auszahlung' };
  expect((await lead.post('/incomes', { ...body, projectId: x.stadt.projectId, lineId: x.stadt.lines.Zuwendung, fundingId: x.stadt.fundingId })).body).toMatchObject({ mayWrite: true, project: 'Sommerfest' });
  expect((await lead.post('/incomes', { ...body, projectId: x.bund.projectId, lineId: x.bund.lines.Zuwendung })).status).toBe(404);
  // Moving it into a project out of reach is refused as well.
  const mine = (await list('', 'lead')).items[0]!;
  expect((await lead.patch(`/incomes/${mine.id}`, { projectId: x.bund.projectId, lineId: x.bund.lines.Zuwendung, fundingId: null })).status).toBe(404);
  expect((await o.as('reader').get('/incomes')).body.items).toEqual([]);
});
