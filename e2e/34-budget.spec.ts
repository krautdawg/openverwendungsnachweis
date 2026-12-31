import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { digestMail } from '../src/server/vn/digest.ts';
import { deadlinesOf, dueSoon } from '../src/shared/vn/deadlines.ts';
import { projectFacts } from '../src/server/vn/projectFacts.ts';
import { addCondition, addExample, type Example } from '../tests/vn/fixtures.ts';
import { signIn, withDb } from './helpers.ts';

/** Lane l5: the plan of a grant down to its receipts, shifts, payouts, deadlines, and the look of the weekly mail. */
let x: Example;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page);
  await page.close();
  x = await withDb((db, org) => addExample(db, org));
});
test.beforeEach(({ page }) => signIn(page));

const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

test('plan: every line opens down to its receipts, and what does not count says why', async ({ page }) => {
  await page.goto(`/app/foerderungen/${x.bund.projectId}`);
  const line = (name: string) => page.locator('.plan > li').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const things = line('3 Sachkosten');
  for (const text of ['432,41', '1.000,00', '567,59', '239,90']) await expect(things.locator('.pos-kopf')).toContainText(text);
  await expect(things.locator('tbody tr')).toHaveCount(5);
  await expect(things.getByRole('row', { name: /R04/ })).toContainText('Teil von 1.190,00');
  await expect(things.getByRole('row', { name: /R06/ })).toContainText('Zählt nicht. 45,00 € mehr zugeordnet, als bezahlt wurde');
  await expect(things.locator('tbody tr').last()).toHaveClass(/offen-z/);
  // The brace is closed only where the receipts add up and none is open.
  await expect(things.locator('.klammer')).toHaveClass(/offen/);
  await expect(line('1 Personal').locator('.klammer')).not.toHaveClass(/offen/);
  await expect(page.getByText('Erhalten sind 9.000,00 €. Das sind 87,59 € mehr, als gezählt ist.')).toBeVisible();
  await expect(line('Zuwendung').getByRole('row', { name: /10.03.2026/ })).toContainText('3.000,00');
  await expect(things.getByRole('link', { name: 'R04 Miete Tonanlage' })).toHaveAttribute('href', `/app/belege/${x.receipts.R04}`);
});

test('shift: unknown while receipts are open, outside with rule, place and the test that failed', async ({ page }) => {
  await page.goto(`/app/foerderungen/${x.bund.projectId}`);
  const shift = page.getByRole('region', { name: 'Verschiebung zwischen Positionen' });
  await expect(shift).toContainText('Unklar');
  await expect(shift).toContainText('Es gibt noch offene Belege.');
  const two = await withDb((db, org) => addExample(db, org, { step: 2 }));
  await page.goto(`/app/foerderungen/${two.bund.projectId}`);
  for (const text of ['Außerhalb der erfassten Grenze', 'Je Position bis 20 % über dem Plan', 'Nr. 2, Schreiben vom 10.02.2026', '2,31 € sind nicht ausgeglichen.', '2 Honorare: 380,00 € über dem Plan. Grenze: 400,00 €.']) await expect(shift).toContainText(text);
  await page.goto(`/app/foerderungen/${two.stadt.projectId}`);
  await expect(shift).toContainText('Unklar');
  await expect(shift.getByRole('link', { name: 'Regeln vergleichen' })).toBeVisible();
});

test('payout: the day it was used up is entered here, a wrong one is refused and kept', async ({ page }) => {
  await page.goto(`/app/foerderungen/${x.bund.projectId}/plan#auszahlungen`);
  const row = page.getByRole('region', { name: 'Auszahlungen' }).getByRole('row', { name: /3.000,00/ });
  await expect(row).toContainText('Spätestens 21.04.2026');
  await expect(row).toContainText('Unklar');
  await row.getByRole('button', { name: 'Tag eintragen' }).click();
  const day = row.getByLabel('Aufgebraucht am');
  await expect(day).toBeFocused();
  await day.fill('2026-03-01');
  await row.getByRole('button', { name: 'Speichern' }).click();
  await expect(row.getByRole('alert')).toHaveText('Der Tag liegt vor der Auszahlung.');
  await expect(day).toHaveValue('2026-03-01');
  await day.fill('2026-04-20');
  await row.getByRole('button', { name: 'Speichern' }).click();
  await expect(row).toContainText('Innerhalb der erfassten Grenze');
  await expect(row).toContainText('Aufgebraucht am 20.04.2026');
});

