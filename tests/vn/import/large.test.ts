import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { ImportPreview } from '../../../src/shared/vn/imports.ts';
import { reset, testApp } from '../../helpers.ts';
import { addProject, vnOrg, type VnOrg } from '../fixtures.ts';
import { xlsx } from './files.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
let o: VnOrg;
beforeAll(async () => {
  await reset(ctx.db);
  o = await vnOrg(ctx);
  await addProject(ctx.db, o.organizationId, { name: 'Jahr', conditions: { period: { from: '2026-01-01', to: '2026-12-31' } }, lines: [{ label: '1 Eins', cents: 1_000_000 }, { label: '2 Zwei', cents: 1_000_000 }] });
});

/** The largest file the limits let through. The bounds are generous, for a busy machine; the measured times are printed. */
it('almost 5,000 receipts with two shares: read, look, take over, take back', async () => {
  const file = xlsx({ Liste: [['Beleg', 'Empfänger', 'Zahlung am', 'Zweck', 'Betrag', '1 Eins', '2 Zwei'], ...Array.from({ length: 4_990 }, (_, i) => [`G${i}`, `Firma ${i % 700}`, `${(i % 28) + 1}.${(i % 12) + 1}.2026`, 'Material', 10 + (i % 90), 4, 6 + (i % 90)])] });
  const times: Record<string, number> = {};
  const timed = async <T>(name: string, work: () => Promise<T>) => { const t = performance.now(); const r = await work(); times[name] = Math.round(performance.now() - t); return r; };
  const sent = await timed('read', () => ctx.app.inject({ method: 'POST', url: '/api/v1/imports', headers: { cookie: o.cookies.staff, 'content-type': 'application/octet-stream', 'x-file-name': 'gross.xlsx' }, payload: file }));
  expect(sent.statusCode, sent.body.slice(0, 300)).toBe(201);
  const run = sent.json() as ImportPreview;
  expect(run.counts).toMatchObject({ new: 4_990 });
  await timed('one page of rows', () => o.as('staff').get(`/imports/${run.id}/rows?limit=50&cursor=4000`));
  // What autovacuum does at a bad moment: statistics that do not see the receipts of the running transaction.
  const analyzed = new Promise((r) => setTimeout(r, 500)).then(() => sql`analyze receipt, allocation`.execute(ctx.db));
  const done = await timed('commit', () => o.as('staff').post(`/imports/${run.id}/commit`, { expected: run.counts }));
  expect(done.status, JSON.stringify(done.body).slice(0, 300)).toBe(200);
  await analyzed;
  const sums = await ctx.db.selectFrom('allocation as a').innerJoin('receipt as r', 'r.id', 'a.receipt_id').select((eb) => eb.fn.sum<number>('a.cents').as('n')).where('r.state', '=', 'counted').executeTakeFirstOrThrow();
  expect(Number(sums.n)).toBe(run.effect.reduce((n, e) => n + e.countedCents, 0));
  const undone = await timed('undo', () => o.as('staff').post(`/imports/${run.id}/undo`, {}));
  expect(undone.status, JSON.stringify(undone.body).slice(0, 300)).toBe(200);
  expect(await ctx.db.selectFrom('receipt').select('id').execute()).toEqual([]);
  console.log('4,990 receipts, in ms:', times);
  for (const [name, ms] of Object.entries(times)) expect(ms, name).toBeLessThan(name === 'commit' || name === 'undo' ? 180_000 : 30_000);
}, 420_000);
