import type { Selectable } from 'kysely';
import type { z } from 'zod';
import { normalise } from '../../shared/vn/common.ts';
import { confirmed, type ConditionKey, type ConditionValue } from '../../shared/vn/conditions.ts';
import { shiftOf, type Shift } from '../../shared/vn/budget.ts';
import { formatDate, todayIn } from '../../shared/dates.ts';
import type { Point } from '../../shared/vn/points.ts';
import { objectState, type Bought, type notice, type NOTICES, type Proof, type filedInput, type proofInput, type proofPatch, type ProofRow as ProofRowDto } from '../../shared/vn/proofs.ts';
import { audit } from '../audit.ts';
import { config } from '../config.ts';
import type { Db, FundingTable, ProofTable, ReceiptTable } from '../db.ts';
import { dropFile, sha256Of } from '../files/store.ts';
import { versionOf } from '../http/concurrency.ts';
import { Problem } from '../http/problem.ts';
import { renderProof } from '../pdf/vn/proof.ts';
import { proofSheet, XLSX } from '../pdf/vn/sheet.ts';
import { documentName, money } from '../pdf/vn/words.ts';
import { can, isAgent, type Actor } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { hidesStaff, notFuture, seesNames } from './access.ts';
import { conditionsOfAll } from './conditions.ts';
import { figuresOf, openOf, unassignedOf, type FigureLine, type FigureRow } from './figures.ts';
import { storeGrantFile } from './files.ts';
import { projectFacts } from './projectFacts.ts';
import { creditsElsewhere, pointsFor, pointsHere } from './receipts.ts';
import { field, REFUSALS } from './refusals.ts';

/**
 * Proofs of use (design §3.6). `loadProof` builds one model, live for a draft and from the copied rows for a frozen proof;
 * the page, the PDF, the XLSX, the CSV and freezing all read it, so they cannot say different things.
 */
type Row = Selectable<ProofTable>;
type Receipt = Selectable<ReceiptTable>;
type Notice = z.infer<typeof notice>;

export interface ModelRow extends FigureRow { note: string | null }
export interface ModelLine { id: string; kind: FigureLine['kind']; label: string; source: FigureLine['source']; plannedCents: number | null; actualCents: number; explanation: string | null; open: boolean }
export interface OpenReceipt { receiptId: string; ownNo: string | null; staff: boolean; points: Point[] }
export interface LeftOut { ownNo: string | null; staff: boolean; payee: string | null; purpose: string | null; paidOn: string | null; cents: number; why: string }
export interface ProofModel {
  proof: Row;
  funding: Selectable<FundingTable>;
  project: { id: string; name: string; vatBasis: 'gross' | 'net' | 'mixed' | null };
  sender: { name: string; street: string | null; postalCode: string | null; city: string | null };
  demo: boolean;
  from: string;
  to: string;
  /** Day of the notice. */
  letterOn: string | null;
  layout: { kind: 'own' | 'form' | 'portal'; name: string | null; list: boolean };
  plan: { id: string; version: number; approvedOn: string } | null;
  lines: ModelLine[];
  rows: ModelRow[];
  expenses: number;
  income: number;
  /** Everything below is empty for a frozen proof. */
  shift: Shift | null;
  points: OpenReceipt[];
  notices: Notice[];
  leftOut: LeftOut[];
  /** SHA-256 of the figures and texts; becomes the check sum of the frozen proof. */
  hash: string;
}

const inside = (day: string | null, from: string, to: string) => !!day && day >= from && day <= to;

/** Counted payments, one entry per bill: the same payee and number are instalments of one purchase, whether or not somebody entered its total. */
export function billsOf(receipts: readonly Receipt[]): Receipt[][] {
  const paid = receipts.filter((r) => r.state === 'counted' && r.amount_cents > 0);
  return [...Map.groupBy(paid, (r) => (r.invoice_no ? `${normalise(r.payee)}|${normalise(r.invoice_no)}` : r.id)).values()];
}
/** What a bill says as a whole. Without its total, what was paid on it so far is the least it can be. */
export function boughtWith(bill: readonly Pick<Receipt, 'amount_cents' | 'net_cents' | 'invoice_cents' | 'object_count'>[]): Bought {
  const paid = bill.reduce((n, r) => n + r.amount_cents, 0);
  const grossCents = Math.max(paid, ...bill.map((r) => r.invoice_cents ?? 0));
  // A net part of one instalment says nothing about the net value of the whole bill.
  const netCents = paid === grossCents && bill.every((r) => r.net_cents !== null) ? bill.reduce((n, r) => n + r.net_cents!, 0) : null;
  return { grossCents, netCents, count: bill.find((r) => r.object_count !== null)?.object_count ?? null };
}

