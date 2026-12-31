import { expect, test, type Page } from '@playwright/test';
import { sql } from 'kysely';
import { addExample, addProject } from '../tests/vn/fixtures.ts';
import { sample } from '../tests/vn/import/files.ts';
import { signIn, withDb } from './helpers.ts';

/** Lane l3: a table, a bank statement and a DATEV file from the file to the receipts and back. */
test.beforeEach(({ page }) => signIn(page));

/** The two grants of the worked example, with or without its receipts. */
async function start(receipts: boolean) {
  await withDb(async (db, org) => {
    await db.transaction().execute(async (tx) => {
      await sql`select set_config('vn.purge', 'on', true)`.execute(tx);
      for (const t of ['import_mapping', 'import_row', 'receipt', 'income', 'import_run', 'plan_amount', 'plan_version', 'budget_line', 'funding_condition', 'funding_letter', 'funding', 'project'] as const) await tx.deleteFrom(t).where('organization_id', '=', org).execute();
    });
    if (receipts) await addExample(db, org);
    else {
      await addProject(db, org, { name: 'Offene Bühne', conditions: { period: { from: '2026-03-01', to: '2026-12-31' } }, lines: [{ label: '1 Personal', cents: 600_000 }, { label: '2 Honorare', cents: 200_000 }, { label: '3 Sachkosten', cents: 100_000 }, { label: 'Zuwendung', kind: 'income', cents: 720_000, source: 'grant' }] });
      await addProject(db, org, { name: 'Sommerfest', funder: 'Stadt Musterau', conditions: { period: { from: '2026-05-01', to: '2026-08-31' } }, lines: [{ label: '1 Technik', cents: 150_000 }, { label: '2 Werbung', cents: 50_000 }] });
    }
  });
}
const receipts = () => withDb((db, org) => db.selectFrom('receipt').select(['own_no', 'paid_on', 'state']).where('organization_id', '=', org).orderBy('own_no').execute());
const choose = (page: Page, name: string, buffer: Buffer) => page.getByLabel('Datei', { exact: true }).setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
/** SHOTS=/some/folder keeps pictures for the check against DESIGN.md. */
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  for (const scheme of ['light', 'dark'] as const) for (const width of [390, 768, 1280]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${scheme}.png`, fullPage: true });
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 720 });
}
const fits = async (page: Page) => {
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}`).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
};

test('a table: sample, effect per line, take over, take back', async ({ page }) => {
  await start(false);
  await page.goto('/app/einlesen');
  await shot(page, 'start');
  await fits(page);
  await page.getByRole('button', { name: 'Datei ansehen' }).click();
  await expect(page.getByRole('alert')).toHaveText('Bitte zuerst eine Datei wählen.');
  await page.getByRole('group', { name: 'Oder mit einer erfundenen Beispieldatei ausprobieren:' }).getByRole('button', { name: 'Tabelle' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '10 Zeilen sind bereit' })).toBeVisible();
  const effect = page.getByRole('table', { name: 'Betrag je Position' });
  await expect(effect.getByRole('row', { name: /1 Personal/ })).toContainText('6.100,00');
  await expect(effect.getByRole('row', { name: /3 Sachkosten/ })).toContainText('432,41');
  await expect(effect.getByRole('row', { name: /1 Technik/ })).toContainText('dazu offen 240,00');
  const rows = page.getByRole('table', { name: 'Zeilen der Datei' });
  await expect(rows.getByRole('row', { name: /R06/ })).toContainText('45,00 € mehr zugeordnet, als bezahlt wurde');
  await shot(page, 'tabelle');
  await fits(page);
  await rows.getByLabel('Wird: R10 Druckhaus Muster GmbH').selectOption({ label: 'Auslassen' });
  await expect(page.getByRole('heading', { level: 1, name: '9 Zeilen sind bereit' })).toBeVisible();
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Übernommen' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Offene Punkte klären' })).toBeVisible();
  expect((await receipts()).map((r) => r.own_no)).toEqual(['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08', 'R09']);
  await shot(page, 'uebernommen');
  await page.getByRole('button', { name: 'Übernahme zurücknehmen' }).click();
  await expect(page.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
  await page.getByRole('button', { name: 'Ja, zurücknehmen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Zurückgenommen' })).toBeVisible();
  expect(await receipts()).toEqual([]);
  await page.getByRole('link', { name: 'Alle Dateien' }).click();
  await expect(page.getByRole('row', { name: /excel-belegliste\.csv/ })).toContainText('Zurückgenommen');
});

