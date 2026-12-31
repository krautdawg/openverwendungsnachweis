import { Link } from 'react-router';
import { deadlinePath, type Deadline } from '../../../../shared/vn/deadlines.ts';
import { useText } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { Source, Stated } from '../shared/Parts.tsx';

/** Rows of deadlines: what, until when at the latest and what could change that, and the rule it rests on. `inProject`: the project is not named again. */
export function DeadlineRows({ items, label, mayManage, inProject }: { items: Deadline[]; label: string; mayManage: boolean; inProject?: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const today = todayLocal();
  if (!items.length) return <p className="muted">{tx('budget.deadlines.none')}</p>;
  return (
    <table aria-label={label}>
      <thead><tr><th scope="col">{tx('budget.col.what.deadline')}</th><th scope="col">{tx('budget.col.when')}</th><th scope="col">{tx('budget.col.recorded')}</th></tr></thead>
      <tbody>
        {items.map((d, i) => {
          const passed = d.on !== null && d.on < today;
          const rules = deadlinePath(d).endsWith('/regeln');
          return (
            <tr key={`${d.kind}${d.fundingId}${d.subjectId}${d.year}${i}`}>
              <th scope="row">
                <Link to={deadlinePath(d)}>{d.year ? tx('budget.deadlines.interimYear', { year: d.year }) : tx(`vn.deadline.${d.kind}`)}</Link>
                <small>{[!inProject && d.project, d.funder].filter(Boolean).join(', ')}</small>
              </th>
              <td data-l={tx('budget.col.when')}>
                {d.on && <b className={passed ? 'ausser' : undefined}>{d.kind === 'object' || d.kind === 'retention' ? fmt.day(d.on) : tx('vn.deadline.latest', { day: fmt.day(d.on) })}</b>}
                {passed && <small className="ausser">{tx(d.kind === 'payout' ? 'budget.deadlines.passed.payout' : 'budget.deadlines.passed')}</small>}
                {d.state && <Stated state={d.state} missing={d.missing} />}
                {d.notes.map((n) => <small key={n}>{tx(`vn.deadline.note.${n}`)}</small>)}
                {rules && mayManage && <Link to={deadlinePath(d)}>{tx('budget.toRules')}</Link>}
              </td>
              <td data-l={tx('budget.col.recorded')}>{d.kind === 'object' ? <small>{tx('budget.deadlines.object')}</small> : d.kind === 'retention' ? <small>{tx('budget.deadlines.retention')}</small> : <Source place={d.place} letterOn={d.letterOn} />}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
