import type { Selectable } from 'kysely';
import { normalise, type Decision, type ImportLayout } from '../../../shared/vn/common.ts';
import type { ImportMapping } from '../../../shared/vn/imports.ts';
import { counts, pointsOf, type OtherReceipt, type Point, type PointFunding, type PointProject } from '../../../shared/vn/points.ts';
import type { Db, ReceiptTable } from '../../db.ts';
import { conditionsOfAll } from '../conditions.ts';
import { pointsFor } from '../receipts.ts';
import { parseRow, type Parsed, type PlanLine, type RowError } from './parse.ts';

/** What becomes of each row: the decision offered at first, the receipts it could belong to, and what a commit would add. */
export interface PlannedRow { rowNo: number; cells: string[]; parsed: Parsed; errors: RowError[]; decision: Decision; matchId: string | null }

/** Every line of every plan, by id. */
export async function planLines(db: Db, organizationId: string): Promise<Map<string, PlanLine>> {
  const rows = await db.selectFrom('budget_line as l').innerJoin('project as p', 'p.id', 'l.project_id')
    .select(['l.id', 'l.project_id as projectId', 'p.name as project', 'l.label', 'l.kind', 'l.source', 'p.vat_basis as vatBasis']).where('l.organization_id', '=', organizationId).orderBy('p.name').orderBy('p.id').orderBy('l.kind').orderBy('l.position').execute();
  const fundings = await db.selectFrom('funding').select(['id', 'project_id', 'funder']).where('organization_id', '=', organizationId).orderBy('id').execute();
  const of = Map.groupBy(fundings, (f) => f.project_id);
  return new Map(rows.map((r) => [r.id, { ...r, funders: r.source === 'grant' ? (of.get(r.projectId) ?? []).map(({ id, funder }) => ({ id, funder })) : [] }]));
}

type ReceiptRow = Selectable<ReceiptTable>;
export interface Existing extends Pick<ReceiptRow, 'id' | 'own_no' | 'invoice_no' | 'payee' | 'paid_on' | 'amount_cents' | 'payment_proof' | 'state' | 'kind'> { decided: boolean }
const uniq = <T>(list: (T | null | undefined)[]) => [...new Set(list.filter((x) => x !== null && x !== undefined))] as T[];

/** Receipts with one of the amounts in the file. */
export async function existingFor(db: Db, organizationId: string, rows: readonly Parsed[]): Promise<Map<number, Existing[]>> {
  const amounts = uniq(rows.map((r) => r.amountCents));
  const found = amounts.length
    ? await db.selectFrom('receipt as r').select(['r.id', 'r.own_no', 'r.invoice_no', 'r.payee', 'r.paid_on', 'r.amount_cents', 'r.payment_proof', 'r.state', 'r.kind']).select((eb) => eb.exists(eb.selectFrom('receipt_reason as x').select('x.id').whereRef('x.receipt_id', '=', 'r.id')).as('decided'))
      .where('r.organization_id', '=', organizationId).where('r.amount_cents', 'in', amounts).orderBy('r.id').execute()
    : [];
  const out = new Map<number, Existing[]>();
  for (const r of found) out.set(r.amount_cents, [...(out.get(r.amount_cents) ?? []), { ...r, decided: !!r.decided }]);
  return out;
}

/** A word of a receipt stands in the text of a booking, not only as a part of a longer number. */
function named(text: string, word: string | null, least: number) {
  const w = normalise(word);
  if (w.length < least) return false;
  const letter = (c: string | undefined) => !!c && /[\p{L}\d]/u.test(c);
  for (let at = text.indexOf(w); at >= 0; at = text.indexOf(w, at + 1)) if (!letter(text[at - 1]) && !letter(text[at + w.length])) return true;
  return false;
}

interface Hit { receipt: Existing; named: boolean; sameDay: boolean }
/**
 * Receipts a booking of the bank could be the payment of, best first: same amount and no day yet or the same one. With another day only when number or
 * payee stand in the booking, and only a person can choose it. A receipt somebody gave a reason for keeps its day, or the reason would be lost.
 */
export function hitsFor(p: Parsed, existing: ReadonlyMap<number, Existing[]>): Hit[] {
  const text = normalise(`${p.payee ?? ''} ${p.reason ?? ''}`);
  const name = normalise(p.payee);
  const score = (h: Hit) => (h.named ? 2 : 0) + (h.sameDay ? 1 : 0);
  return (existing.get(p.amountCents!) ?? []).filter((r) => r.state !== 'left_out').map((r) => ({
    receipt: r, sameDay: r.paid_on === p.paidOn,
    named: named(text, r.own_no, 3) || named(text, r.invoice_no, 3) || named(text, r.payee, 4) || (name.length > 3 && named(normalise(r.payee), name, 4)),
  })).filter((h) => h.sameDay || (!h.receipt.decided && (h.receipt.paid_on === null || h.named))).sort((a, b) => score(b) - score(a));
}

