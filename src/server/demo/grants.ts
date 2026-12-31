import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addDays, addMonths } from '../../shared/dates.ts';
import type { ConditionKey, ConditionValue } from '../../shared/vn/conditions.ts';
import type { PlanLineInput } from '../../shared/vn/grants.ts';
import { parsePlan } from '../../shared/vn/parsePlan.ts';
import { demoMonths, moveDay } from './days.ts';

/** One call of the public API as the first account; throws on a refusal. */
export type Call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: unknown) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface Grant {
  name: string; letterOn: string; period: { from: string; to: string }; lines: PlanLineInput[];
  funding: { funder: string; funderKind: string; reference: string; financing?: string; amountCents: number };
  /** Confirmed rules: value and place in the letter. */
  rules: { [K in ConditionKey]?: [ConditionValue<K>, string] };
}
async function addGrant(call: Call, g: Grant) {
  const p = await call('POST', '/projects', { name: g.name, vatBasis: 'gross', funding: g.funding, letterOn: g.letterOn, period: { ...g.period, place: 'Nr. 2' }, lines: g.lines });
  const fundingId = p.fundings[0].id as string;
  const [letter] = await call('GET', `/fundings/${fundingId}/letters`);
  for (const [key, [value, place]] of Object.entries(g.rules)) await call('PUT', `/fundings/${fundingId}/conditions/${key}`, { value, letterId: letter.id, place, confirmed: true });
  const [plan] = await call('GET', `/projects/${p.id}/plans`);
  const line = (label: string) => plan.lines.find((l: { label: string }) => l.label === label)!.id as string;
  return { projectId: p.id as string, fundingId, line };
}

/** The plan of one grant from the sample file finanzplan.csv. */
function planOf(grant: 'Bund' | 'Stadt'): PlanLineInput[] {
  const file = readFileSync(join(import.meta.dirname, '../vn/import/samples/finanzplan.csv'), 'utf8').replace(/^\ufeff/, '').split(/\r?\n/);
  const { lines } = parsePlan([file[0], ...file.filter((l) => l.startsWith(`${grant};`))].map((l) => l!.slice(l!.indexOf(';') + 1)).join('\n'), 'de');
  return lines.map((l) => (l.kind === 'income' ? { ...l, source: l.label === 'Zuwendung' ? 'grant' : 'own' } : l));
}

/**
 * The two grants of the worked example with their ten receipts (design §8), read from the sample list as a person would do it:
 * six count, four are open. The bank statement is left for the visitor, so some proofs of payment are missing.
 */
export async function seedGrants(call: Call, today: string) {
  const months = demoMonths(today);
  const day = (d: string) => moveDay(d, months);
  const bund = await addGrant(call, {
    name: 'Offene Bühne', letterOn: day('2026-02-10'), period: { from: day('2026-03-01'), to: day('2026-12-31') }, lines: planOf('Bund'),
    funding: { funder: 'Bundesamt Beispiel', funderKind: 'federal', reference: 'BEISPIEL-1', financing: 'share', amountCents: 720_000 },
    rules: {
      overrun: [{ rule: 'percent', percent: 20 }, 'Nr. 4 und Nr. 1.2 der Nebenbestimmungen'], proof_due: [{ months: 6, count: 'month_end' }, 'Nr. 6.1 der Nebenbestimmungen'], interim: [{ rule: 'none' }, 'Nr. 5'],
      spend: [{ procedure: 'request', weeks: 6 }, 'Nr. 3'], retention: [{ years: 5 }, 'Nr. 6.5 der Nebenbestimmungen'], layout: [{ kind: 'own' }, 'Nr. 5'],
    },
  });
  const stadt = await addGrant(call, {
    name: 'Sommerfest', letterOn: day('2026-04-20'), period: { from: day('2026-05-01'), to: day('2026-08-31') }, lines: planOf('Stadt'), rules: {},
    funding: { funder: 'Stadt Musterau', funderKind: 'municipal', reference: 'BEISPIEL-2', amountCents: 150_000 },
  });
  const income = (g: typeof bund, line: string, receivedOn: string, cents: number, payer: string, reason: string) =>
    call('POST', '/incomes', { projectId: g.projectId, lineId: g.line(line), ...(line === 'Zuwendung' ? { fundingId: g.fundingId } : {}), receivedOn, cents, payer, reason });
  const first = await income(bund, 'Zuwendung', day('2026-03-10'), 300_000, 'Bundesamt Beispiel', 'Erste Auszahlung');
  await call('PUT', `/payouts/${first.id}/spent`, { spentOn: day('2026-04-20') });
  await income(bund, 'Zuwendung', day('2026-06-01'), 420_000, 'Bundesamt Beispiel', 'Zweite Auszahlung');
  await income(bund, 'Eigenmittel', day('2026-06-01'), 180_000, 'Kulturverein Musterau e. V.', 'Eigenmittel des Vereins');

  const preview = await call('POST', '/imports/sample', { sample: 'table' });
  if (preview.counts.new !== 10) throw new Error(`Die Beispieltabelle passt nicht zu den Plänen: ${JSON.stringify(preview.counts)}`);
  await call('POST', `/imports/${preview.id}/commit`, { expected: preview.counts });
  const receipts = Object.fromEntries((await call('GET', '/receipts?limit=200')).items.map((r: { ownNo: string; id: string }) => [r.ownNo, r.id])) as Record<string, string>;
  await call('PATCH', `/receipts/${receipts.R09}`, { creditOf: receipts.R04 });
  return { bund, stadt, receipts };
}

