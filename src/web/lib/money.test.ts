import { expect, it } from 'vitest';
import { parseAmount } from '../../shared/vn/receiptForms.ts';
import { euroInput, parseEuro } from './money.ts';

it('parses German and plain amounts to cents', () => {
  expect(parseEuro('12,50')).toBe(1250);
  expect(parseEuro('1.234,5')).toBe(123450);
  expect(parseEuro('120')).toBe(12000);
  expect(parseEuro('1.000')).toBe(100_000);
  expect(parseEuro('-5')).toBeNull();
  expect(parseEuro('')).toBeNull();
  expect(parseEuro('12.5')).toBe(1250);
  expect(parseEuro('12,505')).toBeNull();
  expect(parseEuro('abc')).toBeNull();
});

it('fills a field in the language of the page, and reads it back in both', () => {
  expect([euroInput(8990), euroInput(8990, 'en'), euroInput(119_000, 'en'), euroInput(-3570, 'en')]).toEqual(['89,90', '89.90', '1190.00', '-35.70']);
  for (const lang of ['de', 'en'] as const) for (const cents of [0, 5, 8990, 119_000, 123_456_789]) {
    expect(parseEuro(euroInput(cents, lang))).toBe(cents);
    expect(parseAmount(euroInput(-cents, lang)) || 0).toBe(-cents || 0);
  }
});
