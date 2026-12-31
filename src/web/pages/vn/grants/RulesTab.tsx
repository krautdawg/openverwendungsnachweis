import { useIsFetching } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { api } from '../../../lib/api.ts';
import { useText } from '../../../lang/index.ts';
import type { TabProps } from '../shared/ProjectFrame.tsx';
import { Access } from './Access.tsx';
import { Facts } from './Facts.tsx';
import { FundingSection } from './FundingSection.tsx';
import { problemLines, ReopenedContext, useSave, type Reopened } from './lib.ts';
import { PlanSection, type PlanStart } from './PlanSection.tsx';
import './grants.css';

/** Tab "Regeln": VAT and completion, then per funder rules and letters, the plan (`#plan`) and who has access. Anchors: #umsatzsteuer, #zeitraum, #plan, #zugang. */
export function RulesTab({ project }: TabProps) {
  const tx = useText();
  const { hash, state } = useLocation();
  const [reopened, setReopened] = useState<Reopened>((state as { reopened?: Reopened } | null)?.reopened ?? []);
  const [start, setStart] = useState<PlanStart>();
  // Other pages link to a part of this one; the parts above it have to be there first, or the page would move on.
  const loading = useIsFetching({ queryKey: ['project', project.id] }) > 0;
  const seen = useRef<string>(undefined);
  useEffect(() => {
    if (loading || !hash || seen.current === hash) return;
    // A moment, because the parts start loading only after this first ran.
    const t = setTimeout(() => {
      seen.current = hash;
      const el = document.getElementById(hash.slice(1));
      el?.scrollIntoView();
      el?.focus({ preventScroll: true });
    }, 80);
    return () => clearTimeout(t);
  }, [loading, hash]);
  const report = (r: Reopened) => {
    setReopened(r);
    if (r.length) window.scrollTo({ top: 0 });
  };
  const nos = reopened.map((r) => r.ownNo ?? tx('vn.receipt.noNumber'));

  return (
    <ReopenedContext value={report}>
      <div className="regeln">
        <div role="status">
          {reopened.length > 0 && (
            <div className="alert alert-warn">
              <b>{tx(reopened.length === 1 ? 'grants.reopened.one' : 'grants.reopened.many', { count: reopened.length })}</b> {nos.slice(0, 12).join(', ')}{nos.length > 12 && ' …'}. <Link to={`/offen?foerderung=${project.id}`}>{tx('grants.reopened.look')}</Link>
            </div>
          )}
        </div>
        <Facts project={project} />
        {project.fundings.map((f, i) => (
          <FundingSection key={f.id} project={project} funding={f} first={i === 0} primary={i === 0 && !!project.vatBasis} onPlan={(letter) => setStart({ letterId: letter.id, approvedOn: letter.letterOn })} />
        ))}
        {project.mayManage && <p className="weiterer"><Link className="btn" to={`/foerderungen?neu&plan=${project.id}`}>{tx('grants.newFunder.add')}</Link> <span className="muted">{tx('grants.which.sharedWhy')}</span></p>}
        <PlanSection key={start?.letterId ?? 'plan'} project={project} start={start} onDone={() => setStart(undefined)} />
        {project.mayManage && <Access projectId={project.id} />}
        {project.mayManage && <Remove id={project.id} />}
      </div>
    </ReopenedContext>
  );
}

function Remove({ id }: { id: string }) {
  const tx = useText();
  const nav = useNavigate();
  const { save, busy, error } = useSave();
  const [asked, setAsked] = useState(false);
  return (
    <section aria-labelledby="weg">
      <h2 id="weg">{tx('grants.delete.title')}</h2>
      <p className="muted">{tx('grants.delete.why')}</p>
      <div className="actions-row">
        {asked ? (
          <>
            <button className="btn btn-danger" disabled={busy} autoFocus onClick={() => void save(async () => { await api(`/projects/${id}`, { method: 'DELETE' }); void nav('/foerderungen'); })}>{tx('grants.delete.sure')}</button>
            <button className="btn btn-ghost" onClick={() => setAsked(false)}>{tx('shell.cancel')}</button>
          </>
        ) : <button className="btn" onClick={() => setAsked(true)}>{tx('grants.delete')}</button>}
      </div>
      {error && <div className="alert alert-error" role="alert">{problemLines(error.problem)}</div>}
    </section>
  );
}