/** A grant that is done: begun last year, ended five months ago, its proof frozen and filed on the day of the reset. */
export async function seedFinishedGrant(call: Call, today: string) {
  const month = (n: number) => addMonths(today, n);
  const [from, to] = [month(-16), addDays(month(-4), -1)];
  const g = await addGrant(call, {
    name: 'Theaterwerkstatt', letterOn: addDays(from, -20), period: { from, to },
    lines: [{ kind: 'expense', label: '1 Honorare', cents: 180_000 }, { kind: 'expense', label: '2 Material', cents: 60_000 }, { kind: 'income', label: 'Förderung', cents: 200_000, source: 'grant' }, { kind: 'income', label: 'Eintritt', cents: 40_000, source: 'third' }],
    funding: { funder: 'Kulturstiftung Beispiel', funderKind: 'foundation', reference: 'BEISPIEL-3', financing: 'share', amountCents: 200_000 },
    rules: { overrun: [{ rule: 'percent', percent: 10 }, '§ 4'], proof_due: [{ months: 6, count: 'same_day' }, '§ 6'], interim: [{ rule: 'none' }, '§ 6'], spend: [{ procedure: 'schedule' }, '§ 3'], retention: [{ years: 10 }, '§ 8'], layout: [{ kind: 'own' }, '§ 6'], inventory: [{ overCents: 80_000, basis: 'cost' }, '§ 5'] },
  });
  const made: string[] = [];
  for (const [ownNo, payee, reason, on, amountCents, line] of [
    ['T01', 'Lea Fiktiv', 'Kursleitung Herbst', addDays(month(-14), 14), 90_000, '1 Honorare'], ['T02', 'Lea Fiktiv', 'Kursleitung Frühjahr', addDays(month(-8), 9), 90_000, '1 Honorare'],
    ['T03', 'Holz Muster GmbH', 'Holz und Farbe für das Bühnenbild', addDays(month(-9), 4), 38_450, '2 Material'], ['T04', 'Stoffladen Probe', 'Stoffe für Kostüme', addDays(month(-7), 20), 21_550, '2 Material'],
  ] as const) made.push((await call('POST', '/receipts', { ownNo, payee, reason, paidOn: on, invoiceOn: addDays(on, -6), amountCents, objectCount: 0, allocations: [{ lineId: g.line(line), basis: 'gross', cents: amountCents }] })).id);
  await call('POST', '/receipts/payment-proof', { ids: made, kind: 'paper' });
  await call('POST', '/incomes', { projectId: g.projectId, lineId: g.line('Förderung'), fundingId: g.fundingId, receivedOn: addDays(from, 9), cents: 200_000, payer: 'Kulturstiftung Beispiel', reason: 'Auszahlung' });
  await call('POST', '/incomes', { projectId: g.projectId, lineId: g.line('Eintritt'), receivedOn: addDays(month(-6), 12), cents: 40_000, payer: 'Abendkasse', reason: 'Eintritt der Aufführungen' });
  const draft = await call('POST', `/fundings/${g.fundingId}/proofs`, { kind: 'final', from, to });
  const ready = await call('PATCH', `/proofs/${draft.id}`, { report: 'Zwei Kurse mit je acht Terminen, danach drei Aufführungen im eigenen Saal. Bühnenbild und Kostüme haben die Teilnehmenden selbst gebaut.', seen: draft.notices.map((n: { key: string }) => n.key) });
  await call('POST', `/proofs/${draft.id}/freeze`, { figuresHash: ready.figuresHash, confirmed: true });
  await call('POST', `/proofs/${draft.id}/file`, { filedOn: today, how: 'per Post' });
  return g;
}
