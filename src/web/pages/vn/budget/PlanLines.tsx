import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { z } from 'zod';
import type { Budget } from '../../../../shared/vn/budget.ts';
import type { incomeList, receiptList } from '../../../../shared/vn/receiptForms.ts';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Klammer, pointText } from '../shared/Parts.tsx';

type Line = Budget['lines'][number];
/** One receipt or income on a line. `cents` null = this person may not see it alone. `open` = why it does not count. */
interface Entry { key: string; lineId: string; to: string | null; no: string | null; day: string | null; what: string; sub: string[]; cents: number | null; open: string[] | null }
interface Entries { items: Entry[]; pending: boolean; failed: boolean; retry: () => void; more: (() => void) | null; busy: boolean }

/** So many rows of a line stand open at once; the button shows the others. */
const AT_ONCE = 8;

function usePages<T extends { nextCursor: string | null }>(key: string, path: string, projectId: string) {
  return useInfiniteQuery({
    queryKey: [key, 'plan', projectId], initialPageParam: '',
    queryFn: ({ pageParam }) => api<T>(`${path}?${new URLSearchParams({ projectId, limit: '200', ...(pageParam ? { cursor: pageParam } : {}) })}`),
    getNextPageParam: (last) => last.nextCursor,
  });
}
type Pages = Pick<ReturnType<typeof usePages>, 'isPending' | 'isError' | 'refetch' | 'hasNextPage' | 'fetchNextPage' | 'isFetchingNextPage'>;
const entriesOf = (q: Pages, items: Entry[]): Entries => ({
  items: items.sort((a, b) => Number(!!a.open) - Number(!!b.open) || (a.day ?? '9999').localeCompare(b.day ?? '9999') || (a.no ?? '').localeCompare(b.no ?? '')),
  pending: q.isPending, failed: q.isError, retry: () => void q.refetch(), more: q.hasNextPage ? () => void q.fetchNextPage() : null, busy: q.isFetchingNextPage,
});

/** The receipts of a project by line. What was left out belongs to no line's sum and is not here. */
export function useReceiptEntries(projectId: string): Entries {
  const tx = useText();
  const fmt = useFormat();
  const q = usePages<z.infer<typeof receiptList>>('receipts', '/receipts', projectId);
  const items = (q.data?.pages ?? []).flatMap((p) => p.items).filter((r) => r.state !== 'left_out').flatMap((r) => r.allocations.filter((a) => a.projectId === projectId).map((a): Entry => ({
    key: a.id, lineId: a.lineId, to: `/belege/${r.id}`, no: r.ownNo, day: r.paidOn, what: r.withheld ? tx('budget.staff') : (r.reason ?? r.payee ?? tx('vn.receipt.noNumber')),
    sub: r.withheld ? [] : [[r.reason && r.payee, r.amountCents !== null && r.amountCents !== a.cents && tx('budget.partOf', { amount: fmt.cents(r.amountCents) })].filter(Boolean).join(', ')].filter(Boolean),
    cents: r.withheld ? null : a.cents,
    open: r.state === 'open' ? r.points.filter((x) => x.class === 'A' && (!x.projectId || x.projectId === projectId)).map((x) => pointText(tx, fmt, x)) : null,
  })));
  return entriesOf(q, items);
}

export function useIncomeEntries(projectId: string): Entries {
  const q = usePages<z.infer<typeof incomeList>>('project', '/incomes', projectId);
  return entriesOf(q, (q.data?.pages ?? []).flatMap((p) => p.items).map((i) => ({ key: i.id, lineId: i.lineId, to: null, no: null, day: i.receivedOn, what: i.reason, sub: [i.payer], cents: i.cents, open: null })));
}

/** One brace per line: the counted sum on the left, on the right the receipts it is made of. What does not count stands last, in grey, with the reason. */
export const PlanLines = ({ lines, entries }: { lines: Line[]; entries: Entries }) => (
  <ol className="plan">{lines.map((l) => <PlanLine key={l.lineId} line={l} entries={entries} />)}</ol>
);

