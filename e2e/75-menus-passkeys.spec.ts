import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('menus: open to the side with room, stay inside the window, also when added later', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await signIn(page);
  await page.goto('/app/einstellungen/rollen');
  await expect(page.locator('.page')).toBeVisible();
  // No page of this product has such a menu yet: build one as a later page would.
  const open = (top: number, rows: number, phone = false) =>
    page.evaluate(async ([top, rows, phone]) => {
      document.querySelector('#probe')?.remove();
      const host = document.createElement('div');
      host.id = 'probe';
      host.className = phone ? 'filters' : '';
      host.style.cssText = `position:absolute;left:20px;top:${top}px;z-index:99`;
      host.innerHTML = `<details class="menu"><summary>Menü</summary><div class="menu-list">${'<button>Eintrag</button>'.repeat(rows as number)}<button class="btn">Echt</button></div></details>`;
      document.body.append(host);
      const toggled = new Promise((r) => document.addEventListener('toggle', r, { capture: true, once: true }));
      host.querySelector('summary')!.click();
      await toggled;
      const list = host.querySelector('.menu-list')!;
      const box = () => { const r = list.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      const at = box();
      list.insertAdjacentHTML('afterbegin', '<button>Später</button>'.repeat(40));
      const row = list.querySelector('button')!.getBoundingClientRect().width;
      return { up: host.querySelector('.menu')!.classList.contains('menu-up'), at, grown: box(), scrolls: list.scrollHeight > list.clientHeight, row, btn: getComputedStyle(list.querySelector('.btn')!).borderTopWidth };
    }, [top, rows, phone] as const);

  const down = await open(40, 3);
  expect(down).toMatchObject({ up: false, scrolls: true });
  expect(down.grown.bottom).toBeLessThanOrEqual(600);
  expect(down.row).toBeGreaterThan(150);
  expect(parseFloat(down.btn)).toBeGreaterThan(0);
  const up = await open(540, 3);
  expect(up.up).toBe(true);
  expect(up.at.bottom).toBeLessThanOrEqual(540);
  expect(up.grown.top).toBeGreaterThanOrEqual(0);
  // Fits neither way: the larger side, capped.
  const tight = await open(200, 60);
  expect(tight).toMatchObject({ up: false, scrolls: true });
  expect(tight.at.bottom).toBeLessThanOrEqual(600);

  await page.setViewportSize({ width: 390, height: 800 });
  const phone = await open(100, 3, true);
  expect(phone.up).toBe(false);
  expect(phone.at.left).toBe(16);
  expect(phone.at.right).toBe(374);
  expect(phone.at.top).toBeGreaterThan(100);
});

test('passkeys: add one with the password, confirm, sign in both ways, remove it', async ({ page, browser }) => {
  await signIn(page);
  // An account of its own, so the admin of the other specs keeps its second factor as it is.
  const role = ((await (await page.request.get('/api/v1/roles')).json()) as { id: string; name: string }[]).find((r) => r.name === 'Vorstand')!;
  const made = await (await page.request.post('/api/v1/users', { data: { name: 'Pia Passkey', email: 'pia.passkey@example.org', grants: [{ roleId: role.id }] } })).json();
  const password = 'ein-sehr-langes-passwort';
  const context = await browser.newContext({ locale: 'de-DE' });
  const p = await context.newPage();
  const cdp = await context.newCDPSession(p);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const verified = (isUserVerified: boolean) => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified });
  expect((await context.request.post('/api/v1/auth/accept-invite', { data: { token: made.inviteToken, password } })).ok()).toBe(true);

  await p.goto('/app/einstellungen/sicherheit');
  const section = p.getByRole('region', { name: 'Passkeys' });
  await section.getByRole('button', { name: 'Passkey hinzufügen' }).click();
  await section.getByLabel('Dein Passwort zur Bestätigung').fill('falsch');
  await section.getByRole('button', { name: 'Weiter' }).click();
  await expect(section.getByText('Bitte bestätige mit Deinem Passwort.')).toBeVisible();
  await section.getByLabel('Dein Passwort zur Bestätigung').fill(password);
  await section.getByRole('button', { name: 'Weiter' }).click();
  await expect(p.locator('.recovery-codes li')).toHaveCount(10);
  await expect(p.locator('.recovery-codes')).toBeInViewport();
  await expect(section.getByRole('listitem')).toContainText('noch nicht benutzt');
  // The authenticator already holds a key for this account.
  await section.getByRole('button', { name: 'Passkey hinzufügen' }).click();
  await expect(p.getByText('Die Anmeldung mit Passkey wurde abgebrochen oder von diesem Gerät nicht unterstützt.')).toBeVisible();

  await p.getByRole('button', { name: 'Abmelden' }).click();
  await p.getByRole('button', { name: 'Mit Passkey anmelden' }).click();
  await expect(p.locator('.rail-org')).toContainText('Pia');

  await p.getByRole('button', { name: 'Abmelden' }).click();
  await p.getByLabel('E-Mail').fill('pia.passkey@example.org');
  await p.getByLabel('Passwort').fill(password);
  await p.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await verified(false);
  await p.getByRole('button', { name: 'Mit Passkey bestätigen' }).click();
  await expect(p.getByRole('alert')).toHaveText('Die Anmeldung mit Passkey wurde abgebrochen.');
  await verified(true);
  await p.getByRole('button', { name: 'Mit Passkey bestätigen' }).click();
  await expect(p.locator('.rail-org')).toContainText('Pia');

  // A critical action asks for a fresh confirmation: pretend the last one is too old, once.
  await p.goto('/app/einstellungen/sicherheit');
  await expect(section.getByRole('listitem')).toContainText('zuletzt');
  let asked = false;
  await p.route('**/api/v1/auth/passkeys/*', async (route) => {
    if (asked || route.request().method() !== 'DELETE') return route.continue();
    asked = true;
    await route.fulfill({ status: 403, contentType: 'application/problem+json', body: JSON.stringify({ type: 'https://example.org/problems/step-up-required', title: 'Bitte bestätigen.', status: 403 }) });
  });
  await section.getByRole('button', { name: /^Entfernen/ }).click();
  const dialog = p.getByRole('dialog', { name: 'Kurz bestätigen' });
  await verified(false);
  await dialog.getByRole('button', { name: 'Mit Passkey' }).click();
  await expect(dialog.getByText('Die Bestätigung per Passkey wurde abgebrochen.')).toBeVisible();
  await verified(true);
  await dialog.getByRole('button', { name: 'Mit Passkey' }).click();
  await expect(dialog).toBeHidden();
  await expect(section.getByRole('listitem')).toHaveCount(0);
  await context.close();
});
