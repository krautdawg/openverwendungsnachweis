import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/server/policy.ts';
import { figuresOf, openOf } from '../../src/server/vn/figures.ts';
import { inOneGo, pointsFor, saveReceipt, settle, settleDue, settleProject } from '../../src/server/vn/receipts.ts';
import { saveIncome } from '../../src/server/vn/incomes.ts';
import { REFUSALS } from '../../src/server/vn/refusals.ts';
import { counts } from '../../src/shared/vn/points.ts';
import { fits, type Share } from '../../src/shared/vn/cap.ts';
import { testDbUrl } from '../global-setup.ts';
import { reset, testApp } from '../helpers.ts';
import { addCondition, addExample, addFunding, addProject, addReceipt, EXAMPLE_COUNTED, EXAMPLE_RECEIPTS } from './fixtures.ts';

const run = promisify(execFile);
const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());
beforeEach(() => reset(db));

/** An organisation as bare rows, and a person with every right: these tests are about tables and engines, not accounts. */
async function office() {
  const { id: organizationId } = await db.insertInto('organization').values({ name: 'Kulturverein Musterau e. V.' }).returning('id').executeTakeFirstOrThrow();
  const { id: userId } = await db.insertInto('app_user').values({ organization_id: organizationId, email: 'a@example.org', name: 'A' }).returning('id').executeTakeFirstOrThrow();
  return { kind: 'user', id: userId, userId, name: 'A', organizationId, grants: [{ roleId: 'r', roleName: 'x', permissions: { grants: 'write', own_grants: 'write' }, restricted: [] }] } as unknown as Actor;
}
const state = async (id: string) => (await db.selectFrom('receipt').select('state').where('id', '=', id).executeTakeFirstOrThrow()).state;
const byLabel = async (projectId: string) => Object.fromEntries((await figuresOf(db, projectId)).lines.filter((l) => l.kind === 'expense').map((l) => [l.label, l.cents]));

