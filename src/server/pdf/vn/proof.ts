import { formatDate } from '../../../shared/dates.ts';
import { bySource } from '../../../shared/vn/proofs.ts';
import type { ModelLine, ProofModel } from '../../vn/proofs.ts';
import { drawTable } from '../table.ts';
import { grantDocument, INK, MUTED, type GrantDocument } from './doc.ts';
import { drawKlammer } from './klammer.ts';
import { CONFIRM, CONFIRM_NOTE, isGrant, money, percent, pointWords, proofTitle, signed, sourceName, VAT } from './words.ts';

/** With more receipts than this the brace holds one row that points to the list. */
const IN_BRACE = 8;
const ROW = 20;

/** The proof as PDF in the order of design §3.6, drawn like DESIGN.md. `frozenOn` null = draft: says so on every page and lists what is open. */
export async function renderProof(m: ProofModel, frozenOn: string | null): Promise<Buffer> {
  const draft = frozenOn === null;
  const grant = isGrant(m.funding.funder_kind);
  const title = proofTitle(m);
  const version = `${draft ? 'Entwurf, ' : ''}Fassung ${m.proof.version}`;
  const d = grantDocument({ title: `${title}: ${m.project.name}${draft ? ' (Entwurf)' : ''}`, author: m.sender.name, name: [title, m.project.name, m.funding.reference, version].filter(Boolean).join(' · '), foot: `${m.demo ? 'Demo, alles erfunden. ' : ''}${version}` });
  const { doc, left, width } = d;
  const withList = m.layout.list && m.proof.kind === 'final';

  // ----- Head
  doc.y = 34;
  const info: [string, string][] = [
    ['Förderer', m.funding.funder], ...(m.funding.reference ? [['Aktenzeichen', m.funding.reference] as [string, string]] : []), ...(m.letterOn ? [[grant ? 'Zuwendungsbescheid' : 'Vereinbarung', formatDate(m.letterOn)] as [string, string]] : []),
    [m.proof.kind === 'interim' ? 'Zeitraum' : grant ? 'Bewilligungszeitraum' : 'Förderzeitraum', `${formatDate(m.from)} bis ${formatDate(m.to)}`],
    ['Fassung', `${m.proof.version}${draft ? ', Entwurf' : ''}`], ...(frozenOn ? [['Festgeschrieben', formatDate(frozenOn)] as [string, string]] : []), ['Beträge in Euro', m.project.vatBasis ? VAT[m.project.vatBasis] : 'Umsatzsteuer offen'],
  ];
  const infoX = left + width - 222;
  let y = doc.y;
  for (const [k, v] of info) {
    d.cell(k, infoX, y, 92, { size: 9, color: MUTED });
    doc.font('text').fontSize(9).fillColor(INK).text(v, infoX + 94, y, { width: 128 });
    y = doc.y + 1.5;
  }
  const infoEnd = y;
  const titleW = width - 238;
  doc.font('text').fontSize(10.5).fillColor(INK).text(m.sender.name, left, 34, { width: titleW });
  const address = [m.sender.street, [m.sender.postalCode, m.sender.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  if (address) doc.fontSize(9).fillColor(MUTED).text(address, { width: titleW });
  // The longest title still fits on one line.
  doc.moveDown(0.4).font('eng-bold').fontSize(24).fillColor(INK).text(title, { width: titleW });
  if (draft) doc.fontSize(16).text('Entwurf', { width: titleW });
  doc.font('text').fontSize(10.5).text(m.layout.kind !== 'own' ? `${m.project.name}, für ${m.layout.name ?? (m.layout.kind === 'portal' ? 'das Portal des Förderers' : 'das Formular des Förderers')}` : `Zahlenmäßiger Nachweis, ${m.project.name}`, { width: titleW });
  if (m.proof.correction_reason) doc.fontSize(9).fillColor(MUTED).text(`Korrektur der Fassung ${m.proof.version - 1}: ${m.proof.correction_reason}`, { width: titleW });
  doc.y = Math.max(doc.y, infoEnd) + 8;
  d.rule(2.2);
  doc.y += 14;

  // ----- Figures
  const expenses = m.lines.filter((l) => l.kind === 'expense');
  const incomes = m.lines.filter((l) => l.kind === 'income');
  const planned = (lines: ModelLine[]) => (m.plan ? lines.reduce((n, l) => n + (l.plannedCents ?? 0), 0) : null);
  d.head('Ausgaben', 14, 90);
  // Where the list of a line stands is known only after it is drawn.
  const later: { page: number; y: number; line: ModelLine; count: number }[] = [];
  if (withList) for (const l of expenses) braceRow(d, m, l, later);
  else figures(d, expenses);
  const [plan, spent] = [planned(expenses), m.expenses];
  d.need(50);
  doc.y += withList ? 0 : 6;
  d.rule(2.2);
  y = doc.y + 9;
  d.cell('Ausgaben zusammen', left, y, 300, { font: 'eng-bold', size: 12 });
  if (plan !== null) d.cell(`bewilligt ${money(plan)}, Abweichung ${signed(spent - plan)}${percent(spent, plan) && ` (${percent(spent, plan)})`}`, left, y + 15, 320, { size: 9, color: MUTED });
  d.cell(`${money(spent)}\u00a0€`, left + width - 200, y, 200, { font: 'eng-bold', size: 21, align: 'right' });
  doc.y = y + 32;
  d.rule(2.2);
  doc.y += 16;

  d.head('Einnahmen');
  figures(d, incomes, ['Einnahmen zusammen', planned(incomes), m.income]);
  const groups = bySource(m.lines);
  if (groups.length) {
    doc.y += 12;
    d.need(40 + groups.length * 16);
    drawTable(doc, { columns: AMOUNTS('Einnahmen nach Herkunft'), rows: groups.map((g) => ({ cells: [sourceName(g.source, grant), money(g.plannedCents), money(g.actualCents), signed(g.actualCents - g.plannedCents), percent(g.actualCents, g.plannedCents)] })), fontSize: 9.5 });
  }
  doc.y += 14;
  d.need(30);
  y = doc.y;
  d.cell('Differenz, Einnahmen minus Ausgaben', left, y, 320, { font: 'eng-bold', size: 12 });
  d.cell(`${money(m.income - m.expenses)}\u00a0€`, left + width - 180, y, 180, { font: 'eng-bold', size: 12, align: 'right' });
  doc.y = y + 28;

  const explained = m.lines.filter((l) => l.explanation);
  if (explained.length) {
    d.head('Erläuterungen');
    for (const l of explained) {
      d.need(40);
      doc.font('eng-bold').fontSize(10.5).fillColor(INK).text(`${l.label}${l.plannedCents === null ? '' : `, ${signed(l.actualCents - l.plannedCents)}`}`, left, doc.y, { width });
      d.para(l.explanation!);
    }
    doc.y += 8;
  }

  // ----- List of receipts
  const pages = new Map<string, [number, number]>();
  if (withList) {
    doc.addPage();
    d.head('Belegliste', 20);
    const columns = [{ title: 'Beleg', width: 42 }, { title: 'Zahlung', width: 56 }, { title: 'Rechnung', width: 56 }, { title: 'Empfänger und Grund', width: 221 }, { title: 'Zahlbetrag', width: 68, align: 'right' as const }, { title: 'Hier gezählt', width: 68, align: 'right' as const }];
    for (const l of expenses) {
      const rows = m.rows.filter((r) => r.lineId === l.id);
      if (!rows.length) continue;
      d.head(l.label, 12, 70);
      const start = d.page();
      const upTo = running(rows);
      drawTable(doc, {
        columns, fontSize: 9, carry: (n) => ['', '', '', 'Übertrag', '', money(upTo[n]!)],
        rows: [...rows.map((r) => ({ cells: [r.ownNo ?? '', formatDate(r.day), [formatDate(r.invoiceOn), r.invoiceNo].filter(Boolean).join('\n'), [`${r.party}, ${r.reason}`, r.note].filter(Boolean).join('\n'), money(r.paymentCents), money(r.cents)] })), { bold: true, cells: ['', '', '', `${l.label}, zusammen`, '', money(l.actualCents)] }],
      });
      pages.set(l.id, [start, d.page()]);
      doc.y += 14;
    }
    d.need(30);
    y = doc.y;
    d.cell('Ausgaben zusammen, gleich der Summe auf Seite 1', left, y, 360, { font: 'eng-bold', size: 12 });
    d.cell(`${money(m.expenses)}\u00a0€`, left + width - 150, y, 150, { font: 'eng-bold', size: 12, align: 'right' });
    doc.y = y + 32;
    if (m.rows.some((r) => r.side === 'income')) {
      d.head('Einnahmen im Einzelnen', 14, 80);
      for (const l of incomes) {
        const rows = m.rows.filter((r) => r.lineId === l.id);
        if (!rows.length) continue;
        const upTo = running(rows);
        drawTable(doc, {
          columns: [{ title: 'Eingang', width: 60 }, { title: 'Einzahler', width: 170 }, { title: 'Grund', width: 201 }, { title: 'Betrag', width: 80, align: 'right' }], fontSize: 9, carry: (n) => ['', 'Übertrag', '', money(upTo[n]!)],
          rows: [...rows.map((r) => ({ cells: [formatDate(r.day), r.party, r.reason, money(r.cents)] })), { bold: true, cells: ['', `${l.label}, zusammen`, '', money(l.actualCents)] }],
        });
        doc.y += 12;
      }
    }
  }

  // ----- What a draft still says
  if (draft && m.points.length) {
    doc.y += 8;
    d.head('Offene Punkte', 14, 70);
    d.para('Diese Belege sind noch nicht entschieden oder nicht vollständig belegt.', { size: 9.5, muted: true });
    drawTable(doc, { columns: [{ title: 'Beleg', width: 90 }, { title: 'Offen', width: 421 }], rows: m.points.map((p) => ({ cells: [p.ownNo ?? 'ohne Nummer', p.points.map((x) => pointWords(x, m.project.id)).join('; ')] })) });
    doc.y += 12;
  }
  if (draft && m.leftOut.length) {
    doc.y += 8;
    d.head('Weggelassen', 14, 70);
    drawTable(doc, {
      columns: [{ title: 'Beleg', width: 60 }, { title: 'Zahlung', width: 60 }, { title: 'Grund der Zahlung', width: 160 }, { title: 'Warum weggelassen', width: 161 }, { title: 'Betrag', width: 70, align: 'right' }],
      rows: m.leftOut.map((l) => ({ cells: [l.ownNo ?? 'ohne Nummer', formatDate(l.paidOn), l.purpose ?? '', l.why, money(l.cents)] })),
    });
    doc.y += 12;
  }

  // ----- Report and declaration
  if (m.proof.report?.trim()) {
    doc.y += 8;
    d.head('Sachbericht', 20, 80);
    d.para(m.proof.report.trim().replace(/\r\n?/g, '\n'));
    doc.y += 10;
  }
  confirmation(d, frozenOn ? m.hash : null);

  for (const x of later) {
    const [a, b] = pages.get(x.line.id)!;
    doc.switchToPage(x.page - 1);
    d.cell(`${x.count} Belege, Seite ${a}${b > a ? ` bis ${b}` : ''}`, RECEIPTS, x.y, left + width - RECEIPTS, { size: 9.5 });
  }
  return d.finish();
}

const AMOUNTS = (first: string) => [{ title: first, width: 231 }, { title: 'Bewilligt', width: 74, align: 'right' as const }, { title: 'Tatsächlich', width: 74, align: 'right' as const }, { title: 'Abweichung', width: 74, align: 'right' as const }, { title: 'in %', width: 58, align: 'right' as const }];
/** Lines as a table: plan, actual, deviation in cents and percent. */
function figures({ doc }: GrantDocument, lines: ModelLine[], total?: [string, number | null, number]) {
  const cells = (label: string, plan: number | null, actual: number) => [label, plan === null ? 'nicht im Plan' : money(plan), money(actual), plan === null ? '' : signed(actual - plan), percent(actual, plan)];
  drawTable(doc, { columns: AMOUNTS('Position'), rows: [...lines.map((l) => ({ cells: cells(l.label, l.plannedCents, l.actualCents) })), ...(total ? [{ bold: true, cells: cells(...total) }] : [])], fontSize: 9.5 });
}

/** Sums after each row, so that a page can end and start with the amount so far. */
function running(rows: readonly { cents: number }[]) {
  let sum = 0;
  return [0, ...rows.map((r) => (sum += r.cents))];
}

const [TOTAL, BRACE, RECEIPTS] = [206, 292, 312];
/** One line of the plan: what was approved, what counts, and the receipts it consists of in a brace. */
function braceRow(d: GrantDocument, m: ProofModel, l: ModelLine, later: { page: number; y: number; line: ModelLine; count: number }[]) {
  const { doc, left, width } = d;
  const rows = m.rows.filter((r) => r.lineId === l.id);
  const inBrace = rows.length <= IN_BRACE ? rows : [];
  const least = l.open ? 74 : 44;
  doc.font('eng-bold').fontSize(12);
  const labelH = Math.min(3 * doc.currentLineHeight(true), doc.heightOfString(l.label, { width: TOTAL - left - 10 }));
  const h = Math.max(least, inBrace.length * ROW, labelH + 28);
  d.need(h + 16);
  d.rule();
  const top = doc.y + 8;
  const middle = top + h / 2;
  const labelTop = middle - (labelH + 26) / 2;
  doc.font('eng-bold').fontSize(12).fillColor(INK).text(l.label, left, labelTop, { width: TOTAL - left - 10, height: labelH, ellipsis: true });
  d.cell(l.plannedCents === null ? 'nicht im Plan' : `bewilligt ${money(l.plannedCents)}`, left, labelTop + labelH + 1, TOTAL - left - 10, { size: 9, color: MUTED });
  if (l.plannedCents !== null) d.cell(`Abweichung ${signed(l.actualCents - l.plannedCents)}${percent(l.actualCents, l.plannedCents) && ` (${percent(l.actualCents, l.plannedCents)})`}`, left, labelTop + labelH + 13, TOTAL - left - 6, { size: 9, color: MUTED });
  d.cell(money(l.actualCents), TOTAL - 6, middle - 11, BRACE - TOTAL, { font: 'eng-bold', size: 16, align: 'right' });
  // Closed only when the rows add up and nothing of this line is undecided.
  if (rows.length || l.open) drawKlammer(doc, { x: BRACE, y: top, h, open: l.open || rows.reduce((n, r) => n + r.cents, 0) !== l.actualCents });
  if (rows.length > IN_BRACE) later.push({ page: d.page(), y: middle - 7, line: l, count: rows.length });
  else if (!rows.length) d.cell(l.open ? 'nur offene Belege' : 'keine Belege', l.open ? RECEIPTS : BRACE, middle - 7, 180, { size: 9.5, color: MUTED });
  inBrace.forEach((r, i) => {
    const y = middle - (inBrace.length * ROW) / 2 + i * ROW + 3;
    d.cell(r.ownNo ?? '', RECEIPTS, y, 34, { size: 9.5 });
    d.cell(formatDate(r.day).slice(0, 6), RECEIPTS + 36, y, 34, { font: 'eng', size: 9.5 });
    d.cell(r.reason, RECEIPTS + 68, y, left + width - RECEIPTS - 68 - 58, { font: 'eng', size: 9.5 });
    d.cell(money(r.cents), left + width - 56, y, 56, { font: 'eng-bold', size: 9.5, align: 'right' });
  });
  doc.x = left;
  doc.y = top + h + 8;
}

/** The declaration with empty boxes and an empty line: ticking and signing is up to a person. */
function confirmation(d: GrantDocument, hash: string | null) {
  const { doc, left, width } = d;
  d.need(200);
  doc.y += 8;
  d.head('Bestätigung');
  for (const c of CONFIRM) {
    const y = doc.y;
    doc.rect(left, y + 2, 10, 10).lineWidth(0.8).strokeColor(INK).stroke();
    doc.font('text').fontSize(10.5).fillColor(INK).text(c, left + 20, y, { width: width - 20 });
    doc.y += 6;
  }
  d.para(CONFIRM_NOTE, { size: 9, muted: true });
  const y = doc.y + 56;
  doc.moveTo(left, y).lineTo(left + 180, y).moveTo(left + 216, y).lineTo(left + width, y).lineWidth(0.8).strokeColor(INK).stroke();
  d.cell('Ort, Datum', left, y + 4, 180, { size: 9, color: MUTED });
  d.cell('Unterschrift, vertretungsberechtigt', left + 216, y + 4, width - 216, { size: 9, color: MUTED });
  doc.x = left;
  doc.y = y + 26;
  if (hash) d.para(`Prüfsumme der Zeilen und Texte (SHA-256): ${hash}`, { size: 7.5, muted: true });
}
