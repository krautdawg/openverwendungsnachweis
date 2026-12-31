import { describe, expect, it } from 'vitest';
import { documentDay } from '../../../src/server/vn/import/datev.ts';
import { proposeMapping } from '../../../src/server/vn/import/mapping.ts';
import { parseRow, type PlanLine } from '../../../src/server/vn/import/parse.ts';
import { readFile } from '../../../src/server/vn/import/read.ts';
import { parseAmount, parseDay, readCsv, tableAmount } from '../../../src/server/vn/import/text.ts';
import { ods, sample, xlsx, zip, type Cell } from './files.ts';

const read = (bytes: Buffer | string, wanted?: 'table' | 'bank' | 'datev') => readFile(Buffer.from(bytes as string), wanted);
const refusal = (f: () => unknown) => { try { f(); } catch (e) { return e as { type?: string; extra?: { line?: number } }; } return { type: 'no refusal' }; };
const type = (bytes: Buffer | string, wanted?: 'table' | 'bank' | 'datev') => refusal(() => read(bytes, wanted)).type;
const HEAD = ['Beleg', 'Empfänger', 'Zahlung am', 'Betrag'];
const best = (bytes: Buffer | string) => { const f = read(bytes); return f.sheets[f.best]!; };
const parse = (bytes: Buffer | string) => {
  const s = best(bytes);
  return s.rows.map((r) => parseRow({ layout: 'table', header: s.header, mapping: proposeMapping(s.header, new Map()), period: null, lines: new Map() }, r.cells));
};
const codes = (bytes: Buffer | string) => parse(bytes).map((r) => r.errors.map((e) => e.code));

