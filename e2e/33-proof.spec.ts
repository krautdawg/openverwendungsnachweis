import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'kysely';
import { addExample, addReceipt } from '../tests/vn/fixtures.ts';
import { signIn, withDb } from './helpers.ts';

/** L4: the proof from draft to handed in and corrected, figures to copy, inventory, export and retention. */
test.beforeEach(async ({ page }) => {
  await signIn(page);
  await withDb((db) => db.updateTable('session').set({ mfa_at: new Date() }).execute());
});

let made: { open: string; ready: string };
/** Both steps of the worked example, once per run; the ready one with a thing for the inventory. */
const example = async () => (made ??= await withDb(async (db, org) => {
  const open = await addExample(db, org, { step: 1 });
  // Two payments with the same payee, day and amount would be asked about as a possible duplicate.
  await db.updateTable('receipt').set((eb) => ({ payee: sql`${eb.ref('payee')} || ' Nord'` })).execute();
  const ready = await addExample(db, org, { step: 2, proofs: true });
  await addReceipt(db, org, { own_no: 'R11', payee: 'Technik Muster', reason: 'Mischpult', invoice_on: '2026-08-01', paid_on: '2026-08-02', amount_cents: 39_900, payment_proof: 'paper', state: 'counted', object_count: 1, object_place: 'Lager', shares: [{ projectId: ready.bund.projectId, lineId: ready.lines.B3, cents: 39_900 }] });
  return { open: open.bund.projectId, ready: ready.bund.projectId };
}));
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);
/** SHOTS=/some/folder keeps pictures in both widths and themes. */
async function shots(page: Page, name: string) {
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await wide(page), `${name} at ${width}`).toBeLessThanOrEqual(width);
    for (const colorScheme of process.env.SHOTS ? (['light', 'dark'] as const) : []) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png`, fullPage: true });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 900 });
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), name).toEqual([]);
}
async function start(page: Page, id: string) {
  await page.goto(`/app/foerderungen/${id}/nachweis`);
  await page.getByRole('button', { name: 'Nachweis anfangen' }).click();
  await page.getByRole('button', { name: 'Entwurf anlegen' }).click();
  await expect(page.getByRole('heading', { name: 'Verwendungsnachweis, Fassung 1' })).toBeVisible();
}

test('a draft with open points names them and cannot be frozen', async ({ page }) => {
  const { open } = await example();
  await page.goto(`/app/foerderungen/${open}/nachweis`);
  await expect(page.getByRole('heading', { name: 'Noch kein Nachweis angefangen' })).toBeVisible();
  await shots(page, 'leer');
  await start(page, open);
  await expect(page.getByText('8.912,41\u00a0€')).toBeVisible();
  const points = page.getByRole('region', { name: 'Offene Punkte' });
  await expect(points.getByRole('listitem').filter({ hasText: 'R06' })).toContainText('mehr zugeordnet, als bezahlt wurde');
  await expect(page.getByRole('button', { name: 'Festschreiben' })).toBeDisabled();
  await expect(page.locator('.nw .klammer.offen').first()).toBeVisible();
  await shots(page, 'entwurf-offen');
});

test('saves while typing, freezes, files and corrects', async ({ page, context }) => {
  test.setTimeout(90_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { ready } = await example();
  await start(page, ready);
  await page.getByLabel('Erläuterung zu 1 Personal').fill('Zwei Proben mehr als geplant.');
  await page.getByLabel('Erläuterung zu 2 Honorare').fill('Ein Workshop kam dazu.');
  await page.getByLabel('Sachbericht').fill('Es gab zwölf Abende.');
  await expect(page.getByText('Gespeichert.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Sachbericht')).toHaveValue('Es gab zwölf Abende.');
  // Somebody else saves meanwhile: nothing typed is lost, and the person decides.
  await withDb((db) => db.updateTable('proof').set({ report: 'Von jemand anderem' }).where('report', '=', 'Es gab zwölf Abende.').execute());
  await page.getByLabel('Sachbericht').fill('Es gab dreizehn Abende.');
  await expect(page.getByText('Jemand anderes hat den Entwurf inzwischen geändert.')).toBeVisible();
  await page.getByRole('button', { name: 'Meinen Text speichern' }).click();
  await expect(page.getByText('Gespeichert.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Sachbericht')).toHaveValue('Es gab dreizehn Abende.');
  const notices = page.getByRole('group', { name: 'Hinweise' });
  for (const box of await notices.getByRole('checkbox').all()) await box.check();
  await expect(page.getByText('Gespeichert.', { exact: true })).toBeVisible();
  await shots(page, 'entwurf');
  await page.getByRole('checkbox', { name: /^Ich habe die Zahlen geprüft/ }).check();
  await page.getByRole('button', { name: 'Festschreiben' }).click();
  await expect(page.getByText('Festgeschrieben, noch nicht eingereicht')).toBeVisible();
  const pdf = await page.request.get((await page.getByRole('link', { name: 'PDF', exact: true }).getAttribute('href'))!);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

  await page.getByText('Zahlen zum Übertragen').click();
  await page.getByRole('button', { name: '3 Sachkosten kopieren' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('921,31');
  await shots(page, 'fest');

  await page.getByRole('button', { name: 'Als eingereicht eintragen' }).click();
  await page.getByLabel('Eingereicht am').fill('2026-12-01');
  // Before the freezing of today: a person confirms that it had gone out.
  await page.getByRole('checkbox', { name: /ging schon vorher/ }).check();
  await page.getByLabel('Wie', { exact: true }).fill('per Post');
  await page.getByRole('button', { name: 'Eintragen', exact: true }).click();
  await expect(page.getByText('Eingereicht am 01.12.2026').first()).toBeVisible();
  await page.getByRole('button', { name: 'Korrektur beginnen' }).click();
  await page.getByLabel('Warum eine Korrektur nötig ist').fill('Honorar vergessen');
  await page.getByRole('button', { name: 'Korrektur beginnen' }).click();
  await expect(page.getByRole('heading', { name: 'Verwendungsnachweis, Fassung 2' })).toBeVisible();
  await expect(page.getByText('Korrektur der Fassung 1: Honorar vergessen')).toBeVisible();
  await expect(page.getByLabel('Sachbericht')).toHaveValue('Es gab dreizehn Abende.');
  await page.getByRole('list', { name: 'Nachweise und Fassungen' }).getByRole('link', { name: /Fassung 1/ }).click();
  await expect(page.getByText('Für diese Fassung wurde eine Korrektur begonnen.')).toBeVisible();
});

test('papers: inventory, export and how long they stay', async ({ page }) => {
  const { ready } = await example();
  await page.goto(`/app/foerderungen/${ready}/unterlagen`);
  const row = page.getByRole('row', { name: /Mischpult/ });
  for (const text of ['01.08.2026', '399,00', 'Lager', 'Unklar']) await expect(row).toContainText(text);
  await expect(page.getByText(/Endgültig löschen geht erst/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vorhaben endgültig löschen' })).toHaveCount(0);
  await page.getByRole('button', { name: 'ZIP zusammenstellen' }).click();
  await expect(page.getByText('Die Datei ist fertig.')).toBeVisible({ timeout: 20_000 });
  const zip = await page.request.get((await page.getByRole('link', { name: 'ZIP herunterladen' }).getAttribute('href'))!);
  expect((await zip.body()).subarray(0, 2).toString()).toBe('PK');
  await shots(page, 'unterlagen');
});
