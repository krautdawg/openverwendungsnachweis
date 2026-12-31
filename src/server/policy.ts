import type { Db, Level } from './db.ts';
import { forbidden, Problem } from './http/problem.ts';

/** Permission modules. A product adds its own here, in MODULE_LABEL (src/shared/access.ts) and in ov_seed_builtin_roles. */
export const MODULES = ['grants', 'own_grants', 'persons', 'communication', 'documents', 'settings', 'audit', 'exports', 'api'] as const;
export type Module = (typeof MODULES)[number];

/** Fields a role can hide. Restricted fields are left out of API responses, exports and search. */
export const RESTRICTABLE_FIELDS = ['note', 'birth_date', 'email', 'phone', 'staff'] as const;
/** The module a field belongs to when it is not `persons`: `staff` = name, reason, amount and files of single staff costs. */
const FIELD_MODULE: Partial<Record<string, Module>> = { staff: 'own_grants' };
export const fieldModule = (field: string): Module => FIELD_MODULE[field] ?? 'persons';

export interface Grant {
  roleId: string;
  roleName: string;
  permissions: Partial<Record<Module, Level>>;
  restricted: string[];
  builtinKey?: string | null;
}

export interface Actor {
  kind: 'user' | 'token';
  /** user id or token id */
  id: string;
  /** set for users, null for API tokens (audit_event.actor_user_id) */
  userId: string | null;
  name: string;
  organizationId: string;
  grants: Grant[];
  /**
   * Second factor of a signed-in user (absent for API tokens). `at`: the last confirmation in this session, with the
   * factor or, without one, with the password (`password`: the account has one) or a fresh provider sign-in.
   */
  mfa?: { required: boolean; enrolled: boolean; at: Date | null; oidc?: boolean; password?: boolean; remind?: boolean };
  /** A signed-in user's chosen interface language (null = none); absent for API tokens. */
  uiLanguage?: 'de' | 'en' | null;
  /** 'token': a user acting through an agent's personal token (agents/tokens.ts), with narrowed grants. */
  via?: 'token';
  /** the personal token's id when via = 'token' */
  tokenId?: string;
  /** What agents of this organisation may read; set by vn/agentGate.ts for tokens, absent for people. */
  agentScope?: 'off' | 'figures' | 'names';
}

/** An agent's personal token or an organisation's API key: not the person at the keyboard. */
export const isAgent = (actor: Pick<Actor, 'kind' | 'via'>) => actor.kind === 'token' || actor.via === 'token';

/**
 * Product part of the agent access (agents/, docs/agents.md): API tags that are not modules, and the module their routes
 * check, so a token limited to some modules sees them. A product without such tags leaves this empty.
 */
export const TAG_MODULES: Partial<Record<string, Module>> = {
  organization: 'settings',
  // Read and written by whoever has every project or an assigned one; the route itself asks for the office.
  projects: 'own_grants', receipts: 'own_grants', budget: 'own_grants', proofs: 'own_grants',
  imports: 'grants',
};

/** Everything an agent or API key may write, chassis routes included: drafts of receipts, and tasks. A new write is refused (vn/agentGate.ts) and not offered as a tool until it is listed here. */
export const AGENT_WRITES: readonly string[] = ['postReceipts', 'postTasks'];
/** Operations that show names, purposes or single receipts: for agents only after an admin chose the scope "with names". */
export const AGENT_NAMES: readonly string[] = ['getReceipts', 'postReceipts', 'getReceiptsId', 'getIncomes', 'getProjectsIdInventory', 'getProjectsIdAccess', 'getAuditEvents'];

/** Whose reading right the values of an audit entry need, by its action, the first word of it, or its entity type; an entry about a person needs `persons` too. A product adds its own types. */
export const AUDIT_MODULES: Partial<Record<string, Module>> = {
  person: 'persons', custom_field: 'persons', saved_view: 'persons',
  file: 'documents', folder: 'documents',
  message: 'communication', 'person.letter': 'communication', mail_template: 'communication', delivery: 'communication', suppression: 'communication',
  organization: 'settings', app_user: 'settings', role: 'settings', personal_token: 'settings', oauth_client: 'settings',
  api_token: 'api', webhook: 'api',
  vn_settings: 'settings',
  // The log is not cut to single projects, so its values need the right to all of them.
  project: 'grants', project_access: 'grants', funding: 'grants', funding_letter: 'grants', funding_condition: 'grants', plan_version: 'grants', import_run: 'grants', receipt: 'grants', income: 'grants', proof: 'grants',
};

/**
 * Product part of the agent access: API paths (without /api/v1) that are never agent tools, on top of the neutral list in
 * agents/mcp.ts (sign-in, tokens, raw uploads): files, finished documents, lists as CSV, raw rows of an import. agentGate.ts
 * refuses them on the API too. Only reads: writes need AGENT_WRITES.
 */
export const AGENT_HIDDEN_PATHS = new RegExp(`^/(${[
  'files/{id}/content', 'persons/{id}/export', 'exports/full(/{id})?',
  'grant-files/{id}', 'receipts.csv', 'imports/{id}/(rows|errors.csv)', 'proofs/{id}.(pdf|xlsx)', 'proofs/{id}/transfer.csv', 'projects/{id}/inventory.(pdf|csv)',
].map((p) => p.replace(/[.{}]/g, '\\$&')).join('|')})$`);

