import type { Basis, ImportLayout, ReceiptKind, VatBasis } from '../../../shared/vn/common.ts';
import type { ImportMapping } from '../../../shared/vn/imports.ts';
import { documentDay, type DatevFile } from './datev.ts';
import type { Column } from './read.ts';
import { parseAmount, parseDay, tableAmount } from './text.ts';

/** One row of a file with the mapping of the run: what it says, and what cannot be read. Nothing is guessed and nothing is asked here. */
export interface RowShare { projectId: string; lineId: string; basis: Basis; cents: number }
export interface Parsed {
  ownNo: string | null;
  kind: ReceiptKind;
  payee: string | null;
  reason: string | null;
  invoiceNo: string | null;
  invoiceOn: string | null;
  /** Day of payment. */
  paidOn: string | null;
  /** As a receipt has it: above zero = paid, below zero = money came back. */
  amountCents: number | null;
  netCents: number | null;
  invoiceCents: number | null;
  note: string | null;
  splitNote: string | null;
  shares: RowShare[];
  /** Day of the document, when the file does not know the day of payment. */
  documentOn: string | null;
  /** False for a booking that moves no money of a bank or cash account: never a payment. */
  payment: boolean;
  /** Where money received goes, once a person says so. */
  income: { projectId: string; lineId: string; fundingId?: string | null } | null;
}
export const ERROR_CODES = ['amountMissing', 'amount', 'zero', 'day', 'share', 'net', 'invoiceAmount', 'kind', 'tooLong', 'sum', 'pending', 'currency'] as const;
export interface RowError { column: string | null; code: (typeof ERROR_CODES)[number] }

/** A line of a plan with what a share there needs. */
export interface PlanLine { id: string; projectId: string; project: string; label: string; kind: 'expense' | 'income'; source: string | null; vatBasis: VatBasis | null; /** Who the money on a line of the grant can come from. */ funders: { id: string; funder: string }[] }
export interface ParseContext { layout: ImportLayout; header: readonly string[]; mapping: ImportMapping; period: DatevFile['period']; lines: ReadonlyMap<string, PlanLine> }

const empty = (): Parsed => ({ ownNo: null, kind: 'bill', payee: null, reason: null, invoiceNo: null, invoiceOn: null, paidOn: null, amountCents: null, netCents: null, invoiceCents: null, note: null, splitNote: null, shares: [], documentOn: null, payment: true, income: null });

/** Salaries are hidden from whoever may not see single staff costs, so a row that speaks of one is taken as such when the file has no column for the kind. */
const SALARY = /(?<![\p{L}])(gehalt|gehälter|gehaltsabrechnung|lohn|löhne|lohnkosten|personalkosten|sozialversicherungsbeiträge|salary|wages)(?![\p{L}])/iu;
const KINDS: [RegExp, ReceiptKind][] = [[/^(personal|personalkosten|gehalt|lohn|staff)$/i, 'staff'], [/^(rechnung|beleg|bill|)$/i, 'bill'], [/^(sonstiges?|andere[rs]?|other)$/i, 'other']];
const SUM = /^(zwischen|gesamt|end)?summe\b|^gesamt\b|^total\b/i;

/** The whole amount on one line, in the basis its project reckons with. */
export const wholeTo = (line: PlanLine, p: Pick<Parsed, 'amountCents' | 'netCents'>): RowShare => {
  const net = line.vatBasis === 'net' && p.netCents !== null;
  return { projectId: line.projectId, lineId: line.id, basis: net ? 'net' : 'gross', cents: net ? p.netCents! : p.amountCents! };
};

export function parseRow(ctx: ParseContext, cells: readonly string[]): { parsed: Parsed; errors: RowError[] } {
  const errors: RowError[] = [];
  const parsed = ctx.layout === 'bank' ? bankRow(cells, errors) : ctx.layout === 'datev' ? datevRow(ctx, cells, errors) : tableRow(ctx, cells, errors);
  return { parsed, errors };
}

