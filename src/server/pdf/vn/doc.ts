import PDFDocument from 'pdfkit';
import { FONT, FONT_BOLD, FONT_NARROW, FONT_NARROW_BOLD } from '../letter.ts';
import { OWN } from './words.ts';

export const INK = '#171b16';
export const MUTED = '#444b42';
const LINE = '#d0d6cd';
const LEFT = 42;

/**
 * An A4 document of a grant: proof, interim proof, inventory list. Every page gets the same foot, every page after the first a
 * running head. shortcut: language, title and bookmarks are set, but the text carries no tags, because pdf/table.ts draws
 * without them; tag the content when the chassis table can.
 */
export function grantDocument({ title, author, name, foot }: { title: string; author: string; /** Running head. */ name: string; /** "Entwurf, Fassung 1" */ foot: string }) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 62, left: LEFT, right: LEFT, bottom: 62 }, bufferPages: true, lang: 'de-DE', displayTitle: true, info: { Title: title, Author: author } });
  doc.registerFont('text', FONT).registerFont('bold', FONT_BOLD).registerFont('eng', FONT_NARROW).registerFont('eng-bold', FONT_NARROW_BOLD);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const width = doc.page.width - 2 * LEFT;
  const room = () => doc.page.height - doc.page.margins.bottom - doc.y;
  const d = {
    doc, left: LEFT, width, room,
    /** Number of the page that is being written, from 1. */
    page: () => doc.bufferedPageRange().count,
    /** Starts a new page unless `h` points still fit. */
    need(h: number) { if (room() < h) doc.addPage(); },
    rule(weight = 0.5) {
      doc.moveTo(LEFT, doc.y).lineTo(LEFT + width, doc.y).lineWidth(weight).strokeColor(weight > 1 ? INK : LINE).stroke();
    },
    /** A heading with a bookmark, never alone at the foot of a page. */
    head(text: string, size = 14, keep = 60) {
      d.need(size + keep);
      doc.outline.addItem(text);
      doc.font('eng-bold').fontSize(size).fillColor(INK).text(text, LEFT, doc.y, { width });
      doc.moveDown(0.3);
    },
    para(text: string, { size = 10.5, muted = false, gap = 6 }: { size?: number; muted?: boolean; gap?: number } = {}) {
      doc.font('text').fontSize(size).fillColor(muted ? MUTED : INK).text(text, LEFT, doc.y, { width, paragraphGap: gap });
    },
    /** One line of text cut to its width: nothing may run into the next column. */
    cell(text: string, x: number, y: number, w: number, { font = 'text', size = 10, align = 'left' as 'left' | 'right', color = INK } = {}) {
      doc.font(font).fontSize(size).fillColor(color).text(text, x, y, { width: w, height: doc.currentLineHeight(true), ellipsis: true, align, lineBreak: true });
    },
    finish(): Promise<Buffer> {
      const { count } = doc.bufferedPageRange();
      for (let i = 0; i < count; i++) {
        doc.switchToPage(i);
        // Head and foot stand outside the margins; with them pdfkit would start a new page.
        const { top, bottom } = doc.page.margins;
        doc.page.margins.top = doc.page.margins.bottom = 0;
        const y = doc.page.height - 38;
        doc.moveTo(LEFT, y - 6).lineTo(LEFT + width, y - 6).lineWidth(0.5).strokeColor(LINE).stroke();
        d.cell(OWN, LEFT, y, width * 0.58, { size: 8.5, color: MUTED });
        d.cell(`${foot}, Seite ${i + 1} von ${count}`, LEFT + width * 0.58, y, width * 0.42, { size: 8.5, align: 'right', color: MUTED });
        if (i > 0) d.cell(name, LEFT, 32, width, { size: 8.5, color: MUTED });
        Object.assign(doc.page.margins, { top, bottom });
      }
      doc.end();
      return done;
    },
  };
  return d;
}
export type GrantDocument = ReturnType<typeof grantDocument>;
