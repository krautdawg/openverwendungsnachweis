import type { Db, ReceiptTable } from '../../src/server/db.ts';
import type { Insertable } from 'kysely';
import type { AgentScope, Basis, Financing, FunderKind, LineKind, LineSource, VatBasis } from '../../src/shared/vn/common.ts';
import type { ConditionKey, ConditionValue } from '../../src/shared/vn/conditions.ts';
import type { testApp } from '../helpers.ts';

/**
 * The worked example of design.md §8 as rows: two grants, ten receipts, all invented. Lane tests and e2e specs write their
 * data through these functions and never through routes of another lane.
 */
type Ctx = Awaited<ReturnType<typeof testApp>>;

/** An organisation with one account per built-in role. The lead and the examiner see a project only after `addAccess`. */
export async function vnOrg(ctx: Ctx) {
  // Loaded here, not above: the e2e specs use this file too, and vitest cannot run inside Playwright.
  const { client, setupOrganization, userWithRole } = await import('../helpers.ts');
  const { cookie: owner, me } = await setupOrganization(ctx.app);
  const cookies = {
    owner,
    staff: await userWithRole(ctx.app, owner, 'Kassenführung', 'kasse@example.org'),
    lead: await userWithRole(ctx.app, owner, 'Projektleitung', 'leitung@example.org'),
    reader: await userWithRole(ctx.app, owner, 'Prüfung', 'pruefung@example.org'),
  };
  const row = async (column: 'id' | 'email', value: string) => ctx.db.selectFrom('app_user').select(['id', 'organization_id']).where(column, '=', value).executeTakeFirstOrThrow();
  const users = { owner: me.id as string, staff: (await row('email', 'kasse@example.org')).id, lead: (await row('email', 'leitung@example.org')).id, reader: (await row('email', 'pruefung@example.org')).id };
  return { cookies, users, organizationId: (await row('id', users.owner)).organization_id, as: (who: keyof typeof cookies) => client(ctx.app, { cookie: cookies[who] }) };
}
export type VnOrg = Awaited<ReturnType<typeof vnOrg>>;

export async function setAgentScope(db: Db, organizationId: string, agent_scope: AgentScope) {
  await db.insertInto('vn_settings').values({ organization_id: organizationId, agent_scope }).onConflict((oc) => oc.column('organization_id').doUpdateSet({ agent_scope })).execute();
}

/** A personal token of this person (acts as their agent) and an API key with the role Vorstand, both with all rights. */
export async function agentTokens(o: Pick<VnOrg, 'as'>, who: keyof VnOrg['cookies'] = 'owner') {
  const pat = await o.as(who).post('/personal-tokens', { name: 'Testagent', access: 'write', expiresInDays: 30 });
  if (pat.status !== 201) throw new Error(JSON.stringify(pat.body));
  const role = ((await o.as('owner').get('/roles')).body as { id: string; name: string }[]).find((r) => r.name === 'Vorstand')!;
  const key = await o.as('owner').post('/api-tokens', { name: 'Testschlüssel', roleId: role.id });
  if (key.status !== 201) throw new Error(JSON.stringify(key.body));
  return { agent: pat.body.token as string, apiKey: key.body.token as string };
}

export const addAccess = (db: Db, organizationId: string, userId: string, projectId: string, until: string | null = null) =>
  db.insertInto('project_access').values({ organization_id: organizationId, user_id: userId, project_id: projectId, until }).execute();

