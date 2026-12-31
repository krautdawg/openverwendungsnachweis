import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { codeAt, currentStep } from '../src/server/auth/totp.ts';
import { signIn } from './helpers.ts';

test('roles: copy a built-in role, rename it, change a right and delete it', async ({ page }) => {
  await signIn(page);
  // Late in the run: the confirmation from the first spec is older than ten minutes.
  const state = 'test-results/.e2e-admin.json';
  if (existsSync(state)) {
    const { secret } = JSON.parse(readFileSync(state, 'utf8')) as { secret: string };
    for (const offset of [0, 1]) if ((await page.request.post('/api/v1/auth/step-up', { data: { code: codeAt(secret, currentStep() + offset) } })).ok()) break;
  }
  await page.goto('/app/einstellungen/rollen');
  const table = page.getByRole('table', { name: 'Rollen' });
  const row = (name: string) => table.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });

  // Enter opens a built-in role, read only.
  await row('Prüfung').focus();
  await page.keyboard.press('Enter');
  const builtin = page.getByRole('dialog', { name: 'Prüfung' });
  await expect(builtin.getByText('Eingebaute Rolle, nur lesbar.')).toBeVisible();
  await expect(builtin.getByLabel('Dokumente')).toBeDisabled();
  await expect(builtin.getByRole('button', { name: 'Rolle löschen …' })).toHaveCount(0);
  await builtin.getByRole('button', { name: 'Als eigene Rolle kopieren' }).click();

  const copy = page.getByRole('dialog', { name: 'Prüfung (Kopie)' });
  await copy.getByRole('button', { name: /^Prüfung \(Kopie\)/ }).click();
  await copy.getByRole('textbox', { name: 'Name' }).fill('Vorstand');
  await page.keyboard.press('Enter');
  await expect(copy.getByRole('alert')).toHaveText('Eine Rolle mit diesem Namen gibt es schon.');
  await copy.getByRole('textbox', { name: 'Name' }).fill('Steuerbüro');
  await page.keyboard.press('Enter');

  const sheet = page.getByRole('dialog', { name: 'Steuerbüro' });
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/roles/') && !!r.request().postData()?.includes('permissions'));
  await sheet.getByLabel('Dokumente').selectOption('write');
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await row('Steuerbüro').click();
  await expect(sheet.getByLabel('Dokumente')).toHaveValue('write');

  // An open question does not survive closing the sheet.
  await sheet.getByRole('button', { name: 'Rolle löschen …' }).click();
  await expect(sheet.getByText('Rolle „Steuerbüro“ löschen?')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await row('Steuerbüro').click();
  await sheet.getByRole('button', { name: 'Rolle löschen …' }).click();
  await sheet.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(row('Steuerbüro')).toHaveCount(0);
});
