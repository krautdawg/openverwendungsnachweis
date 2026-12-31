import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

const MAILPIT = 'http://localhost:18125';

for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]] as const) {
  test(`feedback: from any page to the operator's mailbox (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await signIn(page);
    await page.goto('/app/personen');
    await page.getByRole('button', { name: 'Feedback' }).click();
    const sheet = page.getByRole('dialog', { name: 'Feedback geben' });
    await sheet.getByLabel('Idee').check();
    const message = `Eine Idee vom ${name} ${Date.now()}`;
    await sheet.getByLabel('Nachricht').fill(message);
    // The draft survives closing the sheet.
    await sheet.getByRole('button', { name: 'Abbrechen' }).click();
    await page.getByRole('button', { name: 'Feedback' }).click();
    await expect(sheet.getByLabel('Nachricht')).toHaveValue(message);
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations.map((v) => v.id)).toEqual([]);
    }
    await sheet.getByRole('button', { name: 'Feedback senden' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Danke!' })).toBeVisible();
    const found = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`"${message}"`)}`)).json();
    expect(found.messages).toHaveLength(1);
  });
}
