import type { ProjectFacts } from '../../shared/vn/facts.ts';
import type { Db } from '../db.ts';
import { notFound } from '../http/problem.ts';
import { conditionsOfAll } from './conditions.ts';
import { figuresOf, openOf, unassignedOf } from './figures.ts';

/** What the rules of a project rest on (shared/vn/facts.ts). Sums come from figuresOf, so budget, deadlines and proof say the same. */
export async function projectFacts(db: Db, organizationId: string, projectId: string): Promise<ProjectFacts> {
  const p = await db.selectFrom('project').selectAll().where('id', '=', projectId).where('organization_id', '=', organizationId).executeTakeFirst();
  if (!p) throw notFound('Vorhaben');
  const fundings = await db.selectFrom('funding').selectAll().where('project_id', '=', projectId).orderBy('id').execute();
  const ids = fundings.map((f) => f.id);
  const conditions = await conditionsOfAll(db, ids);
  const filed = ids.length ? await db.selectFrom('proof').select(['funding_id', 'kind', 'from_on', 'to_on', 'filed_on']).where('funding_id', 'in', ids).where('filed_on', 'is not', null).orderBy('filed_on').execute() : [];
  const plan = await db.selectFrom('plan_version').select(['id', 'version', 'approved_on']).where('project_id', '=', projectId).orderBy('version', 'desc').limit(1).executeTakeFirst();
  const amounts = plan ? await db.selectFrom('plan_amount').select(['line_id', 'cents']).where('plan_version_id', '=', plan.id).execute() : [];
  const figures = await figuresOf(db, projectId);
  const open = await openOf(db, projectId);
  const unassigned = await unassignedOf(db, organizationId, projectId);
  const incomes = await db.selectFrom('income as i').innerJoin('budget_line as l', 'l.id', 'i.line_id').select(['i.id', 'i.funding_id', 'i.received_on', 'i.cents', 'i.spent_on', 'l.source']).where('i.project_id', '=', projectId).orderBy('i.received_on').orderBy('i.id').execute();
  const receipts = await db.selectFrom('receipt').select(['id', 'paid_on', 'invoice_on', 'object_until', 'state']).where('id', 'in', db.selectFrom('allocation').select('receipt_id').where('project_id', '=', projectId)).execute();
  const days = [...receipts.flatMap((r) => [r.paid_on, r.invoice_on]), ...incomes.map((i) => i.received_on)].filter((d): d is string => !!d).sort();
  return {
    id: p.id, name: p.name, vatBasis: p.vat_basis, completedOn: p.completed_on,
    fundings: fundings.map((f) => ({
      id: f.id, funder: f.funder, funderKind: f.funder_kind, reference: f.reference, financing: f.financing, amountCents: f.amount_cents, conditions: conditions.get(f.id)!,
      filed: filed.filter((x) => x.funding_id === f.id).map((x) => ({ kind: x.kind, from: x.from_on, to: x.to_on, filedOn: x.filed_on! })),
    })),
    plan: plan ? { id: plan.id, version: plan.version, approvedOn: plan.approved_on } : null,
    lines: figures.lines.map((l) => ({ id: l.id, kind: l.kind, label: l.label, position: l.position, source: l.source, approvedCents: amounts.find((a) => a.line_id === l.id)?.cents ?? null, countedCents: l.cents, openCents: open.lines.get(l.id) ?? 0 })),
    openReceipts: open.receipts, unassigned: { receipts: unassigned.receipts, cents: unassigned.cents }, openCreditCents: open.creditCents + unassigned.creditCents,
    expenses: figures.rows.filter((r) => r.side === 'expense').map((r) => ({ paidOn: r.day, cents: r.cents })).sort((a, b) => a.paidOn.localeCompare(b.paidOn)),
    incomes: incomes.map((i) => ({ id: i.id, fundingId: i.funding_id, grant: i.funding_id !== null || i.source === 'grant', receivedOn: i.received_on, cents: i.cents, spentOn: i.spent_on })),
    objects: receipts.filter((r) => r.object_until && r.state === 'counted').map((r) => ({ receiptId: r.id, until: r.object_until! })),
    lastDay: days.at(-1) ?? null,
  };
}
