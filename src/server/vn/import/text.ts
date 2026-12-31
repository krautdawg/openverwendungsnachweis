import { isoDate } from '../../../shared/dates.ts';
import { MAX_IMPORT_COLUMNS, MAX_IMPORT_ROWS } from '../../../shared/vn/imports.ts';
import { Problem } from '../../http/problem.ts';

/** Bytes to rows, amounts and days (from openjagdgenossenschaft and openbetreuung). Money never passes through a float, and nothing is guessed. */

/** `line` is the number a text editor or the spreadsheet shows. */
export interface Row { line: number; cells: string[] }

export const notATable = () => new Problem(422, 'not-a-table', 'Diese Datei ist keine Tabelle.', 'Nimm eine Datei im Format CSV, XLSX oder ODS mit einer Zeile für die Überschriften. Es wurde nichts übernommen.');
export const tooLarge = () => new Problem(413, 'table-too-large', 'Die Datei ist zu groß.', 'Eine Datei hat höchstens 5 MB, 5.000 Zeilen und 60 Spalten, alle Blätter zusammen. Teile sie, zum Beispiel nach Monaten. Es wurde nichts übernommen.');
/** One unreadable line refuses the whole file. The text names the line, never its content. */
export const badLine = (line: number, detail: string) => new Problem(422, 'unreadable-line', `Zeile ${line} der Datei lässt sich nicht lesen.`, `${detail} Es wurde nichts übernommen.`, { line });

/** UTF-8 with or without BOM; bytes that are no valid UTF-8 are Windows-1252, as a German Excel saves CSV. */
export function decode(bytes: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  if (text.includes('\0')) throw notATable();
  return text;
}

/** One line per cell. */
export const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** RFC 4180 with any separator. Quotes count only at the start of a cell. Empty lines and empty cells at the end are left out. */
export function readCsv(text: string, separator: string, { maxRows = Infinity, maxColumns = MAX_IMPORT_COLUMNS } = {}): Row[] {
  const out: Row[] = [];
  let [line, start, cell, quoted] = [1, 1, '', false];
  let cells: string[] = [];
  const endCell = () => {
    // Excel fills up with separators; a line of thousands would only keep the server busy.
    if (cells.length === 1000) throw tooLarge();
    cells.push(clean(cell));
    cell = '';
  };
  const endRecord = () => {
    endCell();
    while (cells.at(-1) === '') cells.pop();
    if (cells.length > maxColumns || (cells.length && start > MAX_IMPORT_ROWS)) throw tooLarge();
    if (cells.length) out.push({ line: start, cells });
    cells = [];
  };
  for (let i = 0; i < text.length && out.length < maxRows; i++) {
    const c = text[i]!;
    const newline = c === '\n' || (c === '\r' && text[i + 1] !== '\n');
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === separator) endCell();
    else if (newline) endRecord();
    else if (c !== '\r') cell += c;
    if (newline) {
      line++;
      if (!quoted) start = line;
    }
  }
  if (out.length >= maxRows) return out;
  if (quoted) throw badLine(start, 'Ein Anführungszeichen ist nicht geschlossen.');
  if (cell !== '' || cells.length) endRecord();
  return out;
}

/** "1.310,45", "12,3", "-250", "1.192,75 €" in whole cents; null when it is no amount. With decimal "." the signs swap. */
export function parseAmount(s: string, decimal: ',' | '.' = ','): number | null {
  const bare = s.replace(/^(€|EUR)|(€|EUR)$/g, '').replace(/\s/g, '').replace(/^\u2212/, '-');
  const m = (decimal === ',' ? /^([+-]?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/ : /^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/).exec(bare);
  if (!m) return null;
  const digits = m[2]!.replace(/[.,]/g, '');
  // The same bound as `cents` in shared/vn/common.ts.
  if (digits.replace(/^0+/, '').length > 10) return null;
  const value = Number(digits) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] === '-' && value ? -value : value;
}
/** An amount in a table of one's own: "1.234,56" and "1234.56". A point is a decimal sign only before one or two last digits, so "1,234" stays unread. */
export const tableAmount = (s: string) => parseAmount(s) ?? (/\.\d{1,2}\D*$/.test(s) ? parseAmount(s, '.') : null);

const DATES = [/^(?<d>\d{1,2})\.(?<m>\d{1,2})\.(?<y>\d{4})$/, /^(?<y>\d{4})-(?<m>\d{2})-(?<d>\d{2})$/];
/** "20.05.2026" or "2026-05-20" as a day that exists in the calendar, or null. */
export function parseDay(s: string): string | null {
  const g = DATES.map((d) => d.exec(s.trim())?.groups).find(Boolean);
  if (!g || Number(g.y) < 1990 || Number(g.y) > 2100) return null;
  const iso = `${g.y}-${g.m!.padStart(2, '0')}-${g.d!.padStart(2, '0')}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) || isoDate(new Date(t)) !== iso ? null : iso;
}
