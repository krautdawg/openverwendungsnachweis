import { describe, expect, it } from 'vitest';
import { decrypt, decryptBytes, encrypt, encryptBytes } from '../src/server/crypto.ts';

describe('field encryption', () => {
  it('round-trips text and bytes', () => {
    expect(decrypt(encrypt('geheim'))).toBe('geheim');
    expect(decryptBytes(encryptBytes(Buffer.from('daten'))).toString()).toBe('daten');
  });

  it('refuses a truncated auth tag instead of checking only its first bytes', () => {
    const bytes = encryptBytes(Buffer.alloc(0));
    expect(() => decryptBytes(bytes.subarray(0, 16))).toThrow();
    const text = Buffer.from(encrypt('').slice(3), 'base64');
    expect(() => decrypt('v1:' + text.subarray(0, 16).toString('base64'))).toThrow();
  });
});
