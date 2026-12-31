import { z } from 'zod';
import { fits, overCents } from './cap.ts';
import { cents, normalise, type Basis, type PaymentProof, type ReasonRule, type ReceiptKind, type ReceiptState, type VatBasis } from './common.ts';

/**
 * The open points of a receipt (design §3.1). A point is never stored: routes, pages, PDF and tests ask here.
 * Class A = the receipt counts nowhere. Class B = it counts, but no proof can be frozen.
 */
export const POINT_CLASS = {
  payday: 'A', payee: 'A', reason: 'A', unassigned: 'A', over: 'A', future: 'A', sign: 'A', vat_open: 'A', basis: 'A', net_missing: 'A', period_missing: 'A', outside: 'A', duplicate: 'A', agent: 'A',
  payment_proof: 'B', invoice_over: 'B', credit_short: 'B',
} as const;
export type PointCode = keyof typeof POINT_CLASS;
export const POINT_CODES = Object.keys(POINT_CLASS) as [PointCode, ...PointCode[]];

export interface Point {
  code: PointCode;
  class: 'A' | 'B';
  /** An excess or a gap, always positive. */
  cents?: number;
  /** The project the point is about; without it the whole receipt. */
  projectId?: string;
  /** The funder whose period a payment misses: each one is answered for itself. */
  fundingId?: string;
  facts: Record<string, string | number | null>;
}

export interface PointReceipt {
  id: string;
  kind: ReceiptKind;
  payee: string | null;
  reason: string | null;
  invoiceNo: string | null;
  paidOn: string | null;
  amountCents: number;
  netCents: number | null;
  invoiceCents: number | null;
  paymentProof: PaymentProof | null;
  state: ReceiptState;
  agentDraft: boolean;
  /** What a person decided although it is unusual. */
  reasons: readonly { rule: ReasonRule; fundingId: string | null }[];
}
export interface PointShare { projectId: string; basis: Basis; cents: number }
export interface PointProject { id: string; vatBasis: VatBasis | null }
/** `period`: only the confirmed one. */
export interface PointFunding { id: string; projectId: string; funder: string; period: { from: string; to: string } | null }
/** Another receipt that is not left out: one with the same payee, day and amount, or another payment of the same bill. */
export interface OtherReceipt { id: string; state?: ReceiptState; ownNo: string | null; payee: string | null; amountCents: number; paidOn: string | null }
/** The receipt a credit note belongs to. */
export interface PointParent { id: string; ownNo: string | null; amountCents: number; netCents: number | null; shares: readonly PointShare[] }

const size = (n: number) => BigInt(Math.abs(n));

