import { z } from 'zod';
import { amount, BASES, cents, day, FILE_ROLES, needed, nextCursor, page, PAYMENT_PROOFS, REASON_RULES, reasonText, RECEIPT_KINDS, RECEIPT_STATES, text, version, type Basis } from './common.ts';
import { POINT_CODES, pointDto } from './points.ts';

/** Receipts, shares and income as the API speaks them (design §2, lane l2). */
const share = { lineId: z.uuid(), basis: z.enum(BASES) };
/** An amount, or a part in hundredths of a percent; the server turns the parts into cents. */
export const allocationInput = z.union([z.object({ ...share, cents: amount }).strict(), z.object({ ...share, shareBp: z.number().int().min(1).max(10_000) }).strict()]);
export const allocationsInput = z.object({ allocations: z.array(allocationInput).max(50), splitNote: text(500).optional() }).strict();

const fields = {
  ownNo: text(40).optional(), payee: text(200).optional(), reason: text(500).optional(), invoiceNo: text(100).optional(), invoiceOn: day.nullable().optional(), serviceFrom: day.nullable().optional(), serviceTo: day.nullable().optional(),
  paidOn: day.nullable().optional(), netCents: cents.nullable().optional(), invoiceCents: cents.min(1, 'Bitte einen Betrag über 0 angeben.').nullable().optional(), creditOf: z.uuid().nullable().optional(),
  objectCount: z.number().int().min(0).max(32_000).nullable().optional(), objectPlace: text(300).optional(), objectUntil: day.nullable().optional(), splitNote: text(500).optional(), note: text(2000).optional(),
};
export const receiptInput = z.object({ ...fields, kind: z.enum(RECEIPT_KINDS).optional(), amountCents: amount, allocations: z.array(allocationInput).max(50).optional() }).strict();
export type ReceiptInput = z.infer<typeof receiptInput>;
/** `paymentProof: null` takes back that the proof of payment is on paper or on a statement; setting it goes through the files or `POST /receipts/payment-proof`. */
export const receiptPatch = z.object({ ...fields, kind: z.enum(RECEIPT_KINDS).optional(), amountCents: amount.optional(), allocations: z.array(allocationInput).max(50).optional(), paymentProof: z.null().optional() }).strict();

export const allocationDto = z.object({ id: z.uuid(), projectId: z.uuid(), project: z.string(), lineId: z.uuid(), line: z.string(), basis: z.enum(BASES), cents, shareBp: z.number().nullable() });
/**
 * `withheld: "staff"`: name, reason, amounts, numbers, points and files of a salary are kept back; what stays is the kind, the state
 * and the lines, their amounts as 0. `elsewhereCents`: shares in projects this person does not reach, without their names.
 */
export const receipt = z.object({
  id: z.uuid(), kind: z.enum(RECEIPT_KINDS), state: z.enum(RECEIPT_STATES), withheld: z.literal('staff').nullable(), ownNo: z.string().nullable(), payee: z.string().nullable(), reason: z.string().nullable(), invoiceNo: z.string().nullable(), invoiceOn: z.string().nullable(),
  serviceFrom: z.string().nullable(), serviceTo: z.string().nullable(), paidOn: z.string().nullable(), amountCents: cents.nullable(), netCents: cents.nullable(), invoiceCents: cents.nullable(), creditOf: z.uuid().nullable(), paymentProof: z.enum(PAYMENT_PROOFS).nullable(),
  objectCount: z.number().nullable(), objectPlace: z.string().nullable(), objectUntil: z.string().nullable(), splitNote: z.string().nullable(), note: z.string().nullable(), leftOutReason: z.string().nullable(), agentDraft: z.boolean(),
  allocations: z.array(allocationDto), elsewhereCents: cents, points: z.array(pointDto), reasons: z.array(z.object({ rule: z.enum(REASON_RULES), /** Only with `period`. */ fundingId: z.uuid().nullable(), funder: z.string().nullable(), reason: z.string() })),
  files: z.array(z.object({ id: z.uuid(), name: z.string(), role: z.enum(FILE_ROLES), sizeBytes: z.number() })),
  /** The frozen proofs it stands in; while there is one, its figures do not change. */
  proofs: z.array(z.object({ id: z.uuid(), projectId: z.uuid() })), mayWrite: z.boolean(), updatedAt: z.string(), version,
});
export type Receipt = z.infer<typeof receipt>;

/** "1.234,56", "1234.56" or "-35,70" in whole cents; null when it is not an amount. "1.234" stays open, so it is refused. */
export function parseAmount(input: string): number | null {
  const s = input.replace(/[\s€]/g, '').replace(/^\u2212/, '-');
  const plain = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  if (!/^-?\d{1,10}(\.\d{1,2})?$/.test(plain)) return null;
  return Math.round(Number(plain) * 100);
}