/** The layout the notice asked for: as it is confirmed now, or as it was when the proof was frozen (rules are only ever replaced). */
async function layoutOf(db: Db, fundingId: string, at: Date | null): Promise<ProofModel['layout'] & { known: boolean }> {
  let q = db.selectFrom('funding_condition').select('value').where('funding_id', '=', fundingId).where('key', '=', 'layout');
  q = at ? q.where('confirmed_at', '<=', at).where((eb) => eb.or([eb('replaced_at', 'is', null), eb('replaced_at', '>', at)])) : q.where('confirmed_at', 'is not', null).where('replaced_at', 'is', null);
  const v = (await q.orderBy('created_at', 'desc').limit(1).executeTakeFirst())?.value as ConditionValue<'layout'> | undefined;
  return { kind: v?.kind ?? 'own', name: v?.name ?? null, list: v?.list ?? true, known: !!v };
}

/** What the list says beside a share: the key of a split, a part payment, why a day outside the period counts, and why the proof of payment is missing. Other projects stay unnamed. */
async function notesOf(db: Db, projectId: string, funding: { id: string; period: { from: string; to: string } | null }, rows: readonly FigureRow[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.flatMap((r) => (r.receiptId ? [r.receiptId] : [])))];
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const notes = new Map((await db.selectFrom('receipt').select(['id', 'split_note']).where('id', 'in', ids).execute()).map((r) => [r.id, r.split_note]));
  const shares = await db.selectFrom('allocation').select(['receipt_id', 'project_id', 'line_id', 'cents', 'share_bp']).where('receipt_id', 'in', ids).execute();
  const given = await db.selectFrom('receipt_reason').select(['receipt_id', 'rule', 'reason']).where('receipt_id', 'in', ids).where((eb) => eb.or([eb('funding_id', '=', funding.id), eb('rule', '=', 'payment')])).execute();
  const reasons = new Map(given.filter((r) => r.rule === 'period').map((r) => [r.receipt_id, r.reason]));
  const unproven = new Map(given.filter((r) => r.rule === 'payment').map((r) => [r.receipt_id, r.reason]));
  for (const r of rows) {
    if (!r.receiptId) continue;
    const of = shares.filter((s) => s.receipt_id === r.receiptId);
    const bp = of.find((s) => s.line_id === r.lineId)?.share_bp;
    const elsewhere = of.filter((s) => s.project_id !== projectId).reduce((n, s) => n + s.cents, 0);
    const parts = [
      ...(r.basis === 'net' ? ['ohne Umsatzsteuer'] : []),
      ...(bp && bp < 10_000 ? [`Anteil ${(bp / 100).toLocaleString('de-DE')} %`] : []),
      ...(elsewhere ? [`${money(elsewhere)} anderswo zugeordnet`] : []),
      ...(notes.get(r.receiptId) ? [`Schlüssel: ${notes.get(r.receiptId)}`] : []),
      ...(r.invoiceCents !== null && r.invoiceCents !== r.paymentCents ? [`Teilzahlung, Rechnung über ${money(r.invoiceCents)}`] : []),
      // Another funder of the same project may have a longer period: there the day is no exception.
      ...(reasons.has(r.receiptId) && funding.period && !inside(r.day, funding.period.from, funding.period.to) ? [`Zahltag außerhalb des Zeitraums: ${reasons.get(r.receiptId)}`] : []),
      ...(unproven.has(r.receiptId) ? [`Zahlungsnachweis fehlt: ${unproven.get(r.receiptId)}`] : []),
    ];
    if (parts.length) out.set(`${r.receiptId}:${r.lineId}`, parts.join('; '));
  }
  return out;
}

/** The copied rows of a frozen proof, in the order they were frozen in. */
async function frozenRows(db: Db, proofId: string): Promise<ModelRow[]> {
  const rows = await db.selectFrom('proof_row as x').innerJoin('budget_line as l', 'l.id', 'x.line_id').leftJoin('receipt as r', 'r.id', 'x.receipt_id')
    .select(['x.side', 'x.receipt_id as receiptId', 'x.income_id as incomeId', 'x.line_id as lineId', 'x.day', 'x.party', 'x.reason', 'x.own_no as ownNo', 'x.invoice_no as invoiceNo', 'x.invoice_on as invoiceOn', 'x.payment_cents as paymentCents', 'x.net_cents as netCents',
      'x.invoice_cents as invoiceCents', 'x.basis', 'x.cents', 'x.note', 'r.kind'])
    .where('x.proof_id', '=', proofId).orderBy('l.kind').orderBy('l.position').orderBy('l.id').orderBy('x.position').execute();
  return rows.map(({ kind, ...r }) => ({ ...r, staff: kind === 'staff' }));
}

