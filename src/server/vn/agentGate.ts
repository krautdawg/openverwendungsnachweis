import type { FastifyRequest } from 'fastify';
import type { AgentScope } from '../../shared/vn/common.ts';
import type { Db } from '../db.ts';
import { Problem } from '../http/problem.ts';
import { AGENT_HIDDEN_PATHS, AGENT_NAMES, AGENT_WRITES, isAgent, requirePerson } from '../policy.ts';

export const agentScopeOf = async (db: Db, organizationId: string): Promise<AgentScope> =>
  (await db.selectFrom('vn_settings').select('agent_scope').where('organization_id', '=', organizationId).executeTakeFirst())?.agent_scope ?? 'figures';

/** Routes without data of the organisation: sign-in, tokens, health. */
const NEUTRAL = /^\/api\/v1\/(auth|public|language|health|config|setup|personal-tokens|oauth|operator|unsubscribe|openapi\.json)(\/|$)/;

/** The tags of this product's routes. */
export const VN_TAGS = ['projects', 'receipts', 'budget', 'proofs', 'imports'];
/**
 * What an agent reads in every scope but `off`: projects, rules, plans, sums, deadlines, the number of open points. A read
 * of this product that stands neither here nor in AGENT_NAMES is for a person, so a new route starts closed.
 */
export const AGENT_FIGURES: readonly string[] = [
  'getGrantSettings', 'getProjects', 'getProjectsId', 'getFundingsIdLetters', 'getGrantTemplates', 'getFundingsIdConditions', 'getProjectsIdPlans',
  'getPoints', 'getImports', 'getImportsId', 'getFundingsIdProofs', 'getProofsId', 'getProjectsIdRetention', 'getProjectsIdBudget', 'getDeadlines', 'getFundingsIdPayouts', 'getOverviewGrants',
];

/** Reads outside this product that hold no names. */
const SYSTEM_READS: readonly string[] = ['getOrganization', 'getOverviewCounts', 'getAuthMe'];
/** In the scope `figures` a read is open only when it stands in a list: tasks, persons, messages and whatever comes later can name people. */
export const readsWithoutNames = (operation: string) => AGENT_FIGURES.includes(operation) || SYSTEM_READS.includes(operation);

/**
 * Runs before every API route (app.ts), so no route can forget it: with the scope `off` agents and API keys reach nothing;
 * otherwise they write only what AGENT_WRITES lists, read names and every chassis route only in the scope `names`, and never what AGENT_HIDDEN_PATHS names.
 */
export async function guardAgents(db: Db, req: FastifyRequest) {
  const actor = req.actor;
  const url = req.routeOptions.url;
  if (!actor || !url || !isAgent(actor) || NEUTRAL.test(url)) return;
  actor.agentScope = await agentScopeOf(db, actor.organizationId);
  if (actor.agentScope === 'off') throw new Problem(403, 'agents-disabled', 'Der Zugriff für Agenten ist ausgeschaltet.', 'Der Vorstand kann ihn unter Einstellungen → Fördermittel einschalten.');
  const schema = req.routeOptions.schema as { operationId?: string; tags?: string[] } | undefined;
  const id = schema?.operationId ?? '';
  const path = url.replace(/^\/api\/v1/, '').replace(/:(\w+)/g, '{$1}');
  const product = schema?.tags?.some((t) => VN_TAGS.includes(t)) || path.startsWith('/grant');
  const reads = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (reads ? AGENT_HIDDEN_PATHS.test(path) || (product && !AGENT_FIGURES.includes(id) && !AGENT_NAMES.includes(id)) : !AGENT_WRITES.includes(id)) requirePerson(actor);
  if (actor.agentScope !== 'names' && (reads ? !readsWithoutNames(id) : AGENT_NAMES.includes(id))) {
    throw new Problem(403, 'agent-scope', 'Namen und einzelne Belege sind für Agenten gesperrt.', 'Der Vorstand kann sie unter Einstellungen → Fördermittel freigeben. Summen, Regeln und Fristen gehen auch so.');
  }
}
