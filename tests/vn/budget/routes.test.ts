import nodemailer from 'nodemailer';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setMailer } from '../../../src/server/mail/transport.ts';
import { sendDigests } from '../../../src/server/vn/digest.ts';
import { testApp } from '../../helpers.ts';
import { addAccess, addCondition, addExample, addReceipt, agentTokens, EXAMPLE_RECEIPTS, vnOrg, type Example, type VnOrg } from '../fixtures.ts';

const ctx = await testApp();
afterAll(async () => { setMailer(null); await ctx.close(); });
let o: VnOrg;
let x: Example;
beforeAll(async () => {
  o = await vnOrg(ctx);
  x = await addExample(ctx.db, o.organizationId);
  await addAccess(ctx.db, o.organizationId, o.users.lead, x.stadt.projectId);
});

type Line = { label: string; approvedCents: number; countedCents: number; openCents: number; restCents: number };
type Row = { kind: string; projectId: string; on: string | null; state: string | null; missing: string[]; funder: string | null };

describe('budget', () => {
  it('step 1: the amounts of the imported list, line by line', async () => {
    const { body } = await o.as('staff').get(`/projects/${x.bund.projectId}/budget`);
    expect(body).toMatchObject({ approvedCents: 900_000, countedCents: 891_241, openCents: 23_990, restCents: 8_759, receivedCents: 900_000, plannedIncomeCents: 900_000, differenceCents: 8_759, plan: { version: 1 } });
    expect((body.lines as Line[]).find((l) => l.label === '3 Sachkosten')).toMatchObject({ approvedCents: 100_000, countedCents: 43_241, openCents: 23_990, restCents: 56_759 });
    expect(body.shifts).toMatchObject([{ state: 'unknown', missing: ['open_receipts'], overCents: 48_000 }]);
    const city = (await o.as('staff').get(`/projects/${x.stadt.projectId}/budget`)).body;
    expect((city.lines as Line[]).slice(0, 2)).toMatchObject([{ countedCents: 74_970, openCents: 24_000 }, { countedCents: 22_222, openCents: 14_500 }]);
    expect(city.shifts).toMatchObject([{ state: 'unknown', missing: ['open_receipts', 'overrun', 'financing'], rule: null, place: null }]);
  });

  it('a lead sees the own project only', async () => {
    expect((await o.as('lead').get(`/projects/${x.bund.projectId}/budget`)).status).toBe(404);
    expect((await o.as('lead').get(`/projects/${x.stadt.projectId}/budget`)).status).toBe(200);
    expect((await o.as('lead').get(`/deadlines?projectId=${x.bund.projectId}`)).status).toBe(404);
  });
});

describe('deadlines', () => {
  it('days first, then what is unclear; the city has no rule for its proof', async () => {
    const items = (await o.as('staff').get('/deadlines')).body.items as Row[];
    const days = items.map((d) => d.on);
    expect(days).toEqual([...days].sort((a, b) => (a ?? '9').localeCompare(b ?? '9')));
    expect(items.filter((d) => d.kind === 'proof')).toMatchObject([{ projectId: x.bund.projectId, on: '2027-06-30' }, { projectId: x.stadt.projectId, on: null, state: 'unknown', missing: ['proof_due'] }]);
    expect(items.filter((d) => d.kind === 'payout' && d.on).map((d) => d.on)).toEqual(['2026-04-21', '2026-07-13']);
  });

  it('`until` leaves out later days, never what is unclear', async () => {
    const items = (await o.as('staff').get(`/deadlines?until=2026-05-01&projectId=${x.bund.projectId}`)).body.items as Row[];
    expect(items.filter((d) => d.on).map((d) => d.on)).toEqual(['2026-04-21']);
    expect(items.some((d) => d.kind === 'interim' && d.state === 'unknown')).toBe(true);
    expect((await o.as('staff').get('/deadlines?until=morgen')).status).toBe(400);
  });
});

