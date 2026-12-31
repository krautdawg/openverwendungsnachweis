import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('tasks: add a task for myself, see it on the overview, tick it off', async ({ page }) => {
  await signIn(page);
  // The people arrive only after somebody has started to type: the text stays.
  const typed = Promise.withResolvers<void>();
  await page.route('**/api/v1/tasks/assignees', async (route) => { await typed.promise; await route.continue(); });
  await page.goto('/app/aufgaben');
  const form = page.getByRole('form', { name: 'Neue Aufgabe' });
  await form.getByLabel('Aufgabe').fill('Raumplan für 2027 abstimmen');
  typed.resolve();
  await expect(form.getByLabel('Zuständig')).not.toHaveValue('');
  await form.getByRole('button', { name: 'Aufgabe anlegen' }).click();
  await expect(page.getByRole('list', { name: 'Aufgaben' })).toContainText('Raumplan für 2027 abstimmen');
  await page.goto('/app/');
  // The rail counts the open task assigned to me.
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Aufgaben 1 offen' })).toBeVisible();
  const mine = page.getByRole('list', { name: 'Deine Aufgaben' });
  await mine.getByRole('checkbox', { name: 'Raumplan für 2027 abstimmen erledigt' }).click();
  // Done tasks leave "Deine Aufgaben" and show under "Erledigt".
  await expect(mine).toHaveCount(0);
  await page.goto('/app/aufgaben');
  await page.getByRole('group', { name: 'Ansicht' }).getByRole('button', { name: 'Erledigt' }).click();
  await expect(page.getByRole('checkbox', { name: 'Raumplan für 2027 abstimmen erledigt' })).toBeChecked();
});
