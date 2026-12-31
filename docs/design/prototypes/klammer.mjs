/** The brace as one filled path, point on the left: for paper, where CSS masks would turn into pixels. Units are those of h and k; p is the place of the point, 0 to 1. pdfkit takes the same string in doc.path(). */
export function klammerPfad(h, k, p = 0.5) {
  if (h * Math.min(p, 1 - p) < 1.75 * k) throw new Error(`a brace of width ${k} needs ${1.75 * k} on each side of the point`);
  const u = k / 100, m = h * p, n = (v) => Math.round(v * 100) / 100;
  const o = (y) => y * u, un = (y) => h - y * u, mi = (y) => m + y * u, P = (...z) => z.map(([x, y]) => `${n(x * u)} ${n(y)}`).join(' ');
  return `M${P([100, 0])}C${P([60, 0], [37.5, o(18)], [37.5, o(52)])}L${P([37.5, mi(-47)])}C${P([37.5, mi(-19)], [26, mi(-6.25)], [0, mi(-6.25)])}L${P([0, mi(6.25)])}C${P([26, mi(6.25)], [37.5, mi(19)], [37.5, mi(47)])}L${P([37.5, un(52)])}C${P([37.5, un(18)], [60, h], [100, h])}L${P([100, un(12.5)])}C${P([68, un(12.5)], [50, un(26)], [50, un(52)])}L${P([50, mi(47)])}C${P([50, mi(23)], [42, mi(4)], [18, m])}C${P([42, mi(-4)], [50, mi(-23)], [50, mi(-47)])}L${P([50, o(52)])}C${P([50, o(26)], [68, o(12.5)], [100, o(12.5)])}Z`;
}
