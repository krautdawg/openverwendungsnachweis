import { fits, freeCents, overCents } from '../../../../shared/vn/cap.ts';
import type { Basis } from '../../../../shared/vn/common.ts';
import { parseAmount } from '../../../../shared/vn/receiptForms.ts';
import { splitCents } from '../../../../shared/vn/split.ts';

/** One part as it stands in the form. An empty `text` takes what the other parts leave. */
export interface Part { key: number; projectId: string; lineId: string; text: string; basis: Basis }
export type SplitError = 'amount' | 'line' | 'rests' | 'nothing' | 'net';
export interface Reckoned {
  /** Parts with a line, as the API takes them. */
  shares: ({ lineId: string; basis: Basis; cents: number } | { lineId: string; basis: Basis; shareBp: number })[];
  /** Cents per part, in the order of the form; null = not known. */
  cents: (number | null)[];
  /** Hundredths of a percent per part, when split in percent. */
  bp: (number | null)[];
  error?: { index: number; what: SplitError };
  over: number;
  free: number;
}

/**
 * Works out the split while someone types, with the same functions the server decides with. In percent the texts are
 * hundredths of a percent. The sign always follows the payment, so nobody has to type a minus.
 */
export function reckon(all: readonly Part[], amount: number | null, net: number | null, percent: boolean): Reckoned {
  const cents: (number | null)[] = all.map(() => null);
  const parted: (number | null)[] = all.map(() => null);
  const out: Reckoned = { shares: [], cents, bp: parted, over: 0, free: amount === null ? 0 : Math.abs(amount) };
  const fail = (index: number, what: SplitError): Reckoned => ({ ...out, error: { index, what } });
  const parts = all.map((p, index) => ({ ...p, index, typed: p.text.trim() })).filter((p) => p.lineId || p.typed);
  const values = parts.map((p) => (p.typed ? parseAmount(p.typed) : 0));
  const rests = parts.filter((p) => !p.typed);
  for (const [n, p] of parts.entries()) {
    if (!p.lineId) return fail(p.index, 'line');
    if (p.typed && (!values[n] || (percent && values[n] < 0))) return fail(p.index, 'amount');
  }
  if (rests.length > 1) return fail(rests[1]!.index, 'rests');
  if (amount === null || !parts.length) return out;
  const short = parts.find((p) => p.basis === 'net' && net === null && (percent || !p.typed));
  if (short) return fail(short.index, 'net');
  const sign = Math.sign(amount);

  if (percent) {
    const bp = values.map((v) => v!);
    const given = bp.reduce((a, b) => a + b, 0);
    if (rests.length) {
      if (given >= 10_000) return fail(rests[0]!.index, 'nothing');
      bp[parts.indexOf(rests[0]!)] = 10_000 - given;
    }
    out.shares = parts.map((p, n) => ({ lineId: p.lineId, basis: p.basis, shareBp: bp[n]! }));
    parts.forEach((p, n) => { parted[p.index] = bp[n]!; });
    for (const basis of ['gross', 'net'] as const) {
      const of = parts.map((p, n) => ({ p, bp: bp[n]! })).filter((x) => x.p.basis === basis);
      const total = basis === 'gross' ? amount : net;
      if (!of.length || total === null) continue;
      const split = given > 10_000 ? of.map((x) => BigInt(Math.round((total * x.bp) / 10_000))) : splitCents(BigInt(total), of.map((x) => x.bp));
      of.forEach((x, n) => { cents[x.p.index] = Number(split[n]!); });
    }
  } else {
    const rest = rests[0];
    parts.forEach((p, n) => { if (p.typed) cents[p.index] = Math.abs(values[n]!) * sign; });
    if (rest) {
      const left = freeCents(parts.filter((p) => p !== rest).map((p) => ({ basis: p.basis, cents: cents[p.index]! })), amount, net, rest.basis);
      if (!left) return fail(rest.index, 'nothing');
      cents[rest.index] = left * sign;
    }
    out.shares = parts.map((p) => ({ lineId: p.lineId, basis: p.basis, cents: cents[p.index]! }));
  }
  const shares = parts.map((p) => ({ basis: p.basis, cents: cents[p.index]! }));
  const zero = shares.findIndex((s) => !s.cents);
  if (zero >= 0) return fail(parts[zero]!.index, 'nothing');
  const unit: Basis = shares.every((s) => s.basis === 'net') ? 'net' : 'gross';
  const ok = fits(shares, amount, net);
  return { ...out, over: ok ? 0 : overCents(shares, amount, net, unit), free: ok ? freeCents(shares, amount, net, unit) : 0 };
}
