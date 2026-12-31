import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { z } from 'zod';
import type { Me } from '../../../../shared/auth.ts';
import { POINT_CLASS, type Point } from '../../../../shared/vn/points.ts';
import type { PointList, receiptList } from '../../../../shared/vn/receiptForms.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { OpenList, PointRow, pointText } from '../shared/Parts.tsx';
import { Alert, errorText, mayEnter, useReceiptName, useRefresh } from './common.tsx';
import { SolveButton, SolveSheet, useOutcome } from './Solve.tsx';

type Row = PointList['projects'][number]['receipts'][number] & { projects: { id: string; name: string }[] };

/** Every receipt once, with the projects it stands in and all its points. */
export function rowsOf(list: PointList): Row[] {
  const rows = new Map<string, Row>();
  for (const p of list.projects) for (const r of p.receipts) {
    const own = p.projectId && p.project ? [{ id: p.projectId, name: p.project }] : [];
    const row = rows.get(r.id);
    if (!row) { rows.set(r.id, { ...r, projects: own }); continue; }
    row.projects.push(...own);
    row.points.push(...r.points.filter((q) => !row.points.some((o) => o.code === q.code && o.projectId === q.projectId)));
  }
  return [...rows.values()];
}
const blocked = (r: Row) => (r.withheld ? POINT_CLASS[r.solve] === 'A' : r.points.some((p) => p.class === 'A'));

