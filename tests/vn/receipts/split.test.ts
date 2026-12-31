import { expect, it } from 'vitest';
import { fits } from '../../../src/shared/vn/cap.ts';
import { reckon, type Part } from '../../../src/web/pages/vn/receipts/split.ts';

/** The split as the form works it out while someone types. */
const part = (text: string, more: Partial<Part> = {}): Part => ({ key: 0, projectId: 'p', lineId: 'l', text, basis: 'gross', ...more });
const brief = (r: ReturnType<typeof reckon>) => ({ cents: r.cents, over: r.over, free: r.free, error: r.error?.what });

it('an empty part takes the rest, only one may, and an untouched row is no part', () => {
  expect(brief(reckon([part('30,00'), part('')], 10_001, null, false))).toEqual({ cents: [3_000, 7_001], over: 0, free: 0, error: undefined });
  expect(reckon([part(''), part('')], 100, null, false).error).toEqual({ index: 1, what: 'rests' });
  expect(brief(reckon([part('1,00'), part('')], 100, null, false)).error).toBe('nothing');
  expect(brief(reckon([part('', { lineId: '' })], 100, null, false))).toEqual({ cents: [null], over: 0, free: 100, error: undefined });
  expect(reckon([part('5', { lineId: '' })], 100, null, false).error).toEqual({ index: 0, what: 'line' });
});

it('too much and too little are said to the cent; a credit note needs no minus', () => {
  expect(brief(reckon([part('30,00'), part('70,02')], 10_001, null, false))).toMatchObject({ over: 1, free: 0 });
  expect(brief(reckon([part('30,00')], 10_001, null, false))).toMatchObject({ over: 0, free: 7_001 });
  expect(brief(reckon([part('3,00'), part('-7,00')], -1_000, null, false))).toEqual({ cents: [-300, -700], over: 0, free: 0, error: undefined });
});

it('percent: the cents of all parts together are the payment; more than 100 % is too much', () => {
  const r = reckon([part('30'), part('')], 10_001, null, true);
  expect([r.cents, r.bp, r.shares.map((s) => 'shareBp' in s && s.shareBp)]).toEqual([[3_000, 7_001], [3_000, 7_000], [3_000, 7_000]]);
  expect(reckon([part('60'), part('50')], 10_000, null, true).over).toBe(1_000);
  expect(reckon([part('100'), part('')], 10_000, null, true).error?.what).toBe('nothing');
});

it('a net part needs the net amount, and the rest counts in its own unit', () => {
  expect(reckon([part('', { basis: 'net' })], 11_900, null, false).error?.what).toBe('net');
  expect(brief(reckon([part('47,60'), part('', { basis: 'net' })], 11_900, 10_000, false))).toEqual({ cents: [4_760, 6_000], over: 0, free: 0, error: undefined });
});

it('what the form calls fitting, the server accepts', () => {
  for (let i = 0; i < 2_000; i++) {
    const amount = (1 + Math.floor(Math.random() * 50_000)) * (i % 2 ? 1 : -1);
    const bp = 1 + Math.floor(Math.random() * 9_998);
    const r = reckon([part((bp / 100).toFixed(2).replace('.', ',')), part('')], amount, null, true);
    if (r.error) continue;
    expect(r.over).toBe(0);
    expect(fits(r.cents.map((cents) => ({ basis: 'gross', cents: cents! })), amount, null)).toBe(true);
    expect(r.cents[0]! + r.cents[1]!).toBe(amount);
  }
});