export interface Original { amountCents: number; netCents: number | null; shares: readonly { basis: Basis; cents: number }[] }
/**
 * Shares of a credit note or a further instalment, split like the receipt it belongs to: each share is rounded down on the
 * absolute amount, the cents left over go to the largest remainders. So no project gets less than the point `credit_short`
 * asks for. null = a net share, and one of the net amounts is not known.
 */
export function sharesLike(original: Original, amountCents: number, netCents: number | null): (number | null)[] {
  const size = (n: number) => BigInt(Math.abs(n));
  const out: (number | null)[] = original.shares.map(() => null);
  for (const basis of BASES) {
    const [total, whole] = basis === 'gross' ? [amountCents, original.amountCents] : [netCents, original.netCents];
    if (total === null || whole === null) continue;
    const parts = original.shares.flatMap((s, i) => (s.basis === basis ? [{ i, up: size(total) * size(s.cents) }] : []));
    const cents = parts.map((p) => p.up / size(whole));
    let left = parts.reduce((n, p) => n + p.up, 0n) / size(whole) - cents.reduce((a, b) => a + b, 0n);
    const order = parts.map((p, n) => ({ n, rest: p.up % size(whole) })).sort((a, b) => (a.rest === b.rest ? a.n - b.n : a.rest > b.rest ? -1 : 1));
    for (const { n } of order) if (left-- > 0n) cents[n]! += 1n;
    parts.forEach((p, n) => { out[p.i] = Number(cents[n]!) * Math.sign(amountCents); });
  }
  return out;
}

export const receiptFilter = {
  projectId: z.uuid().optional(), lineId: z.uuid().optional(), state: z.enum(RECEIPT_STATES).optional(), point: z.enum(POINT_CODES).optional(), search: z.string().trim().max(200).optional(), from: day.optional(), to: day.optional(),
};
export const receiptQuery = z.object({ ...receiptFilter, ...page });
/** `countedCents` and `openCents`: all receipts of the filter, not only this page. */
export const receiptList = z.object({ items: z.array(receipt), nextCursor, total: z.number(), countedCents: cents, openCents: cents });
export const reasonParams = z.object({ id: z.uuid(), rule: z.enum(REASON_RULES) });
export const reasonInput = z.object({ fundingId: z.uuid().optional(), reason: reasonText() }).strict();
export const reasonQuery = z.object({ fundingId: z.uuid().optional() });
export const leaveOutInput = z.object({ reason: reasonText() }).strict();
export const fileQuery = z.object({ role: z.enum(FILE_ROLES) });
export const fileParams = z.object({ id: z.uuid(), fileId: z.uuid() });
export const paperInput = z.object({ ids: z.array(z.uuid()).min(1).max(200), kind: z.literal('paper') }).strict();
export const paperAnswer = z.object({ changed: z.number() });

export const pointQuery = z.object({ projectId: z.uuid().optional() });
/** An open receipt with its points. `solve` = the first thing to do. An agent without names gets only `counts`. */
export const pointList = z.object({
  projects: z.array(z.object({ projectId: z.uuid().nullable(), project: z.string().nullable(), receipts: z.array(z.object({
    id: z.uuid(), withheld: z.literal('staff').nullable(), ownNo: z.string().nullable(), payee: z.string().nullable(), reason: z.string().nullable(), paidOn: z.string().nullable(), amountCents: cents.nullable(), points: z.array(pointDto), solve: z.enum(POINT_CODES),
  })) })),
  counts: z.array(z.object({ projectId: z.uuid().nullable(), code: z.enum(POINT_CODES), receipts: z.number() })),
});
export type PointList = z.infer<typeof pointList>;

// ---------- Income ----------

const incomeFields = { projectId: z.uuid(), lineId: z.uuid(), fundingId: z.uuid().nullable().optional(), receivedOn: day, cents: amount, payer: needed(200), reason: needed(500) };
export const incomeInput = z.object(incomeFields).strict();
export const incomePatch = z.object(incomeFields).partial().strict();
export const income = z.object({
  id: z.uuid(), projectId: z.uuid(), project: z.string(), lineId: z.uuid(), line: z.string(), fundingId: z.uuid().nullable(), funder: z.string().nullable(), receivedOn: z.string(), cents, payer: z.string(), reason: z.string(), spentOn: z.string().nullable(), fileId: z.uuid().nullable(),
  proofs: z.array(z.object({ id: z.uuid(), projectId: z.uuid() })), mayWrite: z.boolean(), updatedAt: z.string(), version,
});
export type Income = z.infer<typeof income>;
export const incomeQuery = z.object({ projectId: z.uuid().optional(), lineId: z.uuid().optional(), from: day.optional(), to: day.optional(), ...page });
export const incomeList = z.object({ items: z.array(income), nextCursor, total: z.number(), sumCents: cents });
