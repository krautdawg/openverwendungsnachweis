import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { buildApp } from '../app.ts';
import type { Db } from '../db.ts';
import { MIGRATIONS_TABLE } from '../migrate.ts';
import { createStaffUser } from '../seedAccounts.ts';
import { seedFinishedGrant, seedGrants, type Call } from './grants.ts';
import { DEMO_LOGIN, DEMO_SEED_KEY, DEMO_STAFF_LOGIN } from './login.ts';

export { DEMO_LOGIN };

const ORG = 'Kulturverein Musterau e. V.';

/** Invented people of the association; two of them stand on receipts, so the access report under Art. 15 finds them. */
const PEOPLE = [['Käthe', 'Müster'], ['Jörg', 'Beispiel'], ['Lea', 'Fiktiv'], ['Paul', 'Probe'], ['Jale', 'Beispiel'], ['Nora', 'Muster'], ['Emil', 'Erfunden'], ['Ayşe', 'Musterfrau'], ['Tilda', 'Vorlage'], ['Ole', 'Testmann'], ['Rosa', 'Entwurf'], ['Hannes', 'Platzhalter']] as const;

/** Empties every table (demo instances only). Audit rows are append-only, so triggers are bypassed for this one statement. */
export async function wipe(db: Db) {
  const tables = await sql<{ t: string }>`select tablename as t from pg_tables where schemaname = 'public' and tablename <> ${MIGRATIONS_TABLE}`.execute(db);
  await db.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql.raw(`truncate ${tables.rows.map((r) => `"${r.t}"`).join(', ')} cascade`).execute(tx);
  });
}

/**
 * Seeds the demo organisation through the public API, so every record passes the same rules as manual entry.
 * Refuses when the instance holds a real organisation.
 */
export async function seedDemo(db: Db, opts: { reset?: boolean; persons?: number } = {}) {
  const org = await db.selectFrom('organization').select(['id', 'is_demo']).executeTakeFirst();
  if (org && !org.is_demo) throw new Error('Diese Instanz enthält echte Daten. Die Demo wird hier nicht geladen.');
  if (org && !opts.reset) throw new Error('Die Demo ist schon geladen. Zum Zurücksetzen: --reset');
  if (org) await wipe(db);

  const app = await buildApp(db, { serveWeb: false, authRateLimit: 1_000_000, demoSeed: true });
  await app.ready();
  try {
    // The key marks the organisation as demo inside the setup transaction; in demo mode nobody else may run setup.
    const setup = await app.inject({ method: 'POST', url: '/api/v1/setup', headers: { 'x-demo-seed': DEMO_SEED_KEY }, payload: { organizationName: ORG, name: 'Erika Mustermann', ...DEMO_LOGIN } });
    if (setup.statusCode !== 201 && setup.statusCode !== 200) throw new Error(`Setup fehlgeschlagen: ${setup.body}`);
    const cookie = String(setup.headers['set-cookie']).split(';')[0]!;
    const call: Call = async (method, url, payload) => {
      const r = await app.inject({ method, url: `/api/v1${url}`, headers: { cookie, ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}), ...(method === 'PATCH' ? { 'if-match': '*' } : {}) }, ...(method === 'GET' ? {} : { payload: (payload ?? {}) as object }) });
      if (r.statusCode >= 400) throw new Error(`${method} ${url}: ${r.statusCode} ${r.body}`);
      return r.body ? r.json() : null;
    };
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
    await call('PATCH', '/organization', { street: 'Am Markt 1', postalCode: '12345', city: 'Musterau', email: 'kasse@musterau.example', mailFromName: ORG });

    const persons: string[] = [];
    for (const [i, [firstName, lastName]] of PEOPLE.slice(0, opts.persons ?? PEOPLE.length).entries()) {
      persons.push((await call('POST', '/persons', { firstName, lastName, email: i % 4 ? `mitglied${i}@example.org` : null, street: `Gartenweg ${i + 1}`, postalCode: '12345', city: 'Musterau' })).id);
    }

    const { bund, stadt, receipts } = await seedGrants(call, today);
    await seedFinishedGrant(call, today);
    await call('PUT', '/grant-settings/agents', { scope: 'names', understood: true });

    await call('POST', '/folders', { name: 'Vereinsregister' });
    await call('POST', '/folders', { name: 'Protokolle' });
    await call('POST', '/tasks', { title: 'Kontoauszug für den Pavillon suchen', note: 'Beleg R07: Es fehlt der Tag der Zahlung.', dueOn: today });
    await call('POST', '/tasks', { title: 'Stadt nach der Frist für den Nachweis fragen', note: 'Im Schreiben zum Sommerfest steht keine.' });

    // The second public account: a lead who sees one project and no single salaries.
    const { id: organizationId } = await db.selectFrom('organization').select('id').executeTakeFirstOrThrow();
    const lead = await db.transaction().execute((tx) => createStaffUser(tx, organizationId, { ...DEMO_STAFF_LOGIN, name: 'Paul Probe' }, 'lead'));
    await call('PUT', `/projects/${stadt.projectId}/access/${lead}`, {});
    return { persons: persons.length, bund: bund.projectId, stadt: stadt.projectId, receipts };
  } finally {
    await app.close();
  }
}
