import type { UiLang } from '../../shared/lang.ts';
import { readCents } from '../../shared/vn/parsePlan.ts';

/** Whole cents of "12,50", "1.234,5", "1.000" or "12.50"; null when it is not an amount of zero or more. "12,505" is a slip of the finger far more often than 12 505 euros, so it is not an amount here. */
export function parseEuro(input: string): number | null {
  const cents = /^\s*\d+,\d{3}\s*€?\s*$/.test(input) ? null : readCents(input);
  return cents === null || cents < 0 ? null : cents;
}

export const euro = (c: number) => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
/** An amount as it stands in a field: "89,90" (de) or "89.90" (en). Both are read in both languages. */
export const euroInput = (cents: number, lang: UiLang = 'de') => { const s = (cents / 100).toFixed(2); return lang === 'en' ? s : s.replace('.', ','); };