describe('the tables', () => {
  it('give the worked example, refuse every wrong write and stand five races', { timeout: 120_000 }, async () => {
    // Both scripts are written for psql; races.sh works on the rows schema-check.sql leaves behind.
    const check = (await run('psql', [testDbUrl, '-At', '-f', join(import.meta.dirname, 'schema-check.sql')])).stdout.split('\n');
    expect(check.filter((l) => /WRONG|NOT REFUSED|ERROR/.test(l))).toEqual([]);
    expect(check.filter((l) => l.startsWith('ok ')).length).toBe(51);
    const races = (await run('bash', [join(import.meta.dirname, 'races.sh'), testDbUrl])).stdout.trim().split('\n');
    expect(races.map((l) => l.slice(0, 5))).toEqual(Array(5).fill('ok   '));
  });

  it('every named rule has a refusal with a text', async () => {
    const { rows } = await sql<{ src: string }>`select prosrc as src from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname like 'vn\_%'`.execute(db);
    const raised = new Set(rows.flatMap((r) => [...r.src.matchAll(/constraint\s*=\s*'(\w+)'|'((?:receipt|allocation)_\w+)'/g)].map((m) => m[1] ?? m[2]!)));
    const { rows: named } = await sql<{ name: string }>`select conname as name from pg_constraint c join pg_class t on t.oid = c.conrelid where c.contype = 'c' and t.relname in ('receipt','receipt_reason','income','proof','budget_line','funding_condition','proof_row') and conname !~ '_check\d*$'`.execute(db);
    expect(raised.size).toBeGreaterThan(10);
    expect([...raised, ...named.map((n) => n.name)].filter((n) => !(n in REFUSALS))).toEqual([]);
    for (const make of Object.values(REFUSALS)) expect(make().message).toBeTruthy();
  });

  it('TypeScript and SQL agree about 2,000 random receipts', { timeout: 120_000 }, async () => {
    const { organizationId: org } = await office();
    const period = { from: '2026-03-01', to: '2026-12-01' };
    const projects: Awaited<ReturnType<typeof addProject>>[] = [];
    for (const [i, vat] of (['gross', 'net', 'mixed', null, 'gross'] as const).entries()) projects.push(await addProject(db, org, { name: `P${i}`, vat, conditions: i === 4 ? {} : { period }, lines: [{ label: 'a', cents: 1 }, { label: 'b', cents: 1 }] }));
    const any = <T>(of: readonly T[]) => of[Math.floor(Math.random() * of.length)]!;
    const rare = <T>(value: T, other: T) => (Math.random() < 0.06 ? other : value);
    const cases = Array.from({ length: 2_000 }, (_, i) => {
      // A small amount makes 100 % exactly, one cent less and one cent more all common.
      const gross = (1 + Math.floor(Math.random() * 40)) * rare(1, -1);
      const net = Math.random() < 0.6 ? Math.sign(gross) * (1 + Math.floor(Math.random() * Math.abs(gross))) : null;
      const lines = new Map<string, { project: string; line: string; basis: 'gross' | 'net'; cents: number }>();
      for (let n = 0; n < Math.floor(Math.random() * 4); n++) {
        const p = rare(any(projects.slice(0, 3)), any(projects));
        const line = any(Object.values(p.lines));
        lines.set(line, { project: p.projectId, line, basis: p === projects[0] ? 'gross' : p === projects[1] ? 'net' : any(['gross', 'net']), cents: rare(Math.sign(gross), -Math.sign(gross)) * (1 + Math.floor(Math.random() * Math.abs(gross) * 0.6)) });
      }
      return { n: i, payee: rare<string | null>(`E${i}`, null), reason: rare<string | null>('Grund', null), paid: rare<string | null>(any(['2026-03-01', '2026-06-01', '2026-12-01']), any([null, '2026-02-28', '2026-12-02'])), gross, net, draft: rare(false, true), shares: [...lines.values()] };
    });
    const tryCount = `create or replace function pg_temp.try_count(org uuid, c jsonb) returns table (n int, id uuid, ok boolean) language plpgsql as $$
      declare x jsonb; rid uuid; begin
        for x in select * from jsonb_array_elements(c) loop
          insert into receipt (organization_id, payee, reason, paid_on, amount_cents, net_cents, agent_draft) values (org, x->>'payee', x->>'reason', (x->>'paid')::date, (x->>'gross')::bigint, (x->>'net')::bigint, (x->>'draft')::boolean) returning receipt.id into rid;
          insert into allocation (organization_id, receipt_id, project_id, line_id, basis, cents) select org, rid, (s->>'project')::uuid, (s->>'line')::uuid, s->>'basis', (s->>'cents')::bigint from jsonb_array_elements(x->'shares') s;
          n := (x->>'n')::int; id := rid;
          begin update receipt set state = 'counted' where receipt.id = rid; set constraints all immediate; ok := true;
          exception when others then set constraints all deferred; ok := false; end;
          set constraints all deferred;
          return next;
        end loop; end $$`;
    // One connection, because the function is temporary.
    const rows = await db.connection().execute(async (c) => {
      await sql.raw(tryCount).execute(c);
      return (await sql<{ n: number; id: string; ok: boolean }>`select * from pg_temp.try_count(${org}::uuid, ${JSON.stringify(cases)}::jsonb)`.execute(c)).rows;
    });
    expect(rows).toHaveLength(2_000);
    const points = await pointsFor(db, org, rows.map((r) => r.id), '2027-01-01');
    const wrong = rows.filter((r) => counts(points.get(r.id)!) !== r.ok).map((r) => ({ case: cases[r.n], sql: r.ok, points: points.get(r.id)!.map((p) => p.code) }));
    expect(wrong.slice(0, 3)).toEqual([]);
    // Both answers and the 100 % rule occur often enough to mean something.
    expect(rows.filter((r) => r.ok).length).toBeGreaterThan(300);
    expect(cases.filter((c) => c.shares.length && !fits(c.shares as Share[], c.gross, c.net)).length).toBeGreaterThan(100);
  });
});

