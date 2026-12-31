import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/**
 * Words this app never uses about itself or about a cost (docs/legal.md 11.2, DESIGN.md): it calculates and collects, the
 * funder decides. Looked for in everything a person reads: catalogues, pages, landing page, documents and the plugin.
 */
const FORBIDDEN = [
  /rechtssicher/i, /pr[üu]fungssicher/i, /revisionssicher/i, /gobd[- ]?konform/i, /zuwendungsf[äa]hig/i, /förderf[äa]hig/i, /\berlaubt/i, /\bzulässig/i, /garantier/i, /auf knopfdruck/i, /(?<!kein )(?<!keine )(?<!keinen )\bamtlich/i,
  /legally (safe|compliant|watertight)/i, /audit[- ]proof/i, /tamper[- ]proof/i, /gobd[- ]compliant/i, /\beligible\b/i, /\bis (allowed|permitted)\b/i, /guarantee/i, /at the (push|click) of a button/i, /(?<!not an )(?<!no )\bofficial form\b/i,
];
const ROOTS = ['src/web', 'src/landing', 'src/server/lang', 'src/server/pdf', 'src/server/mail', 'plugins'];
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : /\.(tsx?|html|md|json|css)$/.test(n) && !/\.test\./.test(n) ? [p] : [];
});
/** What a reader sees: without comments, class names and imports. */
const readable = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(\/\/|import ).*$/gm, '');

it('no text promises what only the funder can decide', () => {
  const found = ROOTS.flatMap(files).flatMap((f) => readable(readFileSync(f, 'utf8')).split('\n').flatMap((line) => FORBIDDEN.filter((w) => w.test(line)).map((w) => `${f}: ${w.source}: ${line.trim().slice(0, 140)}`)));
  expect(found).toEqual([]);
});
