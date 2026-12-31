import { sql, type Selectable, type Updateable } from 'kysely';
import { fits, overCents } from '../../shared/vn/cap.ts';
import { normalise, type Basis, type PaymentProof, type ReasonRule, type ReceiptKind } from '../../shared/vn/common.ts';
import { counts, pointsOf, type OtherReceipt, type Point, type PointParent } from '../../shared/vn/points.ts';
import { splitCents } from '../../shared/vn/split.ts';
import { audit } from '../audit.ts';
import type { AllocationTable, Db, ReceiptTable } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import type { Actor } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { inScope, openReceipt, projectScope } from './access.ts';
import { conditionsOfAll } from './conditions.ts';
import { field, overAllocated } from './refusals.ts';

/**
 * Every write to a receipt goes through here (design §3.1). `saveReceipt` refuses a split above 100 %, `settle` decides
 * what counts, and the database refuses a wrong `counted` at commit. All functions run in the caller's transaction.
 */
type ReceiptRow = Selectable<ReceiptTable>;

/** A transaction that is repeated once when two people block each other (40P01). `fn` must not do anything outside the database. */
export async function inOneGo<T>(db: Db, fn: (trx: Db) => Promise<T>): Promise<T> {
  try {
    return await db.transaction().execute(fn);
  } catch (err) {
    if ((err as { code?: string }).code !== '40P01') throw err;
    return db.transaction().execute(fn);
  }
}

// ---------- Points ----------

/** The open points of these receipts as the data stand now. */
export async function pointsFor(db: Db, organizationId: string, ids: readonly string[], today: string): Promise<Map<string, Point[]>> {
  const out = new Map<string, Point[]>();
  if (!ids.length) return out;
  const rows = await db.selectFrom('receipt').selectAll().where('organization_id', '=', organizationId).where('id', 'in', [...ids]).execute();
  if (!rows.length) return out;
  const all = rows.map((r) => r.id);
  const parentIds = rows.map((r) => r.credit_of).filter((x): x is string => !!x);
  const dated = rows.filter((r) => r.paid_on !== null);
  const [shares, reasons, parents, same, siblings] = [
    await db.selectFrom('allocation').selectAll().where('receipt_id', 'in', [...all, ...parentIds]).orderBy('id').execute(),
    await db.selectFrom('receipt_reason').select(['receipt_id', 'rule', 'funding_id']).where('receipt_id', 'in', all).execute(),
    parentIds.length ? await db.selectFrom('receipt').selectAll().where('id', 'in', parentIds).where('state', '<>', 'left_out').execute() : [],
    // Day and amount as values, not as a join: with old statistics the planner compares every receipt with every other.
    dated.length ? await db.selectFrom('receipt').select(['id', 'state', 'own_no as ownNo', 'payee', 'amount_cents as amountCents', 'paid_on as paidOn']).where('organization_id', '=', organizationId).where('state', '<>', 'left_out')
      .where((eb) => eb(eb.refTuple('paid_on', 'amount_cents'), 'in', dated.map((r) => eb.tuple(r.paid_on, r.amount_cents)))).orderBy('id').execute() : [],
    (await sql<OtherReceipt & { of: string }>`select r.id as "of", s.id, s.own_no as "ownNo", s.payee, s.amount_cents as "amountCents", s.paid_on as "paidOn"
      from receipt r join receipt s on s.organization_id = r.organization_id and s.id <> r.id and s.state <> 'left_out'
        and trim(regexp_replace(lower(normalize(s.invoice_no, nfkc)), '\\s+', ' ', 'g')) = trim(regexp_replace(lower(normalize(r.invoice_no, nfkc)), '\\s+', ' ', 'g'))
      where r.id in (${sql.join(all)}) and r.invoice_cents is not null`.execute(db)).rows,
  ];
  const projectIds = [...new Set(shares.map((s) => s.project_id))];
  const projects = projectIds.length ? await db.selectFrom('project').select(['id', 'vat_basis as vatBasis']).where('id', 'in', projectIds).execute() : [];
  const fundings = projectIds.length ? await db.selectFrom('funding').select(['id', 'project_id', 'funder']).where('project_id', 'in', projectIds).orderBy('id').execute() : [];
  const conditions = await conditionsOfAll(db, fundings.map((f) => f.id));
  const periods = fundings.map((f) => {
    const c = conditions.get(f.id)!.period;
    return { id: f.id, projectId: f.project_id, funder: f.funder, period: c.state === 'confirmed' ? c.value : null };
  });
  const sharesOf = (id: string) => shares.filter((s) => s.receipt_id === id).map((s) => ({ projectId: s.project_id, basis: s.basis, cents: s.cents }));
  for (const r of rows) {
    const p = parents.find((x) => x.id === r.credit_of);
    const parent: PointParent | null = p ? { id: p.id, ownNo: p.own_no, amountCents: p.amount_cents, netCents: p.net_cents, shares: sharesOf(p.id) } : null;
    out.set(r.id, pointsOf(
      {
        id: r.id, kind: r.kind, payee: r.payee, reason: r.reason, invoiceNo: r.invoice_no, paidOn: r.paid_on, amountCents: r.amount_cents, netCents: r.net_cents, invoiceCents: r.invoice_cents, paymentProof: r.payment_proof,
        state: r.state, agentDraft: r.agent_draft, reasons: reasons.filter((x) => x.receipt_id === r.id).map((x) => ({ rule: x.rule, fundingId: x.funding_id })),
      },
      sharesOf(r.id), projects, periods, same.filter((t) => t.paidOn === r.paid_on && t.amountCents === r.amount_cents), parent, siblings.filter((s) => s.of === r.id), today,
    ));
  }
  return out;
}

