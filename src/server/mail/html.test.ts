import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { braceText, mailHtml, type MailBrace } from './html.ts';

const base = 'https://app.example/app';
const html = (text: string, more = {}) => mailHtml({ lang: 'de', subject: 'Neues Passwort für <Eva>', text, base, ...more });
const plainLinks = (h: string) => h.replace(/<a style="color:#[0-9a-f]{6}" /g, '<a ');
const buttons = (h: string) => [...h.matchAll(/<a href="([^"]+)" style="display:inline-block[^>]*>([^<]+)</g)].map((b) => [b[1], b[2]]);

it('frames the plain text: title, escaped paragraphs, link lines into the app as buttons; only the logo loads', () => {
  const h = html(`Hallo <b>Eva</b>,\nLeg es hier fest:\n${base}/a?b=1&c="2"\nDanach geht es weiter.\n\nZu Deinen Fristen: ${base}/f?next=https://x.example\n\nSiehe ${base}.`);
  expect(h).toContain('>Neues Passwort für &lt;Eva&gt;</h1>');
  expect(h).toContain('Hallo &lt;b&gt;Eva&lt;/b&gt;,<br>Leg es hier fest:</p>');
  expect(h).toContain('>Danach geht es weiter.</p>');
  expect(buttons(h)).toEqual([[`${base}/a?b=1&amp;c=&quot;2&quot;`, 'Link öffnen'], [`${base}/f?next=https://x.example`, 'Zu Deinen Fristen']]);
  expect(plainLinks(h)).toContain(`Siehe <a href="${base}">${base}</a>.</p>`);
  expect([...h.matchAll(/src="([^"]+)"/g)].map((x) => x[1])).toEqual([`${base}/logo-mail.png`]);
  expect(h).not.toMatch(/<script|<link|url\(|@import|<b>/);
  expect(buttons(html(base, { lang: 'en' }))).toEqual([[base, 'Open the link']]);
});

it('makes no button of a foreign link, of a link in a sentence or in a letter', () => {
  for (const url of ['https://boese.example/app', 'https://app.example.boese.example/', 'https://app.example@boese.example/']) expect(buttons(html(`Öffnen: ${url}`))).toEqual([]);
  expect(buttons(html(`Öffnen: ${base}/x.`))).toEqual([]);
  expect(plainLinks(html(`Mehr: ${base}/x`, { letter: true }))).toContain(`>Mehr: <a href="${base}/x">${base}/x</a></p>`);
});

it('uses the colours of tokens.css in both themes', () => {
  const css = readFileSync('src/web/styles/tokens.css', 'utf8');
  for (const [hex] of html(base).matchAll(/#[0-9a-f]{6}\b/g)) expect(css).toContain(hex);
});

describe('the brace of a mail', () => {
  const brace = (over = {}) => ({ whole: '813,23 €', label: 'noch offen', closed: false, parts: [{ name: 'R06', note: '45,00 € zu viel', open: true }, { name: 'R07 <x>', note: 'Tag der Zahlung fehlt', open: true }], ...over });
  const mail = (b: MailBrace) => html(`Hallo,\n\n${braceText(b)}\n\nEnde.`, { brace: b });
  it('is drawn where its plain text stands, and both parts say the same', () => {
    const b = brace();
    expect(braceText(b)).toBe('813,23 € noch offen:\n- R06: 45,00 € zu viel\n- R07 <x>: Tag der Zahlung fehlt');
    const h = mail(b);
    expect(h).not.toContain('- R06');
    for (const part of ['813,23&nbsp;€', 'noch offen', '<b>R06</b>', 'R07 &lt;x&gt;']) expect(h).toContain(part);
    expect(h).toContain('dashed');
    // A mail without the field stays prose.
    expect(html(braceText(b))).toContain('- R06');
  });
  it('closes only when it is closed, also with one part and with an odd number', () => {
    const closed = mail(brace({ closed: true }));
    expect(closed).not.toContain('dashed');
    expect(closed).toContain('border-bottom-left-radius');
    for (const n of [1, 3]) {
      const h = mail(brace({ parts: Array.from({ length: n }, (_, i) => ({ name: `R0${i}`, note: 'x' })) }));
      expect(h.match(/<b>R0/g)).toHaveLength(n);
      expect(h).toContain('noch offen');
      expect(h.match(/dashed/g)).toHaveLength(1);
    }
  });
  it('uses only colours of tokens.css', () => {
    const css = readFileSync('src/web/styles/tokens.css', 'utf8');
    for (const [hex] of mail(brace()).matchAll(/#[0-9a-f]{6}\b/g)) expect(css).toContain(hex);
  });
});
