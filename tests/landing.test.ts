import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { reqSerializer } from '../src/server/app.ts';
import { config } from '../src/server/config.ts';
import { BRAND } from '../src/shared/brand.ts';
import { setupOrganization, testApp } from './helpers.ts';

// The landing slot at / (docs/BUILDING-A-PRODUCT.md): static HTML per language, placeholders filled from the environment.
const ctx = await testApp();
beforeAll(() => setupOrganization(ctx.app));
afterAll(() => ctx.close());
const saved = { contactUrl: config.contactUrl, hostedSignupUrl: config.hostedSignupUrl, enHosts: config.enHosts, operatorLine: config.operatorLine, imprintUrl: config.imprintUrl, privacyUrl: config.privacyUrl, allowIndexing: config.allowIndexing };
afterEach(() => {
  Object.assign(config, saved);
});

const page = async (lang: 'de' | 'en') => (await ctx.app.inject({ url: `/?lang=${lang}` })).body;
const attrs = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => m[1]!);

describe('landing page', () => {
  it.each([
    ['de', 'Demo öffnen', 'https://legal.example/de/impressum', 'https://legal.example/de/datenschutz'],
    ['en', 'Open the demo', 'https://legal.example/en/impressum', 'https://legal.example/en/datenschutz'],
  ] as const)('%s: the way into the app and legal links from the environment', async (lang, cta, imprint, privacy) => {
    Object.assign(config, { operatorLine: 'Muster GmbH, Musterweg 1', imprintUrl: 'https://legal.example/%LANG%/impressum', privacyUrl: 'https://legal.example/%LANG%/datenschutz' });
    const html = await page(lang);
    expect(html).not.toMatch(/%[A-Z_]+%/);
    expect(html).toContain('Muster GmbH, Musterweg 1.');
    expect(html).toContain(`<html lang="${lang}"`);
    expect(html).toContain(`href="/app/">${cta}`);
    expect(html).toContain(imprint);
    expect(html).toContain(privacy);
    expect(html).toContain(BRAND.sourceUrl);
  });

  it('shows only the source link when no operator, legal notice or privacy address is set', async () => {
    Object.assign(config, { operatorLine: '', imprintUrl: '', privacyUrl: '' });
    const html = await page('de');
    const foot = html.slice(html.indexOf('<footer'));
    expect(foot).toContain('Quellcode (AGPL-3.0)');
    expect(foot).not.toContain('Impressum');
    expect(foot).not.toContain('betrieben von');
    const cfg = (await ctx.app.inject('/api/v1/config')).json();
    expect(cfg.operator).toMatchObject({ line: '', imprintUrl: '', privacyUrl: '', sourceUrl: BRAND.sourceUrl });
  });

  it.each(['de', 'en'] as const)('%s: loads nothing from third parties, one own script and no inline script', async (lang) => {
    const html = await page(lang);
    const resources = [...attrs(html, /<(?:img|script)[^>]* src="([^"]+)"/g), ...attrs(html, /<link rel="(?:stylesheet|icon)" href="([^"]+)"/g)];
    expect(resources.length).toBeGreaterThan(1);
    for (const url of resources) expect(url, url).toMatch(/^\/(app|landing)\//);
    expect(html.match(/<script[^>]*>[^<]*/g)).toEqual(['<script src="/landing/landing.js" defer>']);
    // Every file the page names is there; the stylesheet and the icon come from the build of the app.
    for (const url of [...html.matchAll(/(?:src|srcset|href)="(\/landing\/[^"]+)"/g)].map((m) => m[1]!)) expect((await ctx.app.inject(url)).statusCode, url).toBe(200);
  });

  it('takes interest only by the contact link and stores nothing', async () => {
    config.contactUrl = 'https://example.org/contact';
    config.privacyUrl = 'https://legal.example/%LANG%/datenschutz';
    for (const [lang, note] of [['de', 'Kein Newsletter'], ['en', 'No newsletter']] as const) {
      const html = await page(lang);
      expect(html).toContain('href="https://example.org/contact"');
      expect(html).toContain(note);
      // The one form is the split to try out: it has no address and no field names, so nothing can be sent.
      expect(html).not.toMatch(/<form[^>]*(?:action|method)=|<input[^>]* name=|<textarea/);
    }
  });

  it('offers the booking only with HOSTED_SIGNUP_URL', async () => {
    for (const lang of ['de', 'en'] as const) {
      config.hostedSignupUrl = '';
      const contact = await page(lang);
      expect(contact).not.toMatch(/signup|<!--/);
      expect(contact).toContain(`href="${config.contactUrl}"`);
      expect(contact).not.toMatch(/142|120 €|€120/);
      config.hostedSignupUrl = 'https://start.example.org/signup';
      const bookable = await page(lang);
      expect(bookable).toContain(`href="https://start.example.org/signup?lang=${lang}&amp;src=landing"`);
      expect(bookable).not.toMatch(/%[A-Z_]+%|<!--|noch nicht buchbar|cannot be booked/);
      expect(bookable).toContain(lang === 'de' ? '120 € netto (142,80 € brutto) pro Organisation und Jahr. Die ersten 30 Tage' : '€120 net (€142.80 with VAT) per organisation and year. The first 30 days');
    }
  });

  it('says for what and for whom, names every template with its edition and the limits, and promises no result', async () => {
    const [de, en] = [await page('de'), await page('en')];
    const lead = (html: string) => html.match(/<div class="los"><p>([^<]+)/)![1];
    expect(lead(de)).toMatch(/Fördermittel.*Zuwendungen/);
    expect(lead(en)).toMatch(/grants/);
    for (const word of ['13.06.2019', '28.06.2024', '24.04.2025', '08.09.2026', '17.12.2025', '07.06.2025', '22.04.2026', '24.11.2026', '01.06.2026', '10.09.2026', '10/2025', 'EU-Programme', 'Pauschalen', 'Bauförderung', 'eigenes Formular']) expect(de, word).toContain(word);
    for (const word of ['13 June 2019', '28 June 2024', '24 April 2025', '8 September 2026', '17 December 2025', '7 June 2025', '22 April 2026', '24 November 2026', '1 June 2026', '10 September 2026', 'October 2025', 'EU programmes', 'lump sums', 'building projects', 'own form']) expect(en, word).toContain(word);
    // research/openverwendungsnachweis/legal.md 11.2
    expect(de + en).not.toMatch(/zulässig|erlaubt|rechtssicher|prüfungssicher|revisionssicher|GoBD|anerkannt|offiziell|Knopfdruck|Rückforderung|fristgerecht|garantiert|audit-proof|compliant|guarantee/i);
  });

  it('serves English on an EN host without a choice', async () => {
    config.enHosts = ['app.example.com'];
    const r = await ctx.app.inject({ url: '/', headers: { host: 'app.example.com' } });
    expect(r.body).toContain('<html lang="en"');
    expect(r.headers['content-language']).toBe('en');
  });

  it('keeps the repository free of mail addresses', async () => {
    for (const file of ['de.html', 'en.html']) expect(await readFile(join(config.landingDir, file), 'utf8'), file).not.toMatch(/[\w.-]+@[\w-]+\.\w+/);
  });

  it('answers /robots.txt and /sitemap.xml at the root, closed without ALLOW_INDEXING', async () => {
    config.allowIndexing = false;
    expect((await ctx.app.inject('/robots.txt')).body).toBe('User-agent: *\nDisallow: /\n');
    expect((await ctx.app.inject('/sitemap.xml')).statusCode).toBe(404);
    config.allowIndexing = true;
    const robots = (await ctx.app.inject({ url: '/robots.txt', headers: { host: 'app.example' } })).body;
    expect(robots).toMatch(/^Allow: \/\$$/m);
    expect(robots).toContain('Sitemap: http://app.example/sitemap.xml');
    expect((await ctx.app.inject({ url: '/sitemap.xml', headers: { host: 'app.example' } })).body.match(/<loc>/g)).toHaveLength(1);
  });

  it('logs requests without the visitor address', () => {
    const line = reqSerializer({ method: 'GET', url: '/', host: 'app.example', remoteAddress: '203.0.113.9', remotePort: 5555 } as never);
    expect(line).toEqual({ method: 'GET', url: '/', host: 'app.example' });
  });
});
