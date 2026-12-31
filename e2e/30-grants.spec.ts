import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addExample } from '../tests/vn/fixtures.ts';
import { signIn, withDb } from './helpers.ts';

/** Lane l1: a grant from the first form to its plan, rules, letters and access, with the figures of design.md §8. */
test.beforeEach(({ page }) => signIn(page));

const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);
const fine = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
const example = () => withDb(async (db, org) => {
  const there = await db.selectFrom('project').select('id').where('organization_id', '=', org).where('name', '=', 'Offene Bühne').executeTakeFirst();
  return there?.id ?? (await addExample(db, org)).bund.projectId;
});
/** SHOTS=/some/folder keeps pictures for the check against DESIGN.md. */
async function shots(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  const size = page.viewportSize()!;
  for (const colorScheme of ['light', 'dark'] as const) for (const width of [390, 768, 1280]) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    // A sheet covers the window; a page is taken in full.
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png`, fullPage: !(await page.getByRole('dialog').isVisible()) });
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize(size);
}

test('a new grant: letter, plan from a spreadsheet, rules from a template, compared, with its file', async ({ page }) => {
  test.setTimeout(120_000);
  const name = `Lesefest ${Date.now()}`;
  await page.goto('/app/foerderungen');
  await page.getByRole('link', { name: 'Förderung anlegen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Förderung anlegen' })).toBeVisible();
  // Sent too early: every gap is named at its field.
  await page.getByRole('button', { name: 'Förderung anlegen' }).click();
  await expect(page.getByText('Bitte einen Betrag über 0 eintragen.')).toBeVisible();
  await expect(page.getByLabel('Wer fördert?')).toHaveAttribute('aria-invalid', 'true');
  await shots(page, 'form');
  await fine(page);

  await page.getByLabel('Name des Vorhabens').fill(name);
  await page.getByLabel('Wer fördert?').fill('Bundesamt Beispiel');
  await page.getByLabel('Art des Förderers').selectOption('federal');
  await page.getByLabel('Bewilligter Betrag').fill('7.200,00');
  await page.getByLabel(/^Aktenzeichen/).fill('BB-2026-17');
  await page.getByLabel('Art der Finanzierung').selectOption('share');
  await page.getByLabel('Datum des Schreibens').fill('2026-02-10');
  await page.getByLabel('Beginn').fill('2026-03-01');
  await page.getByLabel('Ende').fill('2026-12-31');
  await page.getByLabel('Stelle im Schreiben').fill('Seite 2, Nr. 3');
  await page.getByRole('button', { name: 'Förderung anlegen' }).click();
  await expect(page).toHaveURL(/\/regeln$/);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

  // The VAT question comes first and without a recommendation: nothing is chosen.
  await expect(page.getByText('Noch nicht beantwortet. Bis dahin zählt kein Beleg.')).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Mit Umsatzsteuer/ })).not.toBeChecked();
  await expect(page.getByRole('radio', { name: /^Ohne Umsatzsteuer/ })).not.toBeChecked();
  await page.getByRole('radio', { name: /^Mit Umsatzsteuer/ }).check();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: 'Ändern Umsatzsteuer' })).toBeVisible();

  // The template fills, and says that nothing is compared by that.
  const row = (rule: string) => page.getByRole('row', { name: new RegExp(`^${rule}`) });
  await expect(row('Zeitraum')).toContainText('Seite 2, Nr. 3, Schreiben vom 10.02.2026');
  await expect(page.getByText('Mit dem Schreiben verglichen: 1 von 8 Regeln.')).toBeVisible();
  await page.getByRole('button', { name: 'Aus einer Vorlage füllen' }).click();
  await page.getByRole('radio', { name: /Bund, ANBest-P.*08\.09\.2026/ }).check();
  await expect(page.getByRole('link', { name: 'Text öffnen, aus dem die Werte sind' })).toHaveAttribute('href', /bva\.bund\.de/);
  await expect(page.getByText('Üblich ist hier der Abruf.')).toBeVisible();
  await shots(page, 'template');
  await fine(page);
  await page.getByRole('button', { name: 'Leere Regeln füllen' }).click();
  await expect(row('Positionen überziehen')).toContainText('bis 20 % über dem Ansatz');
  await expect(row('Positionen überziehen')).toContainText('Noch nicht verglichen');
  await expect(row('Auszahlung ausgeben')).toContainText('Fehlt noch');
  await expect(page.getByText('Mit dem Schreiben verglichen: 1 von 8 Regeln.')).toBeVisible();

  // Several at once: nothing is ticked beforehand.
  await page.getByRole('button', { name: 'Mit dem Schreiben vergleichen' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Verglichen (0)' }).click();
  await expect(sheet.getByText('Hake mindestens eine Regel an.')).toBeVisible();
  await sheet.getByRole('checkbox', { name: /^Positionen überziehen/ }).check();
  await sheet.getByLabel('Stelle im Schreiben Positionen überziehen').fill('Anlage, Nr. 1.2');
  await sheet.getByRole('checkbox', { name: /^Nachweis abgeben/ }).check();
  await shots(page, 'confirm');
  await fine(page);
  await sheet.getByRole('button', { name: 'Verglichen (2)' }).click();
  await expect(row('Positionen überziehen')).toContainText('Anlage, Nr. 1.2, Schreiben vom 10.02.2026');
  await expect(page.getByText('Mit dem Schreiben verglichen: 3 von 8 Regeln.')).toBeVisible();

  // How the money is paid out is always asked; the number of the template is only an offer.
  await page.getByRole('button', { name: /^Eintragen Auszahlung ausgeben/ }).click();
  await expect(sheet.getByText(/In der Vorlage steht/)).toHaveCount(0);
  await sheet.getByRole('radio', { name: /^Anforderung/ }).check();
  await expect(sheet.getByLabel('Nach der Auszahlung ausgeben in')).toHaveValue('');
  await sheet.getByRole('button', { name: 'Diese Zahl übernehmen' }).click();
  await expect(sheet.getByLabel('Nach der Auszahlung ausgeben in')).toHaveValue('6');
  await sheet.getByLabel('Stelle im Schreiben').fill('Seite 3, Nr. 4');
  await sheet.getByRole('checkbox', { name: /^Ich habe im Schreiben nachgesehen/ }).check();
  await shots(page, 'rule');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(row('Auszahlung ausgeben')).toContainText('auf Anforderung, Zeit zum Ausgeben: 6 Wochen');

  // The letter gets its file.
  await page.getByRole('button', { name: /^Ändern Bescheid oder Zusage/ }).click();
  await sheet.getByLabel(/^Datei/).setInputFiles({ name: 'Bescheid.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 Bescheid') });
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('link', { name: /^Bescheid\.pdf/ })).toBeVisible();

  // The plan from a spreadsheet: an unclear row is named with its number and never becomes a line.
  await page.getByRole('button', { name: 'Plan eintragen' }).click();
  await page.getByLabel('Bewilligt am').fill('2026-02-10');
  await page.getByLabel('Kopierte Zeilen').fill('Position\tBetrag\n1 Personal\t6.000,00\n2 Honorare\t2.000,00\n3 Sachkosten\t1.000,00\nMiete\tnach Bedarf\nEinnahmen\nZuwendung\t7.200,00');
  await page.getByRole('button', { name: 'Zeilen lesen' }).click();
  await expect(page.getByText('4 Zeilen stehen jetzt unten. Gespeichert ist noch nichts.')).toBeVisible();
  await expect(page.getByText(/Zeile 5 „Miete \| nach Bedarf“: Hier steht kein Betrag\./)).toBeVisible();
  await expect(page.getByLabel('Kopierte Zeilen')).toHaveValue('Miete\tnach Bedarf');
  await expect(page.getByText('Ausgaben 9.000,00 €, Einnahmen 7.200,00 €. Meist sind beide Summen gleich.')).toBeVisible();
  await shots(page, 'plan');
  await fine(page);
  await page.getByRole('button', { name: 'Plan speichern' }).click();
  await expect(page.getByText('Im Feld zum Einfügen stehen noch Zeilen.')).toBeVisible();
  await page.getByLabel('Kopierte Zeilen').fill('');
  await page.getByRole('button', { name: 'Einnahme hinzufügen' }).click();
  await page.getByLabel('Name der Position 2').last().fill('Eigenmittel');
  await page.getByLabel('Betrag der Position 2').last().fill('1.8oo');
  await expect(page.getByText('Der Betrag fehlt oder ist nicht lesbar.')).toBeVisible();
  await page.getByLabel('Betrag der Position 2').last().fill('1.800');
  await page.getByLabel('Herkunft der Position 2').selectOption('own');
  await page.getByRole('button', { name: 'Plan speichern' }).click();
  const versions = page.getByRole('region', { name: 'Fassungen des Plans' });
  await expect(versions.getByRole('row', { name: /^Einnahmen/ })).toContainText('9.000,00');
  await expect(versions.getByRole('row', { name: /^Eigenmittel/ })).toContainText('Eigene Mittel');

  await page.goto('/app/foerderungen');
  await expect(page.getByRole('row', { name: new RegExp(name) })).toContainText('9.000,00');
});

test('a shorter period names the receipts it stops, a consent becomes the next version of the plan', async ({ page }) => {
  test.setTimeout(120_000);
  const id = await example();
  await page.goto(`/app/foerderungen/${id}/regeln`);
  await page.getByRole('button', { name: /^Schreiben eintragen/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Datum').fill('2026-06-20');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Zeitraum ändern' }).click();
  // The new letter is chosen, but what it says has to be looked up again.
  await expect(sheet.getByLabel('Schreiben', { exact: true })).toHaveValue(/.+/);
  await expect(sheet.getByRole('checkbox')).not.toBeChecked();
  await sheet.getByLabel('Ende').fill('2026-06-30');
  await sheet.getByLabel('Stelle im Schreiben').fill('Absatz 1');
  await sheet.getByRole('checkbox').check();
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('2 Belege zählen durch diese Änderung nicht mehr:')).toBeVisible();
  await expect(page.getByText(/R05/)).toBeVisible();
  await shots(page, 'rules');
  await fine(page);
  await page.getByRole('button', { name: /^Ändern Zeitraum/ }).click();
  await sheet.getByLabel('Ende').fill('2026-12-31');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText(/zählen durch diese Änderung nicht mehr/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Frühere Werte ansehen' }).click();
  await expect(page.getByText('01.03.2026 bis 30.06.2026')).toBeVisible();

  await page.getByRole('button', { name: /^Schreiben eintragen/ }).click();
  await sheet.getByLabel('Art des Schreibens').selectOption('consent');
  await sheet.getByLabel('Datum').fill('2026-07-01');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('listitem').filter({ hasText: 'Zustimmung vom 01.07.2026' }).getByRole('button', { name: 'Neue Fassung des Plans' }).click();
  await expect(page.getByLabel('Bewilligt am')).toHaveValue('2026-07-01');
  await page.getByLabel('Betrag der Position 1').first().fill('6.100,00');
  await page.getByLabel('Betrag der Position 3').first().fill('900,00');
  await page.getByRole('button', { name: 'Plan speichern' }).click();
  const versions = page.getByRole('region', { name: 'Fassungen des Plans' });
  await expect(versions.getByRole('columnheader', { name: /^Fassung/ })).toHaveText([/^Fassung 2/, /^Fassung 1/]);
  await expect(versions.getByRole('row', { name: /^1 Personal/ })).toContainText('6.100,00+100,00');
  // A line with receipts stays in the plan.
  await page.getByRole('button', { name: 'Fassung 2 berichtigen' }).click();
  await page.getByRole('button', { name: 'Zeile entfernen: 2 Honorare' }).click();
  await page.getByRole('button', { name: 'Plan speichern' }).click();
  await expect(page.getByText('Zu „2 Honorare“ gibt es Belege oder Einnahmen.')).toBeVisible();
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await shots(page, 'rules-end');
});

test('a second funder of the same plan, and access that ends by itself', async ({ page }) => {
  const id = await example();
  await withDb(async (db, org) => {
    if (await db.selectFrom('app_user').select('id').where('email', '=', 'pruefung-l1@example.org').executeTakeFirst()) return;
    const role = await db.selectFrom('role').select('id').where('organization_id', '=', org).where('name', '=', 'Prüfung').executeTakeFirstOrThrow();
    const user = await db.insertInto('app_user').values({ organization_id: org, email: 'pruefung-l1@example.org', name: 'Petra Prüferin', password_hash: null }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('role_grant').values({ organization_id: org, user_id: user.id, role_id: role.id }).execute();
  });
  await page.goto(`/app/foerderungen/${id}/regeln#zugang`);
  await expect(page.getByRole('heading', { name: 'Wer das sieht' })).toBeInViewport();
  const person = page.getByRole('listitem').filter({ hasText: 'Petra Prüferin' });
  await expect(person).toContainText('Kein Zugang');
  await person.getByLabel(/^Letzter Tag/).fill('2030-06-30');
  await person.getByRole('button', { name: /^Zugang geben/ }).click();
  await expect(person).toContainText('Zugang bis einschließlich 30.06.2030');
  await person.getByRole('button', { name: /^Zugang nehmen/ }).click();
  await expect(person).toContainText('Kein Zugang');

  await page.getByRole('link', { name: 'Weiteren Förderer eintragen' }).click();
  await expect(page.getByRole('radio', { name: /^Nein, es steht im selben Plan/ })).toBeChecked();
  await expect(page.getByLabel('Im selben Plan wie', { exact: true })).toHaveValue(id);
  await page.getByLabel('Wer fördert?').fill('Landkreis Beispiel');
  await page.getByLabel('Art des Förderers').selectOption('municipal');
  await page.getByLabel('Bewilligter Betrag').fill('1.000,00');
  await page.getByLabel('Datum des Schreibens').fill('2026-04-01');
  await page.getByLabel('Beginn').fill('2026-04-01');
  await page.getByLabel('Ende').fill('2026-12-31');
  await page.getByLabel('Stelle im Schreiben').fill('Seite 1');
  await page.getByRole('button', { name: 'Förderer eintragen' }).click();
  await expect(page.getByText('1 Beleg zählt durch diese Änderung nicht mehr:')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Landkreis Beispiel' })).toBeVisible();
  // Put back, so the figures of the example stay for the specs after this one.
  await page.getByRole('button', { name: 'Ändern Landkreis Beispiel' }).click();
  await page.getByRole('button', { name: 'Förderer löschen' }).click();
  await page.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Landkreis Beispiel' })).toHaveCount(0);
  await expect(page.getByText(/durch diese Änderung nicht mehr/)).toHaveCount(0);
});

test('on a phone nothing is wider than the screen, and the list reads as blocks', async ({ page }) => {
  const id = await example();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/foerderungen', '/foerderungen?neu', `/foerderungen/${id}/regeln`]) {
    await page.goto(`/app${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await wide(page), path).toBeLessThanOrEqual(390);
    await fine(page);
  }
  await page.getByRole('button', { name: 'Neue Fassung des Plans' }).last().click();
  await expect(page.getByRole('button', { name: 'Plan speichern' })).toBeVisible();
  expect(await wide(page)).toBeLessThanOrEqual(390);
  await shots(page, 'editor');
  await page.goto('/app/foerderungen');
  await shots(page, 'list');
});