/** Arrays in a fixed order: the same content always gives the same check sum. */
const hashOf = (m: Omit<ProofModel, 'hash'>) => sha256Of(Buffer.from(JSON.stringify([
  1, m.funding.id, m.proof.kind, m.from, m.to, m.proof.version, m.layout.kind, m.layout.name, m.layout.list, m.plan?.id ?? null,
  m.lines.map((l) => [l.id, l.label, l.plannedCents, l.actualCents, l.explanation]),
  m.rows.map((r) => [r.side, r.receiptId, r.incomeId, r.lineId, r.day, r.party, r.reason, r.ownNo, r.invoiceNo, r.invoiceOn, r.paymentCents, r.netCents, r.invoiceCents, r.basis, r.cents, r.note]),
  m.proof.report ?? '',
])));

export async function loadProof(db: Db, proof: Row, funding: Selectable<FundingTable>): Promise<ProofModel> {
  const org = await db.selectFrom('organization').select(['name', 'street', 'postal_code', 'city', 'is_demo', 'time_zone']).where('id', '=', proof.organization_id).executeTakeFirstOrThrow();
  const facts = await projectFacts(db, proof.organization_id, funding.project_id);
  const own = facts.fundings.find((f) => f.id === funding.id)!;
  const { known, ...layout } = await layoutOf(db, funding.id, proof.frozen_at);
  const letter = await db.selectFrom('funding_letter').select('letter_on').where('funding_id', '=', funding.id).where('kind', '=', 'notice').orderBy('letter_on').limit(1).executeTakeFirst();
  const period = confirmed(own.conditions, 'period');
  const interim = proof.kind === 'interim';
  const frozen = proof.frozen_at !== null;
  // The final proof follows the confirmed period until it is frozen.
  const { from, to } = !interim && !frozen && period ? period : { from: proof.from_on, to: proof.to_on };
  const base = {
    proof, funding, project: { id: facts.id, name: facts.name, vatBasis: facts.vatBasis }, demo: config.demoMode || org.is_demo,
    sender: { name: org.name, street: org.street, postalCode: org.postal_code, city: org.city }, from, to, letterOn: letter?.letter_on ?? null, layout,
  };
  const explained = (id: string) => proof.explanations[id]?.trim() || null;
  const sum = (rows: readonly FigureRow[], test: (r: FigureRow) => boolean) => rows.reduce((n, r) => (test(r) ? n + r.cents : n), 0);

  const planId = frozen ? proof.plan_version_id : (facts.plan?.id ?? null);
  const plan = planId ? await db.selectFrom('plan_version').select(['id', 'version', 'approved_on as approvedOn']).where('id', '=', planId).executeTakeFirstOrThrow() : null;
  const amounts = new Map(planId ? (await db.selectFrom('plan_amount').select(['line_id', 'cents']).where('plan_version_id', '=', planId).execute()).map((a) => [a.line_id, a.cents]) : []);
  const open = frozen ? null : await openOf(db, facts.id);
  const live = frozen ? null : await figuresOf(db, facts.id, interim ? from : null, interim ? to : null);
  const notes = live && (await notesOf(db, facts.id, { id: funding.id, period }, live.rows));
  const rows: ModelRow[] = live ? live.rows.map((r) => ({ ...r, note: notes!.get(`${r.receiptId}:${r.lineId}`) ?? null })) : await frozenRows(db, proof.id);
  const lines: ModelLine[] = facts.lines
    .map((l) => ({ id: l.id, kind: l.kind, label: l.label, source: l.source, plannedCents: amounts.get(l.id) ?? null, actualCents: sum(rows, (r) => r.lineId === l.id), explanation: explained(l.id), open: !!open?.lines.has(l.id) }))
    .filter((l) => l.plannedCents !== null || rows.some((r) => r.lineId === l.id));
  const model = { ...base, plan, lines, rows, expenses: sum(rows, (r) => r.side === 'expense'), income: sum(rows, (r) => r.side === 'income'), shift: null, points: [], notices: [], leftOut: [] };
  if (frozen) return { ...model, hash: proof.sha256! };

  const today = todayIn(org.time_zone);
  const receipts = await db.selectFrom('receipt').selectAll().where('id', 'in', db.selectFrom('allocation').select('receipt_id').where('project_id', '=', facts.id)).orderBy('own_no', (o) => o.asc().nullsLast()).orderBy('id').execute();
  // A receipt without a day of payment may belong to any year.
  const here = interim ? receipts.filter((r) => !r.paid_on || inside(r.paid_on, from, to)) : receipts;
  // A credit note that is assigned elsewhere or nowhere still lowers what was spent here.
  const creditIds = await creditsElsewhere(db, facts.id);
  const credits = creditIds.length ? (await db.selectFrom('receipt').selectAll().where('id', 'in', creditIds).orderBy('own_no', (o) => o.asc().nullsLast()).orderBy('id').execute()).filter((r) => !interim || !r.paid_on || inside(r.paid_on, from, to)) : [];
  const points = await pointsFor(db, proof.organization_id, [...here, ...credits].map((r) => r.id), today);
  const shares = await db.selectFrom('allocation').select(['receipt_id', 'cents']).where('project_id', '=', facts.id).execute();
  const shift = interim ? null : shiftOf(facts, funding.id, today);
  const full = {
    ...model, shift,
    points: [...here, ...credits].flatMap((r) => {
      // Class B of another project does not hold up this proof; an undecided receipt does, whatever the reason.
      const of = credits.includes(r) ? pointsHere(points.get(r.id)!, facts.id) : points.get(r.id)!.filter((p) => p.class === 'A' || !p.projectId || p.projectId === facts.id);
      return of.length ? [{ receiptId: r.id, ownNo: r.own_no, staff: r.kind === 'staff', points: of }] : [];
    }),
    notices: noticesOf({ model, shift, known, conditions: own.conditions, vatBasis: facts.vatBasis, period: period ?? { from, to }, receipts: here.filter((r) => r.state === 'counted'), bills: billsOf(receipts), unassigned: await unassignedOf(db, proof.organization_id, facts.id, interim ? from : null, interim ? to : null) }),
    leftOut: here.filter((r) => r.state === 'left_out').map((r) => ({
      ownNo: r.own_no, staff: r.kind === 'staff', payee: r.payee, purpose: r.reason, paidOn: r.paid_on, cents: shares.filter((s) => s.receipt_id === r.id).reduce((n, s) => n + s.cents, 0), why: r.left_out_reason!,
    })),
  };
  return { ...full, hash: hashOf(full) };
}

