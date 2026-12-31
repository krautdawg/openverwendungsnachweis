import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { sql } from 'kysely';
import { signIn, withDb } from './helpers.ts';

/** The whole job of design §8 in the browser: two grants, rules, income, list, open points, statement, proof with 9.002,31, filed, corrected. Every control is used from the keyboard. */
test.beforeEach(async ({ page }) => {
  await signIn(page);
  await withDb(async (db, org) => {
    await db.updateTable('session').set({ mfa_at: new Date() }).execute();
    await db.transaction().execute(async (tx) => {
      await sql`select set_config('vn.purge', 'on', true)`.execute(tx);
      for (const t of ['proof_row', 'proof', 'import_mapping', 'import_row', 'income', 'receipt', 'import_run', 'plan_amount', 'plan_version', 'budget_line', 'funding_condition', 'funding_letter', 'funding', 'project'] as const) await tx.deleteFrom(t).where('organization_id', '=', org).execute();
    });
  });
});

const press = async (control: Locator) => { await control.focus(); await expect(control).toBeFocused(); await control.press('Enter'); };
const tick = async (box: Locator) => { await box.focus(); await box.press('Space'); await expect(box).toBeChecked(); };
/** SHOTS=/some/folder keeps pictures. Always: no sideways scrolling and no serious finding of axe, in both themes. */
async function look(page: Page, name: string) {
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${name} at ${width}`).toBeLessThanOrEqual(width);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png`, fullPage: !(await page.getByRole('dialog').isVisible()) });
      if (width === 768) continue;
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), `${name} ${width} ${colorScheme}`).toEqual([]);
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 900 });
}

const GRANTS = [
  { name: 'Offene Bühne', funder: 'Bundesamt Beispiel', kind: 'federal', amount: '7.200,00', letter: '2026-02-10', from: '2026-03-01', to: '2026-12-31', plan: 'Position\tBetrag\n1 Personal\t6.000,00\n2 Honorare\t2.000,00\n3 Sachkosten\t1.000,00\nEinnahmen\nZuwendung\t7.200,00\nEigenmittel\t1.800,00' },
  { name: 'Sommerfest', funder: 'Stadt Musterau', kind: 'municipal', amount: '1.500,00', letter: '2026-04-20', from: '2026-05-01', to: '2026-08-31', plan: 'Position\tBetrag\n1 Technik\t1.500,00\n2 Werbung\t500,00' },
];

