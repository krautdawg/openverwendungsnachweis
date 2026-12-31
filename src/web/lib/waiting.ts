import type { OverviewCounts } from '../../shared/auth.ts';
import type { UiLang } from '../../shared/lang.ts';
import { text, type TextKey } from '../lang/index.ts';

export interface WaitingRow {
  key: string;
  what: string;
  why: string;
  /** The day is over: said in red below. */
  passed?: string;
  to: string;
  action: string;
  /** The person may put it off (RemindLater). */
  later?: boolean;
}

/**
 * "Jetzt dran" on the overview: one row per kind of waiting work, built from the counts. Its length is the overview's
 * rail count. Texts in `lang` (default German).
 */
export function waitingRows(c: OverviewCounts | undefined, lang: UiLang = 'de'): WaitingRow[] {
  if (!c) return [];
  const t = (key: TextKey, vars?: Record<string, string | number>) => text(lang, key, vars);
  const rows: WaitingRow[] = [];
  if (c.myTasks) rows.push({ key: 'tasks', what: t(c.myTasks === 1 ? 'overview.waiting.tasks.one' : 'overview.waiting.tasks.many', { count: c.myTasks }), why: t('overview.waiting.tasks.why'), to: '/aufgaben', action: t('overview.waiting.look') });
  if (c.setup.mfa === false) rows.push({ key: 'mfa', what: t('overview.waiting.mfa'), why: t('shell.factor.why'), to: '/einstellungen/sicherheit', action: t('shell.factor.passkey'), later: true });
  const steps = [
    { label: t('overview.setup.project'), done: c.setup.project, to: '/foerderungen?neu=1' },
    { label: t('overview.setup.rules'), done: c.setup.rules, to: '/foerderungen' },
    { label: t('overview.setup.receipts'), done: c.setup.receipts, to: '/einlesen' },
    { label: t('overview.setup.orgDetails'), done: c.setup.orgDetails, to: '/einstellungen' },
    { label: t('overview.setup.users'), done: c.setup.users, to: '/einstellungen/zugaenge' },
  ].filter((s) => s.done !== null);
  const open = steps.filter((s) => !s.done);
  if (open.length) rows.push({ key: 'setup', what: t('overview.setup.what', { open: open.length, total: steps.length }), why: t('overview.setup.next', { step: open[0]!.label }), to: open[0]!.to, action: t('overview.setup.continue') });
  return rows;
}