/** What a person has to read before freezing (class C). The key holds the facts: when they change, the tick is gone. */
function noticesOf({ model, shift, known, conditions, vatBasis, period, receipts, bills, unassigned }: {
  model: Omit<ProofModel, 'hash'>; shift: Shift | null; known: boolean; conditions: Parameters<typeof confirmed>[0]; vatBasis: ProofModel['project']['vatBasis']; period: { from: string; to: string }; receipts: Receipt[]; bills: Receipt[][]; unassigned: { receipts: number; cents: number };
}): Notice[] {
  const out: Notice[] = [];
  const add = (code: (typeof NOTICES)[number], facts: Notice['facts'], id: { receiptId?: string; lineId?: string } = {}) => {
    const receiptId = id.receiptId ?? null;
    const lineId = id.lineId ?? null;
    out.push({ key: `${code}:${receiptId ?? lineId ?? ''}:${sha256Of(Buffer.from(JSON.stringify(facts))).slice(0, 12)}`, code, receiptId, lineId, facts });
  };
  const limit = confirmed(conditions, 'inventory');
  if (unassigned.receipts) add('unassigned', { count: unassigned.receipts, cents: unassigned.cents });
  if (shift && shift.state !== 'inside') add('shift', { state: shift.state, missing: shift.missing.join(','), overCents: shift.overCents, uncoveredCents: shift.uncoveredCents });
  for (const [key, c] of Object.entries(conditions) as [ConditionKey, (typeof conditions)[ConditionKey]][]) if (c.state === 'unconfirmed') add('unconfirmed', { rule: key, state: 'unconfirmed' });
  // Two gaps change this very document: whether a list is wanted, and what belongs into the inventory list.
  if (!known && conditions.layout.state === 'missing') add('unconfirmed', { rule: 'layout', state: 'missing' });
  if (conditions.inventory.state === 'missing' && receipts.some((r) => r.kind !== 'staff' && r.amount_cents > 0 && r.object_count !== 0)) add('unconfirmed', { rule: 'inventory', state: 'missing' });
  if (model.proof.kind === 'final') {
    if (model.income !== model.expenses) add('difference', { cents: model.income - model.expenses });
    for (const l of model.lines) if (l.kind === 'income' && l.plannedCents !== null && l.actualCents < l.plannedCents) add('income_below', { label: l.label, plannedCents: l.plannedCents, actualCents: l.actualCents }, { lineId: l.id });
  }
  for (const bill of bills) {
    const r = bill.find((x) => receipts.includes(x));
    const bought = boughtWith(bill);
    if (limit && r && r.kind !== 'staff' && bought.count !== 0 && objectState(bought, limit, vatBasis).state === 'unknown') add('object_value', { ownNo: r.own_no, cents: bought.grossCents, limitCents: limit.overCents }, { receiptId: r.id });
  }
  for (const r of receipts) {
    const say = (code: (typeof NOTICES)[number], facts: Notice['facts']) => add(code, { ownNo: r.own_no, ...facts }, { receiptId: r.id });
    if (!r.invoice_on && r.kind !== 'staff') say('invoice_day', {});
    const early = [r.invoice_on, r.service_from].filter((d): d is string => !!d && d < period.from).sort()[0];
    if (early) say('before_start', { day: early, limit: period.from });
    const late = [r.service_from, r.service_to].filter((d): d is string => !!d && d > period.to).sort().at(-1);
    if (late) say('after_end', { day: late, limit: period.to });
  }
  return out;
}

