import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream';
import { config } from '../config.ts';
import { sql } from 'kysely';
import { audit } from '../audit.ts';
import { byteCipher, byteDecipher, decryptBytes, encryptBytes } from '../crypto.ts';
import type { Db } from '../db.ts';
import { orgToday } from '../tenant.ts';
import { deleteChain, deletionBlocker, lockChain } from './chain.ts';
import { Problem } from '../http/problem.ts';

const pathOf = (sha: string) => join(config.filesDir, sha.slice(0, 2), sha);
export const sha256Of = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Marks a file whose bytes are encrypted with the data key; files stored before have no prefix and stay readable. */
const ENCRYPTED = Buffer.from('OVENC1');
const TAG_BYTES = 16;

/**
 * Stores bytes encrypted under the SHA-256 of the plain bytes; identical bytes are written once. What lies there is read
 * back first: a damaged or empty copy is replaced by the good bytes, for everybody who shares it. Write-then-rename keeps half files invisible.
 */
export async function putBlob(bytes: Buffer) {
  const sha = sha256Of(bytes);
  const target = pathOf(sha);
  try {
    await getBlob(sha);
    // Refresh the age so the sweep never removes a blob a running upload is about to reference.
    await utimes(target, new Date(), new Date());
  } catch {
    await mkdir(join(config.filesDir, sha.slice(0, 2)), { recursive: true });
    // A name of its own: two uploads of the same bytes at once encrypt differently and must not share a file.
    const tmp = `${target}.${randomUUID()}.tmp`;
    // `flush`: on the disk before it gets its name, so a power cut leaves no empty file behind it.
    await writeFile(tmp, Buffer.concat([ENCRYPTED, encryptBytes(bytes)]), { flush: true });
    await rename(tmp, target);
  }
  return sha;
}

/** putBlob for a file too big for memory: `fill` hands over the plain bytes piece by piece, in order. */
export async function putBlobParts<T>(fill: (write: (part: Buffer) => Promise<void>) => Promise<T>) {
  const dir = join(config.filesDir, '00'); // a prefix directory, so the sweep finds what a crash leaves
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `${randomUUID()}.tmp`);
  const f = await open(tmp, 'wx');
  try {
    const { iv, cipher } = byteCipher();
    const hash = createHash('sha256');
    let size = 0;
    // The tag is known only at the end; its place is kept free.
    await f.writeFile(Buffer.concat([ENCRYPTED, iv, Buffer.alloc(TAG_BYTES)]));
    const result = await fill(async (part) => {
      hash.update(part);
      size += part.length;
      await f.writeFile(cipher.update(part));
    });
    cipher.final();
    await f.write(cipher.getAuthTag(), 0, TAG_BYTES, ENCRYPTED.length + iv.length);
    await f.close();
    const sha = hash.digest('hex');
    await mkdir(join(config.filesDir, sha.slice(0, 2)), { recursive: true });
    await rename(tmp, pathOf(sha));
    return { sha, size, result };
  } catch (err) {
    await f.close().catch(() => undefined);
    await rm(tmp, { force: true });
    throw err;
  }
}

/**
 * The bytes of a file putBlobParts wrote, as a stream; null when it is missing or not encrypted (getBlob knows those). A
 * file changed on the disk breaks the stream off before its end, so with a content length no client takes it for whole.
 */
export async function blobStream(sha: string) {
  const f = await open(pathOf(sha)).catch(() => null);
  if (!f) return null;
  const head = Buffer.alloc(ENCRYPTED.length + 12 + TAG_BYTES);
  await f.read(head, 0, head.length, 0);
  if (!head.subarray(0, ENCRYPTED.length).equals(ENCRYPTED)) {
    await f.close();
    return null;
  }
  const size = (await f.stat()).size - head.length;
  const plain = byteDecipher(head.subarray(ENCRYPTED.length, ENCRYPTED.length + 12), head.subarray(ENCRYPTED.length + 12));
  // The reader of `plain` gets the error; this callback only keeps it from being unhandled.
  pipeline(f.createReadStream({ start: head.length }), plain, () => undefined);
  return { size, stream: plain };
}

/** Reads bytes back and refuses them when they no longer match their hash. */
export async function getBlob(sha: string) {
  const stored = await readFile(pathOf(sha)).catch(() => {
    throw new Problem(410, 'file-missing', 'Die Datei ist nicht mehr im Speicher.');
  });
  // Old plain files first, by hash: one of them may begin with the marker by chance.
  const bytes = sha256Of(stored) === sha ? stored : decrypted(stored);
  if (!bytes || sha256Of(bytes) !== sha) throw new Problem(500, 'integrity', 'Die gespeicherte Datei ist beschädigt (Prüfsumme stimmt nicht).');
  return bytes;
}