export interface LineSpec { label: string; kind?: LineKind; cents: number; source?: LineSource }
export interface ProjectSpec {
  name: string;
  vat?: VatBasis | null;
  funder?: string;
  funderKind?: FunderKind;
  financing?: Financing | null;
  amountCents?: number;
  letterOn?: string;
  /** Confirmed rules, each with the place "Nr. 2". */
  conditions?: { [K in ConditionKey]?: ConditionValue<K> };
  lines: LineSpec[];
}
/** A project with one funding, its notice, confirmed rules and plan version 1. */
export async function addProject(db: Db, organizationId: string, s: ProjectSpec) {
  const own = { organization_id: organizationId };
  const { id: projectId } = await db.insertInto('project').values({ ...own, name: s.name, vat_basis: s.vat === undefined ? 'gross' : s.vat }).returning('id').executeTakeFirstOrThrow();
  const { fundingId, letterId } = await addFunding(db, organizationId, projectId, s);
  const { id: planId } = await db.insertInto('plan_version').values({ ...own, project_id: projectId, version: 1, approved_on: s.letterOn ?? '2026-02-10', letter_id: letterId }).returning('id').executeTakeFirstOrThrow();
  const lines: Record<string, string> = {};
  const at = { expense: 0, income: 0 };
  for (const l of s.lines) {
    const kind = l.kind ?? 'expense';
    const { id } = await db.insertInto('budget_line').values({ ...own, project_id: projectId, kind, label: l.label, position: ++at[kind], source: l.source ?? null }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('plan_amount').values({ ...own, plan_version_id: planId, line_id: id, cents: l.cents }).execute();
    lines[l.label] = id;
  }
  return { projectId, fundingId, letterId, planId, lines };
}
export async function addFunding(db: Db, organizationId: string, projectId: string, s: Omit<ProjectSpec, 'name' | 'lines' | 'vat'>) {
  const own = { organization_id: organizationId };
  const { id: fundingId } = await db.insertInto('funding').values({ ...own, project_id: projectId, funder: s.funder ?? 'Bundesamt Beispiel', funder_kind: s.funderKind ?? 'federal', financing: s.financing ?? null, amount_cents: s.amountCents ?? 100_000 }).returning('id').executeTakeFirstOrThrow();
  const { id: letterId } = await db.insertInto('funding_letter').values({ ...own, funding_id: fundingId, kind: 'notice', letter_on: s.letterOn ?? '2026-02-10' }).returning('id').executeTakeFirstOrThrow();
  for (const [key, value] of Object.entries(s.conditions ?? {})) await addCondition(db, organizationId, fundingId, letterId, key as ConditionKey, value);
  return { fundingId, letterId };
}
/** A confirmed rule; it replaces the current one. */
export async function addCondition(db: Db, organizationId: string, fundingId: string, letterId: string | null, key: ConditionKey, value: object) {
  await db.updateTable('funding_condition').set({ replaced_at: new Date() }).where('funding_id', '=', fundingId).where('key', '=', key).where('replaced_at', 'is', null).execute();
  await db.insertInto('funding_condition').values({ organization_id: organizationId, funding_id: fundingId, key, value: JSON.stringify(value), ...(letterId ? { letter_id: letterId, place: 'Nr. 2', confirmed_at: new Date() } : {}) }).execute();
}

export interface ReceiptSpec extends Partial<Omit<Insertable<ReceiptTable>, 'organization_id'>> {
  amount_cents: number;
  shares?: { projectId: string; lineId: string; cents: number; basis?: Basis; shareBp?: number }[];
}
/** A receipt as it stands in the tables; `state: 'counted'` is refused by the database when it may not count. */
export async function addReceipt(db: Db, organizationId: string, { shares = [], state = 'open', ...r }: ReceiptSpec) {
  return db.transaction().execute(async (tx) => {
    const { id } = await tx.insertInto('receipt').values({ ...r, organization_id: organizationId, ...(state === 'left_out' ? { state } : {}) }).returning('id').executeTakeFirstOrThrow();
    if (shares.length) await tx.insertInto('allocation').values(shares.map((s) => ({ organization_id: organizationId, receipt_id: id, project_id: s.projectId, line_id: s.lineId, cents: s.cents, basis: s.basis ?? 'gross', share_bp: s.shareBp ?? null }))).execute();
    if (state === 'counted') await tx.updateTable('receipt').set({ state }).where('id', '=', id).execute();
    return id;
  });
}

export type ReceiptNo = 'R01' | 'R02' | 'R03' | 'R04' | 'R05' | 'R06' | 'R07' | 'R08' | 'R09' | 'R10';
type LineNo = 'B1' | 'B2' | 'B3' | 'S1' | 'S2';
/** The ten receipts of the sample list; `counts` after the import (step 1). */
export const EXAMPLE_RECEIPTS: Record<ReceiptNo, { paidOn: string | null; invoiceOn: string; payee: string; reason: string; cents: number; shares: Partial<Record<LineNo, number>>; counts: boolean }> = {
  R01: { paidOn: '2026-03-15', invoiceOn: '2026-03-15', payee: 'Käthe Müster', reason: 'Gehalt März mit Abgaben', cents: 300_000, shares: { B1: 300_000 }, counts: true },
  R02: { paidOn: '2026-04-15', invoiceOn: '2026-04-15', payee: 'Käthe Müster', reason: 'Gehalt April mit Abgaben', cents: 310_000, shares: { B1: 310_000 }, counts: true },
  R03: { paidOn: '2026-05-20', invoiceOn: '2026-05-12', payee: 'Jörg Beispiel', reason: 'Honorar Workshopleitung', cents: 238_000, shares: { B2: 238_000 }, counts: true },
  R04: { paidOn: '2026-06-12', invoiceOn: '2026-06-02', payee: 'Bühnentechnik Muster GmbH', reason: 'Miete Tonanlage', cents: 119_000, shares: { B3: 35_700, S1: 83_300 }, counts: true },
  R05: { paidOn: '2026-07-01', invoiceOn: '2026-06-25', payee: 'Druckhaus Muster GmbH', reason: 'Plakate', cents: 33_333, shares: { B3: 11_111, S2: 22_222 }, counts: true },
  R06: { paidOn: '2026-06-28', invoiceOn: '2026-06-28', payee: 'Papier Probe e. K.', reason: 'Bürobedarf', cents: 8_990, shares: { B3: 8_990, S2: 4_500 }, counts: false },
  R07: { paidOn: null, invoiceOn: '2026-07-10', payee: 'Zeltverleih Fiktiv', reason: 'Pavillon', cents: 24_000, shares: { S1: 24_000 }, counts: false },
  R08: { paidOn: '2027-01-15', invoiceOn: '2026-12-20', payee: 'Druckhaus Muster GmbH', reason: 'Dokumentation', cents: 15_000, shares: { B3: 15_000 }, counts: false },
  R09: { paidOn: '2026-07-02', invoiceOn: '2026-07-02', payee: 'Bühnentechnik Muster GmbH', reason: 'Gutschrift Tonanlage', cents: -11_900, shares: { B3: -3_570, S1: -8_330 }, counts: true },
  R10: { paidOn: '2026-07-01', invoiceOn: '2026-06-25', payee: 'Druckhaus Muster GmbH', reason: 'Plakate Sommerfest', cents: 33_333, shares: { S2: 10_000 }, counts: false },
};
/** Counted cents per line after each step, by hand (design §8). */
export const EXAMPLE_COUNTED = { 1: { B1: 610_000, B2: 238_000, B3: 43_241, S1: 74_970, S2: 22_222 }, 2: { B1: 610_000, B2: 238_000, B3: 52_231, S1: 98_970, S2: 22_222 } } as const;

/**
 * Both grants with their receipts and income. `step: 2` = the four open receipts are decided: R06 only Bund, R07 paid on
 * 14.07.2026, R08 and R10 left out. `proofs` = every receipt has a proof of payment, else only R03, R04 and R09.
 */
export async function addExample(db: Db, organizationId: string, { step = 1, proofs = false }: { step?: 1 | 2; proofs?: boolean } = {}) {
  const own = { organization_id: organizationId };
  const bund = await addProject(db, organizationId, {
    name: 'Offene Bühne', funder: 'Bundesamt Beispiel', funderKind: 'federal', financing: 'share', amountCents: 720_000, letterOn: '2026-02-10',
    conditions: { period: { from: '2026-03-01', to: '2026-12-31' }, overrun: { rule: 'percent', percent: 20 }, proof_due: { months: 6, count: 'month_end' }, spend: { procedure: 'request', weeks: 6 }, retention: { years: 5 } },
    lines: [{ label: '1 Personal', cents: 600_000 }, { label: '2 Honorare', cents: 200_000 }, { label: '3 Sachkosten', cents: 100_000 }, { label: 'Zuwendung', kind: 'income', cents: 720_000, source: 'grant' }, { label: 'Eigenmittel', kind: 'income', cents: 180_000, source: 'own' }],
  });
  const stadt = await addProject(db, organizationId, {
    name: 'Sommerfest', funder: 'Stadt Musterau', funderKind: 'municipal', financing: null, amountCents: 150_000, letterOn: '2026-04-20', conditions: { period: { from: '2026-05-01', to: '2026-08-31' } },
    lines: [{ label: '1 Technik', cents: 150_000 }, { label: '2 Werbung', cents: 50_000 }, { label: 'Zuwendung', kind: 'income', cents: 150_000, source: 'grant' }, { label: 'Eigenmittel', kind: 'income', cents: 50_000, source: 'own' }],
  });
  const lines = { B1: bund.lines['1 Personal']!, B2: bund.lines['2 Honorare']!, B3: bund.lines['3 Sachkosten']!, S1: stadt.lines['1 Technik']!, S2: stadt.lines['2 Werbung']! };
  const receipts = {} as Record<ReceiptNo, string>;
  for (const [no, r] of Object.entries(EXAMPLE_RECEIPTS) as [ReceiptNo, (typeof EXAMPLE_RECEIPTS)[ReceiptNo]][]) {
    const decided = step === 2;
    const left = decided && (no === 'R08' || no === 'R10');
    const shares = decided && no === 'R06' ? { B3: 8_990 } : r.shares;
    receipts[no] = await addReceipt(db, organizationId, {
      own_no: no, kind: no === 'R01' || no === 'R02' ? 'staff' : 'bill', payee: r.payee, reason: r.reason, invoice_on: r.invoiceOn, paid_on: decided && no === 'R07' ? '2026-07-14' : r.paidOn, amount_cents: r.cents,
      payment_proof: ['R03', 'R04', 'R09'].includes(no) ? 'statement' : proofs ? 'paper' : null, credit_of: no === 'R09' ? receipts.R04 : null,
      state: left ? 'left_out' : r.counts || decided ? 'counted' : 'open', left_out_reason: left ? 'Wird nicht abgerechnet' : null,
      shares: (Object.entries(shares) as [LineNo, number][]).map(([l, cents]) => ({ projectId: l[0] === 'B' ? bund.projectId : stadt.projectId, lineId: lines[l], cents })),
    });
  }
  const income = async (lineId: string, receivedOn: string, cents: number, payer: string, fundingId: string | null) =>
    (await db.insertInto('income').values({ ...own, project_id: bund.projectId, line_id: lineId, funding_id: fundingId, received_on: receivedOn, cents, payer, reason: fundingId ? 'Auszahlung' : 'Eigenmittel des Vereins' }).returning('id').executeTakeFirstOrThrow()).id;
  const incomes = {
    march: await income(bund.lines.Zuwendung!, '2026-03-10', 300_000, 'Bundesamt Beispiel', bund.fundingId),
    june: await income(bund.lines.Zuwendung!, '2026-06-01', 420_000, 'Bundesamt Beispiel', bund.fundingId),
    own: await income(bund.lines.Eigenmittel!, '2026-06-01', 180_000, 'Kulturverein Musterau e. V.', null),
  };
  return { organizationId, bund, stadt, lines, receipts, incomes };
}
export type Example = Awaited<ReturnType<typeof addExample>>;