/** `/offen`: what keeps receipts from counting, by project, each with one way to solve it; below, what only the proof still needs. */
export function OpenPoints({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  const refresh = useRefresh();
  const name = useReceiptName();
  const outcome = useOutcome();
  const [params, setParams] = useSearchParams();
  const project = params.get('foerderung') ?? '';
  const points = useQuery({ queryKey: ['points', 'all'], queryFn: () => api<PointList>('/points') });
  const totals = useQuery({ queryKey: ['receipts', 'totals'], queryFn: () => api<z.infer<typeof receiptList>>('/receipts?limit=1') });
  const [solving, setSolving] = useState<{ id: string; point: Point }>();
  const [done, setDone] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const all = points.data ? rowsOf(points.data) : [];
  const names = (points.data?.projects ?? []).flatMap((p) => (p.projectId ? [{ id: p.projectId, name: p.project! }] : []));
  const rows = project ? all.filter((r) => r.projects.some((p) => p.id === project)) : all;
  const open = rows.filter(blocked);
  const later = rows.filter((r) => !blocked(r));
  const title = !points.data ? tx('receipts.open.title') : open.length === 1 ? tx('receipts.open.one') : open.length ? tx('receipts.open.many', { count: fmt.num(open.length) }) : tx('receipts.open.none');
  useTitle(tx('receipts.open.title'));

  const write = mayEnter(me);
  const groups = new Map<string, Row[]>();
  for (const r of open) {
    const key = r.projects.length > 1 ? tx('receipts.open.several') : (r.projects[0]?.name ?? tx('receipts.open.nowhere'));
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const first = (r: Row) => r.points.find((p) => p.code === r.solve) ?? r.points[0];
  const action = (r: Row) => {
    const p = first(r);
    if (!p) return <small>{tx('receipts.solve.office')}</small>;
    return write ? <SolveButton me={me} receiptId={r.id} point={p} name={name(r)} onOpen={() => { setDone(''); setSolving({ id: r.id, point: p }); }} /> : <Link className="btn" to={`/belege/${r.id}`}>{tx('receipts.open.look')}</Link>;
  };
  const hint = (r: Row, always = false) => [r.withheld ? tx('receipts.withheld.short') : [r.payee, r.paidOn && fmt.day(r.paidOn)].filter(Boolean).join(', '), always || r.projects.length > 1 ? r.projects.map((p) => p.name).join(', ') : ''].filter(Boolean).join('. ');

  const canPaper = later.filter((r) => write && !r.withheld && r.points.some((p) => p.code === 'payment_proof'));
  const chosen = picked.filter((id) => canPaper.some((r) => r.id === id));
  async function paper() {
    setBusy(true);
    setError(undefined);
    try {
      let changed = 0;
      for (let i = 0; i < chosen.length; i += 200) changed += (await api<{ changed: number }>('/receipts/payment-proof', { method: 'POST', body: { ids: chosen.slice(i, i + 200), kind: 'paper' } })).changed;
      await refresh();
      setPicked([]);
      setDone(tx(changed === 1 ? 'receipts.paper.doneOne' : 'receipts.paper.done', { count: fmt.num(changed) }));
    } catch (err) {
      setError(errorText(tx, err));
    } finally {
      setBusy(false);
    }
  }

  const t = totals.data;
  return (
    <div className="page vn">
      <PageHead title={title} intro={points.isError ? undefined : t && points.data ? tx('receipts.open.sum', { counted: fmt.euro(t.countedCents), open: fmt.euro(t.openCents) }) : tx('vn.loading')} />
      {points.isError && <Alert>{tx('shell.loadFailed')} <button type="button" className="linklike" onClick={() => void points.refetch()}>{tx('vn.retry')}</button></Alert>}
      <p role="status" className="meldung">{done}</p>
      {error && <Alert>{error}</Alert>}
      {names.length > 1 && (
        <div className="field filter-eins">
          <label htmlFor="offen-p">{tx('receipts.field.project')}</label>
          <select id="offen-p" className="select" value={project} onChange={(e) => setParams(e.target.value ? { foerderung: e.target.value } : {}, { replace: true })}>
            <option value="">{tx('receipts.filter.allProjects')}</option>
            {names.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      )}
      {points.data && !open.length && <p className="leer">{tx(later.length ? 'receipts.open.noneBut' : t?.total ? 'receipts.open.noneWhy' : 'receipts.empty.why')}</p>}
      {[...groups].map(([label, list]) => (
        <div key={label} className="gruppe">
          <p className="gruppe-name" id={`g-${list[0]!.id}`}>{label}</p>
          <OpenList cents={list.reduce((n, r) => n + (r.amountCents ?? 0), 0)} label={label}>
            {list.map((r) => <PointRow key={r.id} title={r.withheld ? name(r) : <Link to={`/belege/${r.id}`}>{name(r)}</Link>} points={r.points} hint={hint(r)} amountCents={r.amountCents} action={action(r)} />)}
          </OpenList>
        </div>
      ))}
      {later.length > 0 && (
        <section className="section" aria-labelledby="offen-b">
          <h2 id="offen-b">{tx(later.length === 1 ? 'receipts.later.one' : 'receipts.later.many', { count: fmt.num(later.length) })}</h2>
          <p className="muted">{tx('receipts.later.why')}</p>
          {canPaper.length > 0 && (
            <div className="acts sammeln">
              <label className="check"><input type="checkbox" checked={chosen.length === canPaper.length} onChange={(e) => setPicked(e.target.checked ? canPaper.map((r) => r.id) : [])} />{tx('receipts.paper.all')}</label>
              <button type="button" className="btn" disabled={busy || !chosen.length} aria-busy={busy} onClick={() => void paper()}>{tx('receipts.paper.do', { count: fmt.num(chosen.length) })}</button>
            </div>
          )}
          <ul className="spaeter">
            {later.map((r) => (
              <li key={r.id}>
                {canPaper.includes(r) ? <label className="haken"><input type="checkbox" checked={chosen.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, r.id] : chosen.filter((x) => x !== r.id))} aria-label={tx('receipts.paper.pick', { name: name(r) })} /></label> : <span />}
                <div><h3>{r.withheld ? name(r) : <Link to={`/belege/${r.id}`}>{name(r)}</Link>}</h3>{r.points.map((p, i) => <p key={`${p.code}${i}`}>{pointText(tx, fmt, p)}</p>)}<small>{hint(r, true)}</small></div>
                <b className="z">{r.amountCents === null ? '' : fmt.cents(r.amountCents)}</b>
                {action(r)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {solving && <SolveSheet key={solving.id} me={me} receiptId={solving.id} point={solving.point} onClose={() => setSolving(undefined)} onDone={(r) => { setSolving(undefined); setDone(outcome(r)); }} />}
    </div>
  );
}