export const abovePlan = (l: ModelLine) => l.kind === 'expense' && l.actualCents > (l.plannedCents ?? 0);
/** Single salaries stand in the rows, the open points or the list of what was left out. */
export const hasStaff = (m: ProofModel) => m.rows.some((r) => r.staff) || m.points.some((p) => p.staff) || m.leftOut.some((l) => l.staff);

// ---------- Answers ----------

const iso = (d: Date | null) => d?.toISOString() ?? null;
/** Reasons and answers are free text and can name people: kept from agents that may not read names. */
export const proofRowDto = (p: Row, actor: Actor): ProofRowDto => {
  const free = (s: string | null) => (seesNames(actor) ? s : null);
  return {
    id: p.id, fundingId: p.funding_id, kind: p.kind, from: p.from_on, to: p.to_on, version: p.version, replacesId: p.replaces_id, correctionReason: free(p.correction_reason), frozenAt: iso(p.frozen_at), filedOn: p.filed_on, filedHow: free(p.filed_how),
    reopenedAt: iso(p.reopened_at), outcomeOn: p.outcome_on, outcome: free(p.outcome), sha256: p.sha256, updatedAt: p.updated_at.toISOString(), recordVersion: versionOf(p.updated_at),
  };
};

/** How the project moved on since the proof was frozen; null when nothing did, and for a version that has a successor. */
async function changedSince(db: Db, m: ProofModel): Promise<Proof['changedSince']> {
  if (!m.proof.frozen_at || (await successorOf(db, m.proof.id))) return null;
  const interim = m.proof.kind === 'interim';
  const live = await figuresOf(db, m.project.id, interim ? m.from : null, interim ? m.to : null);
  const key = (r: FigureRow) => JSON.stringify([r.receiptId ?? r.incomeId, r.lineId, r.day, r.party, r.reason, r.paymentCents, r.cents]);
  const [then, now] = [new Set(m.rows.map(key)), new Set(live.rows.map(key))];
  const count = (rows: readonly FigureRow[], other: Set<string>) => new Set(rows.filter((r) => !other.has(key(r))).map((r) => r.receiptId ?? r.incomeId)).size;
  const [added, removed] = [count(live.rows, then), count(m.rows, now)];
  return added || removed ? { added, removed, cents: live.expenses - m.expenses } : null;
}

export async function proofDto(db: Db, actor: Actor, m: ProofModel): Promise<Proof> {
  const names = seesNames(actor);
  const noStaff = hidesStaff(actor);
  const manage = can(actor, 'grants', 'write') && !isAgent(actor);
  const keys = new Set(m.notices.map((n) => n.key));
  const staffIds = new Set(m.rows.filter((r) => r.staff).map((r) => r.receiptId));
  return {
    ...proofRowDto(m.proof, actor), from: m.from, to: m.to, funder: m.funding.funder, reference: m.funding.reference, projectId: m.project.id, project: m.project.name, layout: m.layout.kind, layoutName: m.layout.name, list: m.layout.list,
    lines: m.lines.map((l) => ({ lineId: l.id, kind: l.kind, label: l.label, source: l.source, plannedCents: l.plannedCents, actualCents: l.actualCents, explanation: names ? l.explanation : null, open: l.open })),
    expensesCents: m.expenses, incomeCents: m.income, differenceCents: m.income - m.expenses, shift: m.shift, report: names ? m.proof.report : null, seen: m.proof.seen.filter((k) => keys.has(k)),
    points: m.points.map((p) => ({
      receiptId: p.receiptId, ownNo: names && !(isAgent(actor) && p.staff) ? p.ownNo : null,
      // Facts and amounts go where the reader may see the receipt; those of another project only to whoever has every project.
      points: p.points.map((x) => (names && !(noStaff && p.staff) && (!x.projectId || x.projectId === m.project.id || can(actor, 'grants', 'read')) ? x : { code: x.code, class: x.class, ...(x.projectId === m.project.id ? { projectId: x.projectId } : {}), facts: {} })),
    })),
    // Receipts without a line are nobody's own: their sum only for whoever sees every receipt.
    notices: m.notices.map((n) => (n.code === 'unassigned' && (!names || noStaff || !can(actor, 'grants', 'read')) ? { ...n, facts: { count: n.facts.count! } } : n.receiptId && (!names || (noStaff && staffIds.has(n.receiptId))) ? { ...n, facts: {} } : n)), leftOut: m.leftOut.length,
    rows: names ? m.rows.map((r) => (r.staff && noStaff
      ? { receiptId: null, lineId: r.lineId, side: r.side, withheld: 'staff', day: null, party: null, reason: null, ownNo: null, invoiceNo: null, invoiceOn: null, paymentCents: null, cents: null }
      : { receiptId: r.receiptId, lineId: r.lineId, side: r.side, withheld: null, day: r.day, party: r.party, reason: r.reason, ownNo: r.ownNo, invoiceNo: r.invoiceNo, invoiceOn: r.invoiceOn, paymentCents: r.paymentCents, cents: r.cents })) : null,
    figuresHash: manage && !m.proof.frozen_at ? m.hash : null, changedSince: await changedSince(db, m), mayManage: manage,
  };
}

