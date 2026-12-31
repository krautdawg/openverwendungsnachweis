import type { FastifyReply, FastifyRequest } from 'fastify';
import { verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from '@simplewebauthn/server';
import { z } from 'zod';
import { config } from '../config.ts';
import type { Db, WebauthnChallengeTable } from '../db.ts';

const CHALLENGE_COOKIE = 'ov_wa';
const CHALLENGE_PATH = '/api/v1/auth';
const CHALLENGE_MS = 5 * 60_000;

/** Passkeys belong to the host name the browser is on: every organisation's host is its own relying party. */
export const rpIdOf = (req: FastifyRequest) => req.hostname.toLowerCase().replace(/:\d+$/, '');
const originOf = (req: FastifyRequest) => new URL(`${req.protocol}://${req.host}`).origin;

/** Remembers a challenge for five minutes; the browser gets only the row's id. `userId` null: whoever owns the key used. */
export async function storeChallenge(db: Db, reply: FastifyReply, purpose: WebauthnChallengeTable['purpose'], userId: string | null, challenge: string) {
  await db.deleteFrom('webauthn_challenge').where('expires_at', '<', new Date()).execute();
  const { id } = await db
    .insertInto('webauthn_challenge')
    .values({ purpose, user_id: userId, challenge, expires_at: new Date(Date.now() + CHALLENGE_MS) })
    .returning('id')
    .executeTakeFirstOrThrow();
  reply.setCookie(CHALLENGE_COOKIE, id, { path: CHALLENGE_PATH, httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: CHALLENGE_MS / 1000 });
}

/**
 * Takes this browser's challenge out of the database, or null when it is used, expired or meant for something else.
 * Call it outside the transaction that checks the answer: a failed check must not bring the challenge back.
 */
export async function takeChallenge(db: Db, req: FastifyRequest, reply: FastifyReply, purpose: WebauthnChallengeTable['purpose'], userId: string | null) {
  reply.clearCookie(CHALLENGE_COOKIE, { path: CHALLENGE_PATH });
  const id = z.uuid().safeParse(req.cookies[CHALLENGE_COOKIE]);
  if (!id.success) return null;
  const row = await db.deleteFrom('webauthn_challenge').where('id', '=', id.data).returningAll().executeTakeFirst();
  return row && row.purpose === purpose && row.user_id === userId && row.expires_at > new Date() ? row.challenge : null;
}

/** The user's keys as the browser wants them listed (to offer them, or to leave them out of a registration). */
export async function keysOf(db: Db, userId: string) {
  const rows = await db.selectFrom('webauthn_credential').select(['credential_id', 'transports']).where('user_id', '=', userId).execute();
  return rows.map((r) => ({ id: r.credential_id, transports: r.transports ?? undefined }));
}

/** Checks a new passkey; null when anything about it is wrong. */
export async function verifyNewPasskey(req: FastifyRequest, response: unknown, challenge: string | null) {
  if (!challenge) return null;
  try {
    const r = await verifyRegistrationResponse({ response: response as RegistrationResponseJSON, expectedChallenge: challenge, expectedOrigin: originOf(req), expectedRPID: rpIdOf(req), requireUserVerification: true });
    return r.verified ? r.registrationInfo : null;
  } catch (err) {
    req.log.info({ err }, 'passkey registration refused');
    return null;
  }
}

/**
 * Checks a sign-in or confirmation with one of the user's passkeys and moves its counter on. The caller holds the lock on
 * the user row: the key is read fresh under it, so a removed key or a counter value used in parallel does not pass.
 */
export async function usePasskey(tx: Db, req: FastifyRequest, userId: string, response: { id: string }, challenge: string | null) {
  if (!challenge) return false;
  const key = await tx.selectFrom('webauthn_credential').selectAll().where('credential_id', '=', response.id).where('user_id', '=', userId).executeTakeFirst();
  if (!key) return false;
  let info;
  try {
    const r = await verifyAuthenticationResponse({
      response: response as AuthenticationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: originOf(req),
      expectedRPID: rpIdOf(req),
      credential: { id: key.credential_id, publicKey: new Uint8Array(key.public_key), counter: key.counter },
      requireUserVerification: true,
    });
    if (!r.verified) return false;
    info = r.authenticationInfo;
  } catch (err) {
    req.log.info({ err }, 'passkey refused');
    return false;
  }
  await tx.updateTable('webauthn_credential').set({ counter: info.newCounter, backed_up: info.credentialBackedUp, last_used_at: new Date() }).where('id', '=', key.id).execute();
  return true;
}

/** "Firefox, Linux": a name for a key nobody named; null when the user agent says nothing known. */
export function deviceLabel(userAgent = '') {
  const first = (names: [RegExp, string][]) => names.find(([re]) => re.test(userAgent))?.[1];
  const browser = first([[/Firefox|FxiOS/, 'Firefox'], [/Edg/, 'Edge'], [/OPR\//, 'Opera'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
  const system = first([[/Android/, 'Android'], [/iPhone|iPad/, 'iOS'], [/Windows/, 'Windows'], [/Mac OS/, 'macOS'], [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux']]);
  return [browser, system].filter(Boolean).join(', ') || null;
}
