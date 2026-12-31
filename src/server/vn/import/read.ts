import { normalise, type ImportLayout } from '../../../shared/vn/common.ts';
import { COLUMNS, MAX_IMPORT_BYTES } from '../../../shared/vn/imports.ts';
import { Problem } from '../../http/problem.ts';
import { sha256Of } from '../../files/store.ts';
import { isCamt053, readCamt053 } from './camt053.ts';
import { isDatev, readDatev, type DatevFile } from './datev.ts';
import { sheetsOf } from './sheet.ts';
import { decode, notATable, readCsv, tooLarge, type Row } from './text.ts';

/** A file as plain rows below their headers, whatever it came as. Rows of a bank or DATEV file hold only the cells that are used. */
export interface FileSheet { name: string; header: string[]; rows: Row[] }
export interface ReadFile {
  layout: ImportLayout;
  /** One for a file without sheets. */
  sheets: FileSheet[];
  /** The sheet that looks most like a list of receipts. */
  best: number;
  period: DatevFile['period'];
  /** SHA-256 of the header, under which the mapping is remembered. */
  signatures: string[];
}

export type Column = (typeof COLUMNS)[number];
/** Usual headers, normalised by `plain`. A name that can mean two things ("Datum", "Nr. der Zahlung") is missing on purpose. */
const NAMES: Record<Column, readonly string[]> = {
  ownNo: ['beleg', 'beleg nr', 'belegnr', 'belegnummer', 'beleg nummer', 'nr', 'lfd nr', 'laufende nr', 'laufende nummer', 'receipt', 'receipt no'],
  kind: ['art', 'belegart', 'art des belegs', 'kind'],
  payee: ['empfänger', 'zahlungsempfänger', 'empfänger der zahlung', 'lieferant', 'kreditor', 'firma', 'rechnungssteller', 'name', 'payee'],
  reason: ['zweck', 'verwendungszweck', 'grund', 'grund der zahlung', 'gegenstand', 'beschreibung', 'purpose', 'reason'],
  invoiceNo: ['rechnungsnummer', 'rechnungsnr', 'rechnungs nr', 'rechnung nr', 're nr', 'invoice no'],
  invoiceOn: ['rechnung vom', 'rechnungsdatum', 'datum der rechnung', 'rechnungstag', 'belegdatum', 'invoice date'],
  paidOn: ['zahlung am', 'bezahlt am', 'gezahlt am', 'zahltag', 'zahlungsdatum', 'zahldatum', 'zahlungstag', 'tag der zahlung', 'datum der zahlung', 'paid on'],
  amount: ['betrag', 'betrag eur', 'betrag in eur', 'zahlbetrag', 'bruttobetrag', 'betrag brutto', 'brutto', 'ausgabe', 'amount'],
  net: ['netto', 'nettobetrag', 'betrag netto', 'net'],
  invoiceAmount: ['rechnungsbetrag', 'rechnungssumme', 'invoice amount'],
  costCentre: ['kostenstelle', 'kst', 'kost1', 'cost centre'],
  note: ['bemerkung', 'bemerkungen', 'anmerkung', 'anmerkungen', 'notiz', 'notizen', 'kommentar', 'note'],
};
export const plain = (s: string) => normalise(s.replaceAll('€', ' eur ').replace(/[.,:;()[\]/_*-]/g, ' '));
export const meaningOf = (header: string) => {
  const name = header.length > 100 ? '' : plain(header);
  return COLUMNS.find((c) => NAMES[c].includes(name));
};

const known = (cells: readonly string[]) => new Set(cells.map(meaningOf).filter(Boolean)).size;
const filled = (cells: readonly string[]) => cells.filter(Boolean).length;
/** The row with the most usual names near the top; without any, the first one with two filled cells. */
function headerAt(rows: readonly Row[]) {
  const top = rows.slice(0, 30);
  const most = Math.max(0, ...top.map((r) => known(r.cells)));
  return top.findIndex((r) => (most > 1 ? known(r.cells) === most : filled(r.cells) > 1));
}

/** Every column gets a name of its own, also one without a header. */
function headerOf(cells: readonly string[], width: number) {
  const used = new Set<string>();
  return Array.from({ length: width }, (_, i) => {
    const name = (cells[i] ?? '').slice(0, 180) || `Spalte ${i + 1}`;
    let unique = name;
    for (let n = 2; used.has(unique); n++) unique = `${name} (${n})`;
    used.add(unique);
    return unique;
  });
}

