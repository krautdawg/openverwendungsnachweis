import { afterAll, beforeAll, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import { setMailer } from '../src/server/mail/transport.ts';
import { processQueue } from '../src/server/mail/worker.ts';
import { client, setupOrganization, testApp } from './helpers.ts';
import { checkMail, type Mail } from './mail-check.ts';

const ctx = await testApp();
const sent: Mail[] = [];
let admin: ReturnType<typeof client>;
beforeAll(async () => {
  config.feedbackTo = 'betreiber@example.org';
  setMailer({ sendMail: async (m: Mail) => (sent.push(m), {}) } as never);
  admin = client(ctx.app, { cookie: (await setupOrganization(ctx.app, { organizationName: 'Küche <Nord> & Söhne' })).cookie });
});
afterAll(() => { config.feedbackTo = ''; setMailer(null); return ctx.close(); });

it.each(['de', 'en'] as const)('sends every mail as text and in the frame (%s)', async (lang) => {
  sent.length = 0;
  expect((await admin.put('/language', { language: lang })).status).toBeLessThan(300);
  const roles = (await admin.get('/roles')).body as { id: string }[];
  const email = `alex-${lang}@example.org`;
  await admin.post('/users', { name: 'Alex <i>Beispiel</i>', email, grants: [{ roleId: roles[0]!.id }] });
  await admin.post('/mail/test', {});
  await admin.post('/feedback', { kind: 'idea', message: 'Bitte <u>größere</u> Knöpfe.', wantsReply: true, page: '/personen' });
  await ctx.db.updateTable('app_user').set({ reset_expires_at: null }).execute(); // one link per five minutes
  await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', payload: { email: 'erika@example.org' } });
  await expect.poll(() => sent.length).toBe(4);
  // Tasks mail everyone but the person who creates them, in the reader's language.
  const alex = await ctx.db.updateTable('app_user').set({ ui_language: lang, invite_token_hash: null }).where('email', '=', email).returning('id').executeTakeFirstOrThrow();
  await admin.post('/tasks', { title: 'Schlüssel <Halle> zählen', assigneeUserId: alex.id, dueOn: '2027-01-15' });
  await admin.post('/persons', { firstName: 'Eva', lastName: lang, email: `eva-${lang}@example.org` });
  await admin.post('/messages', { subject: 'Hallo {{vorname}}', body: `Liebe {{vorname}},\n\nkomm zu <uns>:\n${config.publicUrl}/app/`, category: 'newsletter', filter: { mode: 'all' } });
  await processQueue(ctx.db, { baseUrl: config.publicUrl });

  const [invitation, test, feedback, reset, task, letter] = sent;
  expect(sent.length).toBeGreaterThanOrEqual(6);
  for (const m of [invitation, test, reset, task]) checkMail(m!, lang, `${config.publicUrl}/app`);
  // The operator reads German; a letter keeps the language and the words of its writer.
  for (const m of [feedback, letter]) checkMail(m!, 'de', `${config.publicUrl}/app`);
  expect([invitation, reset, task].map((m) => />([^<]+)<\/a><\/td>/.exec(m!.html)?.[1])).toEqual(lang === 'de' ? ['Passwort festlegen', 'Neues Passwort festlegen', 'Aufgaben öffnen'] : ['Set password', 'Set new password', 'Open tasks']);
  expect(letter!.html).not.toContain('class="button"');
});

it.each([['de', 'Hallo,\n'], ['en', 'Hello,\n']] as const)('greets nobody with an internet or mail address (%s)', async (lang, greeting) => {
  await admin.put('/language', { language: lang });
  const roles = (await admin.get('/roles')).body as { id: string }[];
  for (const [i, name] of ['Gewinn www.phish.example', 'gewinn@phish.example', 'http://phish'].entries()) {
    sent.length = 0;
    expect((await admin.post('/users', { name, email: `kein-link-${i}-${lang}@example.org`, grants: [{ roleId: roles[0]!.id }] })).status).toBe(201);
    expect(sent[0]!.text).toContain(greeting);
    expect(sent[0]!.text + sent[0]!.html + sent[0]!.subject).not.toMatch(/phish/);
  }
  sent.length = 0;
  await admin.post('/users', { name: 'Dr. Eva Beispiel', email: `eva-${lang}@example.net`, grants: [{ roleId: roles[0]!.id }] });
  expect(sent[0]!.text).toContain('Dr. Eva Beispiel');
});
