// Contrast figures for tokens.css, both themes: the pairs of the chassis tokens.test.ts plus this product's own.
// Run: node contrast.mjs   Exits 1 if a pair is under its limit. Figures are rounded down.
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
const token = (name, dark) => {
  const m = css.match(new RegExp(`--${name}: (?:light-dark\\((#\\w{6}), (#\\w{6})\\)|(#\\w{6}));`));
  if (!m) throw new Error(`--${name} is not a hex colour`);
  return m[3] ?? (dark ? m[2] : m[1]);
};
const lum = (h) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const G = ['ground', 'surface'], R = ['rail', 'rail-raised'];
const text = [
  ['ink', [...G, 'surface-sunk', 'accent-soft', 'danger-soft', 'ok-soft', 'warn-soft']], ['ink-2', [...G, 'surface-sunk', 'warn-soft']], ['ink-3', [...G, 'surface-sunk']],
  ['accent', [...G, 'accent-soft', 'surface-sunk', 'feld']], ['ok', [...G, 'ok-soft']], ['warn', [...G, 'warn-soft', 'surface-sunk']], ['danger', [...G, 'danger-soft']],
  ['accent-ink', ['accent', 'accent-hover']], ['ink-inverse', ['ink', 'ok']], ['ink-inverse-2', ['ink']],
  ['rail-ink', R], ['rail-ink-muted', R], ['plate-ink', ['plate']], ['demo-ink', ['demo']], ['feld-ink', ['feld']], ['band-ink', ['band']],
];
const edges = [['line-strong', G], ['focus', [...G, 'feld', 'rail']], ['rail-ink', R], ['focus-on-inverse', ['ink']], ['klammer', [...G, 'warn-soft', 'feld']]];
let bad = 0;
for (const [list, min, kind] of [[text, 4.5, 'text'], [edges, 3, 'edge']])
  for (const [fg, bgs] of list) {
    const row = [false, true].map((d) => bgs.map((bg) => { const r = ratio(token(fg, d), token(bg, d)); if (r < min) bad++; return `${bg} ${(Math.floor(r * 10) / 10).toFixed(1)}${r < min ? ' FAIL' : ''}`; }).join(', '));
    console.log(`${kind}  --${fg}\n  light  ${row[0]}\n  dark   ${row[1]}`);
  }
console.log(bad ? `${bad} pairs under the limit` : 'all pairs pass');
process.exit(bad ? 1 : 0);
