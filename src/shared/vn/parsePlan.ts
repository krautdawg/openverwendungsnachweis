import type { UiLang } from '../lang.ts';
import { normalise, type LineKind } from './common.ts';
import type { PlanLineInput, PlanParsed } from './grants.ts';

/** Written straight into the answer, so both languages stand here and not in the catalogue of problems. */
const SAY = {
  de: {
    noAmount: 'Hier steht kein Betrag.', noLabel: 'Hier fehlt der Name der Position.', many: 'Hier stehen mehrere Beträge. Kopiere nur die Spalten mit Name und bewilligtem Betrag.', negative: 'Der Betrag ist kleiner als 0.', sum: 'Das ist eine Summe. Sie wird aus den Positionen gerechnet.',
    twice: 'Diese Position steht schon weiter oben.', kind: 'Es ist nicht klar, ob das eine Ausgabe oder eine Einnahme ist.', long: 'Der Name hat mehr als 200 Zeichen.', tooMany: 'Mehr als 200 Positionen gehen nicht.', cents: 'Der Betrag hat mehr als zwei Stellen nach dem Komma, oder er ist zu hoch.', space: 'Vor dem Betrag steht noch eine Zahl. Trenne Name und Betrag mit einem Semikolon.',
  },
  en: {
    noAmount: 'There is no amount here.', noLabel: 'The name of the line is missing here.', many: 'There are several amounts here. Copy only the columns with the name and the approved amount.', negative: 'The amount is below 0.', sum: 'This is a total. It is worked out from the lines.',
    twice: 'This line already stands further up.', kind: 'It is not clear whether this is an expense or income.', long: 'The name has more than 200 characters.', tooMany: 'More than 200 lines do not work.', cents: 'The amount has more than two decimals, or it is too high.', space: 'There is another number before the amount. Put a semicolon between name and amount.',
  },
} as const satisfies Record<UiLang, Record<string, string>>;

/** Without the currency, and without spaces that divide thousands. */
const plain = (s: string) => s.replace(/€|EUR/gi, '').trim().replace(/(\d)\s(?=\d{3}(?!\d))/g, '$1').replace(/^[-\u2212]\s*/, '-');
/**
 * Whole cents of "6.000,00", "6000", "1,234.56" or "6 000,00 €"; null when it is not an amount. Money has at most two
 * decimals, so a point or comma before exactly three digits can only divide thousands: nothing is guessed.
 */