test('from the first grant to the corrected proof', async ({ page }) => {
  test.setTimeout(240_000);
  const sheet = page.getByRole('dialog');
  let bund = '';
  for (const g of GRANTS) {
    await page.goto('/app/foerderungen');
    await press(page.getByRole('link', { name: 'Förderung anlegen' }).first());
    for (const [label, value] of [['Name des Vorhabens', g.name], ['Wer fördert?', g.funder], ['Bewilligter Betrag', g.amount], ['Datum des Schreibens', g.letter], ['Beginn', g.from], ['Ende', g.to], ['Stelle im Schreiben', 'Nr. 2']] as const) await page.getByRole('textbox', { name: label }).fill(value);
    await page.getByLabel('Art des Förderers').selectOption(g.kind);
    if (g.kind === 'federal') await page.getByLabel('Art der Finanzierung').selectOption('share');
    await press(page.getByRole('button', { name: 'Förderung anlegen' }));
    await expect(page.getByRole('heading', { level: 1, name: g.name })).toBeVisible();
    const vat = page.getByRole('radio', { name: /^Mit Umsatzsteuer/ });
    await tick(vat);
    await press(page.getByRole('button', { name: 'Speichern' }));
    await expect(page.getByRole('button', { name: 'Ändern Umsatzsteuer' })).toBeVisible();

    if (g.kind === 'federal') {
      bund = page.url().match(/foerderungen\/([0-9a-f-]{36})/)![1]!;
      await press(page.getByRole('button', { name: 'Aus einer Vorlage füllen' }));
      await tick(page.getByRole('radio', { name: /Bund, ANBest-P.*08\.09\.2026/ }));
      await press(page.getByRole('button', { name: 'Leere Regeln füllen' }));
      await expect(page.getByRole('row', { name: /^Positionen überziehen/ })).toContainText('Noch nicht verglichen');
      await press(page.getByRole('button', { name: 'Mit dem Schreiben vergleichen' }));
      for (const box of await sheet.getByRole('checkbox').all()) await tick(box);
      await press(sheet.getByRole('button', { name: /^Verglichen \(\d\)/ }));
      await expect(sheet).toHaveCount(0);
      await expect(page.getByRole('row', { name: /^Positionen überziehen/ })).not.toContainText('Noch nicht verglichen');
    }
    await press(page.getByRole('button', { name: 'Plan eintragen' }));
    await page.getByLabel('Bewilligt am').fill(g.letter);
    await page.getByLabel('Kopierte Zeilen').fill(g.plan);
    await press(page.getByRole('button', { name: 'Zeilen lesen' }));
    // The server reads them; saving before the answer finds an empty plan.
    await expect(page.getByLabel('Kopierte Zeilen')).toHaveValue('');
    if (g.kind === 'federal') {
      await page.getByLabel('Herkunft der Position 1').selectOption('grant');
      await page.getByLabel('Herkunft der Position 2').selectOption('own');
    }
    await press(page.getByRole('button', { name: 'Plan speichern' }));
    await expect(page.getByRole('region', { name: 'Fassungen des Plans' })).toBeVisible();
  }

  // Income: two payouts and the association's own share.
  await page.goto('/app/belege?ansicht=eingaenge');
  for (const [line, day, amount] of [['Zuwendung', '2026-03-10', '3.000,00'], ['Zuwendung', '2026-06-01', '4.200,00'], ['Eigenmittel', '2026-06-01', '1.800,00']] as const) {
    await press(page.getByRole('button', { name: 'Geldeingang erfassen' }));
    await sheet.getByLabel('Förderung', { exact: true }).selectOption({ label: 'Offene Bühne' });
    await sheet.getByLabel('Position für Einnahmen').selectOption({ label: line });
    if (line === 'Zuwendung') await sheet.getByLabel('Auszahlung einer Förderung?').selectOption({ label: 'Auszahlung von Bundesamt Beispiel' });
    await sheet.getByLabel('Eingang am').fill(day);
    await sheet.getByLabel('Betrag in Euro').fill(amount);
    await sheet.getByLabel('Einzahler').fill(line === 'Zuwendung' ? 'Bundesamt Beispiel' : 'Musterorganisation Lindenhof');
    await sheet.getByLabel('Zweck').fill(line);
    await press(sheet.getByRole('button', { name: 'Speichern' }));
    await expect(sheet).toHaveCount(0);
  }
  await expect(page.getByText(/€ erhalten$/)).toHaveText('9.000,00 € erhalten');

  // The list from the spreadsheet.
  await page.goto('/app/einlesen');
  const samples = page.getByRole('group', { name: 'Oder mit einer erfundenen Beispieldatei ausprobieren:' });
  await press(samples.getByRole('button', { name: 'Tabelle' }));
  await expect(page.getByRole('heading', { level: 1, name: '10 Zeilen sind bereit' })).toBeVisible();
  await look(page, 'job-einlesen');
  await press(page.getByRole('button', { name: 'Übernehmen', exact: true }));
  await expect(page.getByRole('heading', { level: 1, name: 'Übernommen' })).toBeVisible();

  // Four open points.
  await press(page.getByRole('link', { name: 'Offene Punkte klären' }));
  await expect(page.getByRole('heading', { level: 1, name: '4 Belege zählen noch nicht' })).toBeVisible();
  await expect(page.getByText('9.884,33 € sind gezählt, 813,23 € sind offen.')).toBeVisible();
  await look(page, 'job-offen');
  const row = (no: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: new RegExp(`^${no} `) }) });
  await press(row('R07').getByRole('button'));
  await sheet.getByLabel('Tag der Zahlung').fill('2026-07-14');
  await press(sheet.getByRole('button', { name: 'Speichern' }));
  await expect(page.getByText(/^R07 .* zählt\./)).toBeVisible();
  for (const [no, why] of [['R08', 'Nach dem Zeitraum bezahlt'], ['R10', 'Steht schon als R05 in der Liste']] as const) {
    await press(row(no).getByRole('button'));
    await press(sheet.getByText('Oder den Beleg weglassen'));
    await sheet.getByLabel('Warum wird er nicht abgerechnet?').fill(why);
    await press(sheet.getByRole('button', { name: 'Beleg weglassen' }));
    await expect(page.getByText(new RegExp(`^${no} .* ist weggelassen`))).toBeVisible();
  }
  await press(row('R06').getByRole('link', { name: /^(?!R06)/ }).last());
  await expect(page.getByText(/zu viel\. So wird nichts gespeichert/)).toBeVisible();
  await look(page, 'job-zuviel');
  await press(page.getByRole('button', { name: 'Teil 2 entfernen' }));
  await page.getByRole('combobox', { name: 'Förderung' }).selectOption({ label: 'Offene Bühne' });
  await page.getByRole('combobox', { name: 'Position' }).selectOption({ label: '3 Sachkosten' });
  await page.getByRole('group', { name: 'Teil 1', exact: true }).getByLabel('Betrag in Euro').fill('89,90');
  await press(page.getByRole('button', { name: 'Beleg speichern' }));
  await expect(page.getByText(/^R06 .* zählt\./)).toBeVisible();

  // The bank statement, then paper for the rest.
  await page.goto('/app/einlesen');
  await expect(samples).toHaveCount(0);
  await page.getByLabel('Datei', { exact: true }).setInputFiles(join(import.meta.dirname, '../src/server/vn/import/samples/bank-camt053.xml'));
  await press(page.getByRole('button', { name: 'Datei ansehen' }));
  await expect(page.getByRole('heading', { level: 1, name: '3 Zeilen sind bereit' })).toBeVisible();
  await press(page.getByRole('button', { name: 'Übernehmen', exact: true }));
  await expect(page.getByRole('heading', { level: 1, name: 'Übernommen' })).toBeVisible();
  await page.goto('/app/offen');
  await expect(page.getByRole('heading', { level: 1, name: 'Kein Beleg ist offen' })).toBeVisible();
  await expect(page.getByText('10.214,23 € sind gezählt, 0,00 € sind offen.')).toBeVisible();
  await tick(page.getByLabel(/^Alle auswählen/));
  await press(page.getByRole('button', { name: 'Liegt auf Papier vor (5)' }));
  await expect(page.getByText(/Belegen ist eingetragen, dass die Zahlung auf Papier belegt ist/)).toBeVisible();

  // The plan: what counts, and the shift with its reason.
  await page.goto(`/app/foerderungen/${bund}`);
  await expect(page.getByRole('region', { name: 'Verschiebung zwischen Positionen' })).toContainText('2,31');
  await look(page, 'job-plan');

  // The proof.
  await page.goto(`/app/foerderungen/${bund}/nachweis`);
  await press(page.getByRole('button', { name: 'Nachweis anfangen' }));
  await press(page.getByRole('button', { name: 'Entwurf anlegen' }));
  await page.getByLabel('Erläuterung zu 1 Personal').fill('Zwei Proben mehr als geplant.');
  await page.getByLabel('Erläuterung zu 2 Honorare').fill('Ein Workshop kam dazu.');
  await page.getByLabel('Sachbericht').fill('Es gab zwölf offene Abende.');
  for (const box of await page.getByRole('group', { name: 'Hinweise' }).getByRole('checkbox').all()) await tick(box);
  await expect(page.getByText('Gespeichert.', { exact: true })).toBeVisible();
  await look(page, 'job-nachweis');
  await tick(page.getByRole('checkbox', { name: 'Ich habe die Zahlen geprüft. Die Ausgaben betragen 9.002,31\u00a0€.' }));
  await press(page.getByRole('button', { name: 'Festschreiben' }));
  await expect(page.getByText('Festgeschrieben, noch nicht eingereicht')).toBeVisible();
  const pdf = await page.request.get((await page.getByRole('link', { name: 'PDF', exact: true }).getAttribute('href'))!);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
  await look(page, 'job-fest');
  await press(page.getByRole('button', { name: 'Als eingereicht eintragen' }));
  await page.getByLabel('Eingereicht am').fill('2026-12-01');
  await tick(page.getByRole('checkbox', { name: /ging schon vorher/ }));
  await page.getByLabel('Wie', { exact: true }).fill('per Post');
  await press(page.getByRole('button', { name: 'Eintragen', exact: true }));
  await expect(page.getByText('Eingereicht am 01.12.2026').first()).toBeVisible();

  // The correction, and the same page in English.
  await press(page.getByRole('button', { name: 'Korrektur beginnen' }));
  await page.getByLabel('Warum eine Korrektur nötig ist').fill('Bericht ergänzt');
  await press(page.getByRole('button', { name: 'Korrektur beginnen' }));
  await expect(page.getByRole('heading', { name: 'Verwendungsnachweis, Fassung 2' })).toBeVisible();
  await expect(page.getByLabel('Sachbericht')).toHaveValue('Es gab zwölf offene Abende.');
  await page.request.put('/api/v1/language', { data: { language: 'en' } });
  try {
    for (const [path, name] of [[`/foerderungen/${bund}/nachweis`, 'proof'], [`/foerderungen/${bund}`, 'plan'], [`/foerderungen/${bund}/regeln`, 'rules'], [`/foerderungen/${bund}/belege`, 'grant-receipts'], [`/foerderungen/${bund}/unterlagen`, 'papers'], ['/offen', 'open'], ['/belege', 'receipts'], ['/belege/neu', 'receipt'], ['/einlesen', 'import'], ['/fristen', 'deadlines'], ['/foerderungen?neu', 'new-grant']] as const) {
      await page.goto(`/app${path}`);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await look(page, `en-${name}`);
    }
  } finally {
    await page.request.put('/api/v1/language', { data: { language: 'de' } });
  }
});
