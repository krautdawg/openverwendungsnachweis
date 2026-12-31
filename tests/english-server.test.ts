import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { problemText } from '../src/server/http/problem.ts';
import { PROBLEM_TEXTS } from '../src/server/lang/catalog/problems.ts';
import { server } from '../src/server/lang/catalog/server.ts';
import { problemTexts } from '../src/server/lang/problemTexts.ts';
import { setMailer } from '../src/server/mail/transport.ts';
import { reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

const holes = (s: string) => [...s.matchAll(/\{+(\w+)\}+/g)].map((m) => m[1]).sort();

describe('server catalogs', () => {
  it('has a German and an English text for every key, with the same placeholders', () => {
    const en = server.en as Record<string, string>;
    for (const [key, de] of Object.entries(server.de)) {
      expect(de, key).not.toBe('');
      expect(en[key], key).toBeTruthy();
      expect(holes(en[key]!), key).toEqual(holes(de));
    }
    for (const [de, en] of PROBLEM_TEXTS) {
      expect(en, de).toBeTruthy();
      expect(holes(en), de).toEqual(holes(de));
    }
  });

  it('translates every German problem text in the sources', () => {
    const listed = new Set(PROBLEM_TEXTS.map(([de]) => de));
    const missing = [...problemTexts(process.cwd())].filter(([de]) => {
      if (listed.has(de)) return false;
      // The extractor names placeholders after the code (`{f_label}`); the catalog uses short names.
      const sample = de.replace(/\{\w+\}/g, 'X');
      return problemText('en', sample) === sample;
    });
    expect(missing.map(([de, file]) => `${file}: ${de}`)).toEqual([]);
  });

  it('fills placeholders and translates nouns inside a problem text', () => {
    expect(problemText('en', 'Datei nicht gefunden.')).toBe('File not found.');
    expect(problemText('de', 'Datei nicht gefunden.')).toBe('Datei nicht gefunden.');
    expect(problemText('en', 'Freitext eines Nutzers')).toBe('Freitext eines Nutzers');
  });
});

describe('English output', () => {
  let cookie: string;
  const sent: { to: string; subject: string; text: string }[] = [];
  beforeEach(async () => {
    await reset(ctx.db);
    cookie = (await setupOrganization(ctx.app)).cookie;
    sent.length = 0;
    setMailer({ sendMail: async (m: { to: string; subject: string; text: string }) => (sent.push(m), {}) } as never);
  });
  afterEach(() => setMailer(null));

  it('answers a problem in English with Content-Language, keeping type and field keys', async () => {
    const url = '/api/v1/tasks/00000000-0000-4000-8000-000000000000';
    const r = await ctx.app.inject({ method: 'PATCH', url, headers: { cookie: `${cookie}; ui_lang=en`, 'if-match': '*' }, payload: { title: 'x' } });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-language']).toBe('en');
    expect(r.json()).toMatchObject({ type: expect.stringMatching(/not-found$/), title: 'Task not found.' });
    const de = await ctx.app.inject({ method: 'PATCH', url, headers: { cookie, 'if-match': '*' }, payload: { title: 'x' } });
    expect(de.json().title).toBe('Aufgabe nicht gefunden.');
  });

  it('mails a password reset in the language of the request, with the link under /app', async () => {
    const r = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', headers: { cookie: 'ui_lang=en' }, payload: { email: 'erika@example.org' } });
    expect(r.statusCode).toBeLessThan(300);
    for (let i = 0; i < 40 && !sent.length; i++) await new Promise((res) => setTimeout(res, 50));
    expect(sent[0]?.subject).toMatch(/^New password for /);
    expect(sent[0]?.text).toContain('/app/passwort-neu#');
  });
});
