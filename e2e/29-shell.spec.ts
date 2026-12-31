import { expect, test } from '@playwright/test';
import { addExample } from '../tests/vn/fixtures.ts';
import { signIn, withDb } from './helpers.ts';

/** L0: navigation, phone bar, overview, the frame of a grant and the settings. The pages themselves belong to the lanes. */
test.beforeEach(({ page }) => signIn(page));

const PAGES = [['Übersicht', '/'], ['Aufgaben', '/aufgaben'], ['Förderungen', '/foerderungen'], ['Belege', '/belege'], ['Offene Punkte', '/offen'], ['Einlesen', '/einlesen'], ['Fristen', '/fristen'], ['Dokumente', '/dokumente'], ['Personen', '/personen'], ['Kommunikation', '/kommunikation']] as const;
const wide = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.scrollWidth);
/** The two grants of the worked example, once per run. */
const example = () => withDb(async (db, org) => {
  const there = await db.selectFrom('project').select('id').where('organization_id', '=', org).where('name', '=', 'Offene Bühne').executeTakeFirst();
  return there?.id ?? (await addExample(db, org)).bund.projectId;
});

test('rail: every entry opens its page, and the palette finds it by another word', async ({ page }) => {
  await page.goto('/app/');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await expect(nav.getByRole('link')).toHaveCount(PAGES.length);
  for (const [label, path] of PAGES) {
    await nav.getByRole('link', { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`/app${path === '/' ? '/?' : path}$`));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  }
  for (const [word, path] of [['kontoauszug', '/einlesen'], ['zuwendung', '/foerderungen']] as const) {
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Befehl oder Suche' }).fill(word);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/app${path}$`));
    // The same keys close a palette that is still open.
    await expect(page.getByRole('combobox', { name: 'Befehl oder Suche' })).toHaveCount(0);
  }
});

test('phone: four places at the bottom, the rest behind Mehr', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/');
  const tabs = page.getByRole('navigation', { name: 'Hauptbereiche' });
  await expect(tabs.getByRole('link')).toHaveText([/^Übersicht/, /^Offen/, /^Förderungen/, /^Belege/]);
  await tabs.getByRole('button', { name: 'Mehr' }).click();
  const more = page.getByRole('dialog');
  // An extension may add its own entries after these.
  for (const [i, name] of [/^Aufgaben/, /^Einlesen/, /^Fristen/, /^Dokumente/, /^Personen/, /^Kommunikation/, /^Einstellungen/].entries()) await expect(more.getByRole('listitem').getByRole('link').nth(i)).toHaveText(name);
  await more.getByRole('link', { name: 'Fristen' }).click();
  await expect(page).toHaveURL(/\/app\/fristen$/);
  expect(await wide(page)).toBeLessThanOrEqual(390);
});

test('a grant: five tabs with their own address, by keyboard too; an unknown one says so', async ({ page }) => {
  const id = await example();
  await page.goto(`/app/foerderungen/${id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Offene Bühne' })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Bereiche dieser Förderung' });
  for (const [name, path] of [['Belege', 'belege'], ['Regeln', 'regeln'], ['Nachweis', 'nachweis'], ['Unterlagen', 'unterlagen'], ['Plan', 'plan']] as const) {
    await tabs.getByRole('link', { name }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/app/foerderungen/${id}/${path}$`));
    await expect(tabs.locator('[aria-current="page"]')).toHaveText(name);
  }
  await page.goto(`/app/foerderungen/${id}/quatsch`);
  await expect(page).toHaveURL(new RegExp(`/app/foerderungen/${id}$`));
  await page.goto('/app/foerderungen/00000000-0000-4000-8000-000000000001');
  await expect(page.getByRole('heading', { level: 1, name: 'Diese Förderung gibt es nicht' })).toBeVisible();
});

test('overview: receipts that do not count lead, then the amounts of each grant with what is missing', async ({ page }) => {
  await example();
  await page.goto('/app/');
  await expect(page.getByRole('heading', { level: 1, name: /Belege zählen noch nicht/ })).toBeVisible();
  const due = page.getByRole('list', { name: 'Jetzt dran' }).getByRole('listitem');
  await expect(due.first()).toContainText('Auszahlung ausgeben: Spätestens 21.04.2026');
  await expect(due.filter({ hasText: 'Belege mit offenen Punkten' })).toHaveCount(2);
  const row = page.getByRole('row', { name: /Offene Bühne/ });
  for (const text of ['9.000,00', '8.912,41', '239,90', '87,59', 'Unklar', 'Es gibt noch offene Belege.']) await expect(row).toContainText(text);
  await expect(page.getByText('Eine Rechnung, keine Zusage')).toBeVisible();
  // SHOTS=/some/folder keeps pictures for the check against DESIGN.md, here and at the end.
  for (const colorScheme of process.env.SHOTS ? (['light', 'dark'] as const) : []) for (const width of [1280, 390]) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${process.env.SHOTS}/example-${width}-${colorScheme}.png`, fullPage: width === 390 });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await wide(page)).toBeLessThanOrEqual(390);
});

test('settings: what agents may read changes only with the tick', async ({ page }) => {
  await withDb((db) => db.updateTable('session').set({ mfa_at: new Date() }).execute());
  await page.goto('/app/einstellungen/foerdermittel');
  await expect(page.getByRole('radio', { name: /^Nur Summen und Regeln/ })).toBeChecked();
  await page.getByRole('radio', { name: /^Nichts/ }).check();
  const save = page.getByRole('button', { name: 'Festlegen' });
  await expect(save).toBeDisabled();
  await page.getByRole('checkbox', { name: /^Mir ist klar/ }).check();
  await save.click();
  await expect(page.getByText('Gespeichert.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: /^Nichts/ })).toBeChecked();
  await withDb((db) => db.updateTable('vn_settings').set({ agent_scope: 'figures', agent_scope_at: null }).execute());
});

test('screens in both widths and themes', async ({ page }) => {
  test.skip(!process.env.SHOTS, 'only with SHOTS');
  test.setTimeout(120_000);
  const id = await example();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const [name, path] of [['overview', '/'], ['grant', `/foerderungen/${id}`], ['settings', '/einstellungen/foerdermittel']] as const) {
        await page.goto(`/app${path}`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForLoadState('networkidle');
        await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png` });
      }
    }
  }
});
