import { useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { Link } from 'react-router';
import type { Budget } from '../../../../shared/vn/budget.ts';
import { lacksFunder, type deadlineList } from '../../../../shared/vn/deadlines.ts';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { AmountStrip } from '../shared/Parts.tsx';
import type { TabProps } from '../shared/ProjectFrame.tsx';
import { DeadlineRows } from './DeadlineRows.tsx';
import { PlanLines, useIncomeEntries, useReceiptEntries } from './PlanLines.tsx';
import { Payouts } from './Payouts.tsx';
import { Shifts } from './Shifts.tsx';

/** What was approved, what counts and what is open, line by line down to the receipt; then what the recorded rules say about it. */
export function PlanTab({ project }: TabProps) {
  const tx = useText();
  const fmt = useFormat();
  const { data: budget, isError, refetch } = useQuery({ queryKey: ['project', project.id, 'budget'], queryFn: () => api<Budget>(`/projects/${project.id}/budget`) });
  const deadlines = useQuery({ queryKey: ['project', project.id, 'deadlines'], queryFn: () => api<z.infer<typeof deadlineList>>(`/deadlines?projectId=${project.id}`) });
  const receipts = useReceiptEntries(project.id);
  const incomes = useIncomeEntries(project.id);
  if (isError) return <div className="alert alert-error" role="alert">{tx('budget.failed')} <button type="button" className="linklike" onClick={() => void refetch()}>{tx('vn.retry')}</button></div>;
  if (!budget) return <p className="muted" aria-busy="true">{tx('vn.loading')}</p>;

  const expense = budget.lines.filter((l) => l.kind === 'expense');
  const income = budget.lines.filter((l) => l.kind === 'income');
  const open = budget.openReceipts;
  const difference = budget.differenceCents;
  return (
    <>
      <AmountStrip {...budget} open={open > 0 && <Link to={`/offen?foerderung=${project.id}`}>{tx(open === 1 ? 'budget.open.one' : 'budget.open.many', { count: open })}</Link>} />
      {budget.unassignedReceipts > 0 && <p className="unklar lose"><Link to="/offen">{tx(budget.unassignedReceipts === 1 ? 'budget.unassigned.one' : 'budget.unassigned.many', { count: budget.unassignedReceipts })}</Link></p>}
      <section aria-labelledby="ausgaben">
        <h2 id="ausgaben" className="sr-only">{tx('budget.expenses')}</h2>
        {!budget.plan && <p className="muted" style={{ marginTop: 'var(--s-5)' }}>{tx('vn.missing.plan')}</p>}
        <PlanLines lines={expense} entries={receipts} />
        <p className="muted" style={{ marginTop: 'var(--s-3)' }}>
          {budget.plan && tx('budget.plan.version', { version: budget.plan.version, day: fmt.day(budget.plan.approvedOn) })}{' '}
          {project.mayManage && <Link to={`/foerderungen/${project.id}/regeln#plan`}>{tx(budget.plan ? 'budget.plan.edit' : 'budget.plan.add')}</Link>}
        </p>
      </section>
      <section className="einnahmen" aria-labelledby="einnahmen">
        <h2 id="einnahmen">{tx('budget.income')}</h2>
        <p className="muted">
          {tx('budget.received', { amount: fmt.euro(budget.receivedCents) })}{' '}
          {tx(difference === 0 ? 'budget.difference.none' : difference > 0 ? 'budget.difference.more' : 'budget.difference.less', { amount: fmt.euro(Math.abs(difference)) })}
        </p>
        <PlanLines lines={income} entries={incomes} />
      </section>
      <Shifts budget={budget} project={project} />
      <Payouts project={project} />
      <section className="grenzen" aria-labelledby="plan-fristen">
        <h2 id="plan-fristen">{tx('budget.deadlines.title')}</h2>
        {deadlines.isError && <div className="alert alert-error" role="alert">{tx('budget.deadlines.failed')} <button type="button" className="linklike" onClick={() => void deadlines.refetch()}>{tx('vn.retry')}</button></div>}
        {deadlines.isPending && <p className="muted">{tx('vn.loading')}</p>}
        {/* The payouts have their own section above, except one that belongs to no funder yet. */}
        {deadlines.data && <DeadlineRows items={deadlines.data.items.filter((d) => d.kind !== 'payout' || lacksFunder(d))} label={tx('budget.deadlines.title')} mayManage={project.mayManage} inProject />}
      </section>
    </>
  );
}
