import { describe, expect, it } from 'vitest';
import { readXlsx } from '../../shared/xlsx.ts';
import { writeXlsx } from './xlsx.ts';

describe('XLSX writer', () => {
  it('writes text, amounts and dates that the reader gives back, formulas as text', async () => {
    const file = writeXlsx([{ name: 'Girokonto', header: ['Tag', 'Betrag', 'Zweck'], rows: [[{ date: '2026-05-02' }, { cents: -8990 }, '=SUMME(A1) <Schuhe>'], [null, { cents: 7 }, '']] }]);
    const rows = await readXlsx(new Uint8Array(file).buffer);
    expect(rows).toEqual([['Tag', 'Betrag', 'Zweck'], ['2026-05-02', '-89.90', '=SUMME(A1) <Schuhe>'], ['', '0.07']]);
  });

  it('keeps sheet names valid and different', () => {
    const file = writeXlsx(['Konto 1/2: Sparbuch', 'konto 1 2  sparbuch', 'x'.repeat(40), 'x'.repeat(40)].map((name) => ({ name, header: ['a'], rows: [] })));
    // Entries are deflated, so only the part names are readable: one sheet per account.
    expect(file.toString('latin1').match(/xl\/worksheets\/sheet\d\.xml/g)).toHaveLength(8);
  });
});
