import { addDays } from '../../../shared/dates.ts';
import { MAX_IMPORT_ROWS } from '../../../shared/vn/imports.ts';
import { Problem } from '../../http/problem.ts';
import { badLine, clean, parseAmount, parseDay, tooLarge } from './text.ts';
import { all, readXml, textAt, type XmlNode } from './xml.ts';

/**
 * CAMT.053, versions 02 and 08 (from openbetreuung). Between them only the names (`Pty`) and the status (`Sts/Cd`) sit in another
 * place. Only what a receipt needs leaves this file: day, name, purpose and amount; no IBAN and no balance.
 */
export interface BankRow {
  bookedOn: string;
  /** Below zero = money went out. */
  amountCents: number;
  name: string;
  purpose: string;
  /** Not booked yet: it can still disappear. */
  pending: boolean;
}

export const isCamt053 = (text: string) => /<(?:[\w.-]+:)?BkToCstmrStmt[\s>]/.test(text);
const severalAccounts = () => new Problem(422, 'several-accounts', 'In der Datei stehen mehrere Konten.', 'Lade die Umsätze für jedes Konto einzeln herunter. Es wurde nichts übernommen.');
const doesNotAddUp = () => new Problem(422, 'does-not-add-up', 'Die Datei geht nicht auf.', 'Anfangsbestand und Buchungen ergeben nicht den Endbestand der Datei. Vielleicht fehlt eine Zeile. Lade die Datei noch einmal bei der Bank herunter. Es wurde nichts übernommen.');

function dayAt(n: XmlNode, path: string) {
  // Day, or a time whose first ten characters are the bank's day.
  const day = parseDay(textAt(n, `${path}/Dt`, `${path}/DtTm`).slice(0, 10));
  if (!day) throw badLine(n.line, 'Dort fehlt ein lesbares Datum.');
  return day;
}

function amountAt(n: XmlNode) {
  const amt = all(n, 'Amt')[0];
  const cents = parseAmount(amt?.text.trim() ?? '', '.');
  if (cents === null) throw badLine(n.line, 'Dort fehlt ein lesbarer Betrag.');
  if (amt!.attrs.Ccy !== 'EUR') throw badLine(n.line, 'Die App führt nur Beträge in Euro.');
  const side = textAt(n, 'CdtDbtInd');
  if (side !== 'CRDT' && side !== 'DBIT') throw badLine(n.line, 'Dort steht nicht, ob Geld kommt oder geht.');
  return side === 'DBIT' && cents ? -cents : cents;
}

function readEntry(n: XmlNode, pending: boolean): BankRow {
  const amountCents = amountAt(n);
  const details = all(n, 'NtryDtls/TxDtls');
  const other = amountCents > 0 ? 'Dbtr' : 'Cdtr';
  // A collective booking has several parties: it stays one booking without a name.
  const one = details.length === 1 ? details[0]! : null;
  return {
    bookedOn: pending ? parseDay(textAt(n, 'BookgDt/Dt', 'ValDt/Dt')) ?? '' : dayAt(n, 'BookgDt'), amountCents, pending,
    name: clean(one ? textAt(one, `RltdPties/${other}/Pty/Nm`, `RltdPties/${other}/Nm`) : ''),
    purpose: clean(details.flatMap((d) => all(d, 'RmtInf/Ustrd').map((u) => u.text)).join(' ') || textAt(n, 'AddtlNtryInf')),
  };
}

function readStatement(s: XmlNode) {
  const balance = (...codes: string[]) => all(s, 'Bal').find((b) => codes.includes(textAt(b, 'Tp/CdOrPrtry/Cd')));
  const [previous, opening, closing] = [balance('PRCD'), balance('OPBD'), balance('CLBD')];
  const rows = all(s, 'Ntry').map((n) => readEntry(n, textAt(n, 'Sts/Cd', 'Sts') !== 'BOOK')).filter((r) => r.amountCents !== 0);
  const start = opening ?? previous;
  const [first, last] = [start ? amountAt(start) : null, closing ? amountAt(closing) : null];
  if (first !== null && last !== null && first + rows.reduce((n, r) => n + (r.pending ? 0 : r.amountCents), 0) !== last) throw doesNotAddUp();
  return { iban: textAt(s, 'Acct/Id/IBAN', 'Acct/Id/Othr/Id').replace(/\s/g, ''), from: opening ? dayAt(opening, 'Dt') : previous ? addDays(dayAt(previous, 'Dt'), 1) : (rows[0]?.bookedOn ?? ''), first, last, rows };
}

export function readCamt053(text: string): BankRow[] {
  // Banks deliver one statement per day in one file: each must add up, and each must begin where the one before ended.
  const parts = all(readXml(text), 'BkToCstmrStmt/Stmt').map(readStatement).sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  if (!parts.length) throw badLine(1, 'Dort steht kein Kontoauszug.');
  if (new Set(parts.map((p) => p.iban)).size > 1) throw severalAccounts();
  parts.forEach((p, i) => {
    const before = parts[i - 1]?.last ?? null;
    if (before !== null && p.first !== null && p.first !== before) throw doesNotAddUp();
  });
  const rows = parts.flatMap((p) => p.rows);
  if (rows.length > MAX_IMPORT_ROWS) throw tooLarge();
  return rows;
}