function tableRow({ header, mapping, lines }: ParseContext, cells: readonly string[], errors: RowError[]): Parsed {
  const p = empty();
  const columns = mapping.columns ?? {};
  const cell = (name: string | undefined) => (name === undefined ? '' : (cells[header.indexOf(name)] ?? ''));
  const words = (c: Column, max: number) => {
    const s = cell(columns[c]);
    if (s.length > max) errors.push({ column: columns[c]!, code: 'tooLong' });
    return s || null;
  };
  const read = <T>(c: Column, code: RowError['code'], parse: (s: string) => T | null) => {
    const s = cell(columns[c]);
    const v = s ? parse(s) : null;
    if (s && v === null) errors.push({ column: columns[c]!, code });
    return v;
  };
  p.ownNo = words('ownNo', 60);
  p.payee = words('payee', 200);
  p.reason = words('reason', 500);
  p.invoiceNo = words('invoiceNo', 100);
  if (cells.some((c) => SUM.test(c)) && !cell(columns.paidOn) && !cell(columns.invoiceOn)) {
    errors.splice(0, errors.length, { column: null, code: 'sum' });
    return { ...p, amountCents: tableAmount(cell(columns.amount)) };
  }
  p.paidOn = read('paidOn', 'day', parseDay);
  p.invoiceOn = read('invoiceOn', 'day', parseDay);
  p.amountCents = read('amount', 'amount', tableAmount);
  p.netCents = read('net', 'net', tableAmount);
  p.invoiceCents = read('invoiceAmount', 'invoiceAmount', tableAmount);
  if (!cell(columns.amount)) errors.push({ column: columns.amount ?? null, code: 'amountMissing' });
  if (p.amountCents === 0) errors.push({ column: columns.amount!, code: 'zero' });
  // The same rule as receipt_net in the database.
  if (p.netCents !== null && p.amountCents !== null && (Math.sign(p.netCents) !== Math.sign(p.amountCents) || Math.abs(p.netCents) > Math.abs(p.amountCents))) errors.push({ column: columns.net!, code: 'net' });
  if (p.invoiceCents !== null && p.invoiceCents <= 0) errors.push({ column: columns.invoiceAmount!, code: 'invoiceAmount' });
  p.kind = columns.kind === undefined ? (SALARY.test(p.reason ?? '') ? 'staff' : 'bill') : (read('kind', 'kind', (s) => KINDS.find(([is]) => is.test(s))?.[1] ?? null) ?? 'bill');

  for (const [name, lineId] of Object.entries(mapping.lineColumns ?? {})) {
    const [s, line] = [cell(name), lines.get(lineId)];
    if (!s || !line) continue;
    const cents = tableAmount(s);
    if (cents === null) errors.push({ column: name, code: 'share' });
    else if (cents) {
      // Two columns may go to the same line.
      const there = p.shares.find((x) => x.lineId === lineId);
      if (there) there.cents += cents;
      else p.shares.push({ projectId: line.projectId, lineId, basis: line.vatBasis === 'net' ? 'net' : 'gross', cents });
    }
  }
  p.shares = p.shares.filter((s) => s.cents !== 0);
  const target = lines.get(mapping.costCentres?.[cell(columns.costCentre)]?.lineId ?? '');
  if (!p.shares.length && target && p.amountCents) p.shares = [wholeTo(target, p)];
  const note = words('note', 2000);
  // Beside a split the remark is its key and the reason for it.
  if (p.shares.length > 1 && note && note.length <= 500) p.splitNote = note;
  else p.note = note;
  return p;
}

function bankRow([day = '', name = '', purpose = '', amount = '', pending = '']: readonly string[], errors: RowError[]): Parsed {
  if (pending) errors.push({ column: null, code: 'pending' });
  const reason = purpose.slice(0, 500) || null;
  return { ...empty(), kind: SALARY.test(purpose) ? 'staff' : 'bill', payee: name.slice(0, 200) || null, reason, paidOn: day || null, amountCents: -Number(amount) };
}

function datevRow({ mapping, period, lines }: ParseContext, [amount = '', side = '', currency = '', account = '', contra = '', day = '', no = '', text = '', centre = '']: readonly string[], errors: RowError[]): Parsed {
  const banks = mapping.bankAccounts ?? [];
  const [own, other] = [banks.includes(account), banks.includes(contra)];
  const cents = parseAmount(amount);
  // Debit on the account and the bank as contra account: money goes out. From one own account to another nothing is paid.
  const out = other ? side === 'S' : side === 'H';
  const p: Parsed = { ...empty(), kind: SALARY.test(text) ? 'staff' : 'bill', ownNo: no.slice(0, 60) || null, reason: text.slice(0, 500) || null, amountCents: cents === null ? null : out ? cents : -cents, documentOn: documentDay(day, period), payment: own !== other };
  if (!p.payment) return { ...p, amountCents: cents };
  if (cents === null) errors.push({ column: null, code: amount ? 'amount' : 'amountMissing' });
  else if (cents === 0) errors.push({ column: null, code: 'zero' });
  if (currency && currency !== 'EUR') errors.push({ column: null, code: 'currency' });
  const target = lines.get((mapping.costCentres?.[centre] ?? mapping.costCentres?.[own ? contra : account])?.lineId ?? '');
  if (target && p.amountCents) p.shares = [wholeTo(target, p)];
  return p;
}
