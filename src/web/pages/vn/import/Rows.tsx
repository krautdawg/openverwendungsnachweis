import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { DECISIONS, type Decision } from '../../../../shared/vn/common.ts';
import type { ImportPreview, ImportRowDto, importRows } from '../../../../shared/vn/imports.ts';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { pointText } from '../shared/Parts.tsx';
import { LineOptions } from './Mapping.tsx';
import type { Run } from './Preview.tsx';

/** Every row of the file with what becomes of it. */
export function Rows({ d, change, busy, run }: { d: ImportPreview; change: boolean; busy: boolean; run: Run }) {
  const tx = useText();
  const [filter, setFilter] = useState<Decision | 'errors' | ''>('');
  const query = filter === 'errors' ? '&errors=true' : filter && `&decision=${filter}`;
  const q = useInfiniteQuery({
    queryKey: ['imports', d.id, 'rows', filter],
    queryFn: ({ pageParam }) => api<z.infer<typeof importRows>>(`/imports/${d.id}/rows?limit=50${query}${pageParam && `&cursor=${pageParam}`}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: (old) => old,
  });
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  const kinds = DECISIONS.filter((k) => d.counts[k] || k === filter);
  return (
    <section className="section" aria-labelledby="import-rows">
      <h2 id="import-rows">{tx('import.rows')}</h2>
      {(kinds.length > 1 || !!d.errors) && (
        <div className="toolbar">
          <div className="segmented" role="group" aria-label={tx('import.rows.filter')}>
            <button aria-pressed={!filter} onClick={() => setFilter('')}>{tx('import.rows.all')}</button>
            {kinds.map((k) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{tx(`import.filter.${k}`)}</button>)}
            {!!d.errors && <button aria-pressed={filter === 'errors'} onClick={() => setFilter('errors')}>{tx('import.filter.errors')}</button>}
          </div>
        </div>
      )}
      {q.isPending && <div className="skeleton" style={{ width: 280 }} />}
      {q.isError && <p className="alert alert-error" role="alert">{tx('import.rows.failed')}</p>}
      {q.data && !rows.length && <p className="muted">{tx(d.status !== 'preview' && !filter ? 'import.rows.old' : 'import.rows.none')}</p>}
      {rows.length > 0 && (
        <table className="zeilen buchungen" aria-labelledby="import-rows">
          <thead><tr><th scope="col">{tx('import.rows.day')}</th><th scope="col">{tx('import.rows.what')}</th><th scope="col" className="r">{tx('import.rows.amount')}</th><th scope="col">{tx(d.status === 'preview' ? 'import.rows.becomes' : 'import.rows.became')}</th></tr></thead>
          <tbody>{rows.map((r) => <Row key={r.rowNo} {...{ d, r, change, busy, run }} />)}</tbody>
        </table>
      )}
      {q.hasNextPage && <div className="actions-row"><button className="btn" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{tx('import.more')}</button></div>}
    </section>
  );
}

function Row({ d, r, change, busy, run }: { d: ImportPreview; r: ImportRowDto; change: boolean; busy: boolean; run: Run }) {
  const tx = useText();
  const fmt = useFormat();
  // Income needs its line before the server takes it.
  const [asIncome, setAsIncome] = useState(false);
  const decision: Decision = asIncome ? 'income' : r.decision;
  const name = [r.ownNo, r.payee].filter(Boolean).join(' ') || tx('import.rows.no', { no: r.rowNo });
  const receipt = (c: ImportRowDto['candidates'][number]) => [c.ownNo ?? tx('vn.receipt.noNumber'), c.payee, fmt.day(c.paidOn)].filter(Boolean).join(', ');
  const send = async (body: object) => { if (!busy && (await run(() => api(`/imports/${d.id}/rows/${r.rowNo}`, { method: 'PATCH', body })))) setAsIncome(false); };
  const choose = (v: string) => {
    if (v === 'income') return setAsIncome(true);
    setAsIncome(false);
    void send(v.startsWith('match:') ? { decision: 'match', matchId: v.slice(6) } : { decision: v });
  };
  const credit = d.layout === 'bank' && r.amountCents !== null && r.amountCents > 0;
  const lines = d.lines.filter((l) => l.kind === (decision === 'income' ? 'income' : 'expense'));
  // A split comes from the columns of the file; one line can be chosen here.
  const single = decision === 'income' || (decision === 'new' && r.shares.length < 2);
  return (
    <tr data-out={decision === 'skip' || undefined}>
      <td className="tag z">{r.day ? fmt.day(r.day) : tx('import.rows.noDay')}{r.hint && <small>{tx('import.rows.documentDay')}</small>}</td>
      <th scope="row">
        {name}
        {r.reason && <small>{r.reason}</small>}
        {(r.shares.length > 1 || !change) && r.shares.map((s) => <small key={s.lineId} className="z">{s.project}, {s.line}: {fmt.cents(s.cents)}</small>)}
        {r.errors.map((e) => <p key={`${e.column}${e.message}`} className="unklar">{e.column && `${e.column}: `}{e.message}</p>)}
        {decision !== 'skip' && r.points.map((p, i) => <p key={`${p.code}${i}`} className={p.class === 'A' ? 'unklar' : 'neben'}>{pointText(tx, fmt, p)}</p>)}
        {decision === 'skip' && d.layout !== 'bank' && r.candidates[0] && <p className="neben">{tx('import.rows.there', { receipt: receipt(r.candidates[0]) })}</p>}
      </th>
      <td className="betrag z" data-l={tx('import.rows.amount')}>{r.amountCents === null ? '–' : fmt.cents(r.amountCents)}</td>
      <td className="wird">
        {change && !r.errors.length ? (
          <>
            <select className="select" aria-label={`${tx('import.rows.becomes')}: ${name}`} value={decision === 'match' ? `match:${r.matchId}` : decision} onChange={(e) => choose(e.target.value)}>
              <option value="skip">{tx('import.decision.skip')}</option>
              {d.layout === 'bank' && r.candidates.map((c) => <option key={c.id} value={`match:${c.id}`}>{tx('import.decision.match', { receipt: receipt(c) })}</option>)}
              <option value="new">{tx('import.decision.new')}</option>
              {credit && <option value="income">{tx('import.decision.income')}</option>}
            </select>
            {single && (
              <select className="select" aria-label={`${tx('import.rows.line')}: ${name}`} value={asIncome ? '' : [r.lineId, r.fundingId].filter(Boolean).join('|')} onChange={(e) => { const [lineId, fundingId] = e.target.value.split('|'); if (lineId || decision === 'new') void send({ decision, lineId: lineId || null, ...(fundingId && { fundingId }) }); }}>
                <option value="">{tx(decision === 'income' ? 'import.rows.chooseLine' : 'import.rows.noLine')}</option>
                <LineOptions lines={lines} />
              </select>
            )}
          </>
        ) : tx(`import.filter.${r.decision}`)}
      </td>
    </tr>
  );
}