/** Credit notes, not left out, of receipts with a share in this project that have no share here themselves: their money is missing in its figures. */
export async function creditsElsewhere(db: Db, projectId: string): Promise<string[]> {
  const here = (id: 'c.id' | 'p.id') => sql<boolean>`exists (select 1 from allocation a where a.receipt_id = ${sql.ref(id)} and a.project_id = ${projectId}::uuid)`;
  return (await db.selectFrom('receipt as c').innerJoin('receipt as p', 'p.id', 'c.credit_of').select('c.id').where('c.state', '<>', 'left_out').where('p.state', '<>', 'left_out').where(here('p.id')).where(sql<boolean>`not ${here('c.id')}`).orderBy('c.id').execute()).map((r) => r.id);
}
/** What of a receipt's points concerns this project when the receipt has no share in it. */
export const pointsHere = (points: readonly Point[], projectId: string) => points.filter((p) => p.projectId === projectId || p.code === 'unassigned');

// ---------- Settling ----------

/** Two receipts with the same day and amount are checked one after the other, or neither would see its twin. */
async function lockKeys(trx: Db, organizationId: string, keys: readonly { paid_on: string | null; amount_cents: number }[]) {
  const names = [...new Set(keys.filter((k) => k.paid_on).map((k) => `vn:twin:${organizationId}:${k.paid_on}:${k.amount_cents}`))].sort();
  for (const n of names) await sql`select pg_advisory_xact_lock(hashtextextended(${n}, 0))`.execute(trx);
}

/** Receipts with the same payee, day and amount: what happens to one can make the others count or not. */
async function twinsOf(trx: Db, organizationId: string, of: readonly Pick<ReceiptRow, 'id' | 'payee' | 'paid_on' | 'amount_cents'>[]) {
  const out: string[] = [];
  for (const r of of) {
    if (!r.paid_on || !r.payee) continue;
    const same = await trx.selectFrom('receipt').select(['id', 'payee']).where('organization_id', '=', organizationId).where('paid_on', '=', r.paid_on).where('amount_cents', '=', r.amount_cents).where('id', '<>', r.id).execute();
    out.push(...same.filter((s) => normalise(s.payee) === normalise(r.payee)).map((s) => s.id));
  }
  return out;
}

