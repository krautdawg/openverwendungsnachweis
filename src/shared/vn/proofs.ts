import { z } from 'zod';
import { shift } from './budget.ts';
import { cents, day, LINE_KINDS, LINE_SOURCES, needed, PROOF_KINDS, reasonText, sha, version, type LineKind, type LineSource, type VatBasis } from './common.ts';
import type { ConditionValue } from './conditions.ts';
import { pointDto } from './points.ts';
import { missing, ruleState, unknown, type Ruled } from './states.ts';

/** Proofs, inventory, export and purge (design §3.5 to §3.8, lane l4). */
export const proofRow = z.object({
  id: z.uuid(), fundingId: z.uuid(), kind: z.enum(PROOF_KINDS), from: z.string(), to: z.string(), version: z.number(), replacesId: z.uuid().nullable(), correctionReason: z.string().nullable(), frozenAt: z.string().nullable(), filedOn: z.string().nullable(), filedHow: z.string().nullable(), reopenedAt: z.string().nullable(),
  outcomeOn: z.string().nullable(), outcome: z.string().nullable(), sha256: z.string().nullable(), updatedAt: z.string(), recordVersion: version,
});
export type ProofRow = z.infer<typeof proofRow>;
export const proofInput = z.object({ kind: z.enum(PROOF_KINDS), from: day, to: day }).strict().refine((v) => v.from <= v.to, { path: ['to'], message: 'Das Ende liegt vor dem Beginn.' });

/** Points of class C: they are read and ticked, never blocked (design §3.6). */
export const NOTICES = ['shift', 'unconfirmed', 'difference', 'income_below', 'unassigned', 'object_value', 'invoice_day', 'before_start', 'after_end'] as const;
export const notice = z.object({ key: z.string(), code: z.enum(NOTICES), receiptId: z.uuid().nullable(), lineId: z.uuid().nullable(), facts: z.record(z.string(), z.union([z.string(), z.number(), z.null()])) });
export const proofLine = z.object({ lineId: z.uuid(), kind: z.enum(LINE_KINDS), label: z.string(), source: z.enum(LINE_SOURCES).nullable(), plannedCents: cents.nullable(), actualCents: cents, explanation: z.string().nullable(), /** A receipt with a share here is not decided yet. */ open: z.boolean() });
/** One payment or income. For salaries without the right to see them, and for agents without names, `withheld` and nothing else. */
export const proofEntry = z.object({
  receiptId: z.uuid().nullable(), lineId: z.uuid(), side: z.enum(LINE_KINDS), withheld: z.literal('staff').nullable(), day: z.string().nullable(), party: z.string().nullable(), reason: z.string().nullable(), ownNo: z.string().nullable(), invoiceNo: z.string().nullable(), invoiceOn: z.string().nullable(), paymentCents: cents.nullable(), cents: cents.nullable(),
});
export const proof = proofRow.extend({
  funder: z.string(), reference: z.string().nullable(), projectId: z.uuid(), project: z.string(), layout: z.enum(['own', 'form', 'portal']), layoutName: z.string().nullable(), list: z.boolean(),
  lines: z.array(proofLine), expensesCents: cents, incomeCents: cents, differenceCents: cents, shift: shift.nullable(), report: z.string().nullable(), seen: z.array(z.string()),
  points: z.array(z.object({ receiptId: z.uuid(), ownNo: z.string().nullable(), points: z.array(pointDto) })), notices: z.array(notice), leftOut: z.number(),
  /** Hidden for agents without names. */
  rows: z.array(proofEntry).nullable(), figuresHash: sha.nullable(), changedSince: z.object({ added: z.number(), removed: z.number(), cents }).nullable(), mayManage: z.boolean(),
});
export type Proof = z.infer<typeof proof>;
export const proofPatch = z.object({ report: z.string().max(50_000).nullable().optional(), explanations: z.record(z.uuid(), z.string().max(2000)).optional(), seen: z.array(z.string().max(120)).max(5000).optional() }).strict();
export const freezeInput = z.object({ figuresHash: sha, confirmed: z.literal(true) }).strict();
/** `alreadyFiled`: a person confirms a day before the freezing. `reason`: needed to correct the day of a proof that is entered as filed. */
export const filedInput = z.object({ filedOn: day, how: needed(200), alreadyFiled: z.boolean().optional(), reason: reasonText().optional() }).strict();
export const correctInput = z.object({ reason: reasonText() }).strict();
export const outcomeInput = z.object({ on: day, text: needed(5000) }).strict();

export const inventoryRow = z.object({
  receiptId: z.uuid(), withheld: z.literal('staff').nullable(), what: z.string().nullable(), payee: z.string().nullable(), boughtOn: z.string().nullable(), count: z.number().nullable(), valueCents: cents.nullable(), eachCents: cents.nullable(), place: z.string().nullable(), until: z.string().nullable(),
  perFunding: z.array(z.object({ fundingId: z.uuid(), funder: z.string(), state: ruleState, missing, limitCents: cents.nullable() })),
});
export const inventory = z.object({ projectId: z.uuid(), items: z.array(inventoryRow) });
export type Inventory = z.infer<typeof inventory>;

/** A bill for things bought, whole even when it was paid in parts. `netCents` null: not known, also when only the net part of one instalment is. */
export interface Bought { grossCents: number; netCents: number | null; count: number | null }
/**
 * Whether one of the things bought is above the value limit of the inventory list (design §3.5). `outside` = above. The
 * whole bill at most the limit is enough for `inside`; several things need their single values unless even the average is above.
 */
export function objectState(b: Bought, limit: ConditionValue<'inventory'> | null, vat: VatBasis | null): Ruled {
  if (!limit) return unknown(['inventory'], {});
  // Net is never above gross, so a gross value within the limit settles every basis.
  if (b.grossCents <= limit.overCents) return { state: 'inside', missing: [] };
  if (limit.basis === 'cost' && (vat === null || vat === 'mixed')) return unknown(['vat_basis'], {});
  const value = limit.basis === 'net' || vat === 'net' ? b.netCents : b.grossCents;
  if (value === null) return unknown(['net'], {});
  if (value <= limit.overCents) return { state: 'inside', missing: [] };
  if (b.count === null) return unknown(['object_count'], {});
  return value > limit.overCents * b.count ? { state: 'outside', missing: [] } : unknown(['object_value'], {});
}

/** Income by where it comes from, as official forms ask for it; lines without an answer stand under null. Empty groups are left out. */
export const bySource = (lines: readonly { kind: LineKind; source: LineSource | null; plannedCents: number | null; actualCents: number }[]) =>
  [...LINE_SOURCES, null].flatMap((source) => {
    const of = lines.filter((l) => l.kind === 'income' && l.source === source);
    return of.length ? [{ source, plannedCents: of.reduce((n, l) => n + (l.plannedCents ?? 0), 0), actualCents: of.reduce((n, l) => n + l.actualCents, 0) }] : [];
  });

/** `name`: the project's name, typed again. */
export const purgeInput = z.object({ name: z.string().max(200) }).strict();
export const purged = z.object({ receipts: z.number(), files: z.number(), proofs: z.number() });
