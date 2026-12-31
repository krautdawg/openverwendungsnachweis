import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../../../shared/auth.ts';
import type { PointCode } from '../../../../shared/vn/points.ts';
import type { Receipt } from '../../../../shared/vn/receiptForms.ts';
import { useText, type Tx } from '../../../lang/index.ts';
import { ApiError } from '../../../lib/api.ts';
import { moneyKeys } from '../shared/queries.ts';

/** After a write that moves money: everything that shows amounts loads again. */
export function useRefresh() {
  const qc = useQueryClient();
  return useCallback(() => Promise.all(moneyKeys.map((queryKey) => qc.invalidateQueries({ queryKey }))), [qc]);
}
export const errorText = (tx: Tx, err: unknown) => (err instanceof ApiError ? [err.problem.title, err.problem.detail, ...(err.problem.errors ?? []).map((e) => e.message)].filter(Boolean).join(' ') : tx('shell.tryAgain'));

/** Every project, not only assigned ones: decides about periods, sees staff costs. */
export const isOffice = (me: Me) => me.permissions.grants === 'write';
export const mayEnter = (me: Me) => isOffice(me) || me.permissions.own_grants === 'write';

/** Points that a person solves in the sheet; the others need the split or the whole receipt. */
export const IN_SHEET: readonly PointCode[] = ['payday', 'future', 'payee', 'reason', 'net_missing', 'outside', 'duplicate', 'invoice_over', 'payment_proof'];
/** Of these, the ones that need a decision with a reason; the others are a field of the receipt. */
export const DECISIONS: readonly PointCode[] = ['outside', 'duplicate', 'invoice_over', 'payment_proof'];
/** Points about the rules of the project. */
export const IN_RULES: readonly PointCode[] = ['vat_open', 'period_missing'];

/** "R06 Bürobedarf"; without both, what it is. */
export function useReceiptName() {
  const tx = useText();
  return useCallback((r: Pick<Receipt, 'withheld' | 'ownNo' | 'reason' | 'payee'>) => (r.withheld ? tx('receipts.kind.staff') : [r.ownNo, r.reason ?? r.payee].filter(Boolean).join(' ') || tx('vn.receipt.noNumber')), [tx]);
}

export const Alert = ({ children }: { children: React.ReactNode }) => <div className="alert alert-error" role="alert">{children}</div>;