export interface Settled { id: string; from: 'open' | 'counted'; to: 'open' | 'counted'; ownNo: string | null; kind: ReceiptKind; codes: Point['code'][] }

/**
 * Decides for these receipts, and those they could be a duplicate of, whether they count, and writes the state. Never touches a receipt that was
 * left out. Refuses with `in-proof` when a receipt of a frozen proof would open. Answers which ones changed.
 */
export async function settle(trx: Db, organizationId: string, ids: readonly string[]): Promise<Settled[]> {
  if (!ids.length) return [];
  const own = await trx.selectFrom('receipt').select(['id', 'payee', 'paid_on', 'amount_cents']).where('organization_id', '=', organizationId).where('id', 'in', [...new Set(ids)]).execute();
  await lockKeys(trx, organizationId, own);
  const wanted = [...new Set([...own.map((r) => r.id), ...(await twinsOf(trx, organizationId, own))])].sort();
  if (!wanted.length) return [];
  const rows = await trx.selectFrom('receipt').select(['id', 'state', 'own_no', 'kind']).where('id', 'in', wanted).orderBy('id').forNoKeyUpdate().execute();
  await trx.selectFrom('project').select('id').where('id', 'in', trx.selectFrom('allocation').select('project_id').where('receipt_id', 'in', wanted)).orderBy('id').forShare().execute();
  const today = await orgToday(trx, organizationId);
  const out = new Map<string, Settled>();
  // Until nothing moves: which of two equal receipts counts depends on whether the other one does.
  for (let moved = true; moved;) {
    moved = false;
    const points = await pointsFor(trx, organizationId, wanted, today);
    for (const r of rows) {
      if (r.state === 'left_out') continue;
      const to = counts(points.get(r.id)!) ? 'counted' : 'open';
      if (to === r.state) continue;
      await assertNotInProof(trx, { receiptId: r.id });
      await trx.updateTable('receipt').set({ state: to }).where('id', '=', r.id).execute();
      out.set(r.id, { id: r.id, from: r.state, to, ownNo: r.own_no, kind: r.kind, codes: points.get(r.id)!.filter((p) => p.class === 'A').map((p) => p.code) });
      r.state = to;
      moved = true;
    }
  }
  return [...out.values()];
}

/** After a change to a project, one of its fundings or its periods: every receipt with a share there. `reopened` names those that no longer count. */
export async function settleProject(trx: Db, organizationId: string, projectId: string) {
  const ids = (await trx.selectFrom('allocation').select('receipt_id').distinct().where('project_id', '=', projectId).where('organization_id', '=', organizationId).execute()).map((r) => r.receipt_id);
  const changed = await settle(trx, organizationId, ids);
  return { changed, reopened: changed.filter((c) => c.to === 'open').map((c) => ({ receiptId: c.id, ownNo: c.ownNo, codes: c.codes })) };
}

/** Receipts paid on a day that was in the future when they were entered: on that day they become payments (index.ts, hourly). */
export async function settleDue(db: Db) {
  const orgs = await db.selectFrom('receipt').select('organization_id').distinct().where('state', '=', 'open').where('paid_on', 'is not', null).execute();
  let n = 0;
  for (const { organization_id: org } of orgs) {
    const today = await orgToday(db, org);
    const due = await db.selectFrom('receipt').select('id').where('organization_id', '=', org).where('state', '=', 'open').where('paid_on', '<=', today).orderBy('id').execute();
    // One by one: a receipt that cannot be settled must not hold up the others.
    for (const { id } of due) n += (await inOneGo(db, (trx) => settle(trx, org, [id]))).length;
  }
  return n;
}

// ---------- Frozen proofs ----------