test('unknown columns: a person says once what they mean', async ({ page }) => {
  await start(false);
  await page.goto('/app/einlesen');
  const list = (no: string) => Buffer.from(`Nummer;Wer;Wann;Euro\n${no}1;Anna Fiktiv;20.06.2026;100,00\n${no}2;Bernd Fiktiv;21.06.2026;ca. 5\n`);
  await choose(page, 'liste.csv', list('N'));
  await page.getByRole('button', { name: 'Datei ansehen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Was steht in welcher Spalte?' })).toBeVisible();
  for (const [column, meaning] of [['Nummer', 'Belegnummer'], ['Wer', 'Empfänger'], ['Wann', 'Tag der Zahlung'], ['Euro', 'Bezahlter Betrag']] as const) await page.getByRole('combobox', { name: column, exact: true }).selectOption({ label: meaning });
  await shot(page, 'spalten');
  await fits(page);
  await page.getByRole('button', { name: 'Zuordnung anwenden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '1 Zeile ist bereit' })).toBeVisible();
  await expect(page.getByText('1 Zeile lässt sich nicht lesen.')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Als CSV herunterladen' }).click()]);
  expect(download.suggestedFilename()).toBe('zeilen-mit-fehlern.csv');
  await page.getByLabel('Position: N1 Anna Fiktiv').selectOption({ label: '2 Werbung (Sommerfest)' });
  await expect(page.getByRole('table', { name: 'Betrag je Position' }).getByRole('row', { name: /2 Werbung/ })).toContainText('dazu offen 100,00');
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Übernommen' })).toBeVisible();
  await page.getByRole('link', { name: 'Alle Dateien' }).click();
  await choose(page, 'juli.csv', list('J'));
  await page.getByRole('button', { name: 'Datei ansehen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '1 Zeile ist bereit' })).toBeVisible();
  await page.locator('summary', { hasText: 'Spalten zuordnen' }).click();
  await expect(page.getByText('das letzte Mal zugeordnet')).toBeVisible();
  await page.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Einlesen' })).toBeVisible();
});

test('a bank statement: payments find their receipts, by keyboard; a credit needs a line', async ({ page }) => {
  await start(true);
  await withDb((db, org) => db.updateTable('receipt').set({ payment_proof: null }).where('organization_id', '=', org).execute());
  await page.goto('/app/einlesen');
  await choose(page, 'auszug.xml', sample('bank-camt053.xml'));
  await page.getByRole('button', { name: 'Datei ansehen' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: '3 Zeilen sind bereit' })).toBeVisible();
  const credit = page.getByLabel('Wird: Bühnentechnik Muster GmbH').last();
  await expect(credit.locator('option:checked')).toHaveText(/Zahlung zu R09/);
  await shot(page, 'auszug');
  await fits(page);
  await credit.selectOption({ label: 'Geldeingang' });
  await page.getByLabel('Position: Bühnentechnik Muster GmbH').selectOption({ label: 'Eigenmittel (Offene Bühne)' });
  await expect(page.getByText('1 als Geldeingang')).toBeVisible();
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Übernommen' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Zu den Belegen' })).toBeVisible();
  expect(await withDb((db, org) => db.selectFrom('receipt').select('own_no').where('organization_id', '=', org).where('payment_proof', '=', 'statement').orderBy('own_no').execute())).toEqual([{ own_no: 'R03' }, { own_no: 'R04' }]);
});

test('DATEV: the accounts are named first; what is there already stays out', async ({ page }) => {
  await start(false);
  await page.goto('/app/einlesen');
  await choose(page, 'datev.csv', sample('datev-buchungsstapel.csv'));
  await page.getByRole('button', { name: 'Datei ansehen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Welche Konten sind Bank oder Kasse?' })).toBeVisible();
  await page.getByRole('checkbox', { name: '1200' }).check();
  await page.getByRole('combobox', { name: '4900' }).selectOption({ label: '2 Honorare (Offene Bühne)' });
  await shot(page, 'datev-konten');
  await fits(page);
  await page.getByRole('button', { name: 'Zuordnung anwenden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '3 Zeilen sind bereit' })).toBeVisible();
  await expect(page.getByText('Tag des Belegs, nicht der Zahlung').first()).toBeVisible();
  await shot(page, 'datev');
});

test('English, and a file that is no table', async ({ page }) => {
  await page.request.put('/api/v1/language', { data: { language: 'en' } });
  try {
    await page.goto('/app/einlesen');
    await expect(page.getByRole('heading', { level: 1, name: 'Import' })).toBeVisible();
    await page.getByLabel('File', { exact: true }).setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await page.getByRole('button', { name: 'Look at the file' }).click();
    await expect(page.getByRole('alert')).toContainText('This file is not a table.');
    await page.goto('/app/einlesen/00000000-0000-4000-8000-000000000001');
    await expect(page.getByRole('heading', { level: 1, name: 'There is no such file' })).toBeVisible();
  } finally {
    await page.request.put('/api/v1/language', { data: { language: 'de' } });
  }
});