describe('the day a payout was used up', () => {
  const put = (id: string, spentOn: string | null, who: 'staff' | 'lead' = 'staff') => o.as(who).put(`/payouts/${id}/spent`, { spentOn });
  it('is entered, audited, judged, and taken back', async () => {
    const r = await put(x.incomes.march, '2026-04-20');
    expect(r).toMatchObject({ status: 200, body: { until: '2026-04-21', spentOn: '2026-04-20', state: 'inside', missing: [] } });
    expect(await ctx.db.selectFrom('audit_event').select('diff').where('entity_id', '=', x.incomes.march).where('action', '=', 'income.updated').execute()).toHaveLength(1);
    expect((await o.as('staff').get(`/fundings/${x.bund.fundingId}/payouts`)).body).toMatchObject({ procedure: 'request', place: 'Nr. 2', items: [{ state: 'inside' }, { state: 'unknown', missing: ['spent_on'] }] });
    expect((await o.as('staff').get(`/deadlines?projectId=${x.bund.projectId}`)).body.items.filter((d: Row) => d.kind === 'payout')).toHaveLength(1);
    expect((await put(x.incomes.march, null)).body).toMatchObject({ spentOn: null, state: 'unknown' });
  });
  it('refuses a day before the payout, in the future, on own funds, and anybody but the office', async () => {
    for (const [id, day] of [[x.incomes.march, '2026-03-09'], [x.incomes.march, '2099-01-01'], [x.incomes.own, '2026-06-02']] as const) {
      expect(await put(id, day)).toMatchObject({ status: 422, body: { errors: [{ field: 'spentOn' }] } });
    }
    expect((await put(x.incomes.march, '2026-04-20', 'lead')).status).toBe(403);
  });
});

describe('overview', () => {
  it('what is due, then points, then every project; a lead gets the own one', async () => {
    const { body } = await o.as('owner').get('/overview/grants');
    expect(body.projects.map((p: { name: string }) => p.name)).toEqual(['Offene Bühne', 'Sommerfest']);
    expect(body.projects[0]).toMatchObject({ approvedCents: 900_000, countedCents: 891_241, openCents: 23_990, restCents: 8_759, shifts: [{ state: 'unknown', missing: ['open_receipts'] }] });
    const kinds = body.waiting.map((w: { kind: string }) => w.kind);
    expect(kinds).toEqual([...kinds].sort());
    expect(body.waiting[0]).toMatchObject({ kind: 'deadline', deadline: 'payout', on: '2026-04-21', path: `/foerderungen/${x.bund.projectId}/plan#auszahlungen` });
    const counts = (await o.as('owner').get('/overview/counts')).body.grants;
    expect(counts).toMatchObject({ projects: 2, openReceipts: 4, deadlines: kinds.filter((k: string) => k === 'deadline').length });
    const lead = (await o.as('lead').get('/overview/grants')).body;
    expect(lead.projects.map((p: { name: string }) => p.name)).toEqual(['Sommerfest']);
    expect(JSON.stringify(lead)).not.toContain('Bundesamt');
    expect((await o.as('reader').get('/overview/grants')).body).toEqual({ waiting: [], projects: [] });
  });

  it('no name of a payee in any answer, for an agent either', async () => {
    const { agent } = await agentTokens(o);
    for (const url of [`/projects/${x.bund.projectId}/budget`, '/deadlines', `/fundings/${x.bund.fundingId}/payouts`, '/overview/grants']) {
      const res = await ctx.app.inject({ url: `/api/v1${url}`, headers: { authorization: `Bearer ${agent}` } });
      expect(res.statusCode, url).toBe(200);
      for (const r of Object.values(EXAMPLE_RECEIPTS)) for (const word of [r.payee, r.reason]) expect(res.body).not.toContain(word);
    }
  });
});

