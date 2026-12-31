// The sample PDF, its picture, the app captures for the landing page, the mail logo and the review shots.
// Run: node shoot.mjs [img|shots] [name]   Starts its own headless Chrome, no server and no port.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(new URL('../../../package.json', import.meta.url))('playwright');
const url = (f) => new URL(f, import.meta.url).href, path = (f) => fileURLToPath(new URL(f, import.meta.url));
const QA = process.env.QA ?? '../design-qa/latest';
mkdirSync(path('img'), { recursive: true }); mkdirSync(path(QA), { recursive: true });
const b = await chromium.launch({ channel: 'chrome' });
const open = async (file, width, height, colorScheme, deviceScaleFactor = 1) => { const p = await b.newPage({ viewport: { width, height }, colorScheme, deviceScaleFactor, reducedMotion: 'reduce' }); p.on('pageerror', (e) => console.log('error', file, e.message)); await p.goto(url(file)); await p.evaluate(() => document.fonts.ready); return p; };
const what = process.argv[2] ?? 'all', only = process.argv[3];
if (what !== 'shots') {
  const logo = await b.newPage({ viewport: { width: 108, height: 108 } });
  await logo.setContent(`<style>body{margin:0}svg{display:block;width:108px}</style>${readFileSync(new URL('../favicon.svg', import.meta.url), 'utf8')}`);
  await logo.screenshot({ path: path('logo-mail.png'), omitBackground: true }); await logo.close();
  const pdf = await open('pdf-nachweis.html', 1000, 1123, 'light', 2);
  await pdf.locator('.a4').first().screenshot({ path: path('img/nachweis.png') });
  await pdf.pdf({ path: path('nachweis-beispiel.pdf'), preferCSSPageSize: true, printBackground: true, tagged: true }); await pdf.close();
  for (const c of ['light', 'dark']) for (const [n, w, h] of [['offen', 1280, 860], ['offen-390', 390, 900]]) {
    const p = await open('app-offen.html', w, h, c, w === 390 ? 2 : 1.5); await p.addStyleTag({ content: '.demo{display:none!important}' }); await p.screenshot({ path: path(`img/${n}${c === 'dark' ? '-dark' : ''}.png`) }); await p.close();
  }
}
const pages = [['index.html', 'landing'], ['app-offen.html', 'offen'], ['app-foerderung.html', 'foerderung'], ['app-beleg.html', 'beleg'], ['app-bausteine.html', 'bausteine'], ['mail-offen.de.html', 'mail-de'], ['mail-offen.en.html', 'mail-en'], ['pdf-nachweis.html', 'pdf']].filter(([, n]) => !only || n === only);
if (what !== 'img') for (const [f, n] of pages) for (const w of n === 'pdf' ? [1280] : n.startsWith('mail') ? [360, 1280] : [360, 390, 768, 1280, 1920]) for (const c of n === 'pdf' ? ['light'] : ['light', 'dark']) {
  const p = await open(f, w, w < 400 ? 844 : w === 768 ? 1024 : w === 1920 ? 1080 : 800, c), shot = (s) => p.screenshot({ path: path(`${QA}/${n}-${w}-${c}${s}.png`) });
  await p.evaluate(async () => { document.querySelectorAll('img').forEach((x) => { x.loading = 'eager'; }); await Promise.all([...document.images].map((x) => x.decode().catch(() => console.log('image')))); });
  const over = await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => !e.closest('.skip, .vh, .blatt') && e.getBoundingClientRect().right > innerWidth + 0.6).map((e) => e.className || e.tagName).slice(0, 4).join(' | '));
  if (over) console.log('overflow', n, w, c, over);
  await shot('-fold');
  if (n === 'landing' && (w === 390 || w === 1280)) { await p.click('[data-pos="1"]'); await shot('-honorare'); await p.click('[data-pos="2"]'); await p.fill('#b', '0,00'); await p.locator('.teilen').screenshot({ path: path(`${QA}/landing-${w}-${c}-geht-auf.png`) }); await p.fill('#b', '45,00'); }
  if (n === 'beleg' && (w === 390 || w === 1280)) { await p.fill('#t2', 'x'); await p.focus('#t2'); await shot('-fehler'); await p.reload(); await p.evaluate(() => document.fonts.ready); }
  await p.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
  await p.setViewportSize({ width: w, height: 60 + await p.evaluate(() => document.documentElement.scrollHeight) }); // 60: the hero grows to 860 px with the viewport
  await shot(''); await p.close();
}
await b.close();
