import type { ImportMapping } from '../../../shared/vn/imports.ts';
import { field } from '../refusals.ts';
import type { PlanLine } from './parse.ts';
import { meaningOf, plain } from './read.ts';

/** Which column means what: a first proposal from the headers, and the check of what a person chose. */

/** "Bund 1 Personal" goes to the line "1 Personal" when only one plan has it, or when the header also names the project. */
function lineOf(header: string, lines: readonly PlanLine[]) {
  const h = plain(header);
  const ends = lines.filter((l) => l.kind === 'expense' && (h === plain(l.label) || h.endsWith(` ${plain(l.label)}`)));
  const longest = Math.max(0, ...ends.map((l) => plain(l.label).length));
  const best = ends.filter((l) => plain(l.label).length === longest);
  const inProject = best.filter((l) => h.includes(plain(l.project)));
  return best.length === 1 ? best[0] : inProject.length === 1 ? inProject[0] : undefined;
}

export function proposeMapping(header: readonly string[], lines: ReadonlyMap<string, PlanLine>): ImportMapping {
  const all = [...lines.values()];
  const columns: NonNullable<ImportMapping['columns']> = {};
  const lineColumns: Record<string, string> = {};
  for (const h of header) {
    const meaning = meaningOf(h);
    if (meaning) columns[meaning] ??= h;
    else {
      const line = lineOf(h, all);
      if (line) lineColumns[h] = line.id;
    }
  }
  return { columns, lineColumns };
}

/** A remembered mapping without lines that are gone and without columns this file does not have. */
export function stillValid(m: ImportMapping, header: readonly string[], lines: ReadonlyMap<string, PlanLine>): ImportMapping {
  const line = (id: string) => lines.get(id)?.kind === 'expense';
  return {
    ...(m.columns && { columns: Object.fromEntries(Object.entries(m.columns).filter(([, h]) => header.includes(h))) }),
    ...(m.lineColumns && { lineColumns: Object.fromEntries(Object.entries(m.lineColumns).filter(([h, id]) => header.includes(h) && line(id))) }),
    ...(m.bankAccounts && { bankAccounts: m.bankAccounts }),
    ...(m.costCentres && { costCentres: Object.fromEntries(Object.entries(m.costCentres).filter(([, t]) => line(t.lineId) && lines.get(t.lineId)!.projectId === t.projectId)) }),
  };
}

/** Refuses what the file or the plans do not have. */
export function checkMapping(m: ImportMapping, header: readonly string[], lines: ReadonlyMap<string, PlanLine>) {
  for (const h of [...Object.values(m.columns ?? {}), ...Object.keys(m.lineColumns ?? {})]) if (!header.includes(h)) throw field('columns', 'Diese Spalte gibt es in der Datei nicht.');
  for (const id of [...Object.values(m.lineColumns ?? {}), ...Object.values(m.costCentres ?? {}).map((t) => t.lineId)]) {
    const line = lines.get(id);
    if (!line) throw field('lineColumns', 'Diese Position gibt es nicht.');
    if (line.kind !== 'expense') throw field('lineColumns', 'Ein Beleg gehört zu einer Position für Ausgaben.');
  }
  for (const t of Object.values(m.costCentres ?? {})) if (lines.get(t.lineId)!.projectId !== t.projectId) throw field('costCentres', 'Diese Position gehört zu einem anderen Vorhaben.');
}
