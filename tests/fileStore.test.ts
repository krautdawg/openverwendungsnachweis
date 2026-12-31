import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { describe, expect, it, vi } from 'vitest';
import { config } from '../src/server/config.ts';
import { blobStream, getBlob, putBlob, putBlobParts, sha256Of } from '../src/server/files/store.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'ov-store-'));
const pathOf = (sha: string) => join(config.filesDir, sha.slice(0, 2), sha);

describe('files at rest', () => {
  it('writes unreadable bytes under the hash of the plain ones and reads them back', async () => {
    const plain = Buffer.from('Kontoauszug von Frieda Mustermann');
    const sha = await putBlob(plain);
    expect(sha).toBe(sha256Of(plain));
    const disk = await readFile(pathOf(sha));
    expect(disk.subarray(0, 6).toString()).toBe('OVENC1');
    expect(disk.includes(Buffer.from('Mustermann'))).toBe(false);
    expect((await getBlob(sha)).equals(plain)).toBe(true);
  });

  it('stores the same bytes once', async () => {
    const sha = await putBlob(Buffer.from('gleich'));
    const before = await readFile(pathOf(sha));
    expect(await putBlob(Buffer.from('gleich'))).toBe(sha);
    // A second write would carry a new random IV.
    expect((await readFile(pathOf(sha))).equals(before)).toBe(true);
  });

  it('replaces a stored copy that is damaged, empty or missing when the good bytes come again', async () => {
    const plain = Buffer.from('zweimal hochgeladen');
    const sha = await putBlob(plain);
    const disk = await readFile(pathOf(sha));
    disk[disk.length - 1]! ^= 1;
    for (const broken of [disk, Buffer.alloc(0)]) {
      await writeFile(pathOf(sha), broken);
      await expect(getBlob(sha)).rejects.toThrow();
      expect(await putBlob(plain)).toBe(sha);
      expect((await getBlob(sha)).equals(plain)).toBe(true);
    }
    await rm(pathOf(sha));
    await putBlob(plain);
    expect((await getBlob(sha)).equals(plain)).toBe(true);
  });

  it('still reads files stored in the clear before', async () => {
    const plain = Buffer.from('alte Datei');
    const sha = sha256Of(plain);
    await mkdir(join(config.filesDir, sha.slice(0, 2)), { recursive: true });
    await writeFile(pathOf(sha), plain);
    expect((await stat(pathOf(sha))).size).toBe(plain.length);
    expect((await getBlob(sha)).equals(plain)).toBe(true);
  });

  it('still reads an old plain file that begins with the marker', async () => {
    const plain = Buffer.from('OVENC1 steht zufällig am Anfang');
    const sha = sha256Of(plain);
    await mkdir(join(config.filesDir, sha.slice(0, 2)), { recursive: true });
    await writeFile(pathOf(sha), plain);
    expect((await getBlob(sha)).equals(plain)).toBe(true);
  });

  it('keeps the bytes whole when the same file is uploaded many times at once', async () => {
    const plain = Buffer.alloc(3_000_000, 'Kontoauszug ');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const shas = await Promise.all(Array.from({ length: 8 }, () => putBlob(plain)));
      expect((await getBlob(shas[0]!)).equals(plain)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('writes a big file piece by piece and streams it back, and breaks off when the disk changed it', async () => {
    const parts = [Buffer.from('Fahrer '), Buffer.alloc(300_000, 'x'), Buffer.from(' Ende')];
    const plain = Buffer.concat(parts);
    const { sha, size, result } = await putBlobParts(async (write) => {
      for (const p of parts) await write(p);
      return 'fertig';
    });
    expect({ sha, size, result }).toEqual({ sha: sha256Of(plain), size: plain.length, result: 'fertig' });
    expect((await readFile(pathOf(sha))).includes(Buffer.from('Ende'))).toBe(false);
    expect((await getBlob(sha)).equals(plain)).toBe(true);
    const back = (await blobStream(sha))!;
    expect(back.size).toBe(plain.length);
    expect((await buffer(back.stream)).equals(plain)).toBe(true);
    expect(await blobStream('0'.repeat(64))).toBeNull();

    const disk = await readFile(pathOf(sha));
    disk[disk.length - 1]! ^= 1;
    await writeFile(pathOf(sha), disk);
    await expect(buffer((await blobStream(sha))!.stream)).rejects.toThrow();
  });

  it('leaves nothing behind when writing piece by piece fails', async () => {
    await expect(putBlobParts(async (write) => { await write(Buffer.from('halb')); throw new Error('abgebrochen'); })).rejects.toThrow('abgebrochen');
    expect((await readdir(join(config.filesDir, '00'))).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('refuses changed bytes', async () => {
    const sha = await putBlob(Buffer.from('unverändert'));
    const disk = await readFile(pathOf(sha));
    disk[disk.length - 1]! ^= 1;
    await writeFile(pathOf(sha), disk);
    await expect(getBlob(sha)).rejects.toMatchObject({ type: 'integrity' });
  });
});