/** The frozen proofs a receipt or income stands in and that are not being corrected. */
export async function proofsWith(db: Db, of: { receiptId: string } | { incomeId: string }, projectId?: string) {
  let q = db.selectFrom('proof_row as r').innerJoin('proof as p', 'p.id', 'r.proof_id').innerJoin('funding as f', 'f.id', 'p.funding_id').innerJoin('project as v', 'v.id', 'f.project_id')
    .select(['p.id', 'f.id as fundingId', 'v.id as projectId', 'v.name as project', 'f.funder', 'p.kind', 'p.version']).distinct().where('p.frozen_at', 'is not', null).where('p.reopened_at', 'is', null);
  q = 'receiptId' in of ? q.where('r.receipt_id', '=', of.receiptId) : q.where('r.income_id', '=', of.incomeId);
  return (projectId ? q.where('v.id', '=', projectId) : q).orderBy('p.id').execute();
}

export async function assertNotInProof(db: Db, of: { receiptId: string } | { incomeId: string }, projectId?: string) {
  const proofs = await proofsWith(db, of, projectId);
  // Only ids and kinds: the names of projects someone may not know stay out of the answer.
  if (proofs.length) throw new Problem(409, 'in-proof', 'Das steht in einem festgeschriebenen Nachweis.', 'Beginne dort zuerst eine Korrektur, dann kannst Du es ändern.', { proofs: proofs.map((p) => ({ id: p.id, projectId: p.projectId, fundingId: p.fundingId, kind: p.kind, version: p.version })) });
}

// ---------- Writing ----------

export interface ReceiptFields {
  ownNo: string | null;
  kind: ReceiptKind;
  payee: string | null;
  reason: string | null;
  invoiceNo: string | null;
  invoiceOn: string | null;
  serviceFrom: string | null;
  serviceTo: string | null;
  paidOn: string | null;
  amountCents: number;
  netCents: number | null;
  invoiceCents: number | null;
  creditOf: string | null;
  paymentProof: PaymentProof | null;
  objectCount: number | null;
  objectPlace: string | null;
  objectUntil: string | null;
  splitNote: string | null;
  note: string | null;
}
const COLUMN: { [K in keyof ReceiptFields]: keyof Updateable<ReceiptTable> & string } = {
  ownNo: 'own_no', kind: 'kind', payee: 'payee', reason: 'reason', invoiceNo: 'invoice_no', invoiceOn: 'invoice_on', serviceFrom: 'service_from', serviceTo: 'service_to', paidOn: 'paid_on', amountCents: 'amount_cents', netCents: 'net_cents',
  invoiceCents: 'invoice_cents', creditOf: 'credit_of', paymentProof: 'payment_proof', objectCount: 'object_count', objectPlace: 'object_place', objectUntil: 'object_until', splitNote: 'split_note', note: 'note',
};
/** What a frozen proof copies: these fields change only after a correction was started. */
const IN_PROOF: (keyof ReceiptFields)[] = ['payee', 'reason', 'ownNo', 'invoiceNo', 'invoiceOn', 'paidOn', 'amountCents', 'netCents', 'invoiceCents', 'kind'];
/** A reason was given for these: when one of them changes, it no longer holds. */
const UNDER_REASON: (keyof ReceiptFields)[] = ['amountCents', 'paidOn', 'payee', 'invoiceNo'];

/** A share as a person enters it: an amount, or a part in hundredths of a percent of the gross or net amount. */
export type ShareInput = { lineId: string; basis: Basis } & ({ cents: number; shareBp?: undefined } | { shareBp: number; cents?: undefined });
type ShareRow = Pick<Selectable<AllocationTable>, 'line_id' | 'project_id' | 'basis' | 'cents' | 'share_bp'>;