test('deadlines: a day with what could make it earlier, and what is unclear with the missing rule', async ({ page }) => {
  await page.goto('/app/fristen');
  const dated = page.getByRole('region', { name: 'Mit Tag' });
  const proof = dated.getByRole('row', { name: /Nachweis abgeben.*Offene Bühne/ }).first();
  await expect(proof).toContainText('Spätestens 30.06.2027');
  await expect(proof).toContainText('Vielleicht früher');
  await expect(proof).toContainText('Nr. 2, Schreiben vom 10.02.2026');
  // Other specs add the same example, so the row is found by the address of its rules.
  const rules = page.locator(`a[href="/app/foerderungen/${x.stadt.projectId}/regeln"]`, { hasText: 'Regeln vergleichen' });
  const city = page.getByRole('region', { name: 'Unklar' }).getByRole('row', { name: /^Nachweis abgeben.*Sommerfest/ }).filter({ has: rules });
  await expect(city).toContainText('Die Frist für den Nachweis ist noch nicht mit dem Schreiben verglichen.');
});

test('overview: the real amounts and what is due', async ({ page }) => {
  await page.goto('/app/');
  const row = page.getByRole('row').filter({ has: page.locator(`a[href*="${x.bund.projectId}"]`) });
  for (const text of ['9.000,00', '8.912,41', '239,90', '87,59', 'Unklar']) await expect(row).toContainText(text);
  await expect(page.getByRole('list', { name: 'Jetzt dran' })).toContainText('Auszahlung ausgeben: Spätestens 13.07.2026');
});

test('phone and accessibility in both themes', async ({ page }) => {
  test.setTimeout(120_000);
  for (const colorScheme of ['light', 'dark'] as const) for (const width of [390, 1280]) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path] of [['plan', `/foerderungen/${x.bund.projectId}`], ['fristen', '/fristen'], ['uebersicht', '/']] as const) {
      await page.goto(`/app${path}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await wide(page), `${name} ${width}`).toBeLessThanOrEqual(width);
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`), `${name} ${width} ${colorScheme}`).toEqual([]);
      // SHOTS=/some/folder keeps pictures for the check against DESIGN.md, here and below.
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png`, fullPage: true });
    }
  }
});

test('weekly mail: fits 360 px in both languages and themes', async ({ page, baseURL }) => {
  const facts = await withDb(async (db, org) => {
    await addCondition(db, org, x.stadt.fundingId, x.stadt.letterId, 'proof_due', { date: '2027-05-31' });
    return [await projectFacts(db, org, x.bund.projectId), await projectFacts(db, org, x.stadt.projectId)];
  });
  const today = '2027-05-03';
  const due = facts.flatMap((f) => deadlinesOf(f, today)).filter((d) => dueSoon(d, today));
  await page.setViewportSize({ width: 360, height: 900 });
  for (const lang of ['de', 'en'] as const) for (const colorScheme of ['light', 'dark'] as const) {
    const m = digestMail(lang, { due, unclear: 4, points: [{ project: 'Offene Bühne', count: 5 }, { project: 'Sommerfest', count: 4 }], today }, { name: 'Jale Beispiel', organisation: 'Kulturverein Musterau e. V.', url: `${baseURL}/app` });
    await page.emulateMedia({ colorScheme });
    await page.setContent(m.html);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(m.subject);
    expect(await wide(page)).toBeLessThanOrEqual(360);
    expect(await page.locator('img').first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mail-${lang}-${colorScheme}.png`, fullPage: true });
  }
});
