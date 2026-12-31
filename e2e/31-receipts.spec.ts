import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { addExample, addProject, type Example } from '../tests/vn/fixtures.ts';
import { signIn, withDb } from './helpers.ts';

/** L2: receipts, the split, open points and income, through step 2 of the worked example. Every test starts from step 1. */
test.setTimeout(60_000);
let x: Example;
/** Both grants of the worked example and nothing else: the same receipts twice would be duplicates of each other. */
const fresh = () => withDb(async (db, org) => {
  for (const table of ['income', 'receipt', 'plan_version', 'budget_line', 'funding', 'project'] as const) await db.deleteFrom(table).where('organization_id', '=', org).execute();
  return addExample(db, org);
});
test.beforeEach(async ({ page }) => {
  await signIn(page);
  x = await fresh();
});

const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);
const PDF = { name: 'rechnung.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 probe') };
/** SHOTS=/some/folder keeps pictures for the check against DESIGN.md. */
async function shoot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  for (const colorScheme of ['light', 'dark'] as const) for (const width of [1280, 768, 390]) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png`, fullPage: true });
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 900 });
}
const part = (page: Page, n: number) => page.getByRole('group', { name: `Teil ${n}`, exact: true });

test('list: sums, filters in the address, CSV, and a phone shows number, day, purpose and amount', async ({ page }) => {
  await page.goto('/app/belege');
  await expect(page.getByText('10 Belege: 9.884,33 € gezählt, 813,23 € offen')).toBeVisible();
  await shoot(page, 'liste');
  await page.getByLabel('Stand').selectOption('open');
  await expect(page).toHaveURL(/stand=open/);
  await expect(page.getByRole('table', { name: 'Belege' }).getByRole('row')).toHaveCount(5);
  await page.reload();
  await expect(page.getByRole('table', { name: 'Belege' }).getByRole('row')).toHaveCount(5);
  await page.getByRole('searchbox', { name: 'Suchen' }).fill('plakate');
  await expect(page.getByText(/^1 Beleg: /)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Als CSV laden' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/belege');
  await expect(page.getByRole('link', { name: 'Miete Tonanlage', exact: false }).first()).toBeVisible();
  expect(await wide(page)).toBeLessThanOrEqual(390);
});

test('open points: four decisions on the spot, then nothing is open', async ({ page }) => {
  await page.goto('/app/offen');
  await expect(page.getByRole('heading', { level: 1, name: '4 Belege zählen noch nicht' })).toBeVisible();
  await expect(page.getByText('9.884,33 € sind gezählt, 813,23 € sind offen.')).toBeVisible();
  await shoot(page, 'offen');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await wide(page)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 900 });

  const row = (no: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: new RegExp(`^${no} `) }) });
  const sheet = page.getByRole('dialog');
  // R07: the day of payment.
  await row('R07').getByRole('button').click();
  await sheet.getByLabel('Tag der Zahlung').fill('2026-07-14');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(/^R07 .* zählt\./)).toBeVisible();
  // R08 and R10: left out with a reason.
  for (const [no, why] of [['R08', 'Nach dem Zeitraum bezahlt'], ['R10', 'Doppelt erfasst']] as const) {
    await row(no).getByRole('button').click();
    if (no === 'R10') { await expect(sheet.getByRole('link', { name: /^R05/ })).toBeVisible(); await shoot(page, 'loesen'); }
    await sheet.getByText('Oder den Beleg weglassen').click();
    await sheet.getByLabel('Warum wird er nicht abgerechnet?').fill(why);
    await sheet.getByRole('button', { name: 'Beleg weglassen' }).click();
    await expect(page.getByText(new RegExp(`^${no} .* ist weggelassen`))).toBeVisible();
  }
  // R06: too much allocated leads to the split.
  await row('R06').getByRole('link', { name: /^(?!R06)/ }).last().click();
  await expect(page).toHaveURL(new RegExp(`/belege/${x.receipts.R06}`));
  await expect(page.getByText(/zu viel\. So wird nichts gespeichert/)).toBeVisible();
  await shoot(page, 'zuviel');
  await page.getByRole('button', { name: 'Teil 2 entfernen' }).click();
  await page.getByRole('combobox', { name: 'Förderung' }).selectOption({ label: 'Offene Bühne' });
  await page.getByRole('combobox', { name: 'Position' }).selectOption(x.lines.B3);
  await part(page, 1).getByLabel('Betrag in Euro').fill('89,90');
  await expect(page.getByText('Geht auf: 89,90 €, auf den Cent.')).toBeVisible();
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page.getByText(/^R06 .* zählt\./)).toBeVisible();
  await page.goto('/app/offen');
  await expect(page.getByRole('heading', { level: 1, name: 'Kein Beleg ist offen' })).toBeVisible();
  await expect(page.getByText('10.214,23 € sind gezählt, 0,00 € sind offen.')).toBeVisible();
});

test('paper: many at once', async ({ page }) => {
  await page.goto('/app/offen');
  await page.getByLabel(/^Alle auswählen/).check();
  const many = page.getByRole('button', { name: /^Liegt auf Papier vor \(/ });
  await many.click();
  await expect(page.getByText(/Belegen ist eingetragen, dass die Zahlung auf Papier belegt ist/)).toBeVisible();
  await expect(many).toHaveCount(0);
});

test('a left-out receipt comes back', async ({ page }) => {
  await page.goto(`/app/belege/${x.receipts.R10}`);
  await page.locator('summary').filter({ hasText: 'Beleg weglassen' }).click();
  await page.getByLabel('Warum wird er nicht abgerechnet?').fill('Doppelt erfasst');
  await page.getByRole('button', { name: 'Beleg weglassen' }).click();
  await expect(page.getByText('Weggelassen: Doppelt erfasst')).toBeVisible();
  await page.getByRole('button', { name: 'Zurückholen' }).click();
  await expect(page.getByRole('heading', { name: 'Deshalb zählt er noch nicht' })).toBeVisible();
  // A decision loads the receipt anew, so it waits while something in the form is not saved.
  const decide = page.getByRole('button', { name: /^Vergleichen/ });
  await expect(decide).toBeEnabled();
  await page.getByLabel('Zweck', { exact: true }).fill('Zweite Auflage');
  await expect(decide).toBeDisabled();
  await expect(page.getByText('Du hast etwas geändert. Speichere es zuerst.')).toBeVisible();
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await decide.click();
  await page.getByRole('dialog').getByLabel('Warum ist es kein doppelter Beleg?').fill('Zweite Auflage, eigene Rechnung');
  await page.getByRole('button', { name: 'So zählt er' }).click();
  await expect(page.getByText('Kein doppelter Beleg')).toBeVisible();
  await expect(page.getByText(/^R10 Zweite Auflage zählt\./)).toBeVisible();
});

test('a new receipt: saved incomplete with its bill, then split, too much is refused and the input stays', async ({ page }) => {
  await page.goto('/app/belege');
  await page.getByRole('link', { name: 'Beleg erfassen' }).click();
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page.getByLabel('Betrag in Euro').first()).toBeFocused();
  await shoot(page, 'neu');
  await page.locator('input[name=amountCents]').fill('100,01');
  await page.locator('input[data-role=bill]').setInputFiles(PDF);
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page).toHaveURL(/\/belege\/[0-9a-f-]{36}$/);
  await expect(page.getByText('zählt aber noch nicht', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'rechnung.pdf' })).toBeVisible();
  await expect(page.getByText('Es fehlt der Tag der Zahlung', { exact: true })).toBeVisible();

  for (const [label, value] of [['Tag der Zahlung', '2026-07-20'], ['Empfänger', 'Papier Probe e. K.'], ['Zweck', 'Programmhefte'], ['Eigene Nummer', 'R11']] as const) await page.getByLabel(label, { exact: true }).fill(value);
  const line = async (n: number, project: string, lineId: string, amount: string) => {
    await part(page, n).getByLabel('Förderung').selectOption({ label: project });
    await part(page, n).getByLabel('Position').selectOption(lineId);
    await part(page, n).getByRole('textbox').fill(amount);
  };
  await line(1, 'Offene Bühne', x.lines.B3, '30,00');
  await page.getByRole('button', { name: 'Teil hinzufügen' }).click();
  await line(2, 'Sommerfest', x.lines.S1, '70,02');
  await expect(page.getByText('0,01 € zu viel. So wird nichts gespeichert.')).toBeVisible();
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(part(page, 1).getByRole('textbox')).toBeFocused();
  await expect(part(page, 2).getByRole('textbox')).toHaveValue('70,02');
  // Empty takes the rest; in percent the cents stand below.
  await part(page, 2).getByRole('textbox').fill('');
  await expect(page.getByText('Geht auf: 100,01 €, auf den Cent.')).toBeVisible();
  await expect(part(page, 2)).toContainText('bekommt den Rest');
  await page.getByRole('button', { name: 'in Prozent' }).click();
  await part(page, 1).getByRole('textbox').fill('30');
  await expect(part(page, 1)).toContainText('30,00 €');
  await expect(part(page, 2)).toContainText('70,01 €');
  await page.getByLabel('Warum diese Aufteilung?').fill('nach Einsatztagen');
  await page.getByLabel('Liegt auf Papier vor').check();
  await shoot(page, 'aufteilung');
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page.getByText('R11 Programmhefte zählt, und nichts fehlt mehr.')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await wide(page)).toBeLessThanOrEqual(390);
});

test('a credit note proposes the split of its receipt; an instalment keeps bill and split', async ({ page }) => {
  await page.goto(`/app/belege/${x.receipts.R04}`);
  await shoot(page, 'beleg');
  await page.getByRole('link', { name: 'Gutschrift erfassen' }).click();
  await page.locator('input[name=amountCents]').fill('119,00');
  await expect(part(page, 1).getByRole('textbox')).toHaveValue('-35,70');
  await expect(part(page, 2).getByRole('textbox')).toHaveValue('-83,30');
  await page.getByLabel('Tag der Zahlung', { exact: true }).fill('2026-07-25');
  await shoot(page, 'gutschrift');
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page.getByText('zurückbekommen', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Er zählt. Für den Nachweis fehlt noch' })).toBeVisible();
  await page.goto(`/app/belege/${x.receipts.R04}`);
  await page.getByRole('link', { name: 'Weitere Rate erfassen' }).click();
  await expect(page.getByLabel('Empfänger', { exact: true })).toHaveValue('Bühnentechnik Muster GmbH');
});

test('staff costs: no payslip is asked for; a dropped file waits in the form', async ({ page }) => {
  await page.goto('/app/belege/neu');
  await page.getByRole('radio', { name: 'Personalkosten' }).check();
  await expect(page.getByText('Eine Gehaltsabrechnung wird hier nicht gebraucht')).toBeVisible();
  const data = await page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File(['%PDF-1.7'], 'auszug.pdf', { type: 'application/pdf' })); return d; });
  await page.getByRole('group', { name: 'Beleg für die Zahlung' }).dispatchEvent('drop', { dataTransfer: data });
  await expect(page.getByText('auszug.pdf')).toBeVisible();
});

test('income: a payout and a repayment change the sum; planned money does not count', async ({ page }) => {
  await page.goto('/app/belege?ansicht=eingaenge');
  const sum = page.getByText(/€ erhalten$/);
  await expect(sum).toHaveText('9.000,00 € erhalten');
  const sheet = page.getByRole('dialog');
  const enter = async (amount: string, back: boolean) => {
    await page.getByRole('button', { name: 'Geldeingang erfassen' }).click();
    await sheet.getByLabel('Förderung', { exact: true }).selectOption({ label: 'Sommerfest' });
    await sheet.getByLabel('Position für Einnahmen').selectOption({ label: 'Zuwendung' });
    if (back) await sheet.getByLabel('Das Geld wurde zurückgezahlt').check();
    await sheet.getByLabel(back ? 'Zurückgezahlt am' : 'Eingang am').fill('2026-07-01');
    await sheet.getByLabel('Betrag in Euro').fill(amount);
    if (!back) await shoot(page, 'eingang');
    await sheet.getByRole('button', { name: 'Speichern' }).click();
    await expect(sheet).toHaveCount(0);
  };
  await enter('500,00', false);
  await expect(sum).toHaveText('9.500,00 € erhalten');
  await enter('20,50', true);
  await expect(sum).toHaveText('9.479,50 € erhalten');
  await shoot(page, 'eingaenge');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await wide(page)).toBeLessThanOrEqual(390);
});

test('the tab of a grant shows its receipts and income; an empty grant says so', async ({ page }) => {
  await page.goto(`/app/foerderungen/${x.bund.projectId}/belege`);
  await expect(page.getByText('9.000,00 € erhalten')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Belege' })).toBeVisible();
  await shoot(page, 'tab');
  const empty = await withDb((db, org) => addProject(db, org, { name: 'Leseclub', lines: [{ label: 'Bücher', cents: 10_000 }] }));
  await page.goto(`/app/foerderungen/${empty.projectId}/belege`);
  await expect(page.getByText('Zu dieser Förderung gibt es noch keine Belege.')).toBeVisible();
  await expect(page.getByText('Noch ist kein Geld eingetragen.')).toBeVisible();
});
