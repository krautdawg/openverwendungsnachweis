import { describe, expect, it } from 'vitest';
import { fits, freeCents, overCents, type Share } from '../../src/shared/vn/cap.ts';

const g = (cents: number): Share => ({ basis: 'gross', cents });
const n = (cents: number): Share => ({ basis: 'net', cents });

describe('the 100 % rule', () => {
  it('gives the values of design §8 and of the sample list', () => {
    expect(fits([n(6_000), g(4_760)], 11_900, 10_000)).toBe(true);
    expect(fits([n(6_000), g(4_761)], 11_900, 10_000)).toBe(false);
    expect(fits([n(6_001), g(4_760)], 11_900, 10_000)).toBe(false);
    expect(fits([n(10_000), g(1_900)], 11_900, 10_000)).toBe(false);
    // R06: 89.90 + 45.00 of 89.90.
    expect(overCents([g(8_990), g(4_500)], 8_990, null)).toBe(4_500);
    expect(fits([g(-3_570), g(-8_330)], -11_900, null)).toBe(true);
    expect(fits([], 11_900, null)).toBe(true);
  });

  it('counts an unknown net amount as the gross one', () => {
    expect(fits([n(11_900)], 11_900, null)).toBe(true);
    expect(fits([n(11_901)], 11_900, null)).toBe(false);
  });

  it('never shows an excess as zero, and what is free always fits', () => {
    for (let i = 0; i < 3_000; i++) {
      const gross = 1 + Math.floor(Math.random() * 10 ** (2 + (i % 8)));
      const net = i % 3 ? 1 + Math.floor(Math.random() * gross) : null;
      const shares = Array.from({ length: i % 5 }, (): Share => (Math.random() < 0.5 || net === null ? g(1 + Math.floor(Math.random() * gross * 0.5)) : n(1 + Math.floor(Math.random() * net * 0.5))));
      for (const basis of ['gross', 'net'] as const) {
        const over = overCents(shares, gross, net, basis);
        const free = freeCents(shares, gross, net, basis);
        expect(over > 0).toBe(!fits(shares, gross, net));
        if (over) expect(free).toBe(0);
        else {
          expect(fits([...shares, { basis, cents: free }], gross, net)).toBe(true);
          expect(fits([...shares, { basis, cents: free + 1 }], gross, net)).toBe(false);
        }
      }
    }
  });
});
