import { z } from 'zod';
import { cents, DECISIONS, IMPORT_LAYOUTS, IMPORT_STATUS, LINE_KINDS, nextCursor, page } from './common.ts';
import { pointDto } from './points.ts';

/** Reading files of a bank, a spreadsheet or DATEV (design §4, lane l3). */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
/** The last line of a file that may hold something, so the number of a line is at most this. Also the most rows of all sheets together. */
export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_COLUMNS = 60;
export const importQuery = z.object({ layout: z.enum(IMPORT_LAYOUTS).optional() });
export const sampleInput = z.object({ sample: z.enum(IMPORT_LAYOUTS) }).strict();
/** What a column of a table can hold. */
export const COLUMNS = ['ownNo', 'kind', 'payee', 'reason', 'invoiceNo', 'invoiceOn', 'paidOn', 'amount', 'net', 'invoiceAmount', 'costCentre', 'note'] as const;
const target = z.object({ projectId: z.uuid(), lineId: z.uuid() }).strict();
/** Keys are headers of the file. `lineColumns`: a column per budget line, holding its share. `costCentres`: cost centre or account to a line. */
export const importMapping = z.object({
  sheet: z.string().max(200).nullable().optional(), columns: z.partialRecord(z.enum(COLUMNS), z.string().max(200)).optional(), lineColumns: z.record(z.string().max(200), z.uuid()).optional(), bankAccounts: z.array(z.string().max(20)).max(20).optional(), costCentres: z.record(z.string().max(40), target).optional(),
}).strict();
export type ImportMapping = z.infer<typeof importMapping>;

const perDecision = z.object({ new: z.number(), match: z.number(), income: z.number(), skip: z.number() });
export const importRun = z.object({
  id: z.uuid(), layout: z.enum(IMPORT_LAYOUTS), fileName: z.string(), status: z.enum(IMPORT_STATUS), rows: z.number(), errors: z.number(), counts: perDecision, createdAt: z.string(), finishedAt: z.string().nullable(),
});
export type ImportRun = z.infer<typeof importRun>;
export const importList = z.object({ items: z.array(importRun), nextCursor });
/**
 * `sameFile`: an earlier run read the same bytes. `effect`: what a commit adds to each line, counted and open. `accounts`: the accounts of a
 * DATEV file, the most used first; `costCentres`: what stands in the column with the cost centre. `lines`: every line a row can go to.
 */
export const importPreview = importRun.extend({
  sheets: z.array(z.string()), header: z.array(z.string()), mapping: importMapping, mappingFrom: z.enum(['file', 'last_time']).nullable(), accounts: z.array(z.string()), costCentres: z.array(z.string()), sameFile: z.object({ id: z.uuid(), at: z.string() }).nullable(),
  effect: z.array(z.object({ lineId: z.uuid(), project: z.string(), line: z.string(), countedCents: cents, openCents: cents })),
  /** `funders`: for a line of the grant with several of them; money on it needs one. */
  lines: z.array(z.object({ id: z.uuid(), projectId: z.uuid(), project: z.string(), label: z.string(), kind: z.enum(LINE_KINDS), funders: z.array(z.object({ id: z.uuid(), funder: z.string() })) })),
});
export type ImportPreview = z.infer<typeof importPreview>;

export const importRowQuery = z.object({ decision: z.enum(DECISIONS).optional(), errors: z.enum(['true']).optional(), ...page });
/**
 * `candidates`: receipts this debit could be the payment of, best first; in a table or DATEV file the receipt that is already there.
 * `amountCents`: in a bank statement with the sign of the bank, otherwise as paid. `day`: with `hint` only the day of the document.
 */
export const importRowDto = z.object({
  rowNo: z.number(), decision: z.enum(DECISIONS), errors: z.array(z.object({ column: z.string().nullable(), message: z.string() })), hint: z.enum(['document_date']).nullable(),
  ownNo: z.string().nullable(), payee: z.string().nullable(), reason: z.string().nullable(), day: z.string().nullable(), amountCents: cents.nullable(), projectId: z.uuid().nullable(), lineId: z.uuid().nullable(), fundingId: z.uuid().nullable(), matchId: z.uuid().nullable(),
  shares: z.array(z.object({ lineId: z.uuid(), project: z.string(), line: z.string(), cents })),
  candidates: z.array(z.object({ id: z.uuid(), ownNo: z.string().nullable(), payee: z.string().nullable(), paidOn: z.string().nullable(), amountCents: cents })), points: z.array(pointDto),
});
export type ImportRowDto = z.infer<typeof importRowDto>;
export const importRows = z.object({ items: z.array(importRowDto), nextCursor });
export const importRowParams = z.object({ id: z.uuid(), rowNo: z.coerce.number().int().min(1).max(MAX_IMPORT_ROWS) });
export const importRowPatch = z.object({ decision: z.enum(DECISIONS), matchId: z.uuid().nullable().optional(), projectId: z.uuid().nullable().optional(), lineId: z.uuid().nullable().optional(), /** Whose payout an income is, when the project has several funders. */ fundingId: z.uuid().nullable().optional() }).strict();
/** The numbers the person saw: 409 `import-changed` when they no longer hold. */
export const commitInput = z.object({ expected: perDecision }).strict();