function PlanLine({ line, entries }: { line: Line; entries: Entries }) {
  const tx = useText();
  const fmt = useFormat();
  const [all, setAll] = useState(false);
  const own = entries.items.filter((e) => e.lineId === line.lineId);
  const counted = own.filter((e) => !e.open);
  const open = own.filter((e) => e.open);
  const shown = counted.filter((e) => e.cents !== null).slice(0, all ? undefined : AT_ONCE);
  const folded = counted.filter((e) => e.cents !== null).length - shown.length;
  const hidden = counted.filter((e) => e.cents === null).length;
  /** What the rows on screen do not explain: folded, not loaded yet, or not visible to this person. Then one row stands for it. */
  const rest = line.countedCents - shown.reduce((n, e) => n + e.cents!, 0);
  const restRow = folded > 0 || hidden > 0 || (!!entries.more && rest !== 0);
  const closed = !open.length && line.openCents === 0 && (rest === 0 || restRow);
  const income = line.kind === 'income';

  return (
    <li>
      <div className="pos-kopf">
        <h3>{line.label}</h3>
        <p className="gross z">{fmt.cents(line.countedCents)}<small>{tx(income ? 'budget.word.received' : 'budget.word.counted')}</small></p>
        <dl className="betraege">
          <div><dt>{tx(income ? 'budget.word.planned' : 'budget.word.approved')}</dt><dd className="z">{line.approvedCents === null ? tx('vn.noPlan') : fmt.cents(line.approvedCents)}</dd></div>
          {!income && line.restCents !== null && <div className={line.restCents < 0 ? 'drueber' : undefined}><dt>{tx('budget.word.rest')}</dt><dd className="z">{fmt.cents(line.restCents)}</dd></div>}
          {!income && <div className={line.openCents !== 0 ? 'unklar' : undefined}><dt>{tx('budget.word.open')}</dt><dd className="z">{fmt.cents(line.openCents)}</dd></div>}
          {income && line.source && <div><dt>{tx('budget.word.from')}</dt><dd>{tx(`budget.source.${line.source}`)}</dd></div>}
        </dl>
      </div>
      {entries.failed ? <><span /><p className="muted" role="alert">{tx(income ? 'budget.income.failed' : 'budget.receipts.failed')} <button type="button" className="linklike" onClick={entries.retry}>{tx('vn.retry')}</button></p></>
        : entries.pending ? <><span /><p className="muted">{tx('vn.loading')}</p></>
          : !own.length && !restRow ? <><span /><p className="muted">{tx(income ? 'budget.income.none' : 'budget.receipts.none')}</p></> : (
            <>
              <Klammer closed={closed} />
              <table>
                <caption className="sr-only">{tx(closed ? 'budget.table.closed' : 'budget.table.open', { line: line.label })}</caption>
                <thead className="sr-only"><tr><th scope="col">{tx('budget.col.no')}</th><th scope="col">{tx('budget.col.day')}</th><th scope="col">{tx('budget.col.what')}</th><th scope="col">{tx('budget.col.amount')}</th></tr></thead>
                <tbody>
                  {shown.map((e) => <EntryRow key={e.key} e={e} />)}
                  {restRow && (
                    <tr>
                      <td className="nr" /><td className="tag" />
                      <td className="was">
                        {folded > 0 ? tx(folded === 1 ? 'budget.more.one' : 'budget.more.many', { count: folded }) : hidden > 0 && !entries.more ? tx(hidden === 1 ? 'budget.staff.one' : 'budget.staff.many', { count: hidden }) : tx('budget.more.rest')}
                        {folded > 0 ? <button type="button" className="linklike" onClick={() => setAll(true)}>{tx('budget.more.show')}</button>
                          : entries.more && <button type="button" className="linklike" disabled={entries.busy} onClick={entries.more}>{tx('budget.more.load')}</button>}
                      </td>
                      <td className="r z">{fmt.cents(rest)}</td>
                    </tr>
                  )}
                  {open.map((e) => <EntryRow key={e.key} e={e} />)}
                </tbody>
              </table>
            </>
          )}
    </li>
  );
}

function EntryRow({ e }: { e: Entry }) {
  const tx = useText();
  const fmt = useFormat();
  const no = e.no ?? (e.to ? tx('budget.look') : '');
  return (
    <tr className={e.open ? 'offen-z' : undefined}>
      <td className="nr">{e.to ? <Link to={e.to} aria-label={`${e.no ?? ''} ${e.what}`.trim()}>{no}</Link> : no}</td>
      <td className="tag z">{fmt.day(e.day)}</td>
      <td className="was">{e.what}{e.sub.map((s) => <small key={s}>{s}</small>)}{e.open && <small className="unklar">{[tx('budget.notCounted'), ...e.open].join('. ')}</small>}</td>
      <td className="r z">{e.cents === null ? '' : fmt.cents(e.cents)}</td>
    </tr>
  );
}
