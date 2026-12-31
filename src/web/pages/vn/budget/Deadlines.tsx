import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { z } from 'zod';
import type { Me } from '../../../../shared/auth.ts';
import type { Deadline, deadlineList } from '../../../../shared/vn/deadlines.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { DeadlineRows } from './DeadlineRows.tsx';

/** `/fristen`: every day of every grant this person reaches, then what cannot be worked out and what is missing for it. */
export function Deadlines({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('budget.deadlines.title'));
  // Below ['project'], so every write that moves money or a rule renews it (moneyKeys).
  const { data, isError, refetch } = useQuery({ queryKey: ['project', 'all', 'deadlines'], queryFn: () => api<z.infer<typeof deadlineList>>('/deadlines') });
  const mayManage = me.permissions.grants === 'write';
  const groups = { dated: (d: Deadline) => !!d.on, unclear: (d: Deadline) => !d.on && d.state === 'unknown', without: (d: Deadline) => !d.on && !d.state };
  return (
    <div className="page vn">
      <PageHead title={tx('budget.deadlines.title')} intro={tx('budget.deadlines.intro')} />
      {isError && <div className="alert alert-error" role="alert">{tx('budget.deadlines.failed')} <button type="button" className="linklike" onClick={() => void refetch()}>{tx('vn.retry')}</button></div>}
      {!data && !isError && <p className="muted" aria-busy="true">{tx('vn.loading')}</p>}
      {data && !data.items.length && <p className="muted">{tx('budget.deadlines.empty')} <Link to="/foerderungen">{tx('budget.deadlines.toGrants')}</Link></p>}
      {data && (Object.keys(groups) as (keyof typeof groups)[]).map((g) => {
        const items = data.items.filter(groups[g]);
        return items.length > 0 && (
          <section key={g} className="grenzen" aria-labelledby={`fr-${g}`}>
            <h2 id={`fr-${g}`}>{tx(`budget.deadlines.${g}`)}</h2>
            {g === 'unclear' && <p className="muted">{tx('budget.deadlines.unclearWhy')}</p>}
            <DeadlineRows items={items} label={tx(`budget.deadlines.${g}`)} mayManage={mayManage} />
          </section>
        );
      })}
    </div>
  );
}