/** Turns the shares into cents. Parts of the same basis are split together, so that 100 % give the whole amount. */
async function sharesToRows(trx: Db, actor: Actor, shares: readonly ShareInput[], amountCents: number, netCents: number | null): Promise<ShareRow[]> {
  if (new Set(shares.map((s) => s.lineId)).size !== shares.length) throw field('allocations', 'Jede Position kommt höchstens einmal vor.');
  const lines = shares.length ? await trx.selectFrom('budget_line').select(['id', 'project_id', 'kind']).where('organization_id', '=', actor.organizationId).where('id', 'in', shares.map((s) => s.lineId)).execute() : [];
  const scope = await projectScope(trx, actor, 'write');
  const out: ShareRow[] = shares.map((s) => {
    const line = lines.find((l) => l.id === s.lineId);
    if (!line || !inScope(scope, line.project_id)) throw notFound('Position');
    if (line.kind !== 'expense') throw field('allocations', 'Ein Beleg gehört zu einer Position für Ausgaben.');
    return { line_id: s.lineId, project_id: line.project_id, basis: s.basis, cents: s.cents ?? 0, share_bp: s.shareBp ?? null };
  });
  for (const basis of ['gross', 'net'] as const) {
    const parts = out.filter((s) => s.basis === basis && s.share_bp !== null);
    if (!parts.length) continue;
    const total = basis === 'gross' ? amountCents : netCents;
    if (total === null) throw field('netCents', 'Für einen Netto-Anteil fehlt der Nettobetrag des Belegs.');
    const bp = parts.map((s) => s.share_bp!);
    if (bp.reduce((a, b) => a + b, 0) > 10_000) {
      const wanted = parts.map((s) => ({ basis, cents: Math.round((Math.abs(total) * s.share_bp!) / 10_000) }));
      throw overAllocated(Math.max(1, overCents(wanted, amountCents, netCents, basis)), basis);
    }
    splitCents(BigInt(total), bp).forEach((c, i) => { parts[i]!.cents = Number(c); });
  }
  if (out.some((s) => s.cents === 0)) throw field('allocations', 'Ein Anteil ergibt 0,00 €. Lass die Position weg, oder gib mehr an.');
  return out;
}

export interface SaveReceipt {
  /** Without an id a new receipt is made. */
  id?: string;
  /** Only the fields that change; `amountCents` is needed for a new one. */
  fields: Partial<ReceiptFields>;
  /** The whole set of shares; left out = as it is. */
  shares?: readonly ShareInput[];
  /** An agent entered it: it stays open until a person confirms it. */
  agentDraft?: boolean;
  importedFrom?: { runId: string; row: number };
  /** Only for the import: the file is a fact, so a split above 100 % is stored as an open receipt with the point `over`. */
  allowExcess?: boolean;
}
export interface SavedReceipt { row: ReceiptRow; points: Point[]; changed: Settled[] }

/**
 * Creates or changes one receipt with its shares and settles it. The caller has checked that the actor may write it
 * (openReceipt) and, for a change, the If-Match. Answers the row as it is stored, its points, and which receipts changed their state.
 */