// ---------- Steps ----------

const successorOf = (db: Db, id: string) => db.selectFrom('proof').selectAll().where('replaces_id', '=', id).executeTakeFirst();
const refuse = (constraint: string): never => { throw REFUSALS[constraint]!(); };

/** The proof and its funding, locked: whoever comes second sees what the first one did. */
async function lockProof(trx: Db, id: string) {
  const proof = await trx.selectFrom('proof').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  // Deleted between opening and locking.
  if (!proof) return refuse('proof_fixed');
  return { proof, funding: await trx.selectFrom('funding').selectAll().where('id', '=', proof.funding_id).executeTakeFirstOrThrow() };
}
const log = (trx: Db, actor: Actor, action: string, id: string, diff?: unknown) => audit(trx, actor.organizationId, actor, { action: `proof.${action}`, entityType: 'proof', entityId: id, diff });

export async function createProof(trx: Db, actor: Actor, funding: Selectable<FundingTable>, input: z.infer<typeof proofInput>): Promise<Row> {
  if (input.kind === 'interim' && input.from.slice(0, 4) !== input.to.slice(0, 4)) throw field('to', 'Ein Zwischennachweis gilt für ein Kalenderjahr.');
  if (input.kind === 'interim') {
    // A shorter one would not answer for the year, and there is only one per year.
    const c = (await conditionsOfAll(trx, [funding.id])).get(funding.id)!;
    const period = confirmed(c, 'period');
    const rule = confirmed(c, 'interim');
    if (period && rule && 'rule' in rule && rule.rule === 'yearly') {
      const year = input.from.slice(0, 4);
      const [from, to] = [period.from > `${year}-01-01` ? period.from : `${year}-01-01`, period.to < `${year}-12-31` ? period.to : `${year}-12-31`];
      if (from <= to && (input.from > from || input.to < to)) throw field('to', `Ein Zwischennachweis gilt für das ganze Jahr, soweit der Zeitraum reicht: ${formatDate(from)} bis ${formatDate(to)}.`);
    }
  }
  await trx.selectFrom('funding').select('id').where('id', '=', funding.id).forUpdate().execute();
  // One final proof per grant and one interim proof per year; later changes are versions of it.
  const there = (await trx.selectFrom('proof').select(['kind', 'from_on', 'frozen_at']).where('funding_id', '=', funding.id).where('kind', '=', input.kind).orderBy('version', 'desc').execute()).find((p) => input.kind === 'final' || p.from_on.slice(0, 4) === input.from.slice(0, 4));
  if (there) throw there.frozen_at ? new Problem(409, 'proof-exists', 'Diesen Nachweis gibt es schon.', 'Beginne dort eine Korrektur, wenn sich etwas geändert hat.') : REFUSALS.proof_one_draft!();
  const row = await trx.insertInto('proof').values({ organization_id: actor.organizationId, funding_id: funding.id, kind: input.kind, from_on: input.from, to_on: input.to, created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
  await log(trx, actor, 'created', row.id, { kind: [null, row.kind], from: [null, row.from_on], to: [null, row.to_on] });
  return row;
}

/** Saves what a person writes on a draft. `check` compares the version that was read, once the row is locked. */
export async function changeDraft(trx: Db, actor: Actor, id: string, input: z.infer<typeof proofPatch>, check: (current: string) => void): Promise<Row> {
  const { proof, funding } = await lockProof(trx, id);
  if (proof.frozen_at) refuse('proof_fixed');
  check(versionOf(proof.updated_at));
  const explanations = { ...proof.explanations };
  if (input.explanations) {
    const lines = new Set((await trx.selectFrom('budget_line').select('id').where('project_id', '=', funding.project_id).execute()).map((l) => l.id));
    for (const [line, text] of Object.entries(input.explanations)) {
      if (!lines.has(line)) throw field('explanations', 'Diese Position gehört nicht zu diesem Vorhaben.');
      if (text.trim()) explanations[line] = text;
      else delete explanations[line];
    }
  }
  const row = await trx.updateTable('proof').set({ ...(input.report !== undefined ? { report: input.report } : {}), ...(input.explanations ? { explanations: JSON.stringify(explanations) } : {}), ...(input.seen ? { seen: JSON.stringify(input.seen) } : {}) }).where('id', '=', id).returningAll().executeTakeFirstOrThrow();
  // Saved while typing: one entry per person and ten minutes, naming the fields, never the text.
  const recent = await trx.selectFrom('audit_event').select('id').where('entity_type', '=', 'proof').where('entity_id', '=', id).where('action', '=', 'proof.updated').where('actor_user_id', '=', actor.userId).where('at', '>', new Date(Date.now() - 600_000)).limit(1).executeTakeFirst();
  if (!recent) await log(trx, actor, 'updated', id, { fields: Object.keys(input) });
  return row;
}

export async function deleteDraft(trx: Db, actor: Actor, id: string) {
  const { proof } = await lockProof(trx, id);
  if (proof.frozen_at) refuse('proof_fixed');
  await trx.deleteFrom('proof').where('id', '=', id).execute();
  await log(trx, actor, 'deleted', id, { version: [proof.version, null] });
}

/** Copies what counts, writes both documents and closes the draft. The database compares the rows once more (trigger proof_guard). */
export async function freezeProof(trx: Db, actor: Actor, id: string, seenHash: string): Promise<Row> {
  const { proof, funding } = await lockProof(trx, id);
  if (proof.frozen_at) refuse('proof_fixed');
  await trx.selectFrom('project').select('id').where('id', '=', funding.project_id).forNoKeyUpdate().execute();
  const m = await loadProof(trx, proof, funding);
  if (m.hash !== seenHash) refuse('proof_rows');
  if (!m.plan) throw new Problem(409, 'plan-missing', 'Es fehlt der Finanzierungsplan.', 'Der Nachweis stellt die Zahlen dem Plan gegenüber. Trage ihn zuerst ein.');
  if (m.points.length) {
    throw new Problem(409, 'points-open', 'Es sind noch Punkte offen.', `Kläre zuerst: ${m.points.slice(0, 20).map((p) => p.ownNo ?? 'Beleg ohne Nummer').join(', ')}.`, { points: m.points.map((p) => ({ receiptId: p.receiptId, ownNo: p.ownNo, codes: p.points.map((x) => x.code) })) });
  }
  const unread = m.notices.filter((n) => !proof.seen.includes(n.key));
  if (unread.length) throw new Problem(409, 'notices-unread', 'Es gibt Hinweise, die noch niemand gelesen hat.', 'Lies sie, und hake sie ab. Dann kannst Du festschreiben.', { notices: unread.map((n) => n.key) });
  const silent = m.lines.filter((l) => abovePlan(l) && !l.explanation);
  if (silent.length) throw new Problem(409, 'explanation-missing', 'Bei einer Position über dem Plan fehlt die Erläuterung.', 'Schreib zu jeder Position über dem Plan, wie es dazu kam.', { lines: silent.map((l) => l.id) });

  const at = new Map<string, number>();
  const rows = m.rows.map((r) => {
    const position = (at.get(r.lineId) ?? 0) + 1;
    at.set(r.lineId, position);
    return {
      organization_id: proof.organization_id, proof_id: id, side: r.side, position, line_id: r.lineId, receipt_id: r.receiptId, income_id: r.incomeId, day: r.day, party: r.party, reason: r.reason, own_no: r.ownNo, invoice_no: r.invoiceNo, invoice_on: r.invoiceOn,
      payment_cents: r.paymentCents, net_cents: r.netCents, invoice_cents: r.invoiceCents, basis: r.basis, cents: r.cents, note: r.note,
    };
  });
  // One statement holds at most 65,535 values.
  for (let i = 0; i < rows.length; i += 2000) await trx.insertInto('proof_row').values(rows.slice(i, i + 2000)).execute();
  const today = await orgToday(trx, proof.organization_id);
  const store = async (bytes: Buffer, ending: 'pdf' | 'xlsx', made: string) => (await storeGrantFile(trx, actor, { name: documentName(m, ending, false), bytes, made })).id;
  const pdf = await store(await renderProof(m, today), 'pdf', 'application/pdf');
  const xlsx = await store(proofSheet(m, today), 'xlsx', XLSX);
  const row = await trx.updateTable('proof').set({ from_on: m.from, to_on: m.to, plan_version_id: m.plan.id, sha256: m.hash, pdf_file_id: pdf, xlsx_file_id: xlsx, frozen_at: new Date(), frozen_by: actor.userId }).where('id', '=', id).returningAll().executeTakeFirstOrThrow();
  await log(trx, actor, 'frozen', id, { version: [null, proof.version], expensesCents: [null, m.expenses], incomeCents: [null, m.income], sha256: [null, m.hash] });
  return row;
}

/** Back to a draft while nobody has filed it: the copy and its documents go. */
export async function unfreezeProof(trx: Db, actor: Actor, id: string): Promise<Row> {
  const { proof } = await lockProof(trx, id);
  if (proof.filed_on) refuse('proof_fixed');
  if (!proof.frozen_at) refuse('proof_order');
  const row = await trx.updateTable('proof').set({ frozen_at: null, frozen_by: null, sha256: null, pdf_file_id: null, xlsx_file_id: null, plan_version_id: null }).where('id', '=', id).returningAll().executeTakeFirstOrThrow();
  await trx.deleteFrom('proof_row').where('proof_id', '=', id).execute();
  for (const f of [proof.pdf_file_id, proof.xlsx_file_id]) if (f) await dropFile(trx, f);
  await log(trx, actor, 'unfrozen', id, { sha256: [proof.sha256, null] });
  return row;
}

/** A person says when and how it was handed in; the app sends nothing itself. The day decides how long the papers stay, so a wrong one can be corrected, with a reason. */
export async function fileProof(trx: Db, actor: Actor, id: string, { filedOn, how, alreadyFiled, reason }: z.infer<typeof filedInput>): Promise<Row> {
  const { proof } = await lockProof(trx, id);
  if (!proof.frozen_at) return refuse('proof_order');
  if (proof.filed_on && !reason) refuse('proof_fixed');
  await notFuture(trx, actor, 'filedOn', filedOn);
  const notice = await trx.selectFrom('funding_letter').select('letter_on').where('funding_id', '=', proof.funding_id).where('kind', '=', 'notice').orderBy('letter_on').limit(1).executeTakeFirst();
  if (filedOn < proof.from_on || (notice && filedOn < notice.letter_on)) throw field('filedOn', 'Dieser Tag liegt vor dem Schreiben des Förderers oder vor dem Beginn des Nachweises.');
  const { time_zone: zone } = await trx.selectFrom('organization').select('time_zone').where('id', '=', proof.organization_id).executeTakeFirstOrThrow();
  if (!alreadyFiled && filedOn < todayIn(zone, proof.frozen_at)) throw field('filedOn', 'Dieser Tag liegt vor dem Festschreiben. Bestätige, dass der Nachweis schon vorher so eingereicht wurde.');
  const row = await trx.updateTable('proof').set({ filed_on: filedOn, filed_how: how }).where('id', '=', id).returningAll().executeTakeFirstOrThrow();
  await log(trx, actor, 'filed', id, { filedOn: [proof.filed_on, filedOn], ...(alreadyFiled ? { alreadyFiled } : {}), ...(proof.filed_on ? { reason } : {}) });
  return row;
}

/** The next version as a draft with the texts of the filed one. That one stays as it is; its receipts may change again. */
export async function correctProof(trx: Db, actor: Actor, id: string, reason: string): Promise<Row> {
  const { proof } = await lockProof(trx, id);
  if (!proof.filed_on) refuse('proof_order');
  const next = await successorOf(trx, id);
  if (next) refuse(next.frozen_at ? 'proof_fixed' : 'proof_one_draft');
  // Still open when an earlier draft of the correction was deleted.
  if (!proof.reopened_at) await trx.updateTable('proof').set({ reopened_at: new Date() }).where('id', '=', id).execute();
  const row = await trx.insertInto('proof').values({
    organization_id: proof.organization_id, funding_id: proof.funding_id, kind: proof.kind, from_on: proof.from_on, to_on: proof.to_on, version: proof.version + 1, replaces_id: id, correction_reason: reason, report: proof.report, explanations: JSON.stringify(proof.explanations), created_by: actor.userId,
  }).returningAll().executeTakeFirstOrThrow();
  await log(trx, actor, 'corrected', row.id, { version: [proof.version, row.version], replaces: [null, id] });
  return row;
}

export async function setOutcome(trx: Db, actor: Actor, id: string, on: string, text: string): Promise<Row> {
  const { proof } = await lockProof(trx, id);
  if (!proof.filed_on) refuse('proof_order');
  await notFuture(trx, actor, 'on', on);
  const row = await trx.updateTable('proof').set({ outcome_on: on, outcome: text }).where('id', '=', id).returningAll().executeTakeFirstOrThrow();
  await log(trx, actor, 'outcome', id, { on: [proof.outcome_on, on] });
  return row;
}
