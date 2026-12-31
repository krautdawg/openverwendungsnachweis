import type { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { MAX_FILE_BYTES } from '../../shared/documents.ts';
import { Problem } from './problem.ts';

/**
 * Uploads send raw bytes. application/octet-stream is not a CORS-simple type, so a cross-site form cannot send it; the
 * origin check and the list of upload paths in app.ts still apply. Call it in every route file that takes a file.
 */
export function acceptRawBytes(app: Parameters<FastifyPluginAsyncZod>[0]) {
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_FILE_BYTES }, (_req, body, done) => done(null, body));
}

/** The type the browser named (header X-File-Type), reduced to safe characters. It never decides how a file is shown (sendFile). */
export const mimeOf = (req: { headers: Record<string, string | string[] | undefined> }) => String(req.headers['x-file-type'] ?? 'application/octet-stream').slice(0, 100).replace(/[^\w.+/-]/g, '') || 'application/octet-stream';

export function bytesOf(body: unknown) {
  if (!Buffer.isBuffer(body) || body.length === 0) throw new Problem(400, 'empty', 'Die Datei ist leer.');
  return body;
}

/** Answers with a stored file. Only PDFs and raster images may render inline; everything else downloads, never sniffed, never scripted. */
export function sendFile(reply: FastifyReply, f: { name: string; mime_type: string }, bytes: Buffer | Readable, inline = false) {
  const show = inline && /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(f.mime_type);
  return reply
    .header('content-type', show ? f.mime_type : 'application/octet-stream')
    .header('content-disposition', `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`)
    .header('x-content-type-options', 'nosniff')
    // Chrome's PDF viewer refuses to run in a sandboxed document, so PDFs get the strict policy without sandbox.
    .header('content-security-policy', f.mime_type === 'application/pdf' && show ? "default-src 'none'" : "default-src 'none'; sandbox")
    .header('cache-control', 'private, no-store')
    .send(bytes);
}

/**
 * File name of an upload from the X-File-Name header (percent-encoded UTF-8). Names can hold personal data
 * ("Attest-Max-Mustermann.pdf") and URLs end up in access logs, so the name never travels in the query string;
 * the old `?name=` stays readable as a fallback for existing API clients.
 */
export function uploadName(req: { headers: Record<string, string | string[] | undefined> }, fallback: string | undefined, max = 255) {
  const raw = req.headers['x-file-name'];
  let name = fallback;
  if (typeof raw === 'string') {
    try {
      name = decodeURIComponent(raw);
    } catch {
      throw new Problem(400, 'validation', 'Der Dateiname ist nicht lesbar.');
    }
  }
  // Control characters (line breaks in headers, NUL) never belong in a file name.
  // eslint-disable-next-line no-control-regex
  name = name?.replace(/[\u0000-\u001f]/g, '').trim();
  if (!name || name.length > max) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'name', message: `Bitte einen Dateinamen mit höchstens ${max} Zeichen angeben (Header X-File-Name).` }] });
  return name;
}