const like = (a: string | null, b: string | null) => !a || normalise(a) === normalise(b);
/** The receipt that already says what this row says: same amount, and everything else the row knows. */
export const sameAs = (p: Parsed, existing: ReadonlyMap<number, Existing[]>): Existing | undefined =>
  p.ownNo || (p.payee && p.paidOn) ? (existing.get(p.amountCents!) ?? []).find((r) => like(p.ownNo, r.own_no) && like(p.payee, r.payee) && (!p.paidOn || p.paidOn === r.paid_on)) : undefined;
/** What a person should compare a row with: possible payments in a statement, else receipts with the same number and amount. */
export const candidatesFor = (layout: ImportLayout, p: Parsed, existing: ReadonlyMap<number, Existing[]>): Existing[] => {
  if (!p.amountCents || !p.payment) return [];
  if (layout === 'bank') return hitsFor(p, existing).map((h) => h.receipt);
  const same = sameAs(p, existing);
  return same ? [same] : p.ownNo ? (existing.get(p.amountCents) ?? []).filter((r) => like(p.ownNo, r.own_no)) : [];
};

/** What is offered at first. A row of a statement matches only when one receipt is named in it and no other row claims the same. */
export function decide(layout: ImportLayout, rows: { rowNo: number; cells: string[]; parsed: Parsed; errors: RowError[] }[], existing: ReadonlyMap<number, Existing[]>, sameFile: boolean): PlannedRow[] {
  const claims = new Map<string, { rowNo: number; sameDay: boolean }[]>();
  const wish = new Map<number, string>();
  for (const { rowNo, parsed, errors } of rows) {
    if (layout !== 'bank' || errors.length || sameFile) continue;
    const hits = hitsFor(parsed, existing).filter((h) => h.named);
    const [hit] = hits;
    // Another day is a question; a receipt that already has day and proof gains nothing.
    if (hits.length !== 1 || !hit || (!hit.sameDay && hit.receipt.paid_on !== null) || (hit.sameDay && hit.receipt.payment_proof)) continue;
    wish.set(rowNo, hit.receipt.id);
    claims.set(hit.receipt.id, [...(claims.get(hit.receipt.id) ?? []), { rowNo, sameDay: hit.sameDay }]);
  }
  return rows.map((r) => {
    let [decision, matchId]: [Decision, string | null] = ['skip', null];
    if (!r.errors.length && !sameFile) {
      if (layout === 'bank') {
        const id = wish.get(r.rowNo);
        if (id && claims.get(id)!.length === 1) [decision, matchId] = ['match', id];
      } else if (r.parsed.payment && (layout === 'table' || r.parsed.amountCents! > 0) && !sameAs(r.parsed, existing)) decision = 'new';
    }
    return { ...r, decision, matchId };
  });
}

export function planRows(layout: ImportLayout, header: readonly string[], mapping: ImportMapping, period: { from: string; to: string } | null, lines: ReadonlyMap<string, PlanLine>, raw: readonly { rowNo: number; cells: string[] }[]) {
  return raw.map((r) => ({ ...r, ...parseRow({ layout, header, mapping, period, lines }, r.cells) }));
}

export interface LineEffect { lineId: string; countedCents: number; openCents: number }
/**
 * The points each row would have after the commit, and what that adds to every line, without writing anything. The same `pointsOf` judges here and in
 * `settle`; tests/vn/import/import.test.ts compares both.
 */
