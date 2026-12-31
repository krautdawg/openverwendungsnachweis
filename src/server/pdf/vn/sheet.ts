import { bySource } from '../../../shared/vn/proofs.ts';
import { writeXlsx, type XlsxCell } from '../../exports/xlsx.ts';
import type { ProofModel } from '../../vn/proofs.ts';
import { CONFIRM, CONFIRM_NOTE, isGrant, OWN, pointWords, proofTitle, sourceName, VAT } from './words.ts';

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const date = (d: string | null) => (d ? { date: d } : null);
const cents = (c: number | null) => (c === null ? null : { cents: c });

/** The proof as a workbook, in the order of design §3.6. Before freezing every sheet is called "Entwurf". `frozenOn` null = draft. */
export function proofSheet(m: ProofModel, frozenOn: string | null) {
  const grant = isGrant(m.funding.funder_kind);
  const draft = frozenOn === null;
  const name = (s: string) => (draft ? `Entwurf ${s}` : s);
  const label = new Map(m.lines.map((l) => [l.id, l.label]));
  const lines = (kind: 'expense' | 'income'): XlsxCell[][] => m.lines.filter((l) => l.kind === kind).map((l) => [l.label, cents(l.plannedCents), { cents: l.actualCents }, l.plannedCents === null ? null : { cents: l.actualCents - l.plannedCents }, l.explanation]);
  const total = (kind: 'expense' | 'income', text: string): XlsxCell[] => {
    const planned = m.plan ? m.lines.filter((l) => l.kind === kind).reduce((n, l) => n + (l.plannedCents ?? 0), 0) : null;
    const actual = kind === 'expense' ? m.expenses : m.income;
    return [text, cents(planned), { cents: actual }, planned === null ? null : { cents: actual - planned }];
  };
  const list = (side: 'expense' | 'income') => m.rows.filter((r) => r.side === side);
  return writeXlsx([
    {
      name: name('Zusammenstellung'), header: [`${proofTitle(m)}${draft ? ', Entwurf' : ''}`, 'Bewilligt', 'Tatsächlich', 'Abweichung', 'Erläuterung'],
      rows: [
        [m.sender.name], ['Vorhaben', m.project.name], ['Förderer', m.funding.funder], ['Aktenzeichen', m.funding.reference], [grant ? 'Zuwendungsbescheid vom' : 'Vereinbarung vom', date(m.letterOn)], ['Zeitraum von', { date: m.from }], ['Zeitraum bis', { date: m.to }],
        ['Fassung', m.proof.version], ...(m.proof.correction_reason ? [['Korrektur', m.proof.correction_reason]] : []), ...(frozenOn ? [['Festgeschrieben', { date: frozenOn }], ['Prüfsumme', m.hash]] : []), ['Beträge', m.project.vatBasis ? VAT[m.project.vatBasis] : 'Umsatzsteuer nicht geklärt'], [],
        ['Ausgaben'], ...lines('expense'), total('expense', 'Ausgaben zusammen'), [],
        ['Einnahmen'], ...lines('income'), total('income', 'Einnahmen zusammen'), [],
        ['Einnahmen nach Herkunft'], ...bySource(m.lines).map((g): XlsxCell[] => [sourceName(g.source, grant), { cents: g.plannedCents }, { cents: g.actualCents }, { cents: g.actualCents - g.plannedCents }]), [],
        ['Differenz (Einnahmen minus Ausgaben)', null, { cents: m.income - m.expenses }], [], [OWN],
      ],
    },
    ...(m.layout.list && m.proof.kind === 'final' ? [
      {
        name: name('Belegliste'), header: ['Position', 'Beleg', 'Zahlung', 'Rechnung', 'Rechnungsnummer', 'Empfänger', 'Grund', 'Zahlbetrag', 'Hier gezählt', 'Hinweis'],
        rows: [...list('expense').map((r): XlsxCell[] => [label.get(r.lineId), r.ownNo, { date: r.day }, date(r.invoiceOn), r.invoiceNo, r.party, r.reason, { cents: r.paymentCents }, { cents: r.cents }, r.note]), ['Zusammen', null, null, null, null, null, null, null, { cents: m.expenses }]],
      },
      {
        name: name('Einnahmen'), header: ['Position', 'Eingang', 'Einzahler', 'Grund', 'Betrag'],
        rows: [...list('income').map((r): XlsxCell[] => [label.get(r.lineId), { date: r.day }, r.party, r.reason, { cents: r.cents }]), ['Zusammen', null, null, null, { cents: m.income }]],
      },
    ] : []),
    ...(draft ? [{
      name: name('Offene Punkte'), header: ['Beleg', 'Offen', 'Zweck', 'Betrag hier', 'Grund'],
      rows: [...m.points.map((p): XlsxCell[] => [p.ownNo ?? 'ohne Nummer', p.points.map((x) => pointWords(x, m.project.id)).join('; ')]), ...m.leftOut.map((l): XlsxCell[] => [l.ownNo ?? 'ohne Nummer', 'weggelassen', l.purpose, { cents: l.cents }, l.why])],
    }] : []),
    // One cell holds at most 32,767 characters.
    { name: name('Sachbericht'), header: ['Sachbericht'], rows: (m.proof.report ?? '').split(/\n/).flatMap((p) => p.match(/[\s\S]{1,32000}/g) ?? ['']).map((p) => [p]) },
    { name: name('Bestätigung'), header: ['Bestätigung', 'Angekreuzt'], rows: [...CONFIRM.map((c): XlsxCell[] => [c, null]), [CONFIRM_NOTE], ['Ort, Datum'], ['Unterschrift, vertretungsberechtigt']] },
  ]);
}
