import { z } from 'zod';

/** Values and small schemas of the whole app. The lists mirror the checks in migrations 1000 to 1003. */
export const AGENT_SCOPES = ['off', 'figures', 'names'] as const;
export const VAT_BASES = ['gross', 'net', 'mixed'] as const;
export const FUNDER_KINDS = ['federal', 'state', 'municipal', 'foundation', 'lottery', 'other'] as const;
export const FINANCINGS = ['share', 'deficit', 'fixed', 'full'] as const;
export const LETTER_KINDS = ['notice', 'amendment', 'consent', 'extension', 'other'] as const;
export const LINE_KINDS = ['expense', 'income'] as const;
export const LINE_SOURCES = ['grant', 'public', 'third', 'own'] as const;
export const RECEIPT_KINDS = ['bill', 'staff', 'other'] as const;
export const RECEIPT_STATES = ['open', 'counted', 'left_out'] as const;
export const PAYMENT_PROOFS = ['file', 'paper', 'statement'] as const;
export const BASES = ['gross', 'net'] as const;
export const REASON_RULES = ['period', 'duplicate', 'invoice', 'payment'] as const;
export const FILE_ROLES = ['bill', 'payment', 'other'] as const;
export const IMPORT_LAYOUTS = ['table', 'bank', 'datev'] as const;
export const IMPORT_STATUS = ['preview', 'committed', 'undone'] as const;
export const DECISIONS = ['new', 'match', 'income', 'skip'] as const;
export const PROOF_KINDS = ['final', 'interim'] as const;
export const PROOF_SIDES = LINE_KINDS;

export type AgentScope = (typeof AGENT_SCOPES)[number];
export type VatBasis = (typeof VAT_BASES)[number];
export type FunderKind = (typeof FUNDER_KINDS)[number];
export type Financing = (typeof FINANCINGS)[number];
export type LetterKind = (typeof LETTER_KINDS)[number];
export type LineKind = (typeof LINE_KINDS)[number];
export type LineSource = (typeof LINE_SOURCES)[number];
export type ReceiptKind = (typeof RECEIPT_KINDS)[number];
export type ReceiptState = (typeof RECEIPT_STATES)[number];
export type PaymentProof = (typeof PAYMENT_PROOFS)[number];
export type Basis = (typeof BASES)[number];
export type ReasonRule = (typeof REASON_RULES)[number];
/** Reasons that go to the funder are given by the treasurer. */
export const OFFICE_REASONS: readonly ReasonRule[] = ['period', 'payment'];
export type FileRole = (typeof FILE_ROLES)[number];
export type ImportLayout = (typeof IMPORT_LAYOUTS)[number];
export type ImportStatus = (typeof IMPORT_STATUS)[number];
export type Decision = (typeof DECISIONS)[number];
export type ProofKind = (typeof PROOF_KINDS)[number];

/** A legal calendar day, "2026-03-19". */
export const day = z.iso.date('Bitte ein Datum im Format JJJJ-MM-TT angeben.');
/** Money in whole cents. ±10 billion euros keeps every sum inside a safe integer. */
export const cents = z.number().int('Bitte einen Betrag in ganzen Cent angeben.').min(-1_000_000_000_000).max(1_000_000_000_000);
/** An amount that is there: a receipt or a share of 0 says nothing. */
export const amount = cents.refine((v) => v !== 0, 'Bitte einen Betrag angeben, der nicht 0 ist.');
/** Optional text: trimmed, and an empty field is "nothing entered". A codec, not a transform: answers use the same fields. */
export const text = (max: number) => z.codec(z.string().trim().max(max).nullable(), z.string().nullable(), { decode: (v) => v || null, encode: (v) => v });
/** Text that has to be there. */
export const needed = (max: number) => z.string().trim().min(1, 'Pflichtfeld.').max(max);
/** A person's reason: a few letters at least, so that "x" does not pass. */
export const reasonText = (max = 500) => z.string().trim().min(3, 'Bitte einen Grund mit mindestens drei Zeichen angeben.').max(max);
/** "true" in a query string; anything else is refused. */
export const flag = z.enum(['true', 'false']).transform((v) => v === 'true').optional();
export const idParams = z.object({ id: z.uuid() });
/** Every list: 50 rows, at most 200, and the cursor of the last answer. */
export const page = { cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) };
export const nextCursor = z.string().nullable();
/** Sent back as If-Match when changing (412 when someone changed it meanwhile). */
export const version = z.string();
/** A SHA-256 the caller saw: the server refuses when the calculation has changed since. */
export const sha = z.string().regex(/^[0-9a-f]{64}$/);

/** Names and reasons as they are compared: one spelling of every letter, lower case, single spaces. */
export const normalise = (s: string | null | undefined) => (s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
