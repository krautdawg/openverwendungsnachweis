import PDFDocument from 'pdfkit';
import { describe, expect, it, vi } from 'vitest';
import { drawTable } from './table.ts';

const columns = [{ title: 'Nr.', width: 40 }, { title: 'Wofür', width: 300 }, { title: 'Betrag', width: 100, align: 'right' as const }];

function draw(count: number) {
  const doc = new PDFDocument({ size: 'A4', margin: 60 });
  doc.resume();
  let pages = 1;
  doc.on('pageAdded', () => pages++);
  const texts: string[] = [];
  const text = doc.text.bind(doc);
  vi.spyOn(doc, 'text').mockImplementation(((t: string, ...rest: unknown[]) => {
    texts.push(t);
    expect(doc.y).toBeLessThanOrEqual(doc.page.height - doc.page.margins.bottom);
    return (text as (...a: unknown[]) => typeof doc)(t, ...rest);
  }) as typeof doc.text);
  drawTable(doc, { columns, rows: Array.from({ length: count }, (_, i) => ({ cells: [String(i + 1), i % 7 ? 'Miete' : 'Eine lange Beschreibung, die über mehrere Zeilen geht. '.repeat(3), '1,00'] })), carry: (n) => ['', 'Übertrag', `${n},00`] });
  doc.end();
  return { pages, texts };
}

describe('PDF table', () => {
  it('repeats head and carry-over on every page and prints each row once', () => {
    const { pages, texts } = draw(400);
    expect(pages).toBeGreaterThan(8);
    expect(texts.filter((t) => t === 'Wofür')).toHaveLength(pages);
    // Foot of each full page and top of the next one show the same amount.
    const carries = texts.flatMap((t, i) => (t === 'Übertrag' ? [texts[i + 1]!] : []));
    expect(carries).toHaveLength(2 * (pages - 1));
    for (let i = 0; i < carries.length; i += 2) expect(carries[i]).toBe(carries[i + 1]);
    expect(texts.filter((t) => t === '1,00')).toHaveLength(400);
  });

  it('needs no carry-over when everything fits on one page', () => {
    const { pages, texts } = draw(3);
    expect(pages).toBe(1);
    expect(texts).not.toContain('Übertrag');
  });
});