export function readCents(input: string): number | null {
  const s = plain(input);
  const m = /^(-?)([1-9]\d{0,2}(?:\.\d{3})+|0|[1-9]\d*)(?:,(\d{1,2}))?$/.exec(s) ?? /^(-?)([1-9]\d{0,2}(?:,\d{3})+|0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const cents = Number(m[2]!.replace(/\D/g, '')) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return cents > 1_000_000_000_000 ? null : m[1] && cents ? -cents : cents;
}

const kindOf = (s: string): LineKind | null => (/^(ausgaben?|expenses?|expenditure)$/.test(s) ? 'expense' : /^(einnahmen?|income)$/.test(s) ? 'income' : null);
const HEAD = {
  no: /^(nr|no|pos|lfd nr|nummer|number)$/,
  label: /^(position|positionen|bezeichnung|kostenart|name|zweck|line|budget line|item|label)$/,
  kind: /^(art|typ|kind|type)$/,
  amount: /^(betrag|bewilligt|bewilligter betrag|plan|ansatz|summe|kosten|amount|approved|approved amount|budget)$/,
};
const word = (s: string) => normalise(s).replace(/[.:()€]|\beur\b|\bin\b/g, '').replace(/\s+/g, ' ').trim();

/** The cells of one row: a spreadsheet copies tabs, a CSV has semicolons; otherwise the amount stands at the end of the line. */
function cellsOf(row: string, separator: string | null): string[] {
  if (!separator) return (/^(.*\S)\s+([-\u2212]?\d[\d.,]*\s*(?:€|EUR)?)\s*$/i.exec(row)?.slice(1) ?? [row]).map((c) => c.trim());
  return row.split(separator).map((c) => c.trim().replace(/^"([\s\S]*)"$/, '$1').replace(/""/g, '"').trim());
}

/**
 * Reads a plan pasted from a spreadsheet: name, amount, and what is income (from a column "Art" or a heading "Einnahmen").
 * A row that is not clear is an error with its number and never a line; nothing is left out silently.
 */
export function parsePlan(text: string, lang: UiLang): PlanParsed {
  const say = SAY[lang];
  const lines: PlanLineInput[] = [];
  const errors: PlanParsed['errors'] = [];
  const rows = text.replace(/^\ufeff/, '').split(/\r\n|\r|\n/);
  const separator = rows.some((r) => r.includes('\t')) ? '\t' : rows.some((r) => r.includes(';')) ? ';' : null;
  let head: { no: number; label: number; kind: number; amount: number } | null = null;
  let section: LineKind = 'expense';
  let first = true;
  for (const [i, row] of rows.entries()) {
    const cells = cellsOf(row, separator);
    const filled = cells.filter(Boolean);
    if (!filled.length) continue;
    const fail = (why: keyof (typeof SAY)['de']) => errors.push({ line: i + 1, text: row.trim().replace(/\t/g, ' | ').slice(0, 200), message: say[why] });
    const words = cells.map(word);
    // A heading "Einnahmen" alone in its row: what follows is income.
    if (filled.length === 1 && kindOf(word(filled[0]!))) { section = kindOf(word(filled[0]!))!; first = false; continue; }
    if (first) {
      first = false;
      const at = (of: RegExp) => words.findIndex((w) => of.test(w));
      if (words.some((w) => Object.values(HEAD).some((h) => h.test(w))) && cells.every((c) => readCents(c) === null)) {
        const found = { no: at(HEAD.no), label: at(HEAD.label), kind: at(HEAD.kind), amount: at(HEAD.amount) };
        // "Pos." alone names the lines, beside a "Bezeichnung" it counts them.
        const named = found.label >= 0 ? found : { ...found, label: found.no, no: -1 };
        if (named.label >= 0 && words.filter((w) => HEAD.amount.test(w)).length === 1) head = named;
        continue;
      }
    }

    let label: string;
    let amount: string | undefined;
    let kindCell: string | undefined;
    if (head) {
      label = [cells[head.no], cells[head.label]].filter(Boolean).join(' ');
      amount = cells[head.amount] || undefined;
      kindCell = cells[head.kind] || undefined;
    } else {
      // Numbers before the first word count the lines ("1.1 | Personal | 6.000"); the one amount after it is the approved one.
      const name = cells.findIndex((c) => c && readCents(c) === null);
      const amounts = cells.flatMap((c, n) => (name >= 0 && n > name && readCents(c) !== null ? [n] : []));
      if (amounts.length > 1) { fail('many'); continue; }
      const end = amounts[0] ?? cells.findIndex((c, n) => n > 0 && /^-?[\d.,]+$/.test(plain(c)));
      const before = cells.slice(0, end < 0 ? cells.length : end);
      if (!separator && end >= 0 && /\d$/.test(before[0]!) && /^\d{3}(\D|$)/.test(cells[end]!)) { fail('space'); continue; }
      kindCell = before.find((c) => kindOf(word(c)));
      label = name < 0 ? '' : before.filter((c) => c && c !== kindCell).join(' ');
      amount = end < 0 ? undefined : cells[end];
      if (!label && kindCell && amount) { fail('sum'); continue; }
    }
    if (/^(zwischen|gesamt)?summe\b|^(gesamt|insgesamt|total|subtotal|sum)\b/.test(word(label))) { fail('sum'); continue; }
    if (!amount) { fail('noAmount'); continue; }
    const cents = readCents(amount);
    if (cents === null) { fail(/^-?[\d.,]+$/.test(plain(amount)) ? 'cents' : 'noAmount'); continue; }
    if (!label) { fail('noLabel'); continue; }
    if (label.length > 200) { fail('long'); continue; }
    if (cents < 0) { fail('negative'); continue; }
    const kind = kindCell ? kindOf(word(kindCell)) : section;
    if (!kind) { fail('kind'); continue; }
    if (lines.some((l) => l.kind === kind && normalise(l.label) === normalise(label))) { fail('twice'); continue; }
    if (lines.length === 200) { fail('tooMany'); break; }
    lines.push({ kind, label, cents });
  }
  return { lines, errors };
}