describe('the worked example', () => {
  it('counts by hand and by figuresOf the same, after both steps', async () => {
    for (const step of [1, 2] as const) {
      await reset(db);
      const { organizationId } = await office();
      const x = await addExample(db, organizationId, { step });
      const want = EXAMPLE_COUNTED[step];
      expect(await byLabel(x.bund.projectId)).toEqual({ '1 Personal': want.B1, '2 Honorare': want.B2, '3 Sachkosten': want.B3 });
      expect(await byLabel(x.stadt.projectId)).toEqual({ '1 Technik': want.S1, '2 Werbung': want.S2 });
      expect((await figuresOf(db, x.bund.projectId)).income).toBe(900_000);
      const open = [await openOf(db, x.bund.projectId), await openOf(db, x.stadt.projectId)];
      expect(open.map((o) => [o.receipts, [...o.lines.values()].sort()])).toEqual(step === 1 ? [[2, [23_990]], [3, [14_500, 24_000]]] : [[0, []], [0, []]]);
      // Settling again changes nothing: the rows of the fixture are what the engine would decide.
      expect(await db.transaction().execute((tx) => settle(tx, organizationId, Object.values(x.receipts)))).toEqual([]);
    }
  });

  it('is what saveReceipt makes of the same input', async () => {
    const actor = await office();
    const x = await addExample(db, actor.organizationId);
    await db.deleteFrom('receipt').where('credit_of', 'is not', null).execute();
    await db.deleteFrom('receipt').execute();
    const ids: Record<string, string> = {};
    for (const [no, r] of Object.entries(EXAMPLE_RECEIPTS)) {
      const saved = await inOneGo(db, (tx) => saveReceipt(tx, actor, {
        fields: { ownNo: no, payee: r.payee, reason: r.reason, invoiceOn: r.invoiceOn, paidOn: r.paidOn, amountCents: r.cents, ...(no === 'R09' ? { creditOf: ids.R04 } : {}) },
        shares: Object.entries(r.shares).map(([l, cents]) => ({ lineId: x.lines[l as 'B1'], basis: 'gross', cents })), allowExcess: true,
      }));
      ids[no] = saved.row.id;
      expect(saved.row.state, no).toBe(r.counts ? 'counted' : 'open');
    }
    expect(await byLabel(x.bund.projectId)).toEqual({ '1 Personal': 610_000, '2 Honorare': 238_000, '3 Sachkosten': 43_241 });
    const points = await pointsFor(db, actor.organizationId, Object.values(ids), '2027-02-01');
    expect(['R06', 'R07', 'R08', 'R10'].map((no) => points.get(ids[no]!)!.map((p) => p.code))).toEqual([['over', 'payment_proof'], ['payday', 'payment_proof'], ['outside', 'payment_proof'], ['duplicate', 'payment_proof']]);
    expect(points.get(ids.R06!)![0]!.cents).toBe(4_500);
  });
});