function asTable(name: string, all: Row[]): FileSheet | undefined {
  const at = headerAt(all);
  if (at < 0) return undefined;
  // No field holds more than 2,000 characters; one more is enough to say that a cell is too long.
  const rows = all.slice(at + 1).map((r) => ({ line: r.line, cells: r.cells.map((c) => c.slice(0, 2001)) }));
  return { name, header: headerOf(all[at]!.cells, Math.max(...all.slice(at).map((r) => r.cells.length))), rows };
}

/** The separator that finds the most usual names, or the most cells in the header. */
function csvRows(text: string) {
  const score = (separator: string) => {
    let rows: Row[];
    try {
      rows = readCsv(text, separator, { maxRows: 30 });
    } catch {
      return -1;
    }
    const at = headerAt(rows);
    return at < 0 ? -1 : known(rows[at]!.cells) * 1000 + filled(rows[at]!.cells);
  };
  const best = [';', ',', '\t'].map((s) => ({ s, score: score(s) })).sort((a, b) => b.score - a.score)[0]!;
  return readCsv(text, best.score < 0 ? ';' : best.s);
}

function readTable(bytes: Buffer): FileSheet[] {
  const all = sheetsOf(bytes) ?? [{ name: '', rows: csvRows(decode(bytes)) }];
  const sheets = all.flatMap((s) => asTable(s.name, s.rows) ?? []);
  if (!sheets.length) throw notATable();
  if (sheets.every((s) => !s.rows.length)) throw new Problem(422, 'empty-table', 'Unter den Überschriften steht keine Zeile.', 'Prüfe, ob Du die richtige Datei gewählt hast. Es wurde nichts übernommen.');
  return sheets;
}

/** What a file holds. `wanted`: the kind a person chose; without it the content decides, never the name. */
export function readFile(bytes: Buffer, wanted?: ImportLayout): ReadFile {
  if (bytes.length > MAX_IMPORT_BYTES) throw tooLarge();
  const text = bytes.toString('latin1', 0, 2) === 'PK' || bytes.toString('hex', 0, 4) === 'd0cf11e0' ? null : decode(bytes);
  const layout: ImportLayout = text !== null && isCamt053(text) ? 'bank' : text !== null && isDatev(text) ? 'datev' : 'table';
  if (wanted && wanted !== layout) throw wrongKind(wanted);
  if (layout === 'bank') {
    // The names of the elements in the file serve as headers.
    const rows = readCamt053(text!).map((r, i) => ({ line: i + 1, cells: [r.bookedOn, r.name, r.purpose, String(r.amountCents), r.pending ? 'PDNG' : ''] }));
    if (!rows.length) throw new Problem(422, 'no-bookings', 'In dieser Datei steht keine Buchung.', 'Wähle bei der Bank einen längeren Zeitraum. Es wurde nichts übernommen.');
    return { layout, sheets: [{ name: '', header: ['BookgDt', 'Nm', 'Ustrd', 'Amt', 'Sts'], rows }], best: 0, period: null, signatures: [''] };
  }
  if (layout === 'datev') {
    const { client, period, header, rows } = readDatev(text!);
    return { layout, sheets: [{ name: '', header, rows }], best: 0, period, signatures: [sha256Of(Buffer.from(JSON.stringify(client)))] };
  }
  // XML that is no bank statement would otherwise end as a table with one strange column.
  if (text !== null && /^\s*</.test(text)) throw notATable();
  const sheets = readTable(bytes);
  const score = (s: FileSheet) => (s.rows.length ? known(s.header) + 1 : 0);
  const best = sheets.reduce((b, s, i) => (score(s) > score(sheets[b]!) ? i : b), 0);
  return { layout, sheets, best, period: null, signatures: sheets.map((s) => sha256Of(Buffer.from(JSON.stringify(s.header)))) };
}

const wrongKind = (wanted: ImportLayout) =>
  wanted === 'bank' ? new Problem(422, 'not-a-bank-file', 'Das ist kein Kontoauszug im Format CAMT.053.', 'Lade den Auszug bei Deiner Bank als CAMT.053 herunter, eine Datei mit der Endung XML. Es wurde nichts übernommen.')
  : wanted === 'datev' ? new Problem(422, 'not-a-datev-file', 'Das ist kein DATEV-Buchungsstapel.', 'Exportiere die Buchungen im DATEV-Format (Buchungsstapel, EXTF). Andere Dateien gehen als Tabelle. Es wurde nichts übernommen.')
  : new Problem(422, 'not-a-list', 'Das ist keine eigene Tabelle.', 'Die Datei sieht nach einem Kontoauszug oder einem DATEV-Export aus. Lies sie ohne Angabe der Art ein. Es wurde nichts übernommen.');
