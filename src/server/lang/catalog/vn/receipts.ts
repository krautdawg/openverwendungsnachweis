import { laneTexts } from './lane.ts';

/**
 * Server texts of lane l2, receipts and income. `de` and `en` hold the same keys, all starting with `receipts.` (mails, files; read with msg()).
 * `problems` pairs every German title, detail and field message of the lane's routes with its English.
 */
export const receiptsTexts = laneTexts({
  de: {
    'receipts.csv.no': 'Nummer', 'receipts.csv.kind': 'Art', 'receipts.csv.state': 'Stand', 'receipts.csv.paidOn': 'Zahltag', 'receipts.csv.payee': 'Empfänger', 'receipts.csv.reason': 'Zweck', 'receipts.csv.invoiceNo': 'Rechnungsnummer', 'receipts.csv.invoiceOn': 'Rechnung vom',
    'receipts.csv.payment': 'Zahlung', 'receipts.csv.net': 'davon netto', 'receipts.csv.project': 'Förderung', 'receipts.csv.line': 'Position', 'receipts.csv.share': 'Anteil', 'receipts.csv.basis': 'Grundlage', 'receipts.csv.key': 'Grund der Aufteilung', 'receipts.csv.proof': 'Zahlungsnachweis',
    'receipts.csv.reasons': 'Begründungen', 'receipts.csv.left': 'Weggelassen, weil',
    'receipts.csv.bill': 'Rechnung', 'receipts.csv.staff': 'Personalkosten', 'receipts.csv.other': 'Anderer Beleg', 'receipts.csv.open': 'offen', 'receipts.csv.counted': 'gezählt', 'receipts.csv.left_out': 'weggelassen', 'receipts.csv.gross': 'brutto', 'receipts.csv.net_': 'netto',
    'receipts.csv.file': 'Datei', 'receipts.csv.paper': 'auf Papier', 'receipts.csv.statement': 'Kontoauszug', 'receipts.csv.elsewhere': 'anderswo zugeordnet', 'receipts.csv.withheld': 'nicht sichtbar',
  },
  en: {
    'receipts.csv.no': 'Number', 'receipts.csv.kind': 'Kind', 'receipts.csv.state': 'State', 'receipts.csv.paidOn': 'Day of payment', 'receipts.csv.payee': 'Payee', 'receipts.csv.reason': 'Purpose', 'receipts.csv.invoiceNo': 'Invoice number', 'receipts.csv.invoiceOn': 'Invoice date',
    'receipts.csv.payment': 'Payment', 'receipts.csv.net': 'of which net', 'receipts.csv.project': 'Grant', 'receipts.csv.line': 'Line', 'receipts.csv.share': 'Share', 'receipts.csv.basis': 'Basis', 'receipts.csv.key': 'Reason for the split', 'receipts.csv.proof': 'Proof of payment',
    'receipts.csv.reasons': 'Reasons given', 'receipts.csv.left': 'Left out because',
    'receipts.csv.bill': 'Bill', 'receipts.csv.staff': 'Staff costs', 'receipts.csv.other': 'Other receipt', 'receipts.csv.open': 'open', 'receipts.csv.counted': 'counted', 'receipts.csv.left_out': 'left out', 'receipts.csv.gross': 'gross', 'receipts.csv.net_': 'net',
    'receipts.csv.file': 'file', 'receipts.csv.paper': 'on paper', 'receipts.csv.statement': 'bank statement', 'receipts.csv.elsewhere': 'allocated elsewhere', 'receipts.csv.withheld': 'not visible',
  },
  problems: [
    ['Wähle, von welchem Förderer das Geld kommt.', 'Choose which funder the money comes from.'],
    ['Personalkosten erfasst und ändert nur, wer sie einzeln sehen darf.', 'Only someone who may see single staff costs can enter or change them.'],
    ['Wende Dich an die Kassenführung.', 'Ask the treasurer.'],
    ['Der Nachweis liegt als Datei vor. Entferne die Datei, wenn sie nicht stimmt.', 'The proof is a file. Remove the file if it is wrong.'],
    ['Für diesen Beleg ist ein Zahlungsnachweis eingetragen.', 'A proof of payment is recorded for this receipt.'],
  ],
});
