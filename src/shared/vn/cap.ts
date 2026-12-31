import type { Basis } from './common.ts';

/**
 * The 100 % rule (design D4) in integers, without rounding: over all shares, sum(gross part × net) + sum(net part × gross)
 * is at most gross × net. Separate caps for gross and net would let 100.00 net and 19.00 gross of a bill of 119.00 pass.
 * An unknown net amount stands for the gross one, as in the SQL function vn_check_receipt.
 */
export interface Share {
  basis: Basis;
  cents: number;
}

const abs = (n: number) => BigInt(Math.abs(n));

function sides(shares: readonly Share[], grossCents: number, netCents: number | null) {
  const gross = abs(grossCents);
  const net = abs(netCents ?? grossCents);
  const used = shares.reduce((sum, s) => sum + abs(s.cents) * (s.basis === 'gross' ? net : gross), 0n);
  return { used, whole: gross * net, gross, net };
}

/** Whether the shares together take at most the whole receipt. */
export function fits(shares: readonly Share[], grossCents: number, netCents: number | null) {
  const { used, whole } = sides(shares, grossCents, netCents);
  return used <= whole;
}

/** How much is shared out too much, in whole cents of `basis`, rounded up so that an excess is never shown as 0. */
export function overCents(shares: readonly Share[], grossCents: number, netCents: number | null, basis: Basis = 'gross') {
  const { used, whole, gross, net } = sides(shares, grossCents, netCents);
  if (used <= whole) return 0;
  const unit = basis === 'gross' ? net : gross;
  return Number((used - whole + unit - 1n) / unit);
}

/** What is still free, in whole cents of `basis`, rounded down: giving it out never goes above the receipt. */
export function freeCents(shares: readonly Share[], grossCents: number, netCents: number | null, basis: Basis = 'gross') {
  const { used, whole, gross, net } = sides(shares, grossCents, netCents);
  return used >= whole ? 0 : Number((whole - used) / (basis === 'gross' ? net : gross));
}
