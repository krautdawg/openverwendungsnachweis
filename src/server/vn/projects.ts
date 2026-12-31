import { isDeepStrictEqual } from 'node:util';
import type { Selectable } from 'kysely';
import type { z } from 'zod';
import { normalise } from '../../shared/vn/common.ts';
import { CONDITION_KEYS, CONDITION_VALUES, type ConditionKey } from '../../shared/vn/conditions.ts';
import { deadlinesOf } from '../../shared/vn/deadlines.ts';
import type { ConditionDto, Funding, fundingInput, PlanDto, PlanLineInput, Project, projectInput, ProjectRow, projectQuery } from '../../shared/vn/grants.ts';
import { templateOf } from '../../shared/vn/templates.ts';
import { audit } from '../audit.ts';
import type { FundingConditionTable, FundingTable, Db, ProjectTable } from '../db.ts';
import { versionOf } from '../http/concurrency.ts';
import { notFound, Problem } from '../http/problem.ts';
import { can, type Actor } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { notFuture, projectScope, seesNames } from './access.ts';
import { projectFacts } from './projectFacts.ts';
import { creditsElsewhere, pointsFor, pointsHere } from './receipts.ts';
import { field } from './refusals.ts';

/** Projects, fundings and plans as the API answers them (lane l1). L0 built the reads because every lane's page opens a project first. */

/** Free text can name people: agents that may not read names get none of it. */
const freeText = (actor: Actor, text: string | null) => (seesNames(actor) ? text : null);

export const fundingDto = (f: Selectable<FundingTable>, actor: Actor): Funding => ({
  id: f.id, projectId: f.project_id, funder: f.funder, funderKind: f.funder_kind, reference: f.reference, financing: f.financing, amountCents: f.amount_cents, duties: freeText(actor, f.duties), updatedAt: f.updated_at.toISOString(), version: versionOf(f.updated_at),
});

/** The caller has opened the project (openProject), so whoever holds a write right may write in it. */
export async function projectDto(db: Db, actor: Actor, p: Selectable<ProjectTable>, reopened: Project['reopened'] = []): Promise<Project> {
  const fundings = await db.selectFrom('funding').selectAll().where('project_id', '=', p.id).orderBy('id').execute();
  return {
    id: p.id, name: p.name, vatBasis: p.vat_basis, completedOn: p.completed_on, note: freeText(actor, p.note), fundings: fundings.map((f) => fundingDto(f, actor)),
    mayWrite: can(actor, 'grants', 'write') || can(actor, 'own_grants', 'write'), mayManage: can(actor, 'grants', 'write'), updatedAt: p.updated_at.toISOString(), version: versionOf(p.updated_at), reopened,
  };
}

/** How many receipts of the project have at least one open point, credit notes of its receipts that are assigned elsewhere or nowhere included. */
export async function openPoints(db: Db, organizationId: string, projectId: string, today: string): Promise<number> {
  const ids = (await db.selectFrom('allocation').select('receipt_id').distinct().where('project_id', '=', projectId).where('organization_id', '=', organizationId).execute()).map((r) => r.receipt_id);
  const credits = await creditsElsewhere(db, projectId);
  const points = await pointsFor(db, organizationId, [...ids, ...credits], today);
  return ids.filter((id) => points.get(id)!.length).length + credits.filter((id) => pointsHere(points.get(id)!, projectId).length).length;
}

/** The amounts of one project as the list and the overview show them. */
export async function projectRow(db: Db, organizationId: string, id: string, today: string): Promise<ProjectRow> {
  const f = await projectFacts(db, organizationId, id);
  const expense = f.lines.filter((l) => l.kind === 'expense');
  const sum = (of: (l: (typeof expense)[number]) => number) => expense.reduce((n, l) => n + of(l), 0);
  const approved = f.plan ? sum((l) => l.approvedCents ?? 0) : null;
  const counted = sum((l) => l.countedCents);
  const next = deadlinesOf(f, today).filter((d) => d.on && d.on >= today).sort((a, b) => a.on!.localeCompare(b.on!))[0];
  return {
    id, name: f.name, funders: f.fundings.map((x) => x.funder), approvedCents: approved, countedCents: counted, openCents: sum((l) => l.openCents), restCents: approved === null ? null : approved - counted,
    points: await openPoints(db, organizationId, id, today), nextDeadline: next ?? null,
  };
}

