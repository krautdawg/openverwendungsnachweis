// node docs/design/banner/render.mjs  (needs Chrome)
import { chromium } from '@playwright/test';

const plugin = new URL('../../../plugins/openverwendungsnachweis/assets/', import.meta.url).pathname;
const jobs = [
  [`${plugin}banner-light.png`, 'wide', 'light', 1280, 420, 2],
  [`${plugin}banner-dark.png`, 'wide', 'dark', 1280, 420, 2],
  [`${plugin}banner-compact-light.png`, 'compact', 'light', 640, 400, 2],
  [`${plugin}banner-compact-dark.png`, 'compact', 'dark', 640, 400, 2],
  [new URL('social-preview.png', import.meta.url).pathname, 'social', 'light', 1280, 640, 1],
];
const browser = await chromium.launch({ channel: 'chrome' });
for (const [path, v, theme, width, height, deviceScaleFactor] of jobs) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor });
  await page.goto(`${new URL('banner.html', import.meta.url)}?v=${v}&theme=${theme}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path });
  await page.close();
}
await browser.close();
