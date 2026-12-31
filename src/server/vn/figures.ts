import { sql } from 'kysely';
import type { Basis, LineKind, LineSource } from '../../shared/vn/common.ts';
import type { Db } from '../db.ts';

/** One counted payment or income, in the columns a frozen proof copies. */
export interface FigureRow {
  side: LineKind;
  receiptId: string | null;
  incomeId: string | null;
  lineId: string;
  day: string;
  party: string;
  reason: string;
  ownNo: string | null;
  invoiceNo: string | null;
  invoiceOn: string | null;
  paymentCents: number;
  netCents: number | null;
  invoiceCents: number | null;
  basis: Basis | null;
  cents: number;
  /** Salary: whoever may not see single salaries gets only the sum of the line. */
  staff: boolean;
}
export interface FigureLine { id: string; kind: LineKind; label: string; position: number; source: LineSource | null; cents: number }
export interface Figures {
  /** By line, then day, then number. */
  rows: FigureRow[];
  lines: FigureLine[];
  expenses: number;
  income: number;
}

/**
 * What counts in a project between two days (null = all days): the only source of sums and rows for budget, proof, PDF,
 * XLSX and export. It reads the SQL function vn_counting, against which freezing a proof is checked too.
 */
export async function figuresOf(db: Db, projectId: string, from: string | null = null, to: string | null = null): Promise<Figures> {
  const { rows } = await sql<FigureRow>`
    select case when c.receipt_id is null then 'income' else 'expense' end as "side", c.receipt_id as "receiptId", c.income_id as "incomeId", c.line_id as "lineId", c.day, c.party, c.reason, c.own_no as "ownNo",
      c.invoice_no as "invoiceNo", c.invoice_on as "invoiceOn", c.payment_cents as "paymentCents", c.net_cents as "netCents", c.invoice_cents as "invoiceCents", c.basis, c.cents, coalesce(r.kind = 'staff', false) as "staff"
    from vn_counting(${projectId}::uuid, ${from}::date, ${to}::date) c join budget_line l on l.id = c.line_id left join receipt r on r.id = c.receipt_id
    order by l.kind, l.position, l.id, c.day, c.own_no nulls last, coalesce(c.receipt_id, c.income_id)`.execute(db);
  const lines = await db.selectFrom('budget_line').select(['id', 'kind', 'label', 'position', 'source']).where('project_id', '=', projectId).orderBy('kind').orderBy('position').orderBy('id').execute();
  const sum = (test: (r: FigureRow) => boolean) => rows.reduce((n, r) => (test(r) ? n + r.cents : n), 0);
  return { rows, lines: lines.map((l) => ({ ...l, cents: sum((r) => r.lineId === l.id) })), expenses: sum((r) => r.side === 'expense'), income: sum((r) => r.side === 'income') };
}

/** What is reserved but does not count yet: the shares of open receipts per line, and how many receipts are open in the project. */
export async function openOf(db: Db, projectId: string): Promise<{ receipts: number; lines: Map<string, number>; creditCents: number }> {
  const rows = await db.selectFrom('allocation as a').innerJoin('receipt as r', 'r.id', 'a.receipt_id').select(['a.line_id', 'a.receipt_id', 'a.cents']).where('a.project_id', '=', projectId).where('r.state', '=', 'open').execute();
  const lines = new Map<string, number>();
  for (const r of rows) lines.set(r.line_id, (lines.get(r.line_id) ?? 0) + r.cents);
  return { receipts: new Set(rows.map((r) => r.receipt_id)).size, lines, creditCents: rows.reduce((n, r) => n + Math.max(0, -r.cents), 0) };
}

/**
 * Receipts without a share in this project whose money may still belong to it: open ones without any line, unless their day lies outside the period of
 * every funder, and credit notes of its receipts. With them open, no sum of the project is complete. `from` and `to`: only what was paid on these days, or on no known day.
 */
export async function unassignedOf(db: Db, organizationId: string, projectId: string, from: string | null = null, to: string | null = null): Promise<{ receipts: number; cents: number; creditCents: number }> {
  const { rows: [r] } = await sql<{ receipts: number; cents: string; credits: string }>`
    select count(*)::int as receipts, coalesce(sum(r.amount_cents), 0) as cents, coalesce(sum(greatest(-r.amount_cents, 0)), 0) as credits
    from receipt r left join receipt p on p.id = r.credit_of and p.state <> 'left_out'
    where r.organization_id = ${organizationId}::uuid and r.state <> 'left_out' and (${from}::date is null or r.paid_on is null or r.paid_on between ${from}::date and ${to}::date) and not exists (select 1 from allocation a where a.receipt_id = r.id and a.project_id = ${projectId}::uuid)
      and case when exists (select 1 from allocation a where a.receipt_id = p.id) then exists (select 1 from allocation a where a.receipt_id = p.id and a.project_id = ${projectId}::uuid)
        else r.state = 'open' and not exists (select 1 from allocation a where a.receipt_id = r.id)
          and (r.paid_on is null or not exists (select 1 from funding f where f.project_id = ${projectId}::uuid) or exists (select 1 from funding f where f.project_id = ${projectId}::uuid and (vn_period(f.id) is null or r.paid_on <@ vn_period(f.id)))
            or (select count(*) from project where organization_id = r.organization_id) = 1) end`.execute(db);
  return { receipts: r!.receipts, cents: Number(r!.cents), creditCents: Number(r!.credits) };
}
