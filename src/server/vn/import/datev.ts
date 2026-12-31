import { Problem } from '../../http/problem.ts';
import { badLine, readCsv, type Row } from './text.ts';

/** DATEV Buchungsstapel (`EXTF`, category 21): the first line says what the file is, the second names the columns. */
const COLUMNS = ['Umsatz (ohne Soll/Haben-Kz)', 'Soll/Haben-Kennzeichen', 'WKZ Umsatz', 'Konto', 'Gegenkonto (ohne BU-Schlüssel)', 'Belegdatum', 'Belegfeld 1', 'Buchungstext', 'KOST1 - Kostenstelle'] as const;
/** The format has 125 columns. */
const MAX_COLUMNS = 200;

const notDatev = () => new Problem(422, 'not-a-datev-file', 'Das ist kein DATEV-Buchungsstapel.', 'Exportiere die Buchungen im DATEV-Format (Buchungsstapel, EXTF). Andere Dateien gehen als Tabelle. Es wurde nichts übernommen.');

export const isDatev = (text: string) => /^"?(EXTF|DTVF)"?;/.test(text);

export interface DatevFile {
  /** Berater, Mandant and columns: the mapping of accounts belongs to this client, not to every DATEV file. */
  client: string[];
  /** Days without a year belong to this period. */
  period: { from: string; to: string } | null;
  header: string[];
  /** Only the nine columns above, in that order. */
  rows: Row[];
}

const isoOf = (s = '') => (/^(19|20)\d{6}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : null);

export function readDatev(text: string): DatevFile {
  const [head, names, ...rows] = readCsv(text, ';', { maxColumns: MAX_COLUMNS });
  if (!head || !isDatev(text) || head.cells[2] !== '21') throw notDatev();
  const at = COLUMNS.map((c) => names?.cells.indexOf(c) ?? -1);
  // A cost centre is optional, and some programs shorten the name of the last account.
  at[4] = names?.cells.findIndex((c) => c.startsWith('Gegenkonto')) ?? -1;
  at[8] = names?.cells.findIndex((c) => c.startsWith('KOST1')) ?? -1;
  if (at.slice(0, 8).some((i) => i < 0)) throw notDatev();
  if (!rows.length) throw badLine(3, 'Dort steht keine Buchung.');
  const [from, to] = [isoOf(head.cells[14]), isoOf(head.cells[15])];
  return { client: [head.cells[10] ?? '', head.cells[11] ?? '', ...names!.cells], period: from && to && from <= to ? { from, to } : null, header: [...COLUMNS], rows: rows.map((r) => ({ line: r.line, cells: at.map((i) => r.cells[i] ?? '') })) };
}

/** "1503" is 15 March of the year of the period; null when the year is not clear. */
export function documentDay(s: string, period: DatevFile['period']): string | null {
  const m = /^(\d{1,2})(\d{2})$/.exec(s);
  if (!m || !period) return null;
  const days: string[] = [];
  for (let y = Number(period.from.slice(0, 4)); y <= Number(period.to.slice(0, 4)); y++) {
    const day = `${y}-${m[2]}-${m[1]!.padStart(2, '0')}`;
    if (day >= period.from && day <= period.to && new Date(`${day}T00:00:00Z`).toJSON()?.startsWith(day)) days.push(day);
  }
  return days.length === 1 ? days[0]! : null;
}
