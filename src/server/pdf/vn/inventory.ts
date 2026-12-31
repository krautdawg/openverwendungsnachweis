import { formatDate } from '../../../shared/dates.ts';
import type { Inventory } from '../../../shared/vn/proofs.ts';
import { drawTable } from '../table.ts';
import { grantDocument } from './doc.ts';
import { money } from './words.ts';

type Item = Inventory['items'][number];
const MISSING: Record<string, string> = { inventory: 'Wertgrenze fehlt', net: 'Nettowert fehlt', object_count: 'Stückzahl fehlt', object_value: 'Einzelwerte fehlen', vat_basis: 'Umsatzsteuer nicht geklärt' };
/** "Stadt Musterau: über 800,00", one line per funder. */
export const limitWords = (i: Item) => i.perFunding.map((f) => `${f.funder}: ${f.state === 'outside' ? `über ${money(f.limitCents!)}` : f.state === 'inside' ? `bis ${money(f.limitCents!)}` : `unklar, ${f.missing.map((x) => MISSING[x] ?? x).join(', ')}`}`);

/** Things bought with their value, place and commitment. A calculation of the day it is made, so the foot says which. */
export function renderInventory(p: { demo: boolean; sender: string; project: string; items: Item[]; today: string }): Promise<Buffer> {
  const d = grantDocument({ title: `Inventarliste: ${p.project}`, author: p.sender, name: `Inventarliste · ${p.project}`, foot: `${p.demo ? 'Demo, alles erfunden. ' : ''}Stand ${formatDate(p.today)}` });
  const { doc } = d;
  doc.y = 34;
  d.para(p.sender, { gap: 0 });
  d.head('Inventarliste', 24);
  d.para(`${p.project}. Werte mit Umsatzsteuer, bei Teilzahlung die ganze Rechnung.`, { muted: true });
  doc.y += 8;
  if (!p.items.length) d.para('Keine Gegenstände erfasst.');
  else {
    drawTable(doc, {
      columns: [{ title: 'Gekauft', width: 56 }, { title: 'Gegenstand und Verkäufer', width: 152 }, { title: 'Stück', width: 34, align: 'right' }, { title: 'Wert', width: 58, align: 'right' }, { title: 'Standort', width: 76 }, { title: 'Bindung bis', width: 56 }, { title: 'Wertgrenze', width: 79 }],
      rows: p.items.map((i) => ({ cells: [formatDate(i.boughtOn), [i.what, i.payee].filter(Boolean).join('\n'), i.count === null ? 'offen' : String(i.count), i.valueCents === null ? '' : money(i.valueCents), i.place ?? '', formatDate(i.until), limitWords(i).join('\n')] })),
    });
  }
  return d.finish();
}
