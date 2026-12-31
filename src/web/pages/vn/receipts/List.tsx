import { useInfiniteQuery } from '@tanstack/react-query';
import { Download, Search } from 'lucide-react';
import { useDeferredValue, useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { RECEIPT_STATES } from '../../../../shared/vn/common.ts';
import { POINT_CODES } from '../../../../shared/vn/points.ts';
import type { Receipt, receiptList } from '../../../../shared/vn/receiptForms.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { pointText } from '../shared/Parts.tsx';
import { usePlans, useProjects } from '../shared/queries.ts';
import { Alert, useReceiptName } from './common.tsx';

type Page = z.infer<typeof receiptList>;
/** Address of the page → filter of the API. */
const PARAMS = { foerderung: 'projectId', position: 'lineId', stand: 'state', punkt: 'point', von: 'from', bis: 'to' } as const;
type Param = keyof typeof PARAMS;

/** Receipts with filters; the sums above are those of the whole filter, as in the plan and the proof. `projectId`: the tab of one project. */
export function ReceiptList({ projectId }: { projectId?: string }) {
  const tx = useText();
  const fmt = useFormat();
  const id = useId();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const word = useDeferredValue(search.trim());
  const at = (p: Param) => params.get(p) ?? '';
  const project = projectId ?? at('foerderung');
  const projects = useProjects();
  const plans = usePlans(project || undefined);
  const lines = (plans.data?.[0]?.lines ?? []).filter((l) => l.kind === 'expense');
  const set = (p: Param, value: string) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (value) next.set(p, value); else next.delete(p);
    if (p === 'foerderung') next.delete('position');
    return next;
  }, { replace: true });

  const filter = new URLSearchParams();
  for (const [p, name] of Object.entries(PARAMS) as [Param, string][]) if (at(p)) filter.set(name, at(p));
  if (projectId) filter.set('projectId', projectId);
  if (word) filter.set('search', word);
  const filtered = [...filter.keys()].some((k) => k !== 'projectId') || (!projectId && !!project);
  const q = useInfiniteQuery({
    queryKey: ['receipts', 'list', filter.toString()], initialPageParam: '',
    queryFn: ({ pageParam }) => api<Page>(`/receipts?${filter}${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor ?? undefined, placeholderData: (old) => old,
  });
  const head = q.data?.pages[0];
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  const select = (p: Param, label: string, all: string, options: { value: string; label: string }[]) => (
    <div className="field">
      <label htmlFor={`${id}-${p}`}>{label}</label>
      <select id={`${id}-${p}`} className="select" value={at(p)} onChange={(e) => set(p, e.target.value)}><option value="">{all}</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </div>
  );
  if (q.isError) return <Alert>{tx('shell.loadFailed')} <button type="button" className="linklike" onClick={() => void q.refetch()}>{tx('vn.retry')}</button></Alert>;
  if (head && !head.total && !filtered) return <p className="leer">{tx(projectId ? 'receipts.empty.project' : 'receipts.empty.why')}</p>;
  return (
    <>
      <div className="filter" role="search" aria-label={tx('receipts.filter.label')}>
        <div className="field suche">
          <label htmlFor={`${id}-q`}>{tx('receipts.filter.search')}</label>
          <div className="search"><Search size={18} aria-hidden /><input id={`${id}-q`} className="input" type="search" autoComplete="off" value={search} placeholder={tx('vn.pick.placeholder')} onChange={(e) => setSearch(e.target.value)} /></div>
        </div>
        {!projectId && select('foerderung', tx('receipts.field.project'), tx('receipts.filter.allProjects'), (projects.data?.items ?? []).map((p) => ({ value: p.id, label: p.name })))}
        {select('stand', tx('receipts.filter.state'), tx('receipts.filter.allStates'), RECEIPT_STATES.map((s) => ({ value: s, label: tx(`receipts.state.${s}`) })))}
        <details className="mehr" open={['position', 'punkt', 'von', 'bis'].some((p) => at(p as Param)) || undefined}>
          <summary>{tx('receipts.filter.more')}</summary>
          <div className="filter">
            {!!project && select('position', tx('receipts.field.line'), tx('receipts.filter.allLines'), lines.map((l) => ({ value: l.id, label: l.label })))}
            {select('punkt', tx('receipts.filter.point'), tx('receipts.filter.allPoints'), POINT_CODES.map((c) => ({ value: c, label: tx(`receipts.point.${c}`) })))}
            <Field label={tx('receipts.filter.from')} type="date" value={at('von')} onChange={(e) => set('von', e.target.value)} />
            <Field label={tx('receipts.filter.to')} type="date" value={at('bis')} onChange={(e) => set('bis', e.target.value)} />
          </div>
        </details>
      </div>
      <div className="summe">
        <p role="status">{head ? tx(head.total === 1 ? 'receipts.sum.one' : 'receipts.sum.many', { count: fmt.num(head.total), counted: fmt.euro(head.countedCents), open: fmt.euro(head.openCents) }) : tx('vn.loading')}</p>
        {!!head?.total && <a className="btn" href={`/api/v1/receipts.csv?${filter}`} download><Download size={18} aria-hidden />{tx('receipts.csv')}</a>}
      </div>
      {head && !head.total && <p className="leer">{tx('receipts.empty.filter')}</p>}
      {rows.length > 0 && (
        <table className="belege" aria-label={tx('receipts.title')} aria-busy={q.isFetching}>
          <thead><tr>{(['no', 'paidOn', 'what', 'where', 'state'] as const).map((c) => <th key={c} scope="col">{tx(`receipts.col.${c}`)}</th>)}<th scope="col" className="r">{tx('receipts.col.amount')}</th></tr></thead>
          <tbody>{rows.map((r) => <Row key={r.id} r={r} />)}</tbody>
        </table>
      )}
      {q.hasNextPage && <div className="acts"><button type="button" className="btn" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{tx('receipts.moreRows')}</button></div>}
    </>
  );
}

function Row({ r }: { r: Receipt }) {
  const tx = useText();
  const fmt = useFormat();
  const name = useReceiptName();
  const point = r.points[0];
  return (
    <tr data-state={r.state}>
      <td className="z nr">{r.ownNo}</td>
      <td className="z tag">{fmt.day(r.paidOn)}</td>
      <th scope="row"><Link to={`/belege/${r.id}`}>{r.withheld ? tx('receipts.kind.staff') : (r.reason ?? r.payee ?? name(r))}</Link>{r.reason && r.payee && <small>{r.payee}</small>}{r.withheld && <small>{tx('receipts.withheld.short')}</small>}</th>
      <td className="wo">
        {r.allocations.map((a) => <span key={a.id}>{a.project}: {a.line}{!r.withheld && (r.allocations.length > 1 || r.elsewhereCents !== 0 || a.cents !== r.amountCents) && <> <b className="z">{fmt.cents(a.cents)}</b></>}</span>)}
        {r.elsewhereCents !== 0 && <span>{tx('receipts.elsewhere')} <b className="z">{fmt.cents(r.elsewhereCents)}</b></span>}
      </td>
      <td className="stand">
        <span className={r.state === 'open' ? 'unklar' : undefined}>{tx(`receipts.state.${r.state}`)}</span>
        {r.state === 'left_out' ? <small>{r.leftOutReason}</small> : point && <small>{pointText(tx, fmt, point)}</small>}
      </td>
      <td className="z r">{r.amountCents === null ? <span className="sr-only">{tx('vn.withheld')}</span> : fmt.cents(r.amountCents)}</td>
    </tr>
  );
}
