import { createElement as h, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { POINT_CODES } from '../../src/shared/vn/points.ts';
import { text, type Tx } from '../../src/web/lang/index.ts';
import { centsText, day, euroText } from '../../src/web/lib/format.ts';
import { AmountStrip, Klammer, OpenList, PointRow, pointText, Stated } from '../../src/web/pages/vn/shared/Parts.tsx';

const html = (el: ReactElement) => renderToStaticMarkup(el).replace(/\u00a0/g, ' ');

describe('amounts', () => {
  it('have two decimals, a true minus sign, and the currency sign only in totals', () => {
    expect([centsText(900_231), centsText(-3_570), centsText(0), euroText(900_231), euroText(-5)]).toEqual(['9.002,31', '\u221235,70', '0,00', '9.002,31\u00a0€', '\u22120,05\u00a0€']);
    expect([centsText(900_231, 'en'), euroText(900_231, 'en'), euroText(-3_570, 'en')]).toEqual(['9,002.31', '€9,002.31', '\u2212€35.70']);
  });
});

describe('shared parts', () => {
  it('the brace is open or closed by a fact, and silent: the words carry it', () => {
    expect(html(h(Klammer, { closed: true }))).toBe('<span class="klammer dreht" aria-hidden="true"></span>');
    expect(html(h(Klammer, { closed: false }))).toContain('offen');
    const row = h(PointRow, { title: 'R06 Bürobedarf', points: [{ code: 'over', class: 'A', cents: 4_500, facts: { basis: 'gross' } }], amountCents: 8_990, action: h('a', { href: '#' }, 'Aufteilung ändern') });
    const out = html(h(OpenList, { cents: 81_323, label: 'Offene Belege', children: row }));
    for (const part of ['813,23 €', 'noch in keinem Nachweis', 'klammer dreht offen', '45,00 € mehr zugeordnet, als bezahlt wurde', '89,90']) expect(out).toContain(part);
  });

  it('an answer about a rule never looks harmless while something is missing', () => {
    const out = html(h(Stated, { state: 'unknown', missing: ['overrun', 'open_receipts'], source: { place: 'Nr. 1.2', letterOn: null } }));
    expect(out).toMatch(/class="unklar">Unklar</);
    expect(out).toContain('noch nicht mit dem Schreiben verglichen');
    expect(out).toContain('Es gibt noch offene Belege.');
    // The place is not named as if somebody had compared it.
    expect(out).not.toContain('Nr. 1.2');
    expect(html(h(Stated, { state: 'inside', missing: [], source: { place: 'Nr. 1.2', letterOn: '2026-02-12' } }))).toBe('<b>Innerhalb der erfassten Grenze</b><small>Nr. 1.2, Schreiben vom 12.02.2026</small>');
  });

  it('the rest says that it is a calculation, and a missing plan is no zero', () => {
    expect(html(h(AmountStrip, { approvedCents: 900_000, countedCents: 891_241, openCents: 23_990, restCents: 8_759 }))).toContain('87,59<small>Eine Rechnung, keine Zusage</small>');
    const none = html(h(AmountStrip, { approvedCents: null, countedCents: 0, openCents: 0, restCents: null }));
    expect(none.match(/kein Plan/g)).toHaveLength(2);
    expect(none).not.toContain('Zusage');
  });

  it('every open point has its sentence in both languages, without a gap', () => {
    const facts = { basis: 'net', paidOn: '2027-01-15', funder: 'Stadt', from: '2026-01-01', to: '2026-12-31', ownNo: 'R05', paidCents: 2, invoiceCents: 1 };
    for (const lang of ['de', 'en'] as const) {
      const tx: Tx = (key, vars) => text(lang, key, vars);
      const fmt = { day: (d?: string | null) => day(d, lang), euro: (c: number) => euroText(c, lang) } as Parameters<typeof pointText>[1];
      for (const code of POINT_CODES) for (const f of [facts, {}]) expect(pointText(tx, fmt, { code, class: 'A', cents: 1, facts: f }), `${lang} ${code}`).not.toMatch(/vn\.|\{|undefined|null/);
    }
  });
});
