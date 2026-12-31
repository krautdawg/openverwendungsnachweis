import type { Financing, FunderKind, LineKind, LineSource, ProofKind, VatBasis } from './common.ts';
import type { Conditions } from './conditions.ts';

/**
 * Everything the rules of a project need, loaded in one go by src/server/vn/projectFacts.ts. The functions that judge
 * (budget.ts, deadlines.ts) take this and `today` and touch neither clock nor database.
 */
export interface FundingFacts {
  id: string;
  funder: string;
  funderKind: FunderKind;
  reference: string | null;
  financing: Financing | null;
  amountCents: number;
  conditions: Conditions;
  /** Every proof of this funding that was filed, corrected versions included. */
  filed: { kind: ProofKind; from: string; to: string; filedOn: string }[];
}
export interface LineFacts {
  id: string;
  kind: LineKind;
  label: string;
  position: number;
  source: LineSource | null;
  /** In the current plan; null = the line is not in it, or there is no plan. */
  approvedCents: number | null;
  /** Counted expenses, or income received. */
  countedCents: number;
  /** Shares of open receipts: they count nowhere yet. */
  openCents: number;
}
export interface ProjectFacts {
  id: string;
  name: string;
  vatBasis: VatBasis | null;
  completedOn: string | null;
  fundings: FundingFacts[];
  plan: { id: string; version: number; approvedOn: string } | null;
  lines: LineFacts[];
  /** Receipts with a share here that are neither counted nor left out. */
  openReceipts: number;
  /** Receipts without a share here whose money may still belong here: open ones without any line, and credit notes of receipts of this project. `cents`: their payments together. */
  unassigned: { receipts: number; cents: number };
  /** What open and unassigned credit notes may still take off the counted expenses, as a positive amount. */
  openCreditCents: number;
  /** Counted payments by day. */
  expenses: { paidOn: string; cents: number }[];
  /** `grant`: money of a funder, by its line or because somebody named the funder. */
  incomes: { id: string; fundingId: string | null; grant: boolean; receivedOn: string; cents: number; spentOn: string | null }[];
  /** End of the commitment of things bought, one per receipt. */
  objects: { receiptId: string; until: string }[];
  /** Latest day of an invoice or payment of any receipt or income of the project, left-out ones included. */
  lastDay: string | null;
}
