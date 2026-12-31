import { promisify } from 'node:util';
import { crc32, deflateRaw, deflateRawSync } from 'node:zlib';
import { Problem } from '../http/problem.ts';

const LIMIT = 0xffffffff;

type Entry = { name: string; data: Buffer };

/** The parts of a ZIP file in order (deflate, no ZIP64): enough for export packages below 4 GB. */
function layout(date: Date) {
  const dosTime = ((date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)) & 0xffff;
  const dosDate = (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;
  const central: Buffer[] = [];
  let offset = 0;
  return {
    /** What stands before the compressed bytes `body`. */
    entry(f: Entry, body: Buffer) {
      const name = Buffer.from(f.name, 'utf8');
      // No ZIP64: refuse clearly instead of failing on a 32-bit field (Buffer would throw a RangeError).
      if (f.data.length > LIMIT || offset + 30 + name.length + body.length > LIMIT) throw new Problem(413, 'export-too-large', 'Der Export ist größer als 4 GB.', 'Exporte dieser Größe gehen noch nicht; melde Dich bei der Betreuung der Installation.');
      const crc = crc32(f.data);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0x0800, 6); // UTF-8 names
      local.writeUInt16LE(8, 8); // deflate
      local.writeUInt16LE(dosTime, 10);
      local.writeUInt16LE(dosDate, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(body.length, 18);
      local.writeUInt32LE(f.data.length, 22);
      local.writeUInt16LE(name.length, 26);
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0);
      c.writeUInt16LE(20, 4);
      c.writeUInt16LE(20, 6);
      c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(8, 10);
      c.writeUInt16LE(dosTime, 12);
      c.writeUInt16LE(dosDate, 14);
      c.writeUInt32LE(crc, 16);
      c.writeUInt32LE(body.length, 20);
      c.writeUInt32LE(f.data.length, 24);
      c.writeUInt16LE(name.length, 28);
      c.writeUInt32LE(offset, 42);
      central.push(c, name);
      offset += 30 + name.length + body.length;
      return Buffer.concat([local, name]);
    },
    end() {
      const cd = Buffer.concat(central);
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(central.length / 2, 8);
      end.writeUInt16LE(central.length / 2, 10);
      end.writeUInt32LE(cd.length, 12);
      end.writeUInt32LE(offset, 16);
      return Buffer.concat([cd, end]);
    },
  };
}

/** A small ZIP in one go. It blocks the server while it compresses: use zipWriter for whole archives. */
export function zip(files: Entry[], date = new Date()) {
  const z = layout(date);
  const parts = files.flatMap((f) => {
    const body = deflateRawSync(f.data);
    return [z.entry(f, body), body];
  });
  return Buffer.concat([...parts, z.end()]);
}

/** A ZIP entry by entry: compresses beside the event loop and keeps nothing it has written. */
export function zipWriter(write: (part: Buffer) => Promise<void>, date = new Date()) {
  const z = layout(date);
  return {
    async add(f: Entry) {
      const body = await promisify(deflateRaw)(f.data);
      await write(z.entry(f, body));
      await write(body);
    },
    end: () => write(z.end()),
  };
}

// Windows-1252 differs from Latin-1 only in 0x80–0x9F; these are the printable ones DATEV texts may contain.
const CP1252: Record<string, number> = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
/** Encodes text as Windows-1252 (DATEV's ANSI); characters it cannot hold become "?". */
export function cp1252(text: string) {
  const out = Buffer.alloc(text.length * 2);
  let n = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    out[n++] = CP1252[ch] ?? (code < 0x80 || (code >= 0xa0 && code <= 0xff) ? code : 0x3f);
  }
  return out.subarray(0, n);
}
