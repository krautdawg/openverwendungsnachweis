import { expect } from 'vitest';

export type Mail = { to: string; subject: string; text: string; html: string };

/** Both parts say the same, everything is escaped, no placeholder is left and nothing but the logo loads. */
export function checkMail(m: Mail, lang: 'de' | 'en', base: string) {
  expect(m.html).toContain(`<html lang="${lang}">`);
  const body = m.html.slice(m.html.indexOf('<body'));
  for (const s of [m.subject, m.text, body]) expect(s).not.toMatch(/\{\w+\}|undefined|\bnull\b/);
  expect([...m.html.matchAll(/(?:src|url)[=(]"?([^")]+)/g)].map((x) => x[1])).toEqual([`${base}/logo-mail.png`]);
  // Only the frame's own elements: a tag from a name or a message would show up here.
  expect([...new Set([...body.matchAll(/<(\w+)/g)].map((x) => x[1]))].filter((t) => !['body', 'table', 'tr', 'td', 'img', 'h1', 'p', 'br', 'a'].includes(t!))).toEqual([]);
  const shown = body.replace(/<\/?a\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  for (const word of `${m.subject} ${m.text}`.split(/\s+/)) expect(shown).toContain(word.replace(/:$/, ''));
}
