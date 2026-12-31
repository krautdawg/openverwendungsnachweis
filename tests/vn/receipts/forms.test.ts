import { expect, it } from 'vitest';
import { fits } from '../../../src/shared/vn/cap.ts';
import { parseAmount, sharesLike } from '../../../src/shared/vn/receiptForms.ts';

it('reads amounts as people write them, and guesses nothing', () => {
  expect(['1.234,56', '1234.56', '12,5', '-35,70', '\u221235,70', '89,90 €', '7'].map(parseAmount)).toEqual([123_456, 123_456, 1_250, -3_570, -3_570, 8_990, 700]);
  expect(['', '1.234', 'ca. 50', '1,234', '1,2,3', '--5', '1,234.56'].map(parseAmount)).toEqual(Array(7).fill(null));
});

it('a credit note is split like its receipt', () => {
  const shares = [{ basis: 'gross' as const, cents: 35_700 }, { basis: 'gross' as const, cents: 83_300 }];
  expect(sharesLike({ amountCents: 119_000, netCents: null, shares }, -11_900, null)).toEqual([-3_570, -8_330]);
  // A receipt that is only partly allocated passes on only that part.
  expect(sharesLike({ amountCents: 119_000, netCents: null, shares: [shares[0]!] }, -11_900, null)).toEqual([-3_570]);
  expect(sharesLike({ amountCents: 11_900, netCents: 10_000, shares: [{ basis: 'net', cents: 10_000 }] }, -1_190, null)).toEqual([null]);
  expect(sharesLike({ amountCents: 11_900, netCents: 10_000, shares: [{ basis: 'net', cents: 10_000 }] }, -1_190, -1_000)).toEqual([-1_000]);
});

it('no share falls below what the point credit_short asks for, and together they never pass 100 %', () => {
  for (let i = 0; i < 2_000; i++) {
    const whole = 1 + Math.floor(Math.random() * 100_000);
    const a = 1 + Math.floor(Math.random() * whole);
    const b = Math.floor(Math.random() * (whole - a + 1));
    const shares = [a, b].filter((c) => c > 0).map((cents) => ({ basis: 'gross' as const, cents }));
    const credit = 1 + Math.floor(Math.random() * 100_000);
    const got = sharesLike({ amountCents: whole, netCents: null, shares }, -credit, null).map((c) => c!);
    got.forEach((c, n) => expect(-c).toBeGreaterThanOrEqual(Math.floor((credit * shares[n]!.cents) / whole)));
    expect(fits(got.map((cents) => ({ basis: 'gross', cents })), -credit, null)).toBe(true);
  }
});