describe('tables', () => {
  it('Windows-1252 and UTF-8 with BOM; semicolon, comma and tab', () => {
    const f = read(sample('excel-belegliste.csv'));
    expect(f).toMatchObject({ layout: 'table', best: 0 });
    expect(f.sheets[0]!.header).toHaveLength(12);
    expect(f.sheets[0]!.header[3]).toBe('Empfänger');
    expect(f.sheets[0]!.rows.map((r) => r.line)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(f.sheets[0]!.rows[2]!.cells[3]).toBe('Jörg Beispiel');
    for (const sep of [';', ',', '\t']) expect(parse(`\ufeff${HEAD.join(sep)}\nR1${sep}Öl & Co${sep}20.05.2026${sep}"1.234,50"`)[0]!.parsed).toMatchObject({ ownNo: 'R1', payee: 'Öl & Co', paidOn: '2026-05-20', amountCents: 123_450 });
  });

  it('a title above the headers does not disturb, and a row keeps the number of its line', () => {
    const s = best(`Belegliste Sommerfest;;;\n;;;\n${HEAD.join(';')}\nR1;A;20.05.2026;1\n\nR2;"B\nC";21.05.2026;2\nR3;D;22.05.2026;3`);
    expect(s.header).toEqual(HEAD);
    expect(s.rows.map((r) => r.line)).toEqual([4, 6, 8]);
  });

  it('every column has a name of its own', () => {
    expect(best('Beleg;Betrag;Betrag;\nR1;1;2;x').header).toEqual(['Beleg', 'Betrag', 'Betrag (2)', 'Spalte 4']);
  });

  it('XLSX and ODS: the sheet with the receipts is found, numbers and days stay what they are', () => {
    const list = [HEAD, ['R1', 'Müster, Käthe', '20.05.2026', 1310.45], ['R2', 'Birke & Söhne GmbH', '2026-05-21', -0.1]];
    for (const bytes of [xlsx({ Notizen: [['Stand', 'Mai'], ['x', 'y']], Liste: list }), ods({ Notizen: [['Stand', 'Mai'], ['x', 'y']], Liste: list })]) {
      const f = read(bytes);
      expect([f.best, f.sheets.map((s) => s.name)]).toEqual([1, ['Notizen', 'Liste']]);
      expect(parse(bytes).map((r) => [r.parsed.payee, r.parsed.paidOn, r.parsed.amountCents])).toEqual([['Müster, Käthe', '2026-05-20', 131_045], ['Birke & Söhne GmbH', '2026-05-21', -10]]);
    }
    expect(parse(xlsx({ A: [HEAD, ['R1', 'A', { day: 46_162 }, 5]] as Cell[][] }))[0]!.parsed.paidOn).toBe('2026-05-20');
  });

  it('a formula is the value stored beside it and never runs', () => {
    const rows = parse(xlsx({ A: [HEAD, ['R1', '=HYPERLINK("http://boese.example";"Anna")', '', { formula: 'SUM(A1:A9)', value: '120.00000000000001' }], ['R2', 'B', '', { formula: 'WEBSERVICE("http://boese.example")' }]] as Cell[][] }));
    expect(rows[0]).toMatchObject({ parsed: { amountCents: 12_000, payee: '=HYPERLINK("http://boese.example";"Anna")' }, errors: [] });
    expect(rows[1]!.errors).toEqual([{ column: 'Betrag', code: 'amountMissing' }]);
  });

  it('hostile and broken files are refused, each with its reason', () => {
    const bomb = zip({ 'xl/workbook.xml': '<workbook/>', 'content.xml': Buffer.alloc(80 * 1024 * 1024, ' ') });
    expect(bomb.length).toBeLessThan(200_000);
    expect(type(bomb)).toBe('table-too-large');
    expect(type(Buffer.alloc(5 * 1024 * 1024 + 1, 'a'))).toBe('table-too-large');
    expect(type(`${HEAD.join(';')}\n${'R1;A;20.05.2026;1\n'.repeat(5_000)}`)).toBe('table-too-large');
    expect(type(`${HEAD.join(';')}\n${'R1;A;20.05.2026;1\n'.repeat(4_999)}`)).toBe('no refusal');
    expect(type(`${HEAD.join(';')}\n${';x'.repeat(61)}`)).toBe('table-too-large');
    expect(type(`${HEAD.join(';')}${';'.repeat(900)}\nR1;A;;1`)).toBe('no refusal');
    expect(type(xlsx({ A: [Array.from({ length: 61 }, (_, i) => `S${i}`), ['x']] }))).toBe('table-too-large');
    // Every row small, all together too many: the limit holds for all sheets.
    expect(type(xlsx({ A: Array.from({ length: 2_600 }, () => ['a', 'b']), B: Array.from({ length: 2_600 }, () => ['a', 'b']) }))).toBe('table-too-large');
    // One shared text in thousands of cells: a few KB in the file, hundreds of MB in the database.
    const long = 'x'.repeat(30_000);
    const twice = xlsx({ A: [HEAD, ...Array.from({ length: 400 }, (_, i) => [`R${i}`, 'TEXT', '', 1])] });
    expect(type(twice)).toBe('no refusal');
    expect(type(xlsx({ A: [HEAD, ...Array.from({ length: 400 }, (_, i) => [`R${i}`, long, '', 1])] }))).toBe('table-too-large');
    expect(type(zip({ 'content.xml': '<!DOCTYPE x [<!ENTITY a "b">]><x/>' }))).toBe('damaged-sheet');
    expect(type(zip({ 'xl/workbook.xml': '<workbook><sheets>' }))).toBe('damaged-sheet');
    expect(type(Buffer.from('504b0304ffff', 'hex'))).toBe('damaged-sheet');
    expect(type(Buffer.from('d0cf11e0a1b11ae1', 'hex'))).toBe('locked-sheet');
    expect(type(Buffer.from('%PDF-1.4\0\0'))).toBe('not-a-table');
    expect(type('%PDF-1.4 angriff')).toBe('not-a-table');
    expect(type('<html><body>a;b</body></html>')).toBe('not-a-table');
    expect(type('nur ein Text\nohne Spalten')).toBe('not-a-table');
    expect(type(HEAD.join(';'))).toBe('empty-table');
    expect(refusal(() => read(`${HEAD.join(';')}\nR1;"A;;1`))).toMatchObject({ type: 'unreadable-line', extra: { line: 2 } });
  });

  it('files made of separators do not keep the server busy', () => {
    const start = performance.now();
    expect(type('a;'.repeat(2_000_000))).toMatch(/not-a-table|table-too-large/);
    expect(type(`${HEAD.join(';')}\nR1;a${' '.repeat(2_000_000)}b;;1`)).toBe('no refusal');
    expect(type(zip({ 'content.xml': `<a><t:table>${'<t:table-row '.repeat(1_000_000)}</t:table></a>` }))).not.toBe('no refusal');
    expect(performance.now() - start).toBeLessThan(5_000);
  });

  it('what cannot be read is named and not guessed', () => {
    expect(codes(`${HEAD.join(';')}\nR1;A;20.05.2026;ca. 50\nR2;A;31.02.2026;1\nR3;A;20.05.2026;\nR4;A;;0,00\nSumme;;;12,00\nR5;${'x'.repeat(201)};;1\nR6;A;20.5.26;1`)).toEqual([['amount'], ['day'], ['amountMissing'], ['zero'], ['sum'], ['tooLong'], ['day']]);
    expect(codes('Beleg;Betrag;Netto;Art\nR1;100;-84;\nR2;100;101;\nR3;100;84,03;Spende\nR4;-119;-100;Personal')).toEqual([['net'], ['net'], ['kind'], []]);
  });

  it('a salary is marked as one, so that single staff costs stay hidden', () => {
    const rows = parse('Beleg;Zweck;Betrag\nR1;Gehalt März;1\nR2;Lohn- und Gehaltsabrechnung;1\nR3;Belohnung Preisrätsel;1');
    expect(rows.map((r) => r.parsed.kind)).toEqual(['staff', 'staff', 'bill']);
    expect(parse('Beleg;Art;Zweck;Betrag\nR1;Rechnung;Gehalt;1')[0]!.parsed.kind).toBe('bill');
  });
});

describe('the proposal for the columns', () => {
  const line = (id: string, project: string, label: string, kind: 'expense' | 'income' = 'expense'): PlanLine => ({ id, projectId: project, project, label, kind, source: null, vatBasis: 'gross', funders: [] });
  const lines = new Map([line('a', 'Offene Bühne', '1 Personal'), line('b', 'Sommerfest', '1 Personal'), line('c', 'Sommerfest', '2 Werbung'), line('d', 'Sommerfest', 'Zuwendung', 'income')].map((l) => [l.id, l]));
  it('a column goes to a line only when it can be no other', () => {
    expect(proposeMapping(['Beleg Nr.', 'Betrag (EUR)', 'Stadt 2 Werbung', 'Bund 1 Personal', 'Sommerfest 1 Personal', 'Zuwendung', 'Datum'], lines)).toEqual({ columns: { ownNo: 'Beleg Nr.', amount: 'Betrag (EUR)' }, lineColumns: { 'Stadt 2 Werbung': 'c', 'Sommerfest 1 Personal': 'b' } });
  });
});

describe('amounts, days and rows', () => {
  it.each([['1.310,45', 131045], ['12,3', 1230], ['-250', -25000], ['+7', 700], ['1.192,75 €', 119275], ['EUR 5', 500], ['0', 0], ['-0,00', 0], ['1.234', 123400], ['0,29', 29], ['\u2212 5,00', -500], ['1234.56', 123456], ['1,234.56', 123456], ['12.5', 1250]])('%s', (s, cents) => expect(tableAmount(s)).toBe(cents));
  it.each(['', 'x', '1,234', '1.23,45', '--5', '5 USD', '99999999999', '1e5', '#REF!', '12,345', 'ca. 50', '(50,00)'])('no amount: %s', (s) => expect(tableAmount(s)).toBeNull());
  it('reads the decimal point when told so', () => expect([parseAmount('1,310.45', '.'), parseAmount('1.310,45', '.')]).toEqual([131045, null]));
  it('knows the calendar', () => expect(['1.2.2026', '29.02.2028', '29.02.2026', '2026-13-01', '31/12/2026', '01.01.0026'].map(parseDay)).toEqual(['2026-02-01', '2028-02-29', null, null, null, null]));
  it('reads quotes, doubled quotes and separators inside cells', () => {
    expect(readCsv('a;"b ""c""; d"\r\n\r\n"x\ny";z;;', ';')).toEqual([{ line: 1, cells: ['a', 'b "c"; d'] }, { line: 3, cells: ['x y', 'z'] }]);
  });
});

describe('CAMT.053', () => {
  const day = (n: number, open: string, close: string, amount: string, iban = 'DE1') => `<Stmt><Acct><Id><IBAN>${iban}</IBAN></Id></Acct>
    <Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${open}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-11-0${n}</Dt></Dt></Bal>
    <Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${close}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-11-0${n}</Dt></Dt></Bal>
    <Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-11-0${n}</Dt></BookgDt></Ntry></Stmt>`;
  const file = (...days: string[]) => `<?xml version="1.0"?><c:Document xmlns:c="x"><BkToCstmrStmt>${days.join('')}</BkToCstmrStmt></c:Document>`;
  const text = sample('bank-camt053.xml').toString('utf8');
  const cells = (t: string) => read(t).sheets[0]!.rows.map((r) => r.cells);

  it('reads the sample, in version 08 and 02, without any account number', () => {
    const want = [['2026-05-20', 'Jörg Beispiel', 'Honorar Workshopleitung R03', '-238000', ''], ['2026-06-12', 'Bühnentechnik Muster GmbH', 'RE 2026-118 Tonanlage', '-119000', ''], ['2026-07-02', 'Bühnentechnik Muster GmbH', 'Gutschrift zu RE 2026-118', '11900', '']];
    expect(cells(text)).toEqual(want);
    expect(cells(text.replace(/<Sts>\s*<Cd>(\w+)<\/Cd>\s*<\/Sts>/g, '<Sts>$1</Sts>').replace(/<\/?Pty>/g, ''))).toEqual(want);
    expect(JSON.stringify(read(text))).not.toMatch(/DE\d{2}/);
  });
  it('joins one statement per day, and refuses a missing one or a second account', () => {
    const [a, b, c] = [day(1, '100.00', '90.00', '10.00'), day(2, '90.00', '85', '5'), day(3, '85.00', '84.99', '0.01')];
    expect(cells(file(b, a, c)).map((r) => r[3])).toEqual(['-1000', '-500', '-1']);
    expect(type(file(a, c))).toBe('does-not-add-up');
    expect(type(file(a, day(2, '90.00', '85', '5', 'DE2')))).toBe('several-accounts');
    expect(type(file(day(1, '100.00', '90.00', '11.00')))).toBe('does-not-add-up');
    expect(type(file())).toBe('unreadable-line');
  });
  it('refuses a DTD, unknown entities, another currency, a missing end and a broken day', () => {
    expect(type(text.replace('<Document', '<!DOCTYPE x [<!ENTITY e "x">]><Document'))).toBe('unreadable-line');
    expect(type(text.replace('Jörg Beispiel', '&e;'))).toBe('unreadable-line');
    expect(type(text.replace('Jörg Beispiel', '&#xD800;'))).toBe('unreadable-line');
    expect(type(text.slice(0, -20))).toBe('unreadable-line');
    expect(type(file(day(1, '100.00', '90.00', '10.00').replace('<Ntry><Amt Ccy="EUR">', '<Ntry><Amt Ccy="CHF">')))).toBe('unreadable-line');
    expect(cells(text.replace('Jörg Beispiel', 'J&#246;rg &amp; S&#xF6;hne'))[0]![1]).toBe('Jörg & Söhne');
  });
});

describe('DATEV', () => {
  const text = new TextDecoder('windows-1252').decode(sample('datev-buchungsstapel.csv'));
  it('reads only the nine columns that are used, and the period', () => {
    const f = read(sample('datev-buchungsstapel.csv'));
    expect(f).toMatchObject({ layout: 'datev', period: { from: '2026-03-01', to: '2026-07-31' } });
    expect(f.sheets[0]!.rows.map((r) => [r.line, ...r.cells])).toEqual([
      [3, '3000,00', 'S', 'EUR', '4120', '1200', '1503', 'R01', 'Gehalt Maerz', 'BUND'], [4, '2380,00', 'S', 'EUR', '4900', '1200', '2005', 'R03', 'Honorar Workshop', 'BUND'],
      [5, '1190,00', 'S', 'EUR', '4960', '70001', '0206', 'R04', 'Miete Tonanlage', ''], [6, '1190,00', 'S', 'EUR', '70001', '1200', '1206', 'R04', 'Zahlung Tonanlage', ''],
    ]);
  });
  it('a day has the year of the period, or none', () => {
    expect([documentDay('1503', { from: '2026-03-01', to: '2026-07-31' }), documentDay('105', { from: '2026-03-01', to: '2026-07-31' })]).toEqual(['2026-03-15', '2026-05-01']);
    // From October to October 5 October happens twice, 5 December once.
    expect([documentDay('0510', { from: '2026-10-01', to: '2027-10-31' }), documentDay('0512', { from: '2026-10-01', to: '2027-10-31' })]).toEqual([null, '2026-12-05']);
    expect([documentDay('3102', { from: '2026-01-01', to: '2026-12-31' }), documentDay('1503', null), documentDay('', null)]).toEqual([null, null, null]);
  });
  it('refuses other DATEV files and other files', () => {
    expect(type(text.replace(';21;', ';16;'))).toBe('not-a-datev-file');
    expect(type(text.replace('"Belegdatum"', '"Tag"'))).toBe('not-a-datev-file');
    expect(type(sample('excel-belegliste.csv'), 'datev')).toBe('not-a-datev-file');
    expect(type(sample('excel-belegliste.csv'), 'bank')).toBe('not-a-bank-file');
    expect(type(sample('bank-camt053.xml'), 'table')).toBe('not-a-list');
  });
});