export async function saveReceipt(trx: Db, actor: Actor, s: SaveReceipt): Promise<SavedReceipt> {
  const org = actor.organizationId;
  const before = s.id ? await trx.selectFrom('receipt').selectAll().where('id', '=', s.id).where('organization_id', '=', org).forNoKeyUpdate().executeTakeFirst() : undefined;
  if (s.id && !before) throw notFound('Beleg');
  const set: Record<string, unknown> = {};
  const changedFields: (keyof ReceiptFields)[] = [];
  for (const [k, v] of Object.entries(s.fields) as [keyof ReceiptFields, unknown][]) {
    if (v === undefined || (before && before[COLUMN[k] as keyof ReceiptRow] === v)) continue;
    set[COLUMN[k]] = v;
    changedFields.push(k);
  }
  const amountCents = (set.amount_cents as number | undefined) ?? before?.amount_cents;
  if (amountCents === undefined) throw field('amountCents', 'Pflichtfeld.');
  const netCents = set.net_cents !== undefined ? (set.net_cents as number | null) : (before?.net_cents ?? null);
  if (typeof set.credit_of === 'string') await openReceipt(trx, actor, set.credit_of);
  if (before && changedFields.some((k) => IN_PROOF.includes(k))) await assertNotInProof(trx, { receiptId: before.id });

  // The shares as they were and as they will be; too much is refused before anything is written.
  const old = before ? await trx.selectFrom('allocation').select(['id', 'line_id', 'project_id', 'basis', 'cents', 'share_bp']).where('receipt_id', '=', before.id).orderBy('id').execute() : [];
  const next = s.shares ? await sharesToRows(trx, actor, s.shares, amountCents, netCents) : old;
  if (!s.allowExcess && !fits(next, amountCents, netCents)) {
    const basis: Basis = next.every((a) => a.basis === 'net') ? 'net' : 'gross';
    const over = overCents(next, amountCents, netCents, basis);
    // An excess from an import may stay while other fields change; it never grows.
    if (!before || over > overCents(old, before.amount_cents, before.net_cents, basis)) throw overAllocated(over, basis);
  }

  const wasTwinOf = before ? await twinsOf(trx, org, [before]) : [];
  let id: string;
  if (before) {
    id = before.id;
    await lockKeys(trx, org, [before, { paid_on: (set.paid_on as string | null | undefined) ?? before.paid_on, amount_cents: amountCents }]);
    if (changedFields.some((k) => UNDER_REASON.includes(k))) await trx.deleteFrom('receipt_reason').where('receipt_id', '=', id).execute();
    else if (set.payment_proof) await trx.deleteFrom('receipt_reason').where('receipt_id', '=', id).where('rule', '=', 'payment').execute();
  } else {
    id = (await trx.insertInto('receipt').values({
      ...(set as Partial<ReceiptRow>), organization_id: org, amount_cents: amountCents, agent_draft: s.agentDraft ?? false, import_run_id: s.importedFrom?.runId ?? null, import_row: s.importedFrom?.row ?? null, created_by: actor.userId,
    }).returning('id').executeTakeFirstOrThrow()).id;
  }
  // Only rows that differ are written: an unchanged share may stand in a frozen proof.
  const same = (a: ShareRow, b: ShareRow) => a.line_id === b.line_id && a.basis === b.basis && a.cents === b.cents && a.share_bp === b.share_bp;
  const gone = old.filter((o) => !next.some((n) => same(o, n)));
  const added = next.filter((n) => !old.some((o) => same(o, n)));
  for (const projectId of new Set([...gone, ...added].map((x) => x.project_id))) await assertNotInProof(trx, { receiptId: id }, projectId);
  if (gone.length) await trx.deleteFrom('allocation').where('id', 'in', gone.map((g) => (g as (typeof old)[number]).id)).execute();
  if (added.length) await trx.insertInto('allocation').values(added.map(({ line_id, project_id, basis, cents, share_bp }) => ({ organization_id: org, receipt_id: id, line_id, project_id, basis, cents, share_bp }))).execute();
  const lost = [...new Set(gone.map((g) => g.project_id))].filter((p) => !next.some((n) => n.project_id === p));
  if (lost.length) await trx.deleteFrom('receipt_reason').where('receipt_id', '=', id).where('funding_id', 'in', trx.selectFrom('funding').select('id').where('project_id', 'in', lost)).execute();
  // Shares are part of the version of a receipt (If-Match), so its time moves with them.
  if (before && (changedFields.length || gone.length || added.length)) {
    // With another day, payee, amount or bill it is judged like a new receipt: settle decides afresh, also whether it is now the duplicate of another one.
    const afresh = before.state === 'counted' && (changedFields.some((k) => UNDER_REASON.includes(k)) || set.reason === null);
    await trx.updateTable('receipt').set({ ...set, ...(afresh ? { state: 'open' as const } : {}), updated_at: new Date() }).where('id', '=', id).execute();
  }

  if (!before || changedFields.length || gone.length || added.length) {
    await auditReceipt(trx, actor, before ? 'receipt.updated' : 'receipt.created', id, [before?.kind, (set.kind as ReceiptKind | undefined) ?? before?.kind ?? 'bill'].includes('staff'), {
      ...Object.fromEntries(changedFields.map((k) => [k, [before ? before[COLUMN[k] as keyof ReceiptRow] : null, s.fields[k]]])),
      ...(gone.length || added.length ? { allocations: [old.map(shareForLog), next.map(shareForLog)] } : {}),
    });
  }
  const changed = await settleBecause(trx, actor, id, [id, ...wasTwinOf]);
  return { ...(await readReceipt(trx, org, id)), changed };
}