/**
 * Modules that stay closed without a second factor. Empty: it is recommended, never required. A product or an
 * operator who wants it mandatory lists modules here, for example ['persons', 'documents'].
 */
export const MFA_MODULES: Module[] = [];

/** Whether these grants oblige the user to set up a second factor: any access to an MFA module, reading is enough. */
export const mfaRequired = (grants: Grant[]) => grants.some((g) => MFA_MODULES.some((m) => (g.permissions[m] ?? 'none') !== 'none'));

const REMIND_AGAIN_MS = 30 * 86_400_000;
export const remindAgainAt = () => new Date(Date.now() + REMIND_AGAIN_MS);
/** Whether to recommend a second factor now: there is none, and the reminder was not put off. */
export const remindFactor = (enrolled: boolean, after: Date | null) => !enrolled && (!after || after.getTime() <= Date.now());

const STEP_UP_MS = 10 * 60_000;
/**
 * Critical actions need a confirmation from the last ten minutes: with the second factor, or, for an account without one,
 * with the password (`via: 'password'`) or, if it has none either, a fresh sign-in at the provider (`via: 'oidc'`).
 * API tokens are exempt: they are themselves created under step-up.
 */
export function requireStepUp(actor: Actor) {
  if (!actor.mfa) return;
  if (actor.mfa.required && !actor.mfa.enrolled) throw new Problem(403, 'totp-required', 'Dafür brauchst Du die Anmeldung mit zweitem Faktor.', 'Richte sie unter Einstellungen → Sicherheit ein.');
  if (!actor.mfa.at || Date.now() - actor.mfa.at.getTime() > STEP_UP_MS) {
    const via = actor.mfa.oidc ? 'oidc' : actor.mfa.enrolled ? undefined : actor.mfa.password ? 'password' : 'oidc';
    const title = { oidc: 'Bitte melde Dich kurz neu beim Organisations-Konto an.', password: 'Bitte bestätige mit Deinem Passwort.', factor: 'Bitte bestätige mit Deinem Code aus der Authenticator-App.' }[via ?? 'factor'];
    throw new Problem(403, 'step-up-required', title, 'Für diese Aktion muss die letzte Bestätigung jünger als zehn Minuten sein.', via && { via });
  }
}

const rank: Record<Level, number> = { none: 0, read: 1, write: 2 };

/** "Every project" includes the assigned ones: `own_grants` is at least the level of `grants`, so tools, idempotent routes and restricted fields need to ask only one module. */
export const withOwnGrants = <P extends Partial<Record<string, Level>>>(p: P): P => (rank[p.grants ?? 'none'] > rank[p.own_grants ?? 'none'] ? { ...p, own_grants: p.grants } : p);

export function level(actor: Actor, module: Module): Level {
  let best: Level = 'none';
  for (const g of actor.grants) {
    const l = g.permissions[module] ?? 'none';
    if (rank[l] > rank[best]) best = l;
  }
  return best;
}

export const can = (actor: Actor, module: Module, need: Exclude<Level, 'none'>) => rank[level(actor, module)] >= rank[need];

export function requirePermission(actor: Actor, module: Module, need: Exclude<Level, 'none'>) {
  if (!can(actor, module, need)) throw forbidden(`${module}:${need}`);
  // Checked on every request, not only at sign-in: sensitive data stays closed until a second factor is set up.
  if (actor.mfa?.required && !actor.mfa.enrolled && MFA_MODULES.includes(module)) {
    throw new Problem(403, 'totp-required', 'Richte zuerst die Anmeldung mit zweitem Faktor ein.', 'Für diese Daten ist sie Pflicht (Einstellungen → Sicherheit).');
  }
}

/** A field is hidden only if every grant that can read the module hides it. */
export function restrictedFields(actor: Actor, module: Module = 'persons'): Set<string> {
  const readers = actor.grants.filter((g) => rank[g.permissions[module] ?? 'none'] >= 1);
  return readers.length === 0 ? new Set<string>(RESTRICTABLE_FIELDS) : new Set<string>(RESTRICTABLE_FIELDS.filter((f) => readers.every((g) => g.restricted.includes(f))));
}

/** Every field hidden from this person, each asked in its own module. */
export const hiddenFields = (actor: Actor) => RESTRICTABLE_FIELDS.filter((f) => restrictedFields(actor, fieldModule(f)).has(f));

/** Account security (second factor, sessions), keys and accesses are for the person at the keyboard: never an API key. */
export function requirePerson(actor: Actor) {
  if (actor.kind !== 'user' || actor.via === 'token') throw new Problem(403, 'person-required', 'Das geht nur angemeldet im Browser, nicht mit einem API-Schlüssel oder Agenten-Token.');
}

/** A signed-in user holding the built-in admin role. */
export const isAdmin = (actor: Actor) => actor.kind === 'user' && actor.grants.some((g) => g.builtinKey === 'admin');

export async function loadGrants(db: Db, userId: string): Promise<Grant[]> {
  const rows = await db
    .selectFrom('role_grant')
    .innerJoin('role', 'role.id', 'role_grant.role_id')
    .select(['role.id as roleId', 'role.name as roleName', 'role.builtin_key', 'role.permissions', 'role.restricted_fields'])
    .where('role_grant.user_id', '=', userId)
    .execute();
  return rows.map((r) => ({ roleId: r.roleId, roleName: r.roleName, builtinKey: r.builtin_key, permissions: withOwnGrants(r.permissions), restricted: r.restricted_fields }));
}