/** Projects this person reaches, by name. The cursor is the id of the last row. */
export async function listProjects(db: Db, actor: Actor, q: z.infer<typeof projectQuery>) {
  const scope = await projectScope(db, actor);
  if (!scope.all && !scope.ids.length) return { items: [], nextCursor: null };
  let rows = db.selectFrom('project').select('id').where('organization_id', '=', actor.organizationId).orderBy('name').orderBy('id');
  if (!scope.all) rows = rows.where('id', 'in', scope.ids);
  if (q.search) {
    const like = `%${q.search.replace(/[\\%_]/g, '\\$&')}%`;
    rows = rows.where((eb) => eb.or([eb('name', 'ilike', like), eb('id', 'in', eb.selectFrom('funding').select('project_id').where((e) => e.or([e('funder', 'ilike', like), e('reference', 'ilike', like)])))]));
  }
  // shortcut: sums are worked out per project (about ten small queries each); one grouped query when a page of 50 gets slow.
  const ids = (await rows.execute()).map((r) => r.id);
  const from = q.cursor ? ids.indexOf(q.cursor) + 1 : 0;
  const today = await orgToday(db, actor.organizationId);
  const items: ProjectRow[] = [];
  for (const id of ids.slice(from, from + q.limit)) items.push(await projectRow(db, actor.organizationId, id, today));
  return { items, nextCursor: from + q.limit < ids.length ? items.at(-1)!.id : null };
}

/** Every version of the plan with its lines, the newest first. */
export async function plansOf(db: Db, actor: Actor, projectId: string): Promise<PlanDto[]> {
  const plans = await db.selectFrom('plan_version').selectAll().where('project_id', '=', projectId).orderBy('version', 'desc').execute();
  if (!plans.length) return [];
  const ids = plans.map((p) => p.id);
  const amounts = await db.selectFrom('plan_amount as a').innerJoin('budget_line as l', 'l.id', 'a.line_id').select(['a.plan_version_id', 'a.cents', 'l.id', 'l.kind', 'l.label', 'l.position', 'l.source'])
    .where('a.plan_version_id', 'in', ids).orderBy('l.kind').orderBy('l.position').orderBy('l.id').execute();
  const frozen = new Set((await db.selectFrom('proof').select('plan_version_id').where('plan_version_id', 'in', ids).where('frozen_at', 'is not', null).execute()).map((p) => p.plan_version_id));
  return plans.map((p) => ({
    id: p.id, projectId, version: p.version, approvedOn: p.approved_on, letterId: p.letter_id, note: freeText(actor, p.note), fixed: frozen.has(p.id),
    lines: amounts.filter((a) => a.plan_version_id === p.id).map((a) => ({ id: a.id, kind: a.kind, label: a.label, position: a.position, source: a.source, cents: a.cents })),
  }));
}

// ---------- Writing: rules ----------

const org = (actor: Actor) => ({ organization_id: actor.organizationId });

/** A value of the caller, checked for its rule. */
export function checkedValue(key: ConditionKey, value: unknown): Record<string, unknown> {
  const r = CONDITION_VALUES[key].safeParse(value);
  if (r.success) return r.data;
  // Our own sentences stay; what zod says about types and unions helps nobody who fills in a form.
  const errors = r.error.issues.map((i) => ({ field: ['value', ...i.path].join('.'), message: i.code === 'custom' || i.code === 'invalid_format' ? i.message : 'Dieser Wert passt nicht zu dieser Regel.' }));
  throw new Problem(422, 'invalid', 'Diese Angabe passt nicht.', undefined, { errors });
}

/** A letter a rule rests on has to belong to the same funding. */
export async function letterOfFunding(db: Db, fundingId: string, letterId: string, name = 'letterId') {
  const l = await db.selectFrom('funding_letter').select(['id', 'letter_on']).where('id', '=', letterId).where('funding_id', '=', fundingId).executeTakeFirst();
  if (!l) throw field(name, 'Dieses Schreiben gehört nicht zu dieser Förderung.');
  return l;
}

