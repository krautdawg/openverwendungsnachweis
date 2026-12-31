import { expect, test } from '@playwright/test';
import { ADMIN } from './helpers.ts';

// An organisation must exist (else every page is the first-run setup); set it up apart from the signed-out browser.
test.beforeEach(async ({ request }) => {
  if ((await (await request.get('/api/v1/setup')).json()).needsSetup) await request.post('/api/v1/setup', { data: { organizationName: 'Musterorganisation Lindenhof', name: 'Erika Mustermann', ...ADMIN } });
});

/** The demo's accounts on the sign-in (DEMO_MODE only). The e2e server runs without demo mode; the demo case answers /config itself. */
test('demo start: without demo mode the sign-in shows no demo account', async ({ page }) => {
  await page.goto('/app/');
  await expect(page).toHaveURL(/\/app\/anmelden$/);
  await expect(page.getByLabel('E-Mail')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Als / })).toHaveCount(0);
});

test('demo start: in demo mode the sign-in lists both accounts and one tap signs in', async ({ page }) => {
  const logins = [
    { role: 'Vorstand', hint: 'Darf alles.', email: 'admin@openverwendungsnachweis.example', password: 'openverwendungsnachweis-admin-demo' },
    { role: 'Projektleitung', hint: 'Sieht nur das Sommerfest.', email: 'test@openverwendungsnachweis.example', password: 'openverwendungsnachweis-test-demo' },
  ];
  await page.route('**/api/v1/config', (r) => r.fulfill({ json: { demo: true, demoLogins: logins, demoResetHours: 24 } }));
  let sent: unknown;
  await page.route('**/api/v1/auth/login', (r) => {
    sent = r.request().postDataJSON();
    return r.fulfill({ status: 401, contentType: 'application/problem+json', json: { type: 'https://openverwendungsnachweis.example/problems/invalid-credentials', title: 'E-Mail oder Passwort stimmen nicht.', status: 401 } });
  });
  await page.goto('/app/');
  await expect(page).toHaveURL(/\/app\/anmelden$/);
  await expect(page.getByText(/alle 24 Stunden gelöscht/)).toBeVisible();
  await expect(page.getByText('admin@openverwendungsnachweis.example')).toBeVisible();
  await expect(page.getByText('Passwort openverwendungsnachweis-admin-demo')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: /Als Projektleitung anmelden/ }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(sent).toEqual({ email: 'test@openverwendungsnachweis.example', password: 'openverwendungsnachweis-test-demo' });
});

test('demo start: the sign-in never waits for /config', async ({ page }) => {
  await page.route('**/api/v1/config', () => undefined);
  await page.goto('/app/anmelden');
  await expect(page.getByLabel('E-Mail')).toBeVisible();
});
