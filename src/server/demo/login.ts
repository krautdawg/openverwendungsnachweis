import { randomUUID } from 'node:crypto';
import type { UiLang } from '../../shared/lang.ts';
import { msg } from '../lang/index.ts';

/**
 * Public credentials of the demo organisation, shown on the demo's sign-in page with one-tap sign-in: an admin and a
 * lead who sees one project (built-in role Projektleitung). The texts are in the lang catalog (demo.*).
 */
export const DEMO_LOGIN = { email: 'admin@openverwendungsnachweis.example', password: 'openverwendungsnachweis-admin-demo' };
export const DEMO_STAFF_LOGIN = { email: 'test@openverwendungsnachweis.example', password: 'openverwendungsnachweis-test-demo' };
/** The two public accounts with role and hint in the visitor's language. */
export const demoLogins = (lang: UiLang) => [
  { role: msg(lang, 'demo.admin.role'), hint: msg(lang, 'demo.admin.hint'), ...DEMO_LOGIN },
  { role: msg(lang, 'demo.staff.role'), hint: msg(lang, 'demo.staff.hint'), ...DEMO_STAFF_LOGIN },
];

/** Per-process secret: only the demo seed may run setup on a demo instance (and its organisation is marked as demo). */
export const DEMO_SEED_KEY = randomUUID();