type Source = { letterId?: string | null; place?: string | null; template?: string | null; confirmed: boolean };
/**
 * Puts a value in the place of the current one, which stays readable. Two people at once: the second insert meets
 * condition_current and answers `condition-changed`. Answers the old row, or null when nothing changed.
 */
export async function replaceCondition(trx: Db, actor: Actor, fundingId: string, key: ConditionKey, value: Record<string, unknown>, s: Source): Promise<{ before: Selectable<FundingConditionTable> | undefined } | null> {
  const before = await trx.selectFrom('funding_condition').selectAll().where('funding_id', '=', fundingId).where('key', '=', key).where('replaced_at', 'is', null).executeTakeFirst();
  const same = before && isDeepStrictEqual(before.value, value);
  // A value from a template that a person did not change still comes from it.
  const next = { letter_id: s.letterId ?? null, place: s.place ?? null, template: s.template ?? (same ? before.template : null) };
  if (same && !!before.confirmed_at === s.confirmed && before.letter_id === next.letter_id && before.place === next.place && before.template === next.template) return null;
  if (before) await trx.updateTable('funding_condition').set({ replaced_at: new Date() }).where('id', '=', before.id).where('replaced_at', 'is', null).execute();
  if (before && key === 'period' && !same) {
    // A reason answers one day against one bound. When the letter moves that bound, somebody has to look again.
    const [old, now] = [before.value, value] as { from: string; to: string }[];
    await trx.deleteFrom('receipt_reason as x').using('receipt as r').whereRef('r.id', '=', 'x.receipt_id').where('x.funding_id', '=', fundingId).where((eb) => eb.not(eb.or([
      ...(old!.from === now!.from ? [eb('r.paid_on', '<', old!.from)] : []), ...(old!.to === now!.to ? [eb('r.paid_on', '>', old!.to)] : []),
    ]))).execute();
  }
  await trx.insertInto('funding_condition').values({
    ...org(actor), funding_id: fundingId, key, value: JSON.stringify(value), ...next, created_by: actor.userId, ...(s.confirmed ? { confirmed_at: new Date(), confirmed_by: actor.userId } : {}),
  }).execute();
  return { before };
}

/** Fills every rule without a confirmed value. The values prove nothing until a person compared them; the payout procedure is never filled in. */
export async function fillTemplate(trx: Db, actor: Actor, fundingId: string, key: string) {
  const t = templateOf(key);
  if (!t) throw field('key', 'Diese Vorlage gibt es nicht.');
  const kept = new Set((await trx.selectFrom('funding_condition').select('key').where('funding_id', '=', fundingId).where('replaced_at', 'is', null).where('confirmed_at', 'is not', null).execute()).map((c) => c.key));
  const filled: string[] = [];
  for (const [k, v] of Object.entries(t.values) as [ConditionKey, { value: Record<string, unknown>; place: string }][]) {
    if (!kept.has(k) && (await replaceCondition(trx, actor, fundingId, k, v.value, { place: v.place, template: t.key, confirmed: false }))) filled.push(k);
  }
  if (filled.length) await audit(trx, actor.organizationId, actor, { action: 'condition.template', entityType: 'funding', entityId: fundingId, diff: { template: [null, t.key], filled: [null, filled] } });
}

/** One entry per rule, and the replaced ones on request, newest first. Who confirmed is a name: agents see it only in the scope "names". */
export async function conditionListOf(db: Db, actor: Actor, fundingId: string, history = false) {
  const rows = await db.selectFrom('funding_condition as c').leftJoin('funding_letter as l', 'l.id', 'c.letter_id').leftJoin('app_user as u', 'u.id', 'c.confirmed_by')
    .selectAll('c').select(['l.letter_on', 'u.name as confirmed_name']).where('c.funding_id', '=', fundingId).orderBy('c.replaced_at', 'desc').orderBy('c.id', 'desc').execute();
  const dto = (c: (typeof rows)[number]): ConditionDto => ({
    key: c.key, state: c.confirmed_at ? 'confirmed' : 'unconfirmed', value: c.value, letterId: c.letter_id, letterOn: c.letter_on, place: c.place, template: c.template,
    confirmedAt: c.confirmed_at?.toISOString() ?? null, confirmedBy: seesNames(actor) ? c.confirmed_name : null, replacedAt: c.replaced_at?.toISOString() ?? null,
  });
  return {
    fundingId,
    conditions: CONDITION_KEYS.map((key): ConditionDto => {
      const c = rows.find((r) => r.key === key && !r.replaced_at);
      return c ? dto(c) : { key, state: 'missing', value: null, letterId: null, letterOn: null, place: null, template: null, confirmedAt: null, confirmedBy: null, replacedAt: null };
    }),
    history: history ? rows.filter((r) => r.replaced_at).map(dto) : [],
  };
}