describe('Monday mail', () => {
  let mails: { to: string; subject: string; text: string; html: string }[] = [];
  const box = (refuse?: string) => {
    mails = [];
    setMailer({ sendMail: async (m: (typeof mails)[number]) => { if (m.to === refuse) throw new Error('refused'); mails.push(m); return {}; } } as unknown as ReturnType<typeof nodemailer.createTransport>);
  };
  // Monday 03.05.2027: the proof of 30.06.2027 is 58 days away. 05:30 UTC = 07:30 in Berlin.
  const MONDAY = new Date('2027-05-03T05:30:00Z');
  beforeEach(async () => {
    box();
    await ctx.db.deleteFrom('digest_sent').execute();
    await ctx.db.updateTable('project_access').set({ until: null }).execute();
  });

  it('comes on Monday from seven, once a week, only to those with a deadline ahead', async () => {
    for (const wrong of ['2027-05-03T04:59:00Z', '2027-05-04T08:00:00Z', '2027-05-02T08:00:00Z', '2027-04-26T08:00:00Z']) expect(await sendDigests(ctx.db, new Date(wrong)), wrong).toBe(0);
    expect(await sendDigests(ctx.db, MONDAY)).toBe(2);
    expect(mails.map((m) => m.to).sort()).toEqual(['erika@example.org', 'kasse@example.org']);
    expect(await sendDigests(ctx.db, new Date('2027-05-03T09:30:00Z'))).toBe(0);
    expect(await sendDigests(ctx.db, new Date('2027-05-10T09:30:00Z'))).toBe(2);
  });

  it('names deadlines and counts, no payee, purpose or amount, and both parts say the same', async () => {
    await sendDigests(ctx.db, MONDAY);
    const m = mails.find((x) => x.to === 'erika@example.org')!;
    expect(m.subject).toBe('Eine Frist in den nächsten 60 Tagen');
    for (const part of ['Hallo Erika,', 'Nachweis abgeben: spätestens 30.06.2027', 'Offene Bühne, Bundesamt Beispiel', 'Vielleicht früher', 'Auszahlung ausgeben: war spätestens am 21.04.2026', '- Offene Bühne: ', '/app/fristen']) { expect(m.text).toContain(part); expect(m.html).toContain(part); }
    for (const r of Object.values(EXAMPLE_RECEIPTS)) for (const word of [r.payee, r.reason]) expect(m.text + m.html).not.toContain(word);
    expect(m.text).not.toMatch(/€|\d,\d\d\b/);
  });

  it('is about the own projects only, and in the language of the reader', async () => {
    const db = ctx.db;
    await addCondition(db, o.organizationId, x.stadt.fundingId, x.stadt.letterId, 'proof_due', { date: '2027-05-31' });
    await db.updateTable('app_user').set({ ui_language: 'en' }).where('id', '=', o.users.lead).execute();
    expect(await sendDigests(db, MONDAY)).toBe(3);
    const m = mails.find((x) => x.to === 'leitung@example.org')!;
    expect(m.subject).toBe('One deadline in the next 60 days');
    expect(m.text).toContain('File the proof of use: 31/05/2027 at the latest\nSommerfest, Stadt Musterau');
    expect(m.text).not.toMatch(/Offene Bühne|Bundesamt|Fristen|spätestens/);
    expect(mails.find((x) => x.to === 'kasse@example.org')!.subject).toBe('2 Fristen in den nächsten 60 Tagen');
  });

  it('a refused mail is tried again and does not keep the others from theirs', async () => {
    box('erika@example.org');
    await expect(sendDigests(ctx.db, MONDAY)).rejects.toThrow('refused');
    expect(mails.map((m) => m.to)).toContain('kasse@example.org');
    box();
    expect(await sendDigests(ctx.db, MONDAY)).toBe(1);
    expect(mails.map((m) => m.to)).toEqual(['erika@example.org']);
  });

  it('stays away when switched off, in a demo, and after the last day of access', async () => {
    const db = ctx.db;
    await o.as('owner').patch('/grant-settings', { digestMail: false });
    expect(await sendDigests(db, MONDAY)).toBe(0);
    await o.as('owner').patch('/grant-settings', { digestMail: true });
    await db.updateTable('organization').set({ is_demo: true }).execute();
    expect(await sendDigests(db, MONDAY)).toBe(0);
    await db.updateTable('organization').set({ is_demo: false }).execute();
    await db.updateTable('project_access').set({ until: '2026-01-31' }).execute();
    await sendDigests(db, MONDAY);
    expect(mails.map((m) => m.to)).not.toContain('leitung@example.org');
  });
});

it('step 2 in the database: 2.31 not made up for, whatever stands in the other project', async () => {
  const y = await addExample(ctx.db, o.organizationId, { step: 2 });
  const { body } = await o.as('staff').get(`/projects/${y.bund.projectId}/budget`);
  expect(body).toMatchObject({ countedCents: 900_231, differenceCents: -231, openReceipts: 0, shifts: [{ state: 'outside', failed: ['not_covered'], uncoveredCents: 231, place: 'Nr. 2' }] });
  expect((await o.as('staff').get(`/projects/${y.stadt.projectId}/budget`)).body.shifts).toMatchObject([{ state: 'unknown', missing: ['overrun', 'financing'] }]);
  // One more open receipt, and nothing is certain any more.
  await addReceipt(ctx.db, o.organizationId, { amount_cents: 100, payee: 'X', reason: 'Y', shares: [{ projectId: y.bund.projectId, lineId: y.lines.B3, cents: 100 }] });
  expect((await o.as('staff').get(`/projects/${y.bund.projectId}/budget`)).body.shifts).toMatchObject([{ state: 'unknown', missing: ['open_receipts'], failed: [] }]);
});