/** Settles after a step on the receipt `id`. When that makes another receipt count or not, its own log says so and why. */
async function settleBecause(trx: Db, actor: Actor, id: string, ids: readonly string[]) {
  const changed = await settle(trx, actor.organizationId, ids);
  for (const c of changed) if (c.id !== id) await auditReceipt(trx, actor, 'receipt.settled', c.id, c.kind === 'staff', { state: [c.from, c.to], because: [null, id] });
  return changed;
}
const shareForLog = (s: ShareRow) => ({ lineId: s.line_id, basis: s.basis, cents: s.cents });

const readReceipt = async (trx: Db, org: string, id: string) => ({
  row: await trx.selectFrom('receipt').selectAll().where('id', '=', id).executeTakeFirstOrThrow(),
  points: (await pointsFor(trx, org, [id], await orgToday(trx, org))).get(id)!,
});

/** One audit event of a receipt. For staff costs only the names of the fields: the log is read by people who may not see salaries. */
export const auditReceipt = (trx: Db, actor: Actor, action: string, id: string, staff: boolean, diff: Record<string, unknown>) =>
  audit(trx, actor.organizationId, actor, { action, entityType: 'receipt', entityId: id, diff: staff ? { fields: Object.keys(diff) } : diff });

const lockReceipt = async (trx: Db, actor: Actor, id: string) => {
  const r = await trx.selectFrom('receipt').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forNoKeyUpdate().executeTakeFirst();
  if (!r) throw notFound('Beleg');
  await lockKeys(trx, actor.organizationId, [r]);
  return r;
};

/** Leaves a receipt out with a reason, or takes it back (`reason` null). It then counts nowhere, but stays listed. */
export async function leaveOut(trx: Db, actor: Actor, id: string, reason: string | null): Promise<SavedReceipt> {
  const r = await lockReceipt(trx, actor, id);
  if ((r.state === 'left_out') !== (reason !== null) || (reason !== null && reason !== r.left_out_reason)) {
    await assertNotInProof(trx, { receiptId: id });
    await trx.updateTable('receipt').set({ state: reason === null ? 'open' : 'left_out', left_out_reason: reason }).where('id', '=', id).execute();
    await auditReceipt(trx, actor, reason === null ? 'receipt.restored' : 'receipt.left_out', id, r.kind === 'staff', { reason: [r.left_out_reason, reason] });
  }
  const changed = await settleBecause(trx, actor, id, [id, ...(await twinsOf(trx, actor.organizationId, [r]))]);
  return { ...(await readReceipt(trx, actor.organizationId, id)), changed };
}