// ---------- Writing: projects and fundings ----------

/** A funding with the letter that grants it and, as far as known, its confirmed period. The caller settles the project. */
export async function createFunding(trx: Db, actor: Actor, projectId: string, f: z.infer<typeof projectInput>['funding'], letterOn: string, period?: z.infer<typeof fundingInput>['period']) {
  const row = await trx.insertInto('funding').values({ ...org(actor), project_id: projectId, funder: f.funder, funder_kind: f.funderKind, reference: f.reference ?? null, financing: f.financing ?? null, amount_cents: f.amountCents, duties: f.duties ?? null }).returningAll().executeTakeFirstOrThrow();
  const letter = await trx.insertInto('funding_letter').values({ ...org(actor), funding_id: row.id, kind: 'notice', letter_on: letterOn }).returning('id').executeTakeFirstOrThrow();
  if (period) await replaceCondition(trx, actor, row.id, 'period', { from: period.from, to: period.to }, { letterId: letter.id, place: period.place, confirmed: true });
  await audit(trx, actor.organizationId, actor, { action: 'funding.created', entityType: 'funding', entityId: row.id, diff: { projectId: [null, projectId], funder: [null, row.funder], amountCents: [null, row.amount_cents], letterOn: [null, letterOn], period: [null, period ?? null] } });
  return { row, letterId: letter.id };
}

/** Papers of deleted letters. */
export async function dropFiles(trx: Db, ids: readonly (string | null)[]) {
  const files = ids.filter((x): x is string => !!x);
  if (files.length) await trx.deleteFrom('file').where('id', 'in', files).where('purpose', '=', 'grants').execute();
}

// ---------- Writing: plan ----------

/** A plan may rest on a letter of any funder of the project. */
export async function letterOfProject(db: Db, projectId: string, letterId: string) {
  const l = await db.selectFrom('funding_letter as l').innerJoin('funding as f', 'f.id', 'l.funding_id').select('l.id').where('l.id', '=', letterId).where('f.project_id', '=', projectId).executeTakeFirst();
  if (!l) throw field('letterId', 'Dieses Schreiben gehört nicht zu diesem Vorhaben.');
}

/**
 * Writes the lines of one version. Lines live in the project and are shared by its versions: one with an id, or with the
 * name of an existing one, stays that line. In the newest version a line with receipts or income cannot be left out, or
 * its receipts would have no plan.
 */
