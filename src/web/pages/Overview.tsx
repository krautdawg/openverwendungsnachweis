import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react';
import { Fragment, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { OVERVIEW_SECTIONS, type Me, type OverviewCounts, type OverviewSection } from '../../shared/auth.ts';
import type { OverviewGrants } from '../../shared/vn/budget.ts';
import { PageHead } from '../components/PageHead.tsx';
import { RemindLater } from '../components/SecondFactor.tsx';
import { api } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';
import { useFormat } from '../lib/format.ts';
import { todayLocal } from '../lib/hooks.ts';
import { useText, useUiLang, type Tx } from '../lang/index.ts';
import { waitingRows, type WaitingRow } from '../lib/waiting.ts';
import { Stated } from './vn/shared/Parts.tsx';
import type { Task } from '../../shared/tasks.ts';
import { TaskRow } from './Tasks.tsx';

function greeting() {
  const h = new Date().getHours();
  return h < 11 ? 'overview.greeting.morning' : h < 18 ? 'overview.greeting.day' : 'overview.greeting.evening';
}

export function Overview({ me }: { me: Me }) {
  const tx = useText();
  const { lang } = useUiLang();
  const fmt = useFormat();
  useTitle(tx('overview.title'));
  const { data: counts } = useQuery({ queryKey: ['overview-counts'], queryFn: () => api<OverviewCounts>('/overview/counts') });
  const grants = useQuery({ queryKey: ['overview-grants'], queryFn: () => api<OverviewGrants>('/overview/grants'), enabled: !!counts?.grants });
  const rows = [...grantRows(grants.data, tx, fmt.day), ...waitingRows(counts, lang)];
  const [arranging, setArranging] = useState(false);
  const hidden = me.overviewLayout.hidden;
  const open = counts?.grants?.openReceipts ?? 0;

  const sections: Record<OverviewSection, React.ReactNode> = {
    steps: (
      <section aria-labelledby="now">
        <div className="section-line"><h2 id="now">{tx('overview.section.steps')}</h2></div>
        {!counts ? null : rows.length === 0 ? (
          <p className="waiting-empty">{tx('overview.empty')}</p>
        ) : (
          <ol className="waiting" aria-labelledby="now">
            {rows.map((r) => (
              <li key={r.key}>
                <span className="what">{r.what}</span>
                <span className="why">{r.why}{r.passed && <b className="ausser">{r.passed}</b>}</span>
                <Link className="btn" to={r.to} aria-label={`${r.action}: ${r.what}`}><span>{r.action}</span><ChevronRight size={18} aria-hidden /></Link>
                {r.later && <RemindLater />}
              </li>
            ))}
          </ol>
        )}
      </section>
    ),
    grants: counts?.grants && <GrantAmounts query={grants} />,
    tasks: <MyTasks meId={me.id} />,
  };
  const order = arrange(me.overviewLayout).filter((k) => !hidden.includes(k));
  const title = open === 1 ? tx('overview.head.one') : open > 1 ? tx('overview.head.many', { count: open }) : tx(greeting(), { name: me.name.split(' ')[0] ?? '' });
  const waiting = !counts || open ? '' : rows.length === 0 ? tx('overview.intro.none') : rows.length === 1 ? tx('overview.intro.one') : tx('overview.intro.many', { count: rows.length });

  return (
    <div className="page">
      <PageHead title={title} intro={`${fmt.date(new Date().toISOString(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}. ${waiting}`} actions={<button className="btn btn-ghost" aria-expanded={arranging} onClick={() => setArranging(!arranging)}>{tx('overview.arrange')}</button>} />
      {arranging && <ArrangeOverview layout={me.overviewLayout} onDone={() => setArranging(false)} />}
      <div className="cockpit-main">
        {order.map((k) => <Fragment key={k}>{sections[k]}</Fragment>)}
      </div>
    </div>
  );
}

/** Deadlines and open points of the grants, in the order the server gives them. */
function grantRows(data: OverviewGrants | undefined, tx: Tx, day: (d: string | null) => string): WaitingRow[] {
  return (data?.waiting ?? []).map((w, i) => ({
    key: `grant${i}`, to: w.path, action: tx(w.kind === 'points' ? 'vn.overview.solve' : 'overview.waiting.look'),
    what: w.kind === 'points' ? tx(w.count === 1 ? 'vn.overview.points.one' : 'vn.overview.points.many', { count: w.count ?? 0 }) : w.on ? `${tx(`vn.deadline.${w.deadline ?? 'proof'}`)}: ${tx('vn.deadline.latest', { day: day(w.on) })}` : tx('vn.missing.payout_funder'),
    why: [w.project, w.funder].filter(Boolean).join(', '),
    passed: w.on && w.on < todayLocal() ? tx('budget.deadlines.passed.payout') : undefined,
  }));
}

/** Every project with its amounts, and what can be said about shifts between the lines. */
function GrantAmounts({ query }: { query: UseQueryResult<OverviewGrants> }) {
  const tx = useText();
  const fmt = useFormat();
  const amount = (cents: number | null) => (cents === null ? tx('vn.noPlan') : fmt.cents(cents));
  return (
    <section className="vn uebersicht" aria-labelledby="ov-grants">
      <h2 id="ov-grants">{tx('overview.section.grants')}</h2>
      {query.isPending && <p className="muted">{tx('vn.loading')}</p>}
      {query.isError && <div className="alert alert-error" role="alert">{tx('vn.overview.failed')} <button type="button" className="linklike" onClick={() => void query.refetch()}>{tx('vn.retry')}</button></div>}
      {query.data && !query.data.projects.length && <p className="muted">{tx('vn.overview.empty')}</p>}
      {!!query.data?.projects.length && (
        <table>
          <thead><tr><th scope="col">{tx('vn.overview.grant')}</th><th scope="col" className="r">{tx('vn.amount.approved')}</th><th scope="col" className="r">{tx('vn.amount.counted')}</th><th scope="col" className="r">{tx('vn.amount.open')}</th><th scope="col" className="r">{tx('vn.amount.rest')}</th><th scope="col">{tx('vn.overview.shift')}</th></tr></thead>
          <tbody>
            {query.data.projects.map((p) => (
              <tr key={p.projectId}>
                <th scope="row"><Link to={`/foerderungen/${p.projectId}`}>{p.name}</Link><small>{p.funders.join(', ')}</small></th>
                <td className="r z" data-l={tx('vn.amount.approved')}>{amount(p.approvedCents)}</td>
                <td className="r z" data-l={tx('vn.amount.counted')}>{fmt.cents(p.countedCents)}</td>
                <td className={`r z${p.openCents ? ' unklar' : ''}`} data-l={tx('vn.amount.open')}>{fmt.cents(p.openCents)}</td>
                <td className="r z" data-l={tx('vn.amount.rest')}>{amount(p.restCents)}</td>
                <td data-l={tx('vn.overview.shift')}>{p.shifts.map((s) => <Stated key={s.fundingId} state={s.state} missing={s.missing}>{p.shifts.length > 1 && s.funder}</Stated>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!!query.data?.projects.length && <p className="muted">{tx('vn.amount.rest')}: {tx('vn.amount.restNote')}</p>}
    </section>
  );
}

/** The saved order, with sections not yet in it (new ones) at their default place at the end. */
function arrange(layout: { order: string[] }): OverviewSection[] {
  const all = Object.keys(OVERVIEW_SECTIONS) as OverviewSection[];
  return [...layout.order.filter((k): k is OverviewSection => all.includes(k as OverviewSection)), ...all.filter((k) => !layout.order.includes(k))];
}

/** Show, hide and move the overview's sections; saved per access right away. */
function ArrangeOverview({ layout, onDone }: { layout: { order: string[]; hidden: string[] }; onDone: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const label = (k: OverviewSection) => tx(`overview.section.${k}`);
  const order = arrange(layout);
  // One save at a time, each from the layout the last one returned: quick clicks cannot undo each other.
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  async function save(next: { order: string[]; hidden: string[] }) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      qc.setQueryData(['me'], await api<Me>('/auth/me/overview', { method: 'PUT', body: next }));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  const move = (i: number, d: -1 | 1) => {
    const next = [...order];
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    void save({ order: next, hidden: layout.hidden });
  };
  return (
    <section className="section" aria-labelledby="arrange" style={{ marginBottom: 'var(--s-7)' }}>
      <h2 id="arrange">{tx('overview.arrange')}</h2>
      <ol className="arrange-list">
        {order.map((k, i) => (
          <li key={k}>
            <label className="check"><input type="checkbox" disabled={saving} checked={!layout.hidden.includes(k)} onChange={(e) => void save({ order, hidden: e.target.checked ? layout.hidden.filter((h) => h !== k) : [...layout.hidden, k] })} /> {label(k)}</label>
            <span className="actions-inline">
              <button className="btn btn-ghost" aria-label={tx('overview.moveUp', { name: label(k) })} disabled={saving || i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} aria-hidden /></button>
              <button className="btn btn-ghost" aria-label={tx('overview.moveDown', { name: label(k) })} disabled={saving || i === order.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} aria-hidden /></button>
            </span>
          </li>
        ))}
      </ol>
      <div className="actions-row"><button className="btn" onClick={onDone}>{tx('overview.done')}</button></div>
    </section>
  );
}

/** Open tasks assigned to me, soonest first; hidden when there are none. */
function MyTasks({ meId }: { meId: string }) {
  const qc = useQueryClient();
  const tx = useText();
  const { data } = useQuery({ queryKey: ['tasks', 'mine'], queryFn: () => api<Task[]>('/tasks?filter=mine') });
  if (!data?.length) return null;
  return (
    <section className="section" aria-labelledby="my-tasks">
      <h2 id="my-tasks">{tx('overview.section.tasks')}</h2>
      <ul className="task-list" aria-label={tx('overview.section.tasks')}>
        {data.slice(0, 5).map((t) => <TaskRow key={t.id} t={t} meId={meId} onChange={() => qc.invalidateQueries({ queryKey: ['tasks'] })} />)}
      </ul>
      <p className="meta" style={{ marginTop: 'var(--s-2)' }}><Link to="/aufgaben">{data.length > 5 ? tx('overview.allTasks', { count: data.length }) : tx('overview.toTasks')}</Link></p>
    </section>
  );
}
