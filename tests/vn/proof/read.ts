import { inflateRawSync } from 'node:zlib';
import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';

/** The text of each page as a reader gets it: glyphs go back to letters through the fonts' ToUnicode maps. */
export async function pdfPages(bytes: Buffer): Promise<string[]> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const raw = (s: unknown) => Buffer.from(decodePDFRawStream(s as PDFRawStream).decode()).toString('latin1');
  return pdf.getPages().map((page) => {
    const fonts = new Map<string, string[]>();
    const dict = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict);
    for (const [name] of dict.entries()) {
      const map = raw(dict.lookup(name, PDFDict).lookup(PDFName.of('ToUnicode')));
      const glyphs: string[] = [];
      for (const [, from, , list] of map.matchAll(/<(\w+)> <(\w+)> \[([^\]]*)\]/g)) [...list!.matchAll(/<([^>]*)>/g)].forEach(([, hex], i) => { glyphs[parseInt(from!, 16) + i] = Buffer.from(hex!.replace(/\s/g, ''), 'hex').swap16().toString('utf16le'); });
      fonts.set(name.asString(), glyphs);
    }
    let font: string[] = [];
    let out = '';
    for (const [, name, shown] of raw(page.node.Contents()!).matchAll(/(\/F\d+) [\d.]+ Tf|\[([^\]]*)\] TJ/g)) {
      if (name) font = fonts.get(name)!;
      else out += [...shown!.matchAll(/<([0-9a-f]*)>/gi)].map(([, hex]) => hex!.match(/.{4}/g)?.map((g) => font[parseInt(g, 16)] ?? '\ufffd').join('') ?? '').join('') + ' ';
    }
    return out.replaceAll('\u00a0', ' ').replace(/\s+/g, ' ');
  });
}

/** Every entry of a ZIP or XLSX from our own writer. */
export function unzip(buf: Buffer) {
  const out = new Map<string, Buffer>();
  for (let o = 0; buf.readUInt32LE(o) === 0x04034b50; ) {
    const [size, n] = [buf.readUInt32LE(o + 18), buf.readUInt16LE(o + 26)];
    out.set(buf.subarray(o + 30, o + 30 + n).toString(), inflateRawSync(buf.subarray(o + 30 + n, o + 30 + n + size)));
    o += 30 + n + size;
  }
  return out;
}
