import { CalendarClock, CircleHelp, FileInput, FolderOpen, Landmark, LayoutGrid, ListChecks, type LucideIcon, Mail, Receipt, Settings, Users } from 'lucide-react';
import type { OverviewCounts } from '../../shared/auth.ts';
import type { TextKey } from '../lang/index.ts';
import { webExtension } from '../extensions.ts';

export interface NavItem {
  /** Catalog key of the label (shown in the interface language). */
  label: TextKey;
  /** Shorter label for the phone bar. */
  short?: TextKey;
  path: string;
  icon: LucideIcon;
  /** Extra search words for the command palette, German and English (never shown). */
  keywords?: string;
  /** Module the user needs at least read access to; undefined = everyone. */
  module?: string;
  /** Rail section: top (no label), the labelled group, or the rail foot. */
  group: 'top' | 'main' | 'office' | 'foot';
  /** Place in the phone tab bar; everything without one sits behind "Mehr". */
  tab?: number;
}

/** Labels of the labelled rail groups. */
export const NAV_GROUPS = { main: 'nav.group.main', office: 'nav.group.office' } as const satisfies Record<string, TextKey>;

/** Main navigation. Each module adds its entry here; the command palette reads the same list. */
export const nav: NavItem[] = [
  { label: 'nav.overview', path: '/', icon: LayoutGrid, keywords: 'start dashboard home now jetzt dran übersicht overview', group: 'top', tab: 1 },
  { label: 'nav.tasks', path: '/aufgaben', icon: ListChecks, keywords: 'todo tasks due assigned erledigen zuständig frist aufgaben', group: 'top' },
  { label: 'nav.grants', path: '/foerderungen', icon: Landmark, keywords: 'grants projects funders budget notice rules proof förderungen fördermittel zuwendung bescheid plan regeln nachweis verwendungsnachweis', module: 'own_grants', group: 'main', tab: 3 },
  { label: 'nav.receipts', path: '/belege', icon: Receipt, keywords: 'receipts bills payments income belege rechnungen ausgaben einnahmen zahlungen', module: 'own_grants', group: 'main', tab: 4 },
  { label: 'nav.open', short: 'nav.open.short', path: '/offen', icon: CircleHelp, keywords: 'open points missing unclear offene punkte fehlt unklar', module: 'own_grants', group: 'main', tab: 2 },
  { label: 'nav.import', path: '/einlesen', icon: FileInput, keywords: 'import excel csv camt datev bank statement einlesen tabelle kontoauszug', module: 'grants', group: 'main' },
  { label: 'nav.deadlines', path: '/fristen', icon: CalendarClock, keywords: 'deadlines due payouts retention fristen fällig auszahlung aufbewahrung', module: 'own_grants', group: 'main' },
  { label: 'nav.documents', path: '/dokumente', icon: FolderOpen, keywords: 'documents files folders upload dateien ordner protokoll formulare dokumente', module: 'documents', group: 'office' },
  { label: 'nav.persons', path: '/personen', icon: Users, keywords: 'persons contacts addresses list kontakte adressen liste personen', module: 'persons', group: 'office' },
  { label: 'nav.communication', path: '/kommunikation', icon: Mail, keywords: 'e-mail newsletter message mail rundschreiben nachricht kommunikation', module: 'communication', group: 'office' },
  { label: 'nav.settings', path: '/einstellungen', icon: Settings, keywords: 'settings organisation accounts roles api audit stammdaten zugänge rollen protokoll einstellungen', group: 'foot' },
  // A fork's entries (extensions.ts); none upstream.
  ...webExtension.nav,
];

/** The entries a user sees: modules with read access. */
export function navFor(permissions: Record<string, string>): NavItem[] {
  return nav.filter((n) => !n.module || (permissions[n.module] ?? 'none') !== 'none');
}

/** Waiting work per rail entry: a plain number at its right edge (0 or unknown shows nothing). */
export function navCount(path: string, c: OverviewCounts | undefined): number {
  if (!c) return 0;
  if (path === '/offen') return c.grants?.openReceipts ?? 0;
  if (path === '/fristen') return c.grants?.deadlines ?? 0;
  return path === '/aufgaben' ? c.myTasks : 0;
}
