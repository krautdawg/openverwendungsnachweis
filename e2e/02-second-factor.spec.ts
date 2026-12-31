import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { signIn } from './helpers.ts';

const PASSWORD = 'ein-sehr-langes-passwort';

/** Someone with the given role and no second factor, signed in in a browser of their own. */
async function withoutFactor(admin: Page, browser: Browser, roleName: string, email: string) {
  await signIn(admin);
  const role = ((await (await admin.request.get('/api/v1/roles')).json()) as { id: string; name: string }[]).find((r) => r.name === roleName)!;
  const made = await admin.request.post('/api/v1/users', { data: { name: 'Olga Ohne', email, grants: [{ roleId: role.id }] } });
  expect(made.ok(), await made.text()).toBe(true);
  const context = await browser.newContext({ locale: 'de-DE' });
  expect((await context.request.post('/api/v1/auth/accept-invite', { data: { token: (await made.json()).inviteToken, password: PASSWORD } })).ok()).toBe(true);
  return context.newPage();
}

/** WCAG A/AA findings and sideways scrolling on a phone and a laptop, in both themes; a picture of each with SHOTS set. */
async function check(page: Page, name: string) {
  const found: string[] = [];
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      found.push(...violations.map((v) => `${name} ${width} ${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`));
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) found.push(`${name} ${width} scrolls sideways`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png` });
    }
  }
  expect(found).toEqual([]);
}

test('without a second factor: a critical action asks for the password, once in ten minutes', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const p = await withoutFactor(page, browser, 'Vorstand', 'olga@example.org');
  await p.goto('/app/einstellungen/rollen');
  await p.getByRole('table', { name: 'Rollen' }).getByRole('row').filter({ hasText: 'Prüfung' }).first().click();
  await p.getByRole('dialog', { name: 'Prüfung' }).getByRole('button', { name: 'Als eigene Rolle kopieren' }).click();

  const dialog = p.getByRole('dialog', { name: 'Kurz bestätigen' });
  const password = dialog.getByLabel('Dein Passwort');
  await expect(password).toBeFocused();
  await password.fill('falsch-falsch');
  await p.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Das Passwort stimmt nicht.');
  await check(p, 'stepup');
  await password.fill(PASSWORD);
  await p.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(p.locator('#stepup-proof')).toHaveCount(0);
  const copy = p.getByRole('dialog', { name: 'Prüfung (Kopie)' });
  await copy.getByRole('button', { name: 'Rolle löschen …' }).click();
  await copy.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(copy).toBeHidden(); // still confirmed
  await expect(dialog).toBeHidden();

  await p.goto('/app/einstellungen/sicherheit');
  await expect(p.getByText('Status: nicht eingerichtet')).toBeVisible();
  await check(p, 'security');
  await p.goto('/app/einstellungen/agenten');
  await expect(p.getByRole('note').filter({ hasText: 'Richte vorher unbedingt einen zweiten Faktor ein.' })).toBeVisible();
  await check(p, 'agents');
  await p.context().close();
});

test('the recommendation can be put off in the open work', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.request.post('/api/v1/roles', { data: { name: 'Nur Personen', permissions: { persons: 'read' } } });
  const q = await withoutFactor(page, browser, 'Nur Personen', 'paul@example.org');
  await q.goto('/app/');
  const row = q.getByRole('listitem').filter({ hasText: 'Zweiten Faktor einrichten' });
  await expect(row.getByRole('link', { name: 'Passkey einrichten: Zweiten Faktor einrichten' })).toHaveAttribute('href', '/app/einstellungen/sicherheit');
  await check(q, 'open-work');
  await q.setViewportSize({ width: 390, height: 844 });
  await row.getByRole('button', { name: 'In 30 Tagen erinnern' }).click();
  await expect(row).toBeHidden();
  await expect(q).toHaveURL(/\/app\/$/);
  await q.context().close();
});