export async function writePlanLines(trx: Db, actor: Actor, projectId: string, planId: string, lines: readonly PlanLineInput[], newest: boolean) {
  const existing = await trx.selectFrom('budget_line').selectAll().where('project_id', '=', projectId).orderBy('position').orderBy('id').execute();
  const name = (l: { kind: string; label: string }) => `${l.kind}:${normalise(l.label)}`;
  const at = { expense: 0, income: 0 };
  const plan = lines.map((l, i) => {
    const old = l.id ? existing.find((e) => e.id === l.id) : existing.find((e) => name(e) === name(l) && !lines.some((x) => x.id === e.id));
    if (l.id && !old) throw notFound('Position');
    if (old && old.kind !== l.kind) throw field(`lines.${i}.kind`, 'Eine Position bleibt bei den Ausgaben oder bei den Einnahmen.');
    return { ...l, i, old, position: ++at[l.kind], source: l.source === undefined ? (old?.source ?? null) : l.source };
  });
  const rest = existing.filter((e) => !plan.some((l) => l.old?.id === e.id));
  for (const l of plan) {
    if (plan.some((x) => x.i < l.i && (name(x) === name(l) || (l.old && x.old?.id === l.old.id))) || rest.some((e) => name(e) === name(l))) throw field(`lines.${l.i}.label`, 'Diese Position steht schon da.');
  }
  if (newest && rest.length) {
    const ids = rest.map((e) => e.id);
    const used = new Set([
      ...(await trx.selectFrom('allocation').select('line_id').where('line_id', 'in', ids).execute()), ...(await trx.selectFrom('income').select('line_id').where('line_id', 'in', ids).execute()),
    ].map((r) => r.line_id));
    const line = rest.find((e) => used.has(e.id));
    if (line) throw new Problem(409, 'line-used', `Zu „${line.label}“ gibt es Belege oder Einnahmen.`, 'Lass die Position im Plan, notfalls mit 0,00 €, oder ordne die Belege vorher um. Es wurde nichts gespeichert.', { lineId: line.id });
  }
  // Two names may change places: every renamed line first gets its id as a name.
  for (const l of plan) if (l.old && l.old.label !== l.label) await trx.updateTable('budget_line').set({ label: l.old.id }).where('id', '=', l.old.id).execute();
  const amounts: { line_id: string; cents: number }[] = [];
  for (const l of plan) {
    const set = { label: l.label, source: l.source, position: l.position };
    const id = l.old?.id ?? (await trx.insertInto('budget_line').values({ ...org(actor), project_id: projectId, kind: l.kind, ...set }).returning('id').executeTakeFirstOrThrow()).id;
    if (l.old && (l.old.label !== l.label || l.old.source !== l.source || l.old.position !== l.position)) await trx.updateTable('budget_line').set(set).where('id', '=', id).execute();
    amounts.push({ line_id: id, cents: l.cents });
  }
  if (newest) for (const e of rest) await trx.updateTable('budget_line').set({ position: Math.min(500, ++at[e.kind]) }).where('id', '=', e.id).execute();
  await trx.deleteFrom('plan_amount').where('plan_version_id', '=', planId).execute();
  await trx.insertInto('plan_amount').values(amounts.map((a) => ({ ...org(actor), plan_version_id: planId, ...a }))).execute();
  // A line that no version holds any more and nobody uses goes away.
  if (rest.length) {
    await trx.deleteFrom('budget_line').where('id', 'in', rest.map((e) => e.id))
      .where((eb) => eb.not(eb.or([
        eb.exists(eb.selectFrom('plan_amount').select('line_id').whereRef('plan_amount.line_id', '=', 'budget_line.id')),
        eb.exists(eb.selectFrom('allocation').select('line_id').whereRef('allocation.line_id', '=', 'budget_line.id')),
        eb.exists(eb.selectFrom('income').select('line_id').whereRef('income.line_id', '=', 'budget_line.id')),
        eb.exists(eb.selectFrom('proof_row').select('line_id').whereRef('proof_row.line_id', '=', 'budget_line.id')),
      ]))).execute();
  }
}

export async function createPlan(trx: Db, actor: Actor, projectId: string, p: { approvedOn: string; letterId?: string | null; note?: string | null; lines: readonly PlanLineInput[] }) {
  await notFuture(trx, actor, 'approvedOn', p.approvedOn);
  // One new version after the other, or two would take the same number.
  await trx.selectFrom('project').select('id').where('id', '=', projectId).forNoKeyUpdate().execute();
  if (p.letterId) await letterOfProject(trx, projectId, p.letterId);
  const last = await trx.selectFrom('plan_version').select('version').where('project_id', '=', projectId).orderBy('version', 'desc').limit(1).executeTakeFirst();
  const row = await trx.insertInto('plan_version').values({ ...org(actor), project_id: projectId, version: (last?.version ?? 0) + 1, approved_on: p.approvedOn, letter_id: p.letterId ?? null, note: p.note ?? null, created_by: actor.userId }).returning(['id', 'version']).executeTakeFirstOrThrow();
  await writePlanLines(trx, actor, projectId, row.id, p.lines, true);
  await audit(trx, actor.organizationId, actor, { action: 'plan.created', entityType: 'plan_version', entityId: row.id, diff: { projectId: [null, projectId], version: [null, row.version], approvedOn: [null, p.approvedOn], lines: [null, p.lines.map((l) => ({ kind: l.kind, label: l.label, cents: l.cents }))] } });
  return row.id;
}

export const planOf = async (db: Db, actor: Actor, projectId: string, planId: string) => (await plansOf(db, actor, projectId)).find((p) => p.id === planId)!;
