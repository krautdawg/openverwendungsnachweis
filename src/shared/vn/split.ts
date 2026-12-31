/**
 * Splits whole cents by hundredths of a percent (basis points). Each share is rounded down on the absolute amount, the
 * cents left over go to the largest remainders, ties to the first line; then the sign comes back. The shares add up to
 * floor(total × sum of basis points ÷ 10000) exactly, so 10,000 basis points give the whole amount.
 */
export function splitCents(total: bigint, bp: readonly number[]): bigint[] {
  if (bp.some((b) => !Number.isInteger(b) || b < 0)) throw new RangeError('basis points are whole numbers from 0');
  const all = bp.reduce((a, b) => a + b, 0);
  if (all > 10_000) throw new RangeError('more than 100 %');
  const size = total < 0n ? -total : total;
  const parts = bp.map((b) => (size * BigInt(b)) / 10_000n);
  let left = (size * BigInt(all)) / 10_000n - parts.reduce((a, b) => a + b, 0n);
  const order = bp.map((b, i) => ({ i, rest: (size * BigInt(b)) % 10_000n })).sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1));
  for (const { i } of order) {
    if (left === 0n) break;
    parts[i]! += 1n;
    left -= 1n;
  }
  return total < 0n ? parts.map((p) => -p) : parts;
}
