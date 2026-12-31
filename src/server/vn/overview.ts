import { budgetOf, type OverviewGrants } from '../../shared/vn/budget.ts';
import { deadlinePath, deadlinesOf, dueSoon, lacksFunder, type Deadline } from '../../shared/vn/deadlines.ts';
import type { ProjectFacts } from '../../shared/vn/facts.ts';
import type { GrantCounts } from '../../shared/auth.ts';
import type { Db } from '../db.ts';
import { can, type Actor } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { inScope, projectScope } from './access.ts';
import { projectFacts } from './projectFacts.ts';
import { openPoints } from './projects.ts';

/** Rows of the overview and counts of the navigation (lane l5). */

/** The nearest day first, rows without a day last. */
export const byDay = (a: Deadline, b: Deadline) => (a.on ?? '9999').localeCompare(b.on ?? '9999') || a.project.localeCompare(b.project, 'de') || (a.funder ?? '').localeCompare(b.funder ?? '', 'de');

/**
 * The facts of every project the person reaches, by name.
 * shortcut: about eight small queries per project; one grouped query when an organisation has hundreds of projects.
 */
export async function factsInScope(db: Db, actor: Actor): Promise<ProjectFacts[]> {
  const scope = await projectScope(db, actor);
  const projects = await db.selectFrom('project').select('id').where('organization_id', '=', actor.organizationId).orderBy('name').orderBy('id').execute();
  const out: ProjectFacts[] = [];
  for (const p of projects) if (inScope(scope, p.id)) out.push(await projectFacts(db, actor.organizationId, p.id));
  return out;
}

/** Counts for GET /overview/counts; null = no right to grants at all. Only projects the person reaches. */
export async function grantCounts(db: Db, actor: Actor): Promise<GrantCounts | null> {
  if (!can(actor, 'own_grants', 'read')) return null;
  const scope = await projectScope(db, actor);
  const facts = await factsInScope(db, actor);
  const today = await orgToday(db, actor.organizationId);
  const open = await db.selectFrom('receipt as r').leftJoin('allocation as a', 'a.receipt_id', 'r.id').select(['r.id', 'r.created_by', 'a.project_id']).where('r.organization_id', '=', actor.organizationId).where('r.state', '=', 'open').execute();
  const mine = new Set(open.filter((r) => scope.all || (r.project_id ? inScope(scope, r.project_id) : r.created_by === actor.userId)).map((r) => r.id));
  return { projects: facts.length, openReceipts: mine.size, deadlines: facts.flatMap((f) => deadlinesOf(f, today)).filter((d) => dueSoon(d, today) || lacksFunder(d)).length };
}

/** What is due first, then open points per project, then every project with its amounts. */
export async function overviewOf(db: Db, actor: Actor): Promise<OverviewGrants> {
  const today = await orgToday(db, actor.organizationId);
  const projects: OverviewGrants['projects'] = [];
  const due: Deadline[] = [];
  for (const f of await factsInScope(db, actor)) {
    const b = budgetOf(f, today);
    due.push(...deadlinesOf(f, today).filter((d) => dueSoon(d, today) || lacksFunder(d)));
    projects.push({
      projectId: f.id, name: f.name, funders: f.fundings.map((x) => x.funder), approvedCents: b.approvedCents, countedCents: b.countedCents, openCents: b.openCents, restCents: b.restCents, points: await openPoints(db, actor.organizationId, f.id, today),
      shifts: b.shifts.map(({ fundingId, funder, state, missing }) => ({ fundingId, funder, state, missing })),
    });
  }
  return {
    waiting: [
      ...due.sort(byDay).map((d) => ({ kind: 'deadline' as const, projectId: d.projectId, project: d.project, funder: d.funder, deadline: d.kind, on: d.on, count: null, path: deadlinePath(d) })),
      ...projects.filter((p) => p.points).map((p) => ({ kind: 'points' as const, projectId: p.projectId, project: p.name, funder: null, deadline: null, on: null, count: p.points, path: `/offen?foerderung=${p.projectId}` })),
    ],
    projects,
  };
}
