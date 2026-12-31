import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

// The landing page at /, phone first, without JavaScript (decision D14).

test.use({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });

test('landing: the first screen says what, for whom and what next, and leads into the demo', async ({ page, browser }) => {
  await signIn(page); // an install with an organisation; a fresh one sends / to the setup
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  const visitor = await ctx.newPage();
  const foreign: string[] = [];
  visitor.on('request', (r) => {
    if (new URL(r.url()).hostname !== 'localhost') foreign.push(r.url());
  });
  await visitor.goto('/');
  await expect(visitor.locator('html')).toHaveAttribute('lang', 'de');
  const h1 = visitor.getByRole('heading', { level: 1, name: 'Jede Summe zeigt ihre Belege' });
  await expect(h1).toBeInViewport();
  const cta = visitor.getByRole('link', { name: 'Demo öffnen' }).first();
  await expect(cta).toBeInViewport();
  expect((await cta.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(visitor.getByRole('heading', { level: 2, name: 'Was dabei ist und was fehlt' })).toBeVisible();
  expect(foreign).toEqual([]);

  // Without JavaScript the app cannot route on to its sign-in; the link itself must reach the app.
  await cta.click();
  await expect(visitor).toHaveURL(/\/app\/$/);
  await ctx.close();
});

test('landing: the English page is its own copy and switches back', async ({ page }) => {
  await signIn(page);
  await page.context().clearCookies();
  await page.goto('/?lang=en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Every total shows its receipts');
  await expect(page.getByRole('link', { name: 'Open the demo' }).first()).toHaveAttribute('href', '/app/');
  await page.getByRole('link', { name: 'Deutsch' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Jede Summe zeigt ihre Belege');
});

test.describe('with a script', () => {
  test.use({ javaScriptEnabled: true });
  for (const [lang, total, part, over, even] of [['de', '2.380,00', '44,90', '45,00\u00a0€ zu viel', 'Geht auf: 89,90\u00a0€'], ['en', '2,380.00', '44.90', '€45.00 too much', 'Adds up: €89.90']] as const) test(`landing: open a line of the sum and close the brace (${lang})`, async ({ page }) => {
    await signIn(page);
    await page.goto(`/?lang=${lang}`);
    await page.locator('[data-pos="1"]').click();
    await expect(page.locator('#hb ol:visible')).toContainText(total);
    const result = page.getByRole('status');
    await expect(result).toContainText(over);
    await page.locator('#a').fill(part);
    await expect(result).toContainText(even);
    await expect(page.locator('.probe .klammer')).not.toHaveClass(/offen/);
    await page.locator('#b').fill('x');
    await expect(page.locator('#b')).toHaveAttribute('aria-invalid', 'true');
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}`).toBeLessThanOrEqual(width);
    }
  });
});
