import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { shell } from '../src/web/lang/catalog/shell.ts';
import { text } from '../src/web/lang/index.ts';
import { ACTION_LABEL, copyName, FIELD_LABEL, MODULE_LABEL } from '../src/shared/access.ts';
import { waitingRows } from '../src/web/lib/waiting.ts';
import { bytes, day } from '../src/web/lib/format.ts';
import { nav } from '../src/web/lib/nav.ts';
import { webExtension } from '../src/web/extensions.ts';
import type { OverviewCounts } from '../src/shared/auth.ts';

/** The shell catalog is complete, and the shell files hold no German left over. */

const de = shell.de as Record<string, string>;
const en = shell.en as Record<string, string>;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('shell catalog', () => {
  it('has a German and an English text for every key, with the same placeholders', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
    for (const k of Object.keys(de)) {
      expect(de[k]!.trim(), `de ${k}`).not.toBe('');
      expect(en[k]!.trim(), `en ${k}`).not.toBe('');
      expect(vars(en[k]!), `placeholders of ${k}`).toEqual(vars(de[k]!));
    }
  });

  it('keeps its keys inside the shell prefixes', () => {
    const own = /^(shell|auth|setup|overview|persons|documents|tasks|comm|settings|nav)\./;
    for (const k of Object.keys(de)) expect(k, k).toMatch(own);
  });

  it('covers every module, field and audit action the shared labels know', () => {
    for (const m of Object.keys(MODULE_LABEL)) expect(de[`settings.module.${m}`], m).toBe(MODULE_LABEL[m]);
    for (const f of Object.keys(FIELD_LABEL)) expect(de[`settings.field.${f}`], f).toBe(FIELD_LABEL[f]);
    for (const a of Object.keys(ACTION_LABEL)) expect(de[`settings.action.${a}`], a).toBe(ACTION_LABEL[a]);
  });

  it('labels every navigation entry in both languages', () => {
    // A fork's entries (extensions.ts) carry their labels in the fork's own texts.
    const ext = webExtension.texts;
    for (const n of nav) {
      expect(de[n.label] ?? ext.de[n.label], n.path).toBeTruthy();
      expect(en[n.label] ?? ext.en[n.label], n.path).toBeTruthy();
    }
  });
});

describe('shell texts in use', () => {
  const counts = { persons: 3, myTasks: 2, openTasks: 4, grants: null, setup: { mfa: false, orgDetails: true, users: null, project: null, rules: null, receipts: null } } satisfies OverviewCounts;

  it('builds the waiting rows in the requested language', () => {
    const rowsDe = waitingRows(counts, 'de');
    const rowsEn = waitingRows(counts, 'en');
    expect(rowsDe.map((r) => r.what)).toEqual(['2 Aufgaben für Dich', 'Zweiten Faktor einrichten']);
    expect(rowsEn.map((r) => r.what)).toEqual(['2 tasks for you', 'Set up a second factor']);
    expect(rowsEn.at(-1)!.why).toMatch(/^With a passkey/);
    // Without a language the rows stay German, as before.
    expect(waitingRows(counts)).toEqual(rowsDe);
  });

  it('formats days and sizes in German and English', () => {
    expect(day('2026-12-31', 'de')).toBe('31.12.2026');
    expect(day('2026-12-31', 'en')).toBe('31/12/2026');
    expect(bytes(1536, 'de')).toBe('1,5 KB');
    expect(bytes(1536, 'en')).toBe('1.5 KB');
  });

  it('fills placeholders and copies role names in the interface language', () => {
    expect(text('en', 'persons.count.many', { count: 3 })).toBe('3 people');
    expect(copyName('Kasse', [{ name: 'Kasse' }], text('en', 'settings.copySuffix'))).toBe('Kasse (copy)');
    expect(copyName('Kasse (copy)', [{ name: 'Kasse (copy)' }], 'copy')).toBe('Kasse (copy 2)');
    expect(copyName('Kasse', [])).toBe('Kasse (Kopie)');
  });
});

// ---- German left in the shell files -------------------------------------------------------------------------------

const ROOT = join(import.meta.dirname, '..');
/** The shell files, minus the catalog and the exceptions below. */
function shellFiles(): string[] {
  const walk = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  const files = [
    ...walk('src/web/components').filter((f) => !f.endsWith('LangSwitch.tsx')),
    ...readdirSync(join(ROOT, 'src/web/pages')).filter((f) => f.endsWith('.tsx')).map((f) => `src/web/pages/${f}`),
    ...walk('src/web/pages/settings').filter((f) => !f.endsWith('Agents.tsx')),
    ...walk('src/web/lib'),
  ];
  return files.filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts'));
}

/** Code without comments, so German explanations in comments do not count. */
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
/** Data, not interface text: search keywords (bilingual by design), role names stored in the database, the ids of
 * sign-in errors in the URL fragment, and the umlaut transliteration of field keys. */
const ALLOWED = [/keywords: '/, /const OIDC_ERRORS = \[/, /\.replace\(\/ä\/g, 'ae'\)/];
const GERMAN = [
  /[äöüÄÖÜß]/,
  // Common German words as interface text: inside JSX text or a quoted string that holds a space.
  /(>|['"`])[^<>'"`{}]*\b(und|oder|nicht|keine?|Bitte|Dein[e]?|wird|werden|mit|für|noch|Alle|Speichern|Abbrechen|Löschen|anlegen|Zurück|hinzufügen)\b[^<>'"`{}]*(<|['"`])/,
];

function germanLeft(): string[] {
  const hits: string[] = [];
  for (const f of shellFiles()) {
    stripComments(readFileSync(join(ROOT, f), 'utf8')).split('\n').forEach((line, i) => {
      if (ALLOWED.some((a) => a.test(line))) return;
      if (GERMAN.some((g) => g.test(line))) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  return hits;
}

describe('German left in the shell files', () => {
  it('finds none outside the catalog', () => {
    expect(germanLeft()).toEqual([]);
  });
});
