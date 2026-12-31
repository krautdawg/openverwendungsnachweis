import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { idParams } from '../../../shared/vn/common.ts';
import { confirmed } from '../../../shared/vn/conditions.ts';
import { inventory, objectState, type Inventory } from '../../../shared/vn/proofs.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { sendFile } from '../../http/upload.ts';
import { sendCsv } from '../../pdf/vn/csv.ts';
import { limitWords, renderInventory } from '../../pdf/vn/inventory.ts';
import type { Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';
import { hidesStaff, openProject } from '../../vn/access.ts';
import { conditionsOfAll } from '../../vn/conditions.ts';
import { billsOf, boughtWith } from '../../vn/proofs.ts';

/** List of things bought (design §2 and §3.5, lane l4). */
const tags = ['proofs'];

/** Things bought with counted receipts, one entry per bill: instalments of one bill are one purchase. A bill nobody answered for is listed only when it may be above a recorded limit. */
async function inventoryOf(db: Db, actor: Actor, projectId: string): Promise<Inventory> {
  const { vat_basis: vat } = await db.selectFrom('project').select('vat_basis').where('id', '=', projectId).executeTakeFirstOrThrow();
  const fundings = await db.selectFrom('funding').select(['id', 'funder']).where('project_id', '=', projectId).orderBy('id').execute();
  const conditions = await conditionsOfAll(db, fundings.map((f) => f.id));
  const receipts = await db.selectFrom('receipt').selectAll().where('id', 'in', db.selectFrom('allocation').select('receipt_id').where('project_id', '=', projectId)).where('state', '=', 'counted').where('amount_cents', '>', 0).orderBy('paid_on').orderBy('id').execute();
  const items: Inventory['items'] = [];
  for (const paid of billsOf(receipts)) {
    const r = paid[0]!;
    const first = <T>(of: (x: typeof r) => T | null) => paid.map(of).find((v) => v !== null) ?? null;
    const bought = boughtWith(paid);
    const { count } = bought;
    const perFunding = fundings.map((f) => {
      const limit = confirmed(conditions.get(f.id)!, 'inventory');
      return { fundingId: f.id, funder: f.funder, ...objectState(bought, limit, vat), limitCents: limit?.overCents ?? null };
    });
    if (count === 0 || (count === null && (r.kind === 'staff' || !perFunding.some((f) => f.limitCents !== null && f.state !== 'inside')))) continue;
    items.push(r.kind === 'staff' && hidesStaff(actor)
      ? { receiptId: r.id, withheld: 'staff', what: null, payee: null, boughtOn: null, count: null, valueCents: null, eachCents: null, place: null, until: null, perFunding: [] }
      : { receiptId: r.id, withheld: null, what: r.reason, payee: r.payee, boughtOn: r.invoice_on ?? r.paid_on, count, valueCents: bought.grossCents, eachCents: count ? Math.round(bought.grossCents / count) : null, place: first((x) => x.object_place), until: first((x) => x.object_until), perFunding });
  }
  return { projectId, items };
}

export const inventoryRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/projects/:id/inventory', { schema: { tags, summary: 'Inventarliste: Gegenstände mit Wert, Ort und Zweckbindung', params: idParams, response: { 200: inventory } } }, async (req) => {
    const actor = requireActor(req);
    await openProject(db, actor, req.params.id);
    return inventoryOf(db, actor, req.params.id);
  });

  app.get('/projects/:id/inventory.pdf', { schema: { tags, summary: 'Inventarliste als PDF', params: idParams } }, async (req, reply) => {
    const actor = requireActor(req);
    const p = await openProject(db, actor, req.params.id);
    const org = await db.selectFrom('organization').select(['name', 'is_demo']).where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const { items } = await inventoryOf(db, actor, p.id);
    const bytes = await renderInventory({ demo: org.is_demo, sender: org.name, project: p.name, items: items.filter((i) => !i.withheld), today: await orgToday(db, actor.organizationId) });
    return sendFile(reply, { name: `Inventarliste ${p.name}.pdf`.replace(/[\\/:*?"<>|]/g, '-'), mime_type: 'application/pdf' }, bytes);
  });

  app.get('/projects/:id/inventory.csv', { schema: { tags, summary: 'Inventarliste als CSV', params: idParams } }, async (req, reply) => {
    const actor = requireActor(req);
    const p = await openProject(db, actor, req.params.id);
    const { items } = await inventoryOf(db, actor, p.id);
    return sendCsv(reply, `Inventarliste ${p.name}.csv`, [
      ['Gekauft', 'Gegenstand', 'Verkäufer', 'Stück', 'Wert mit Umsatzsteuer', 'Standort', 'Bindung bis', 'Wertgrenze'],
      ...items.filter((i) => !i.withheld).map((i) => [i.boughtOn && { date: i.boughtOn }, i.what, i.payee, i.count, i.valueCents === null ? null : { cents: i.valueCents }, i.place, i.until && { date: i.until }, limitWords(i).join('; ')]),
    ]);
  });
};
