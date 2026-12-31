import { Link } from 'react-router';
import type { Budget, Shift } from '../../../../shared/vn/budget.ts';
import type { Project } from '../../../../shared/vn/grants.ts';
import { useText } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';
import { Source, Stated } from '../shared/Parts.tsx';

/** What the recorded rule of each funder says about lines above the plan: the limit, where it stands, and the test that failed. */
export function Shifts({ budget, project }: { budget: Budget; project: Project }) {
  const tx = useText();
  return (
    <section className="grenzen" aria-labelledby="verschiebung">
      <h2 id="verschiebung">{tx('vn.overview.shift')}</h2>
      <table>
        <thead><tr><th scope="col">{tx('budget.col.funder')}</th><th scope="col">{tx('budget.col.recorded')}</th><th scope="col">{tx('budget.col.today')}</th></tr></thead>
        <tbody>
          {budget.shifts.map((s) => <ShiftRow key={s.fundingId} s={s} lines={budget.lines} project={project} />)}
        </tbody>
      </table>
    </section>
  );
}

function ShiftRow({ s, lines, project }: { s: Shift; lines: Budget['lines']; project: Project }) {
  const tx = useText();
  const fmt = useFormat();
  const fixed = project.fundings.find((f) => f.id === s.fundingId)?.financing === 'fixed';
  const label = (id: string) => lines.find((l) => l.lineId === id)?.label ?? '';
  return (
    <tr>
      <th scope="row">{s.funder}</th>
      <td data-l={tx('budget.col.recorded')}>
        {fixed ? tx('budget.shift.fixed') : (
          <>
            {s.rule && <span>{tx(`budget.rule.${s.rule}`, { percent: s.percent ?? 0 })}</span>}
            <Source place={s.place} letterOn={s.letterOn} />
          </>
        )}
      </td>
      <td data-l={tx('budget.col.today')}>
        <Stated state={s.state} missing={s.missing}>{s.missing.includes('plan') ? null : s.overCents ? tx('budget.shift.sum', { over: fmt.euro(s.overCents), saved: fmt.euro(s.savedCents) }) : tx('budget.shift.none')}</Stated>
        {s.failed.includes('not_covered') && <small className="ausser">{tx('budget.shift.not_covered', { amount: fmt.euro(s.uncoveredCents) })}</small>}
        {s.failed.includes('consent') && <small className="ausser">{tx('budget.shift.consent')}</small>}
        {s.lines.filter((l) => l.overCents > 0).map((l) => (
          <small key={l.lineId} className={l.failed ? 'ausser' : undefined}>
            {label(l.lineId)}: {tx('budget.shift.line', { over: fmt.euro(l.overCents) })}
            {s.rule === 'percent' && l.limitCents !== null && <> {tx(l.failed ? 'budget.shift.aboveLimit' : 'budget.shift.limit', { limit: fmt.euro(l.limitCents), above: fmt.euro(l.overCents - l.limitCents) })}</>}
          </small>
        ))}
        {project.mayManage && s.missing.some((m) => m === 'overrun' || m === 'period' || m === 'financing') && <Link to={`/foerderungen/${project.id}/regeln#zeitraum`}>{tx('budget.toRules')}</Link>}
      </td>
    </tr>
  );
}