/** Null when the bytes were changed, are not ours or belong to another data key. */
function decrypted(stored: Buffer) {
  if (!stored.subarray(0, ENCRYPTED.length).equals(ENCRYPTED)) return null;
  try {
    return decryptBytes(stored.subarray(ENCRYPTED.length));
  } catch {
    return null;
  }
}

/** A replaced or removed photo or logo goes, unless something keeps it (legal hold); says whether it went. */
export async function dropFile(tx: Db, fileId: string) {
  const chain = await lockChain(tx, fileId);
  if (!chain || deletionBlocker(chain, await orgToday(tx, chain[0]!.organization_id))) return false;
  await deleteChain(tx, chain);
  return true;
}

/**
 * Deletes temporary documents after 7 days (whole chains, never under hold or retention), then removes blobs no
 * file row points to. Blobs younger than an hour are kept, so an upload whose transaction has not committed yet is
 * never swept: bytes only go once the deleting transaction has committed. One sweep at a time per database.
 */
export async function sweepFiles(db: Db) {
  return db.connection().execute(async (conn) => {
    const lock = await sql<{ ok: boolean }>`select pg_try_advisory_lock(hashtext('openapp:file-sweep')) as ok`.execute(conn);
    if (!lock.rows[0]?.ok) return 0;
    try {
      await expireTemporary(conn);
      return await removeOrphans(conn);
    } finally {
      await sql`select pg_advisory_unlock(hashtext('openapp:file-sweep'))`.execute(conn);
    }
  });
}

async function expireTemporary(db: Db) {
  const cutoff = new Date(Date.now() - 7 * 86_400_000);
  const heads = await db.selectFrom('file').select(['id', 'organization_id']).where('retention_class', '=', 'temporary').where('superseded_at', 'is', null).where('temporary_since', '<', cutoff).execute();
  for (const h of heads) {
    await db.transaction().execute(async (tx) => {
      const chain = await lockChain(tx, h.id);
      if (!chain || deletionBlocker(chain, await orgToday(tx, h.organization_id))) return;
      // Kept meanwhile (another retention class, a new upload period): the locked row decides, not the list above.
      const head = chain[0]!;
      if (head.retention_class !== 'temporary' || !head.temporary_since || new Date(head.temporary_since) >= cutoff) return;
      await deleteChain(tx, chain);
      await audit(tx, h.organization_id, null, { action: 'file.expired', entityType: 'file', entityId: h.id, personId: head.person_id, diff: { name: [head.name, null] } });
    });
  }
}

async function removeOrphans(db: Db) {
  const dirs = await readdir(config.filesDir).catch(() => [] as string[]);
  const hourAgo = Date.now() - 3_600_000;
  let removed = 0;
  for (const dir of dirs) {
    const names = await readdir(join(config.filesDir, dir)).catch(() => [] as string[]);
    // Leftovers of crashed uploads.
    for (const n of names.filter((x) => x.endsWith('.tmp'))) {
      const p = join(config.filesDir, dir, n);
      const age = (await stat(p).catch(() => null))?.mtimeMs;
      if (age !== undefined && age < hourAgo) await rm(p, { force: true });
    }
    const blobs = names.filter((n) => /^[0-9a-f]{64}$/.test(n));
    if (!blobs.length) continue;
    // shortcut: one query per prefix directory and a full directory walk; fine up to ~100k files, upgrade to a blob table beyond.
    const used = new Set((await db.selectFrom('file').select('sha256').distinct().where('sha256', 'in', blobs).execute()).map((r) => r.sha256));
    for (const n of blobs) {
      if (used.has(n)) continue;
      const p = join(config.filesDir, dir, n);
      const st = await stat(p).catch(() => null);
      if (!st || st.mtimeMs > hourAgo) continue;
      // Move aside first, then look again: an upload of the same bytes in between gets its blob back.
      const trash = `${p}.trash`;
      if (!(await rename(p, trash).then(() => true, () => false))) continue;
      const again = await db.selectFrom('file').select('id').where('sha256', '=', n).executeTakeFirst();
      if (again) await rename(trash, p);
      else {
        await rm(trash, { force: true });
        removed++;
      }
    }
  }
  return removed;
}
