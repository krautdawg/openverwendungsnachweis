import { ArrowLeft } from 'lucide-react';
import type { ComponentType } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { Project } from '../../../../shared/vn/grants.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { PlanTab } from '../budget/index.tsx';
import { GrantList, RulesTab } from '../grants/index.tsx';
import { PapersTab, ProofTab } from '../proof/index.tsx';
import { ReceiptsTab } from '../receipts/index.tsx';
import { useProject } from './queries.ts';

/** What every tab of a grant gets. */
export interface TabProps { project: Project; me: Me }

const TABS = { plan: PlanTab, belege: ReceiptsTab, regeln: RulesTab, nachweis: ProofTab, unterlagen: PapersTab } as const satisfies Record<string, ComponentType<TabProps>>;
type Tab = keyof typeof TABS;

/** `/foerderungen/:id?/:tab?`: the list, or one project with its tabs. Each tab belongs to a lane. */
export function Grants({ me }: { me: Me }) {
  const { id, tab = 'plan' } = useParams();
  if (!id) return <GrantList me={me} />;
  if (!(tab in TABS)) return <Navigate to={`/foerderungen/${id}`} replace />;
  return <Frame key={id} id={id} tab={tab as Tab} me={me} />;
}

function Frame({ id, tab, me }: { id: string; tab: Tab; me: Me }) {
  const tx = useText();
  const { data: project, error, refetch } = useProject(id);
  useTitle(project ? `${tx(`vn.tab.${tab}`)}: ${project.name}` : tx('nav.grants'));
  const back = <Link className="zurueck" to="/foerderungen"><ArrowLeft size={18} aria-hidden />{tx('nav.grants')}</Link>;
  if (error) {
    const gone = error instanceof ApiError && error.problem.status === 404;
    return (
      <div className="page">
        {back}
        <PageHead title={tx(gone ? 'vn.project.gone' : 'vn.project.failed')} intro={tx(gone ? 'vn.project.goneWhy' : 'vn.project.failedWhy')} actions={gone ? undefined : <button className="btn" onClick={() => void refetch()}>{tx('vn.retry')}</button>} />
      </div>
    );
  }
  if (!project) return <div className="page" aria-busy="true">{back}<PageHead title={tx('nav.grants')} intro={tx('vn.loading')} /></div>;
  const Content = TABS[tab];
  return (
    <div className="page vn">
      {back}
      <PageHead title={project.name} intro={project.fundings.map((f) => f.funder).join(', ')} />
      <nav className="subnav" aria-label={tx('vn.tabs')}>
        {(Object.keys(TABS) as Tab[]).map((t) => <Link key={t} to={`/foerderungen/${id}/${t}`} aria-current={t === tab ? 'page' : undefined}>{tx(`vn.tab.${t}`)}</Link>)}
      </nav>
      <Content project={project} me={me} />
    </div>
  );
}
