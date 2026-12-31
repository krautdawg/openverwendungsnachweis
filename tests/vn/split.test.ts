import { describe, expect, it } from 'vitest';
import { splitCents } from '../../src/shared/vn/split.ts';

const split = (total: number, bp: number[]) => splitCents(BigInt(total), bp).map(Number);

describe('splitCents', () => {
  it('gives the values of design §8', () => {
    expect(split(10_001, [3_000, 7_000])).toEqual([3_000, 7_001]);
    expect(split(10_000, [3_334, 3_333, 3_333])).toEqual([3_334, 3_333, 3_333]);
    expect(split(-11_900, [3_000, 7_000])).toEqual([-3_570, -8_330]);
    expect(split(119_000, [3_000])).toEqual([35_700]);
    expect(split(1, [5_000, 5_000])).toEqual([1, 0]);
    expect(split(0, [5_000, 5_000])).toEqual([0, 0]);
    expect(split(100, [])).toEqual([]);
  });

  it('never loses or invents a cent', () => {
    for (let i = 0; i < 3_000; i++) {
      const total = Math.trunc((Math.random() - 0.4) * 10 ** (2 + (i % 11)));
      let left = 10_000;
      const bp = Array.from({ length: 1 + (i % 7) }, () => { const b = Math.floor(Math.random() * left); left -= b; return b; });
      if (i % 2) bp.push(left);
      const parts = split(total, bp);
      const all = bp.reduce((a, b) => a + b, 0);
      const sum = parts.reduce((a, b) => a + b, 0);
      expect(Math.abs(sum)).toBe(Number((BigInt(Math.abs(total)) * BigInt(all)) / 10_000n));
      if (all === 10_000) expect(sum === total).toBe(true);
      // Each part is within one cent of its exact value and never turns the sign.
      parts.forEach((p, n) => { expect(Math.abs(p - (total * bp[n]!) / 10_000)).toBeLessThanOrEqual(1); expect(p * total).toBeGreaterThanOrEqual(0); });
    }
  });

  it('refuses more than 100 % and broken parts', () => {
    expect(() => split(100, [6_000, 4_001])).toThrow(RangeError);
    expect(() => split(100, [-1])).toThrow(RangeError);
    expect(() => split(100, [0.5])).toThrow(RangeError);
  });
});