export function pointsOf(
  receipt: PointReceipt, allocations: readonly PointShare[], projects: readonly PointProject[], fundings: readonly PointFunding[],
  twins: readonly OtherReceipt[], parent: PointParent | null, siblings: readonly OtherReceipt[], today: string,
): Point[] {
  if (receipt.state === 'left_out') return [];
  const out: Point[] = [];
  const add = (code: PointCode, more: Partial<Pick<Point, 'cents' | 'projectId' | 'fundingId' | 'facts'>> = {}) => out.push({ facts: {}, ...more, code, class: POINT_CLASS[code] });
  const decided = (rule: ReasonRule, fundingId: string | null = null) => receipt.reasons.some((r) => r.rule === rule && r.fundingId === fundingId);

  if (!receipt.paidOn) add('payday');
  if (!receipt.payee) add('payee');
  if (!receipt.reason) add('reason');
  if (!allocations.length) add('unassigned');
  if (!fits(allocations, receipt.amountCents, receipt.netCents)) {
    const basis: Basis = allocations.every((a) => a.basis === 'net') ? 'net' : 'gross';
    add('over', { cents: overCents(allocations, receipt.amountCents, receipt.netCents, basis), facts: { basis } });
  }
  if (receipt.paidOn && receipt.paidOn > today) add('future', { facts: { paidOn: receipt.paidOn } });
  if (allocations.some((a) => Math.sign(a.cents) !== Math.sign(receipt.amountCents))) add('sign');

  // Every project once, in the order of the shares.
  for (const projectId of new Set(allocations.map((a) => a.projectId))) {
    const shares = allocations.filter((a) => a.projectId === projectId);
    const vat = projects.find((p) => p.id === projectId)?.vatBasis ?? null;
    if (!vat) add('vat_open', { projectId });
    else if (vat !== 'mixed' && shares.some((a) => a.basis !== vat)) add('basis', { projectId, facts: { basis: vat } });
    if (receipt.netCents === null && shares.some((a) => a.basis === 'net')) add('net_missing', { projectId });
    const funders = fundings.filter((f) => f.projectId === projectId);
    const open = funders.find((f) => !f.period);
    if (!funders.length || open) add('period_missing', { projectId, facts: { funder: open?.funder ?? null } });
    for (const f of funders) {
      if (receipt.paidOn && f.period && (receipt.paidOn < f.period.from || receipt.paidOn > f.period.to) && !decided('period', f.id)) add('outside', { projectId, fundingId: f.id, facts: { paidOn: receipt.paidOn, funder: f.funder, from: f.period.from, to: f.period.to } });
    }
  }

  const payee = normalise(receipt.payee);
  // A receipt that counts is never the duplicate: another one, entered or changed later, must not take it out of its project.
  const twin = receipt.state !== 'counted' && receipt.paidOn && payee ? twins.find((t) => t.id !== receipt.id && (t.state === 'counted' || t.id < receipt.id) && t.paidOn === receipt.paidOn && t.amountCents === receipt.amountCents && normalise(t.payee) === payee) : undefined;
  if (twin && !decided('duplicate')) add('duplicate', { facts: { receiptId: twin.id, ownNo: twin.ownNo } });
  if (receipt.agentDraft) add('agent');

  if (!receipt.paymentProof && !decided('payment')) add('payment_proof');
  if (receipt.invoiceCents !== null && receipt.amountCents > 0 && !decided('invoice')) {
    const no = normalise(receipt.invoiceNo);
    const others = no ? siblings.filter((s) => s.id !== receipt.id && s.paidOn && normalise(s.payee) === payee) : [];
    const paid = others.reduce((sum, s) => sum + s.amountCents, receipt.amountCents);
    if (paid > receipt.invoiceCents) add('invoice_over', { cents: paid - receipt.invoiceCents, facts: { paidCents: paid, invoiceCents: receipt.invoiceCents } });
  }
  if (parent) {
    for (const projectId of new Set(parent.shares.map((a) => a.projectId))) {
      // The credit is shared like the original, in the basis of that share; without both net amounts, by the gross ones.
      const expected = parent.shares.filter((a) => a.projectId === projectId).map((a) => {
        const net = a.basis === 'net' && parent.netCents !== null && receipt.netCents !== null;
        return (size(net ? receipt.netCents! : receipt.amountCents) * size(a.cents)) / size(net ? parent.netCents! : parent.amountCents);
      }).reduce((a, b) => a + b, 0n);
      const given = allocations.filter((a) => a.projectId === projectId).reduce((sum, a) => sum + size(a.cents), 0n);
      if (given < expected) add('credit_short', { projectId, cents: Number(expected - given), facts: { receiptId: parent.id, ownNo: parent.ownNo } });
    }
  }
  return out;
}

/** Whether these points let the receipt count. */
export const counts = (points: readonly Point[]) => !points.some((p) => p.class === 'A');

/** A point as routes answer it. The web catalogue has a sentence for each code, filled from `facts` (`vn.point.<code>`). */
export const pointDto = z.object({
  code: z.enum(POINT_CODES), class: z.enum(['A', 'B']), cents: cents.optional(), projectId: z.uuid().optional(), fundingId: z.uuid().optional(), facts: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
});
/** Receipts that stopped counting because of a change to their project. */
export const reopened = z.array(z.object({ receiptId: z.uuid(), ownNo: z.string().nullable(), codes: z.array(z.enum(POINT_CODES)) }));
