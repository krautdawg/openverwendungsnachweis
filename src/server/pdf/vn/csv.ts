import type { FastifyReply } from 'fastify';
import type { XlsxCell } from '../../exports/xlsx.ts';
import { sendFile } from '../../http/upload.ts';

const amount = (cents: number) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)},${String(Math.abs(cents) % 100).padStart(2, '0')}`;
function cell(v: XlsxCell): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object') return 'cents' in v ? amount(v.cents) : v.date.split('-').reverse().join('.');
  // A text never starts as a formula in a spreadsheet; amounts are not text, so −35,70 stays a number.
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
/** CSV as German spreadsheets open it: semicolons, decimal comma, UTF-8 with a mark. */
export const csvOf = (rows: readonly (readonly XlsxCell[])[]) => Buffer.from('\ufeff' + rows.map((r) => r.map(cell).join(';') + '\r\n').join(''), 'utf8');
export const sendCsv = (reply: FastifyReply, name: string, rows: readonly (readonly XlsxCell[])[]) => sendFile(reply, { name: name.replace(/[\\/:*?"<>|]/g, '-'), mime_type: 'text/csv' }, csvOf(rows));
