import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import type { UiLang } from '../../../shared/lang.ts';
import { idParams, OFFICE_REASONS } from '../../../shared/vn/common.ts';
import type { Point, PointCode } from '../../../shared/vn/points.ts';
import { allocationsInput, fileParams, fileQuery, leaveOutInput, paperAnswer, paperInput, parseAmount, pointList, pointQuery, reasonInput, reasonParams, reasonQuery, receipt, receiptFilter, receiptInput, receiptList, receiptPatch, receiptQuery, type PointList, type Receipt } from '../../../shared/vn/receiptForms.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db, ReceiptTable } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { acceptRawBytes, bytesOf, uploadName } from '../../http/upload.ts';
import { msg } from '../../lang/index.ts';
import { can, isAgent, type Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';
import { hidesStaff, inScope, openProject, openReceipt, openRow, projectScope, requireOffice, seesNames, type ProjectScope } from '../../vn/access.ts';
import { figuresOf } from '../../vn/figures.ts';
import { storeGrantFile } from '../../vn/files.ts';
import { assertNotInProof, auditReceipt, confirmDraft, decideReason, inOneGo, leaveOut, pointsFor, pointsHere, removeReceipt, saveReceipt } from '../../vn/receipts.ts';
import { field } from '../../vn/refusals.ts';

/** Receipts, their shares, files and open points (design §2, lane l2). Everything that changes one goes through vn/receipts.ts. */
const tags = ['receipts'];
type Row = Selectable<ReceiptTable>;
type Filter = z.infer<z.ZodObject<typeof receiptFilter>>;
const NOBODY = '00000000-0000-0000-0000-000000000000';

/** Whoever may not see single salaries may not write one either: a changed kind or a credit note would lay it open. */
function assertStaff(actor: Actor, ...kinds: (string | undefined)[]) {
  if (kinds.includes('staff') && hidesStaff(actor)) throw new Problem(403, 'staff-hidden', 'Personalkosten erfasst und ändert nur, wer sie einzeln sehen darf.', 'Wende Dich an die Kassenführung.');
}

/** The receipts a person reaches, as in openReceipt: with a share in a project of theirs, or without any share and entered by them. */
function reachable(db: Db, actor: Actor, scope: ProjectScope) {
  const q = db.selectFrom('receipt as r').where('r.organization_id', '=', actor.organizationId);
  if (scope.all) return q;
  return q.where((eb) => eb.or([
    eb.exists(eb.selectFrom('allocation as a').select('a.id').whereRef('a.receipt_id', '=', 'r.id').where('a.project_id', 'in', scope.ids.length ? scope.ids : [NOBODY])),
    eb.and([eb.not(eb.exists(eb.selectFrom('allocation as a').select('a.id').whereRef('a.receipt_id', '=', 'r.id'))), eb('r.created_by', '=', actor.userId ?? NOBODY)]),
  ]));
}

/** What a person may read of the points: nothing about projects they do not reach, and no number of a twin they may not open. */
async function visiblePoints(db: Db, actor: Actor, scope: ProjectScope, all: Map<string, Point[]>) {
  const hides = hidesStaff(actor);
  const out = new Map<string, Point[]>();
  for (const [id, points] of all) {
    const own: Point[] = [];
    for (const p of points) {
      if (p.projectId && !inScope(scope, p.projectId)) continue;
      const twin = p.code === 'duplicate' && (hides || !scope.all) ? await openReceipt(db, actor, String(p.facts.receiptId)).catch(() => null) : undefined;
      own.push(twin === null || (twin?.kind === 'staff' && hides) ? { ...p, facts: {} } : p);
    }
    out.set(id, own);
  }
  return out;
}

/** Receipts as this person may read them, in the order of `rows`. */
async function dtosOf(db: Db, actor: Actor, rows: readonly Row[]): Promise<Receipt[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const scope = await projectScope(db, actor);
  const writes = !isAgent(actor) && can(actor, 'own_grants', 'write') ? await projectScope(db, actor, 'write') : null;
  const points = await visiblePoints(db, actor, scope, await pointsFor(db, actor.organizationId, ids, await orgToday(db, actor.organizationId)));
  const shares = await db.selectFrom('allocation as a').innerJoin('budget_line as l', 'l.id', 'a.line_id').innerJoin('project as p', 'p.id', 'a.project_id')
    .select(['a.id', 'a.receipt_id', 'a.project_id as projectId', 'p.name as project', 'a.line_id as lineId', 'l.label as line', 'a.basis', 'a.cents', 'a.share_bp as shareBp']).where('a.receipt_id', 'in', ids).orderBy('a.id').execute();
  const reasons = await db.selectFrom('receipt_reason as x').leftJoin('funding as f', 'f.id', 'x.funding_id').select(['x.receipt_id', 'x.rule', 'x.funding_id as fundingId', 'f.funder', 'f.project_id as projectId', 'x.reason']).where('x.receipt_id', 'in', ids).orderBy('x.id').execute();
  const files = await db.selectFrom('receipt_file as rf').innerJoin('file as f', 'f.id', 'rf.file_id').select(['rf.receipt_id', 'f.id', 'f.name', 'rf.role', 'f.size_bytes as sizeBytes']).where('rf.receipt_id', 'in', ids).orderBy('f.created_at').orderBy('f.id').execute();
  const proofs = await db.selectFrom('proof_row as x').innerJoin('proof as p', 'p.id', 'x.proof_id').innerJoin('funding as f', 'f.id', 'p.funding_id').select(['x.receipt_id', 'p.id', 'f.project_id as projectId']).distinct()
    .where('x.receipt_id', 'in', ids).where('p.frozen_at', 'is not', null).where('p.reopened_at', 'is', null).orderBy('p.id').execute();
  const hides = hidesStaff(actor);
  return rows.map((r) => {
    const all = shares.filter((s) => s.receipt_id === r.id);
    const own = all.filter((s) => inScope(scope, s.projectId)).map(({ receipt_id: _, ...s }) => s);
    const base = { id: r.id, kind: r.kind, state: r.state, agentDraft: r.agent_draft, updatedAt: r.updated_at.toISOString(), version: versionOf(r.updated_at) };
    if (r.kind === 'staff' && hides) {
      return {
        ...base, withheld: 'staff', ownNo: null, payee: null, reason: null, invoiceNo: null, invoiceOn: null, serviceFrom: null, serviceTo: null, paidOn: null, amountCents: null, netCents: null, invoiceCents: null, creditOf: null, paymentProof: null,
        objectCount: null, objectPlace: null, objectUntil: null, splitNote: null, note: null, leftOutReason: null, allocations: own.map((s) => ({ ...s, cents: 0, shareBp: null })), elsewhereCents: 0, points: [], reasons: [], files: [], proofs: [], mayWrite: false,
      };
    }
    return {
      ...base, withheld: null, ownNo: r.own_no, payee: r.payee, reason: r.reason, invoiceNo: r.invoice_no, invoiceOn: r.invoice_on, serviceFrom: r.service_from, serviceTo: r.service_to, paidOn: r.paid_on, amountCents: r.amount_cents, netCents: r.net_cents,
      invoiceCents: r.invoice_cents, creditOf: r.credit_of, paymentProof: r.payment_proof, objectCount: r.object_count, objectPlace: r.object_place, objectUntil: r.object_until, splitNote: r.split_note, note: r.note, leftOutReason: r.left_out_reason,
      allocations: own, elsewhereCents: all.reduce((n, s) => (inScope(scope, s.projectId) ? n : n + s.cents), 0), points: points.get(r.id) ?? [],
      reasons: reasons.filter((x) => x.receipt_id === r.id && (!x.projectId || inScope(scope, x.projectId))).map(({ rule, fundingId, funder, reason }) => ({ rule, fundingId, funder, reason })),
      files: files.filter((f) => f.receipt_id === r.id).map(({ receipt_id: _, ...f }) => f), proofs: proofs.filter((p) => p.receipt_id === r.id && inScope(scope, p.projectId)).map(({ id, projectId }) => ({ id, projectId })),
      mayWrite: !!writes && all.every((s) => inScope(writes, s.projectId)),
    };
  });
}
const dtoOf = async (db: Db, actor: Actor, id: string) => (await dtosOf(db, actor, [await db.selectFrom('receipt').selectAll().where('id', '=', id).executeTakeFirstOrThrow()]))[0]!;

/**
 * The receipts of a filter, the latest payment first, those without a day before them.
 * shortcut: ids and totals of the whole filter are worked out per request; one grouped query when a list passes some 10,000 receipts.
 */
async function matching(db: Db, actor: Actor, f: Filter) {
  const scope = await projectScope(db, actor);
  if (f.projectId) await openProject(db, actor, f.projectId);
  if (f.lineId) await openRow(db, actor, 'budget_line', f.lineId);
  let q = reachable(db, actor, scope).select(['r.id', 'r.state', 'r.amount_cents']);
  if (f.state) q = q.where('r.state', '=', f.state);
  if (f.from) q = q.where('r.paid_on', '>=', f.from);
  if (f.to) q = q.where('r.paid_on', '<=', f.to);
  if (f.projectId || f.lineId) {
    q = q.where((eb) => {
      let a = eb.selectFrom('allocation as x').select('x.id').whereRef('x.receipt_id', '=', 'r.id');
      if (f.projectId) a = a.where('x.project_id', '=', f.projectId);
      if (f.lineId) a = a.where('x.line_id', '=', f.lineId);
      return eb.exists(a);
    });
  }
  if (f.search) {
    const like = `%${f.search.replace(/[\\%_]/g, '\\$&')}%`;
    const cents = parseAmount(f.search);
    q = q.where((eb) => eb.or([...(['r.own_no', 'r.payee', 'r.reason', 'r.invoice_no'] as const).map((c) => eb(c, 'ilike', like)), ...(cents === null ? [] : [eb('r.amount_cents', 'in', [cents, -cents])])]));
  }
  // A search or a day that hits a salary would tell its name, day or amount to someone who may not see it.
  if (hidesStaff(actor) && (f.search || f.from || f.to || f.point)) q = q.where('r.kind', '<>', 'staff');
  let rows = await q.orderBy('r.paid_on', (o) => o.desc().nullsFirst()).orderBy('r.id', 'desc').execute();
  if (f.point) {
    const points = await visiblePoints(db, actor, scope, await pointsFor(db, actor.organizationId, rows.map((r) => r.id), await orgToday(db, actor.organizationId)));
    rows = rows.filter((r) => points.get(r.id)!.some((p) => p.code === f.point));
  }
  const projects = f.projectId ? [f.projectId] : scope.all ? (await db.selectFrom('project').select('id').where('organization_id', '=', actor.organizationId).execute()).map((p) => p.id) : scope.ids;
  const ids = new Set(rows.map((r) => r.id));
  let countedCents = 0;
  for (const p of rows.some((r) => r.state === 'counted') ? projects : []) for (const x of (await figuresOf(db, p)).rows) if (x.receiptId && ids.has(x.receiptId) && (!f.lineId || x.lineId === f.lineId)) countedCents += x.cents;
  // In one project what is reserved there; over all of them the whole payments, those without a line too.
  const open = rows.filter((r) => r.state === 'open');
  let openCents = 0;
  if (!f.projectId && !f.lineId) openCents = open.reduce((n, r) => n + r.amount_cents, 0);
  else if (open.length) {
    let s = db.selectFrom('allocation').select((eb) => eb.fn.sum<string | null>('cents').as('sum')).where('receipt_id', 'in', open.map((r) => r.id));
    if (f.projectId) s = s.where('project_id', '=', f.projectId);
    if (f.lineId) s = s.where('line_id', '=', f.lineId);
    openCents = Number((await s.executeTakeFirstOrThrow()).sum ?? 0);
  }
  return { ids: [...ids], countedCents, openCents };
}
async function rowsOf(db: Db, ids: readonly string[]) {
  const rows = new Map((ids.length ? await db.selectFrom('receipt').selectAll().where('id', 'in', [...ids]).execute() : []).map((r) => [r.id, r]));
  return ids.flatMap((id) => rows.get(id) ?? []);
}

/** Receipts with open points, by project; a split one stands in each project a point concerns. */
async function openList(db: Db, actor: Actor, projectId: string | undefined): Promise<PointList> {
  const scope = await projectScope(db, actor);
  if (projectId) await openProject(db, actor, projectId);
  const rows = await reachable(db, actor, scope).selectAll('r').where('r.state', '<>', 'left_out').orderBy(sql`r.paid_on`, (o) => o.asc().nullsLast()).orderBy('r.id').execute();
  const points = await visiblePoints(db, actor, scope, await pointsFor(db, actor.organizationId, rows.map((r) => r.id), await orgToday(db, actor.organizationId)));
  const shares = rows.length ? await db.selectFrom('allocation as a').innerJoin('project as p', 'p.id', 'a.project_id').select(['a.receipt_id', 'p.id', 'p.name']).distinct().where('a.receipt_id', 'in', rows.map((r) => r.id)).orderBy('p.name').orderBy('p.id').execute() : [];
  const about = [...new Set([...points.values()].flat().flatMap((p) => p.projectId ?? []))];
  const names = about.length ? await db.selectFrom('project').select(['id', 'name']).where('id', 'in', about).orderBy('name').orderBy('id').execute() : [];
  const groups = new Map<string | null, PointList['projects'][number]>();
  const counts = new Map<string, PointList['counts'][number]>();
  for (const r of rows) {
    const all = points.get(r.id)!;
    const own = shares.filter((s) => s.receipt_id === r.id && inScope(scope, s.id));
    // A credit note also stands in the project whose share it does not pay back.
    const short = names.filter((n) => all.some((x) => x.projectId === n.id) && !own.some((s) => s.id === n.id));
    for (const p of [...(own.length ? own : [{ id: null, name: null }]), ...short]) {
      if (projectId && p.id !== projectId) continue;
      const here = short.some((n) => n.id === p.id) ? pointsHere(all, p.id!) : all.filter((x) => !x.projectId || x.projectId === p.id);
      if (!here.length) continue;
      for (const code of new Set(here.map((x) => x.code))) {
        const key = `${p.id} ${code}`;
        counts.set(key, { projectId: p.id, code, receipts: (counts.get(key)?.receipts ?? 0) + 1 });
      }
      const hidden = r.kind === 'staff' && hidesStaff(actor);
      // A draft is looked at as a whole first; else the order of pointsOf, in which what keeps it from counting comes first.
      const solve: PointCode = here.some((x) => x.code === 'agent') ? 'agent' : here[0]!.code;
      if (!groups.has(p.id)) groups.set(p.id, { projectId: p.id, project: p.name, receipts: [] });
      groups.get(p.id)!.receipts.push(hidden
        ? { id: r.id, withheld: 'staff', ownNo: null, payee: null, reason: null, paidOn: null, amountCents: null, points: [], solve }
        : { id: r.id, withheld: null, ownNo: r.own_no, payee: r.payee, reason: r.reason, paidOn: r.paid_on, amountCents: r.amount_cents, points: here, solve });
    }
  }
  return { projects: seesNames(actor) ? [...groups.values()].sort((a, b) => (a.project === null ? -1 : b.project === null ? 1 : a.project.localeCompare(b.project, 'de'))) : [], counts: [...counts.values()] };
}

/** Text with the guard against formulas; amounts as numbers with a comma, as a German spreadsheet reads them. */
const cell = (v: string | null) => {
  const s = v && /^[=+\-@\t\r]/.test(v) ? `'${v}` : (v ?? '');
  return /[";\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const money = (c: number | null) => (c === null ? '' : `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)},${String(Math.abs(c) % 100).padStart(2, '0')}`);
/** One row per share. The payment stands only in the first row of its receipt, so that every column adds up. */
function csvOf(items: readonly Receipt[], f: Filter, lang: UiLang) {
  const t = (key: Parameters<typeof msg>[1]) => msg(lang, key);
  const head = (['no', 'kind', 'state', 'paidOn', 'payee', 'reason', 'invoiceNo', 'invoiceOn', 'payment', 'net', 'project', 'line', 'share', 'basis', 'key', 'proof', 'reasons', 'left'] as const).map((k) => t(`receipts.csv.${k}`));
  const lines = items.flatMap((r) => {
    const shares = [
      ...r.allocations.filter((a) => (!f.projectId || a.projectId === f.projectId) && (!f.lineId || a.lineId === f.lineId)).map((a) => [cell(a.project), cell(a.line), r.withheld ? '' : money(a.cents), t(a.basis === 'net' ? 'receipts.csv.net_' : 'receipts.csv.gross')]),
      ...(r.elsewhereCents && !f.projectId && !f.lineId ? [[t('receipts.csv.elsewhere'), '', money(r.elsewhereCents), '']] : []),
    ];
    return (shares.length ? shares : [['', '', '', '']]).map((s, i) => [
      cell(r.ownNo), t(`receipts.csv.${r.kind}`), t(`receipts.csv.${r.state}`), r.paidOn ?? '', cell(r.withheld ? t('receipts.csv.withheld') : r.payee), cell(r.reason), cell(r.invoiceNo), r.invoiceOn ?? '', i ? '' : money(r.amountCents), i ? '' : money(r.netCents),
      ...s, cell(r.splitNote), r.paymentProof ? t(`receipts.csv.${r.paymentProof}`) : '', cell(r.reasons.map((x) => x.reason).join(' / ')), cell(r.leftOutReason),
    ].join(';'));
  });
  return Buffer.from(`\ufeff${[head.join(';'), ...lines].join('\r\n')}\r\n`, 'utf8');
}

export const receiptsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  acceptRawBytes(app);

  /** One change to one receipt this person may write, in one transaction; answers the receipt as it is then. */
  const change = (req: FastifyRequest, id: string, work: (trx: Db, actor: Actor, row: Row) => Promise<unknown>) => {
    const actor = requireActor(req);
    return inOneGo(db, async (trx) => {
      const row = await openReceipt(trx, actor, id, 'write');
      assertStaff(actor, row.kind);
      await work(trx, actor, row);
      return dtoOf(trx, actor, id);
    });
  };
  /** Compares If-Match with the row while it is locked. */
  const match = async (trx: Db, req: FastifyRequest, id: string) => assertIfMatch(req, versionOf((await trx.selectFrom('receipt').select('updated_at').where('id', '=', id).forNoKeyUpdate().executeTakeFirstOrThrow()).updated_at));
  const checkCredit = async (trx: Db, actor: Actor, id: string | null | undefined) => { if (id) assertStaff(actor, (await openReceipt(trx, actor, id)).kind); };

  app.get('/receipts', { schema: { tags, summary: 'Belege mit Aufteilung und offenen Punkten', querystring: receiptQuery, response: { 200: receiptList } } }, async (req) => {
    const actor = requireActor(req);
    const { cursor, limit, ...filter } = req.query;
    const m = await matching(db, actor, filter);
    const from = cursor ? m.ids.indexOf(cursor) + 1 : 0;
    const ids = m.ids.slice(from, from + limit);
    return { items: await dtosOf(db, actor, await rowsOf(db, ids)), nextCursor: from + limit < m.ids.length ? ids.at(-1)! : null, total: m.ids.length, countedCents: m.countedCents, openCents: m.openCents };
  });

  app.post('/receipts', { schema: { tags, summary: 'Beleg erfassen, auch unvollständig; von einem Agenten als Entwurf', body: receiptInput, response: { 201: receipt } } }, async (req, reply) => {
    const actor = requireActor(req);
    await projectScope(db, actor, 'write');
    const { allocations, ...fields } = req.body;
    assertStaff(actor, fields.kind);
    const made = await inOneGo(db, async (trx) => {
      await checkCredit(trx, actor, fields.creditOf);
      const { row } = await saveReceipt(trx, actor, { fields, shares: allocations, agentDraft: isAgent(actor) });
      return dtoOf(trx, actor, row.id);
    });
    setETag(reply, made.version);
    return reply.status(201).send(made);
  });

  app.get('/receipts/:id', { schema: { tags, summary: 'Ein Beleg', params: idParams, response: { 200: receipt } } }, async (req, reply) => {
    const actor = requireActor(req);
    const r = (await dtosOf(db, actor, [await openReceipt(db, actor, req.params.id)]))[0]!;
    setETag(reply, r.version);
    return r;
  });

  app.patch('/receipts/:id', { schema: { tags, summary: 'Beleg ändern (If-Match)', params: idParams, body: receiptPatch, response: { 200: receipt } } }, async (req, reply) => {
    const { allocations, ...fields } = req.body;
    const r = await change(req, req.params.id, async (trx, actor, row) => {
      await match(trx, req, row.id);
      assertStaff(actor, fields.kind);
      if (fields.creditOf !== row.credit_of) await checkCredit(trx, actor, fields.creditOf);
      if (fields.paymentProof === null && row.payment_proof) {
        await assertNotInProof(trx, { receiptId: row.id });
        if (row.payment_proof === 'file') throw field('paymentProof', 'Der Nachweis liegt als Datei vor. Entferne die Datei, wenn sie nicht stimmt.');
      }
      await saveReceipt(trx, actor, { id: row.id, fields, shares: allocations });
    });
    setETag(reply, r.version);
    return r;
  });

  app.delete('/receipts/:id', { schema: { tags, summary: 'Beleg löschen, solange er in keinem Nachweis steht', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    await inOneGo(db, async (trx) => {
      assertStaff(actor, (await openReceipt(trx, actor, req.params.id, 'write')).kind);
      await removeReceipt(trx, actor, req.params.id);
    });
    return reply.status(204).send(null);
  });

  app.put('/receipts/:id/allocations', { schema: { tags, summary: 'Aufteilung ersetzen (If-Match): die ganze Liste, nicht nur einen Teil', params: idParams, body: allocationsInput, response: { 200: receipt } } }, (req) =>
    change(req, req.params.id, async (trx, actor, row) => {
      // The list replaces all shares: without the check the second of two people would wipe out the first one's without a word.
      await match(trx, req, row.id);
      await saveReceipt(trx, actor, { id: row.id, fields: { splitNote: req.body.splitNote }, shares: req.body.allocations });
    }));

  app.post('/receipts/:id/confirm', { schema: { tags, summary: 'Entwurf eines Agenten übernehmen', params: idParams, body: z.object({}).optional(), response: { 200: receipt } } }, (req) => change(req, req.params.id, (trx, actor, row) => confirmDraft(trx, actor, row.id)));

  app.post('/receipts/:id/leave-out', { schema: { tags, summary: 'Beleg mit einem Grund weglassen', params: idParams, body: leaveOutInput, response: { 200: receipt } } }, (req) => change(req, req.params.id, (trx, actor, row) => leaveOut(trx, actor, row.id, req.body.reason)));

  app.post('/receipts/:id/restore', { schema: { tags, summary: 'Weggelassenen Beleg zurückholen', params: idParams, body: z.object({}).optional(), response: { 200: receipt } } }, (req) => change(req, req.params.id, (trx, actor, row) => leaveOut(trx, actor, row.id, null)));

  app.put('/receipts/:id/reasons/:rule', { schema: { tags, summary: 'Begründen, warum der Beleg trotzdem zählt', params: reasonParams, body: reasonInput, response: { 200: receipt } } }, async (req) => {
    if (OFFICE_REASONS.includes(req.params.rule)) requireOffice(requireActor(req));
    return change(req, req.params.id, (trx, actor, row) => decideReason(trx, actor, row.id, req.params.rule, req.body.fundingId ?? null, req.body.reason));
  });

  app.delete('/receipts/:id/reasons/:rule', { schema: { tags, summary: 'Begründung zurücknehmen', params: reasonParams, querystring: reasonQuery, response: { 200: receipt } } }, async (req) => {
    if (OFFICE_REASONS.includes(req.params.rule)) requireOffice(requireActor(req));
    return change(req, req.params.id, (trx, actor, row) => decideReason(trx, actor, row.id, req.params.rule, req.query.fundingId ?? null, null));
  });

  app.post('/receipts/:id/files', { schema: { tags, summary: 'Rechnung oder Zahlungsnachweis ablegen (Rohbytes, Name in X-File-Name)', params: idParams, querystring: fileQuery, response: { 201: receipt } } }, async (req, reply) => {
    const { role } = req.query;
    const answer = await change(req, req.params.id, async (trx, actor, row) => {
      const file = await storeGrantFile(trx, actor, { name: uploadName(req, undefined), bytes: bytesOf(req.body) });
      await trx.insertInto('receipt_file').values({ organization_id: actor.organizationId, receipt_id: row.id, file_id: file.id, role }).execute();
      await auditReceipt(trx, actor, 'receipt.file_added', row.id, row.kind === 'staff', { [role]: [null, file.name] });
      if (role === 'payment') await saveReceipt(trx, actor, { id: row.id, fields: { paymentProof: 'file' } });
    });
    return reply.status(201).send(answer);
  });

  app.delete('/receipts/:id/files/:fileId', { schema: { tags, summary: 'Datei von einem Beleg entfernen', params: fileParams, response: { 204: z.null() } } }, async (req, reply) => {
    await change(req, req.params.id, async (trx, actor, row) => {
      const link = await trx.selectFrom('receipt_file as rf').innerJoin('file as f', 'f.id', 'rf.file_id').select(['f.id', 'f.name', 'rf.role']).where('rf.receipt_id', '=', row.id).where('rf.file_id', '=', req.params.fileId).executeTakeFirst();
      if (!link) throw notFound('Datei');
      await assertNotInProof(trx, { receiptId: row.id });
      await trx.deleteFrom('receipt_file').where('receipt_id', '=', row.id).where('file_id', '=', link.id).execute();
      if (!(await trx.selectFrom('receipt_file').select('file_id').where('file_id', '=', link.id).executeTakeFirst())) await trx.deleteFrom('file').where('id', '=', link.id).execute();
      await auditReceipt(trx, actor, 'receipt.file_removed', row.id, row.kind === 'staff', { [link.role]: [link.name, null] });
      const proof = await trx.selectFrom('receipt_file').select('file_id').where('receipt_id', '=', row.id).where('role', '=', 'payment').executeTakeFirst();
      if (row.payment_proof === 'file' && !proof) await saveReceipt(trx, actor, { id: row.id, fields: { paymentProof: null } });
    });
    return reply.status(204).send(null);
  });

  app.post('/receipts/payment-proof', { schema: { tags, summary: 'Bei mehreren Belegen eintragen, dass der Zahlungsnachweis auf Papier vorliegt', body: paperInput, response: { 200: paperAnswer } } }, async (req) => {
    const actor = requireActor(req);
    await projectScope(db, actor, 'write');
    return inOneGo(db, async (trx) => {
      let changed = 0;
      for (const id of [...new Set(req.body.ids)].sort()) {
        const row = await openReceipt(trx, actor, id, 'write');
        assertStaff(actor, row.kind);
        // A file or a statement says more than a mark: it stays.
        if (row.payment_proof) continue;
        await saveReceipt(trx, actor, { id, fields: { paymentProof: 'paper' } });
        changed++;
      }
      return { changed };
    });
  });

  app.get('/points', { schema: { tags, summary: 'Offene Punkte je Vorhaben', querystring: pointQuery, response: { 200: pointList } } }, (req) => openList(db, requireActor(req), req.query.projectId));

  app.get('/receipts.csv', { schema: { tags, summary: 'Belegliste als CSV; die Ausgabe wird protokolliert', querystring: z.object(receiptFilter) } }, async (req, reply) => {
    const actor = requireActor(req);
    const m = await matching(db, actor, req.query);
    const items = await dtosOf(db, actor, await rowsOf(db, m.ids));
    // The names of the filters only: a search word can be a person's name.
    await audit(db, actor.organizationId, actor, { action: 'receipt.exported', entityType: 'receipt', diff: { receipts: items.length, filter: Object.keys(req.query) } });
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="belege-${await orgToday(db, actor.organizationId)}.csv"`).header('cache-control', 'private, no-store').send(csvOf(items, req.query, req.uiLang));
  });
};
