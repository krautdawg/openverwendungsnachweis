import { addDays, addMonths, addMonthsKeepDay } from '../../shared/dates.ts';

/** The example (design §8) has fixed days. In the demo all of them move by the same number of whole months, so that the period of the federal grant ended two months before the month of the reset: nothing lies in the future, and the proof is due in about four months. */
export const demoMonths = (resetOn: string) => Number(resetOn.slice(0, 4)) * 12 + Number(resetOn.slice(5, 7)) - 2 - (2026 * 12 + 12);

/** The last day of a month stays the last one. */
export const moveDay = (day: string, months: number) => (addDays(day, 1).endsWith('-01') ? addDays(addMonths(day, months + 1), -1) : addMonthsKeepDay(day, months));

const iso = (y: string, m: string, d: string, months: number) => moveDay(`${y}-${m}-${d}`, months);
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** Moves every day in one of the sample files: 2026-05-20, 20.05.2026, in the DATEV file 20260520 in the first line and 2005 before the number of a receipt, and the month of a salary. */
export const moveDays = (text: string, months: number) => text
  .replace(/Gehalt (März|Maerz|April)/g, (_, m) => `Gehalt ${MONTHS[(((m === 'April' ? 3 : 2) + months) % 12 + 12) % 12]}`)
  .replace(/\b(20\d\d)-(\d\d)-(\d\d)(?=\D)/g, (_, y, m, d) => iso(y, m, d, months))
  .replace(/\b(\d\d)\.(\d\d)\.(20\d\d)\b/g, (_, d, m, y) => iso(y, m, d, months).split('-').reverse().join('.'))
  .replace(/^"EXTF".*$/m, (head) => head.replace(/;(20\d\d)(\d\d)(\d\d)(?=;|\d{9};)/g, (_, y, m, d) => `;${iso(y, m, d, months).replaceAll('-', '')}`))
  .replace(/;(\d\d)(\d\d);"R/g, (_, d, m) => { const [, month, day] = iso('2026', m, d, months).split('-'); return `;${day}${month};"R`; });