describe('saving a receipt', () => {
  const start = async () => {
    const actor = await office();
    const x = await addExample(db, actor.organizationId);
    const save = (s: Parameters<typeof saveReceipt>[2]) => inOneGo(db, (tx) => saveReceipt(tx, actor, s));
    const share = (line: keyof typeof x.lines, cents: number) => ({ lineId: x.lines[line], basis: 'gross' as const, cents });
    return { actor, x, save, share };
  };

  it('refuses more than 100 % on create, on the split and on a lower amount, and saves nothing', async () => {
    const { x, save, share } = await start();
    const before = await db.selectFrom('receipt').select((e) => e.fn.countAll<number>().as('n')).executeTakeFirstOrThrow();
    await expect(save({ fields: { amountCents: 10_000 }, shares: [share('B3', 6_000), share('S2', 4_001)] })).rejects.toMatchObject({ type: 'over-allocated', extra: { overCents: 1, basis: 'gross' } });
    await expect(save({ id: x.receipts.R04, fields: {}, shares: [share('B3', 35_700), share('S1', 83_301)] })).rejects.toMatchObject({ type: 'over-allocated', extra: { overCents: 1 } });
    await expect(save({ id: x.receipts.R04, fields: { amountCents: 118_999 } })).rejects.toMatchObject({ type: 'over-allocated', extra: { overCents: 1 } });
    await expect(save({ fields: { amountCents: 10_000 }, shares: [{ lineId: x.lines.B3, basis: 'gross', shareBp: 6_000 }, { lineId: x.lines.S2, basis: 'gross', shareBp: 4_001 }] })).rejects.toMatchObject({ type: 'over-allocated' });
    expect(await db.selectFrom('receipt').select((e) => e.fn.countAll<number>().as('n')).executeTakeFirstOrThrow()).toEqual(before);
    expect((await db.selectFrom('allocation').select('cents').where('receipt_id', '=', x.receipts.R04).orderBy('cents').execute()).map((a) => a.cents)).toEqual([35_700, 83_300]);
    // The excess of an import may stay while something else changes, and it may shrink, but not grow.
    expect((await save({ id: x.receipts.R06, fields: { note: 'geprüft' } })).row.state).toBe('open');
    await expect(save({ id: x.receipts.R06, fields: {}, shares: [share('B3', 8_990), share('S2', 4_501)] })).rejects.toMatchObject({ type: 'over-allocated' });
    expect((await save({ id: x.receipts.R06, fields: {}, shares: [share('B3', 8_990)] })).row.state).toBe('counted');
  });

  it('splits by parts to the cent, and changes only what differs', async () => {
    const { x, save } = await start();
    const parts = (a: number, b: number) => [{ lineId: x.lines.B3, basis: 'gross' as const, shareBp: a }, { lineId: x.lines.S2, basis: 'gross' as const, shareBp: b }];
    const { row } = await save({ fields: { amountCents: 10_001, payee: 'E', reason: 'G', paidOn: '2026-06-01', splitNote: 'nach Besuchern' }, shares: parts(3_000, 7_000) });
    expect(row.state).toBe('counted');
    const rows = () => db.selectFrom('allocation').select(['id', 'cents', 'share_bp']).where('receipt_id', '=', row.id).orderBy('cents').execute();
    const first = await rows();
    expect(first.map((a) => [a.cents, a.share_bp])).toEqual([[3_000, 3_000], [7_001, 7_000]]);
    const again = await save({ id: row.id, fields: {}, shares: parts(3_000, 7_000) });
    expect([await rows(), again.row.updated_at]).toEqual([first, row.updated_at]);
    await expect(save({ id: row.id, fields: {}, shares: [{ lineId: x.lines.B3, basis: 'net', shareBp: 5_000 }] })).rejects.toMatchObject({ type: 'invalid', extra: { errors: [{ field: 'netCents' }] } });
    await expect(save({ id: row.id, fields: {}, shares: [{ lineId: x.bund.lines.Zuwendung!, basis: 'gross', cents: 1 }] })).rejects.toMatchObject({ type: 'invalid' });
    await expect(save({ id: row.id, fields: {}, shares: [{ lineId: x.lines.B3, basis: 'gross', cents: 1 }, { lineId: x.lines.B3, basis: 'gross', cents: 1 }] })).rejects.toMatchObject({ type: 'invalid' });
  });

  it('a reason falls when what it was about changes, and only then', async () => {
    const { actor, x, save } = await start();
    const { decideReason, leaveOut, removeReceipt } = await import('../../src/server/vn/receipts.ts');
    await save({ id: x.receipts.R08, fields: { paidOn: '2026-02-27' } });
    const reason = await db.transaction().execute((tx) => decideReason(tx, actor, x.receipts.R08, 'period', x.bund.fundingId, 'Schreiben vom 12.02.'));
    expect([reason.row.state, reason.points.map((p) => p.code)]).toEqual(['counted', ['payment_proof']]);
    expect((await save({ id: x.receipts.R08, fields: { note: 'x', paymentProof: 'paper' } })).row.state).toBe('counted');
    expect((await save({ id: x.receipts.R08, fields: { amountCents: 15_001 } })).row.state).toBe('open');
    expect(await db.selectFrom('receipt_reason').selectAll().execute()).toEqual([]);

    // The twin: a reason lets R10 count; leaving R05 out makes it count too. Once it counts, R05 is the duplicate when it comes back.
    const left = await db.transaction().execute((tx) => leaveOut(tx, actor, x.receipts.R05, 'doppelt'));
    expect([left.row.state, left.changed.map((c) => [c.id, c.to])]).toEqual(['left_out', [[x.receipts.R10, 'counted']]]);
    const back = await db.transaction().execute((tx) => leaveOut(tx, actor, x.receipts.R05, null));
    expect([back.row.state, await state(x.receipts.R10)]).toEqual(['open', 'counted']);
    await db.transaction().execute((tx) => removeReceipt(tx, actor, x.receipts.R05));
    expect(await state(x.receipts.R10)).toBe('counted');
    await expect(db.transaction().execute((tx) => removeReceipt(tx, actor, x.receipts.R04))).rejects.toMatchObject({ type: 'conflict' });
  });

  it('two people who save at once never get past 100 %, and equal receipts see each other', async () => {
    const { x, save, share } = await start();
    const { row } = await save({ fields: { amountCents: 10_000, payee: 'E', reason: 'G', paidOn: '2026-06-01' } });
    const both = await Promise.allSettled([save({ id: row.id, fields: {}, shares: [share('B3', 10_000)] }), save({ id: row.id, fields: {}, shares: [share('S2', 10_000)] })]);
    expect(both.map((b) => b.status)).toEqual(['fulfilled', 'fulfilled']);
    expect((await db.selectFrom('allocation').select('cents').where('receipt_id', '=', row.id).execute()).reduce((n, a) => n + a.cents, 0)).toBe(10_000);
    const twins = await Promise.all([1, 2, 3].map(() => save({ fields: { amountCents: 777, payee: 'Zwilling', reason: 'G', paidOn: '2026-06-02' }, shares: [{ lineId: x.lines.B3, basis: 'gross', cents: 777 }] })));
    expect((await Promise.all(twins.map((t) => state(t.row.id)))).sort()).toEqual(['counted', 'open', 'open']);
  });

  it('a change to the project settles its receipts and names those that opened', async () => {
    const { actor, x } = await start();
    const shorter = await db.transaction().execute(async (tx) => {
      await addConditionTo(tx, x.organizationId, x.bund.fundingId, x.bund.letterId, { from: '2026-04-01', to: '2026-12-31' });
      return settleProject(tx, actor.organizationId, x.bund.projectId);
    });
    expect(shorter.reopened).toEqual([{ receiptId: x.receipts.R01, ownNo: 'R01', codes: ['outside'] }]);
    // A second funder without a period: nothing counts there any more, and the answer names each receipt with its reason.
    const all = await db.transaction().execute(async (tx) => {
      await addFunding(tx, x.organizationId, x.bund.projectId, { funder: 'Stiftung Beispiel', funderKind: 'foundation' });
      return settleProject(tx, actor.organizationId, x.bund.projectId);
    });
    expect(all.reopened.map((r) => [r.ownNo, r.codes]).sort()).toEqual([['R02', ['period_missing']], ['R03', ['period_missing']], ['R04', ['period_missing']], ['R05', ['period_missing']], ['R09', ['period_missing']]]);
    expect((await figuresOf(db, x.bund.projectId)).expenses).toBe(0);
  });

  it('a payment of tomorrow counts on its day', async () => {
    const { actor, x, save, share } = await start();
    const today = (await sql<{ d: string }>`select (now() at time zone 'Europe/Berlin')::date as d`.execute(db)).rows[0]!.d;
    await db.transaction().execute((tx) => addConditionTo(tx, x.organizationId, x.bund.fundingId, x.bund.letterId, { from: '2026-03-01', to: '2099-12-31' }));
    const { row, points } = await save({ fields: { amountCents: 100, payee: 'E', reason: 'G', paidOn: '2099-01-01', paymentProof: 'paper' }, shares: [share('B3', 100)] });
    expect([row.state, points.map((p) => p.code)]).toEqual(['open', ['future']]);
    await db.updateTable('receipt').set({ paid_on: today }).where('id', '=', row.id).execute();
    expect(await settleDue(db)).toBeGreaterThanOrEqual(1);
    expect(await state(row.id)).toBe('counted');
    expect(actor.organizationId).toBe(x.organizationId);
  });

  it('keeps staff costs out of the log, and writes who changed what', async () => {
    const { x, save } = await start();
    await save({ id: x.receipts.R01, fields: { reason: 'Gehalt geändert', amountCents: 300_001 } });
    await save({ id: x.receipts.R03, fields: { reason: 'Honorar geändert' } });
    const log = await db.selectFrom('audit_event').select(['entity_id', 'diff']).where('action', '=', 'receipt.updated').orderBy('id').execute();
    expect(log.map((l) => l.diff)).toEqual([{ fields: ['reason', 'amountCents'] }, { reason: ['Honorar Workshopleitung', 'Honorar geändert'] }]);
  });

  it('income goes to a line for income of the same project', async () => {
    const { actor, x } = await start();
    const fields = { projectId: x.bund.projectId, lineId: x.bund.lines.Zuwendung!, fundingId: x.bund.fundingId, receivedOn: '2026-07-01', cents: -5_000, payer: 'Bundesamt Beispiel', reason: 'Rückzahlung' };
    const row = await db.transaction().execute((tx) => saveIncome(tx, actor, { fields }));
    expect((await figuresOf(db, x.bund.projectId)).income).toBe(895_000);
    for (const wrong of [{ lineId: x.lines.B1 }, { lineId: x.stadt.lines.Zuwendung! }, { fundingId: x.stadt.fundingId }]) await expect(db.transaction().execute((tx) => saveIncome(tx, actor, { id: row.id, fields: wrong }))).rejects.toThrow();
    expect((await db.transaction().execute((tx) => saveIncome(tx, actor, { id: row.id, fields: { cents: -4_000 } }))).cents).toBe(-4_000);
  });

  it('a receipt without shares counts nowhere', async () => {
    const actor = await office();
    const id = await addReceipt(db, actor.organizationId, { amount_cents: 100, payee: 'E', reason: 'G', paid_on: '2026-01-01' });
    expect((await pointsFor(db, actor.organizationId, [id], '2026-06-01')).get(id)!.map((p) => p.code)).toEqual(['unassigned', 'payment_proof']);
  });
});

const addConditionTo = (tx: typeof db, org: string, fundingId: string, letterId: string, period: { from: string; to: string }) => addCondition(tx, org, fundingId, letterId, 'period', period);
