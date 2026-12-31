/**
 * The brace as one filled path for doc.path(), point on the left: server copy of klammerPfad in docs/design/prototypes/klammer.mjs.
 * `h` height and `k` width in points, `p` the place of the point, 0 to 1.
 */
export function klammerPfad(h: number, k: number, p = 0.5): string {
  if (h * Math.min(p, 1 - p) < 1.75 * k) throw new Error(`a brace of width ${k} needs ${1.75 * k} on each side of the point`);
  const u = k / 100;
  const m = h * p;
  const n = (v: number) => Math.round(v * 100) / 100;
  const o = (y: number) => y * u;
  const un = (y: number) => h - y * u;
  const mi = (y: number) => m + y * u;
  const P = (...z: [number, number][]) => z.map(([x, y]) => `${n(x * u)} ${n(y)}`).join(' ');
  return `M${P([100, 0])}C${P([60, 0], [37.5, o(18)], [37.5, o(52)])}L${P([37.5, mi(-47)])}C${P([37.5, mi(-19)], [26, mi(-6.25)], [0, mi(-6.25)])}L${P([0, mi(6.25)])}C${P([26, mi(6.25)], [37.5, mi(19)], [37.5, mi(47)])}L${P([37.5, un(52)])}C${P([37.5, un(18)], [60, h], [100, h])}L${P([100, un(12.5)])}C${P([68, un(12.5)], [50, un(26)], [50, un(52)])}L${P([50, mi(47)])}C${P([50, mi(23)], [42, mi(4)], [18, m])}C${P([42, mi(-4)], [50, mi(-23)], [50, mi(-47)])}L${P([50, o(52)])}C${P([50, o(26)], [68, o(12.5)], [100, o(12.5)])}Z`;
}

/** Draws it at x, y. Open: the second arm breaks into dashes and has no end, because a part is not settled. */
export function drawKlammer(doc: PDFKit.PDFDocument, { x, y, h, k = 12, open = false }: { x: number; y: number; h: number; k?: number; open?: boolean }) {
  doc.save().translate(x, y).fillColor('#171b16');
  if (!open) doc.path(klammerPfad(h, k)).fill();
  else {
    const from = h / 2 + 0.47 * k;
    doc.save().rect(0, -1, k, from + 1).clip().path(klammerPfad(h, k)).fill().restore();
    for (let at = from + k / 4; at + k / 4 <= h; at += k / 2) doc.rect(0.375 * k, at, 0.125 * k, k / 4).fill();
  }
  doc.restore();
}