export async function effectOf(db: Db, organizationId: string, layout: ImportLayout, rows: readonly PlannedRow[], today: string) {
  const points = new Map<number, Point[]>();
  const effect = new Map<string, LineEffect>();
  const add = (lineId: string, countedCents: number, openCents: number) => {
    const e = effect.get(lineId) ?? { lineId, countedCents: 0, openCents: 0 };
    effect.set(lineId, { lineId, countedCents: e.countedCents + countedCents, openCents: e.openCents + openCents });
  };
  const fresh = rows.filter((r) => r.decision === 'new' && r.parsed.amountCents);
  const matched = rows.filter((r) => r.decision === 'match' && r.matchId);
  if (!fresh.length && !matched.length) return { points, effect: [...effect.values()] };

  const matchIds = matched.map((r) => r.matchId!);
  const receipts = matchIds.length ? await db.selectFrom('receipt').selectAll().where('organization_id', '=', organizationId).where('id', 'in', matchIds).execute() : [];
  const shares = matchIds.length ? await db.selectFrom('allocation').select(['receipt_id', 'line_id', 'project_id', 'basis', 'cents']).where('receipt_id', 'in', matchIds).execute() : [];
  const reasons = matchIds.length ? await db.selectFrom('receipt_reason').select(['receipt_id', 'rule', 'funding_id']).where('receipt_id', 'in', matchIds).execute() : [];
  const before = await pointsFor(db, organizationId, matchIds, today);

  const projectIds = uniq([...fresh.flatMap((r) => r.parsed.shares.map((s) => s.projectId)), ...shares.map((s) => s.project_id)]);
  const projects: PointProject[] = projectIds.length ? await db.selectFrom('project').select(['id', 'vat_basis as vatBasis']).where('id', 'in', projectIds).execute() : [];
  const fundings = projectIds.length ? await db.selectFrom('funding').select(['id', 'project_id', 'funder']).where('project_id', 'in', projectIds).orderBy('id').execute() : [];
  const conditions = await conditionsOfAll(db, fundings.map((f) => f.id));
  const periods: PointFunding[] = fundings.map((f) => {
    const c = conditions.get(f.id)!.period;
    return { id: f.id, projectId: f.project_id, funder: f.funder, period: c.state === 'confirmed' ? c.value : null };
  });

  // Row by row in the order of the file, as the commit does it: what a row makes count is there for the next one.
  const dayOf = (r: PlannedRow) => (layout === 'datev' ? null : r.parsed.paidOn);
  const days = uniq([...fresh, ...matched].map(dayOf));
  const invoices = uniq(fresh.filter((r) => r.parsed.invoiceCents !== null).map((r) => r.parsed.invoiceNo));
  const known = days.length || invoices.length
    ? await db.selectFrom('receipt').select(['id', 'state', 'own_no as ownNo', 'payee', 'amount_cents as amountCents', 'paid_on as paidOn', 'invoice_no as invoiceNo']).where('organization_id', '=', organizationId).where('state', '<>', 'left_out')
      .where((eb) => eb.or([...(days.length ? [eb('paid_on', 'in', days)] : []), ...(invoices.length ? [eb('invoice_no', 'is not', null)] : []), ...(matchIds.length ? [eb('id', 'in', matchIds)] : [])])).orderBy('id').execute()
    : [];
  const twins = new Map<string, OtherReceipt[]>();
  const key = (day: string | null, cents: number) => `${day} ${cents}`;
  const remember = (r: OtherReceipt) => { if (r.paidOn) { const k = key(r.paidOn, r.amountCents); (twins.get(k) ?? twins.set(k, []).get(k)!).push(r); } };
  const forget = (r: ReceiptRow) => { const k = key(r.paid_on, r.amount_cents); twins.set(k, (twins.get(k) ?? []).filter((t) => t.id !== r.id)); };
  for (const r of known) remember(r);
  const siblings = new Map<string, OtherReceipt[]>();
  const sibling = (no: string | null, r: OtherReceipt) => { const k = normalise(no); if (k) (siblings.get(k) ?? siblings.set(k, []).get(k)!).push(r); };
  if (invoices.length) {
    for (const r of known) sibling(r.invoiceNo, r);
    for (const r of fresh) sibling(r.parsed.invoiceNo, other(r, dayOf(r)));
  }

  const match = (row: PlannedRow) => {
    const r = receipts.find((x) => x.id === row.matchId);
    if (!r) return;
    const own = shares.filter((s) => s.receipt_id === r.id);
    const day = dayOf(row);
    const after = [
      ...pointsOf({
        id: r.id, kind: r.kind, payee: r.payee, reason: r.reason, invoiceNo: r.invoice_no, paidOn: day, amountCents: r.amount_cents, netCents: r.net_cents, invoiceCents: null, paymentProof: 'statement', state: day === r.paid_on ? r.state : 'open', agentDraft: r.agent_draft,
        reasons: day === r.paid_on ? reasons.filter((x) => x.receipt_id === r.id).map((x) => ({ rule: x.rule, fundingId: x.funding_id })) : [],
      }, own.map((s) => ({ projectId: s.project_id, basis: s.basis, cents: s.cents })), projects, periods, twins.get(key(day, r.amount_cents)) ?? [], null, [], today),
      // These two do not depend on the day.
      ...(before.get(r.id) ?? []).filter((p) => p.code === 'invoice_over' || p.code === 'credit_short'),
    ];
    points.set(row.rowNo, after);
    const [was, is] = [r.state === 'counted', counts(after)];
    if (was !== is) for (const s of own) add(s.line_id, is ? s.cents : -s.cents, is ? -s.cents : s.cents);
    forget(r);
    remember({ id: r.id, state: is ? 'counted' : 'open', ownNo: r.own_no, payee: r.payee, amountCents: r.amount_cents, paidOn: day });
  };
  const create = (row: PlannedRow) => {
    const p = row.parsed;
    const day = dayOf(row);
    const me = other(row, day);
    const list = pointsOf(
      { ...p, id: me.id, paidOn: day, amountCents: p.amountCents!, paymentProof: layout === 'bank' ? 'statement' : null, state: 'open', agentDraft: false, reasons: [] },
      p.shares, projects, periods, twins.get(key(day, p.amountCents!)) ?? [], null, siblings.get(normalise(p.invoiceNo)) ?? [], today,
    );
    const is = counts(list);
    remember({ ...me, state: is ? 'counted' : 'open' });
    points.set(row.rowNo, list);
    for (const s of p.shares) add(s.lineId, is ? s.cents : 0, is ? 0 : s.cents);
  };
  for (const row of rows) {
    if (row.decision === 'match' && row.matchId) match(row);
    else if (row.decision === 'new' && row.parsed.amountCents) create(row);
  }
  return { points, effect: [...effect.values()] };
}
const other = (r: PlannedRow, paidOn: string | null): OtherReceipt => ({ id: `row:${String(r.rowNo).padStart(6, '0')}`, ownNo: r.parsed.ownNo, payee: r.parsed.payee, amountCents: r.parsed.amountCents!, paidOn });
