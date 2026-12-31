import { crc32, deflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Files for the tests of the import: the invented samples, and small workbooks made here (from openjagdgenossenschaft). */
export const sample = (name: string) => readFileSync(join(import.meta.dirname, '../../../src/server/vn/import/samples', name));

export function zip(files: Record<string, string | Buffer>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content as string);
    const packed = deflateRawSync(data);
    const n = Buffer.from(name);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0, 2); head.writeUInt16LE(8, 4); head.writeUInt32LE(crc32(data), 10); head.writeUInt32LE(packed.length, 14); head.writeUInt32LE(data.length, 18); head.writeUInt16LE(n.length, 22);
    const local = Buffer.concat([Buffer.from('PK\u0003\u0004'), head, n, packed]);
    const entry = Buffer.alloc(16);
    entry.writeUInt32LE(at, 10 + 2);
    central.push(Buffer.concat([Buffer.from('PK\u0001\u0002'), Buffer.from([20, 0]), head, entry.subarray(2, 16), n]));
    parts.push(local);
    at += local.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(central.length, 4); end.writeUInt16LE(central.length, 6); end.writeUInt32LE(dir.length, 8); end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, dir, Buffer.from('PK\u0005\u0006'), end]);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export type Cell = string | number | { formula: string; value?: string } | { day: number };
const letter = (i: number): string => (i > 25 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

export function xlsx(sheets: Record<string, Cell[][]>): Buffer {
  const names = Object.keys(sheets);
  const strings: string[] = [];
  const cell = (c: Cell, ref: string) => {
    if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`;
    if (typeof c === 'string') return c === '' ? '' : `<c r="${ref}" t="s"><v>${strings.push(c) - 1}</v></c>`;
    if ('day' in c) return `<c r="${ref}" s="1"><v>${c.day}</v></c>`;
    return `<c r="${ref}"><f>${esc(c.formula)}</f>${c.value === undefined ? '' : `<v>${c.value}</v>`}</c>`;
  };
  const xml = Object.fromEntries(names.map((n, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><sheetData>${sheets[n]!.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => cell(c, `${letter(x)}${y + 1}`)).join('')}</row>`).join('')}</sheetData></worksheet>`]));
  return zip({
    'xl/workbook.xml': `<workbook xmlns:r="r"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="r${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${names.map((_, i) => `<Relationship Id="r${i + 1}" Type="x/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="s" Type="x/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="t" Type="x/styles" Target="styles.xml"/></Relationships>`,
    ...xml,
    'xl/sharedStrings.xml': `<sst>${strings.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
    'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
  });
}

export function ods(sheets: Record<string, (string | number)[][]>): Buffer {
  const cell = (c: string | number) => (typeof c === 'number' ? `<table:table-cell office:value-type="float" office:value="${c}"><text:p>${c}</text:p></table:table-cell>` : c === '' ? '<table:table-cell/>' : `<table:table-cell office:value-type="string"><text:p>${esc(c)}</text:p></table:table-cell>`);
  return zip({
    mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
    'content.xml': `<?xml version="1.0"?><office:document-content xmlns:office="o" xmlns:table="t" xmlns:text="x"><office:body><office:spreadsheet>${Object.entries(sheets).map(([n, rows]) => `<table:table table:name="${esc(n)}">${rows.map((r) => `<table:table-row>${r.map(cell).join('')}<table:table-cell table:number-columns-repeated="16000"/></table:table-row>`).join('')}<table:table-row table:number-rows-repeated="1000000"><table:table-cell table:number-columns-repeated="16000"/></table:table-row></table:table>`).join('')}</office:spreadsheet></office:body></office:document-content>`,
  });
}