/** A person's reason why the receipt counts although something is unusual; null takes it away again. `fundingId` only with `period`: another funder may see the same payment differently. */
export async function decideReason(trx: Db, actor: Actor, id: string, rule: ReasonRule, fundingId: string | null, reason: string | null): Promise<SavedReceipt> {
  const r = await lockReceipt(trx, actor, id);
  if ((rule === 'period') !== (fundingId !== null)) throw field('fundingId', 'Zu diesem Grund gehört ein Förderer nur, wenn es um den Zeitraum geht.');
  if (fundingId && !(await trx.selectFrom('allocation as a').innerJoin('funding as f', 'f.project_id', 'a.project_id').select('a.id').where('a.receipt_id', '=', id).where('f.id', '=', fundingId).executeTakeFirst())) throw notFound('Förderung');
  const old = await trx.selectFrom('receipt_reason').select(['id', 'reason']).where('receipt_id', '=', id).where('rule', '=', rule).where('funding_id', fundingId ? '=' : 'is', fundingId).executeTakeFirst();
  if ((old?.reason ?? null) !== reason) {
    if (rule === 'payment') {
      if (reason !== null && r.payment_proof) throw field('reason', 'Für diesen Beleg ist ein Zahlungsnachweis eingetragen.');
      await assertNotInProof(trx, { receiptId: id });
    }
    if (old) await trx.deleteFrom('receipt_reason').where('id', '=', old.id).execute();
    if (reason !== null) await trx.insertInto('receipt_reason').values({ organization_id: actor.organizationId, receipt_id: id, rule, funding_id: fundingId, reason, created_by: actor.userId }).execute();
    // Without the reason it is judged afresh: a receipt that counts is never called a duplicate.
    const afresh = rule === 'duplicate' && reason === null && r.state === 'counted';
    if (afresh) await assertNotInProof(trx, { receiptId: id });
    await trx.updateTable('receipt').set({ updated_at: new Date(), ...(afresh ? { state: 'open' as const } : {}) }).where('id', '=', id).execute();
    await auditReceipt(trx, actor, 'receipt.reason', id, r.kind === 'staff', { [rule]: [old?.reason ?? null, reason] });
  }
  const changed = await settleBecause(trx, actor, id, [id]);
  return { ...(await readReceipt(trx, actor.organizationId, id)), changed };
}

/** A person takes over what an agent entered. */
export async function confirmDraft(trx: Db, actor: Actor, id: string): Promise<SavedReceipt> {
  const r = await lockReceipt(trx, actor, id);
  if (r.agent_draft) {
    await trx.updateTable('receipt').set({ agent_draft: false }).where('id', '=', id).execute();
    await auditReceipt(trx, actor, 'receipt.confirmed', id, r.kind === 'staff', {});
  }
  const changed = await settleBecause(trx, actor, id, [id]);
  return { ...(await readReceipt(trx, actor.organizationId, id)), changed };
}

/** Deletes a receipt that stands in no proof, with its files unless another receipt uses them. */
export async function removeReceipt(trx: Db, actor: Actor, id: string) {
  const r = await lockReceipt(trx, actor, id);
  if (await trx.selectFrom('proof_row').select('id').where('receipt_id', '=', id).executeTakeFirst()) {
    await assertNotInProof(trx, { receiptId: id });
    throw new Problem(409, 'in-proof', 'Das steht in einem eingereichten Nachweis.', 'Löschen geht nicht mehr. Lass den Beleg mit einem Grund weg.', { proofs: [] });
  }
  if (await trx.selectFrom('receipt').select('id').where('credit_of', '=', id).executeTakeFirst()) throw new Problem(409, 'conflict', 'Zu diesem Beleg gehört eine Gutschrift.', 'Lösche zuerst die Gutschrift, oder trenne sie von diesem Beleg.');
  const twins = await twinsOf(trx, actor.organizationId, [r]);
  const files = (await trx.selectFrom('receipt_file').select('file_id').where('receipt_id', '=', id).execute()).map((f) => f.file_id);
  await trx.deleteFrom('receipt').where('id', '=', id).execute();
  if (files.length) await trx.deleteFrom('file').where('id', 'in', files).where('id', 'not in', trx.selectFrom('receipt_file').select('file_id').where('file_id', 'in', files)).execute();
  await auditReceipt(trx, actor, 'receipt.deleted', id, r.kind === 'staff', { ownNo: [r.own_no, null], payee: [r.payee, null], amountCents: [r.amount_cents, null] });
  await settleBecause(trx, actor, id, twins);
}
