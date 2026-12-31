import { Link, useParams, useSearchParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import type { TabProps } from '../shared/ProjectFrame.tsx';
import { mayEnter } from './common.tsx';
import { NewReceipt, ReceiptPage } from './Detail.tsx';
import { IncomeList } from './Incomes.tsx';
import { ReceiptList } from './List.tsx';
import './receipts.css';

export { OpenPoints } from './Open.tsx';

/** Lane l2: `/belege`, `/belege/neu`, `/belege/:id`. */
export function Receipts({ me }: { me: Me }) {
  const { id } = useParams();
  if (id === 'neu') return <NewReceipt me={me} />;
  return id ? <ReceiptPage key={id} me={me} id={id} /> : <Overview me={me} />;
}

function Overview({ me }: { me: Me }) {
  const tx = useText();
  const [params] = useSearchParams();
  const income = params.get('ansicht') === 'eingaenge';
  useTitle(tx(income ? 'receipts.income.title' : 'receipts.title'));
  return (
    <div className="page vn">
      <PageHead title={tx(income ? 'receipts.income.title' : 'receipts.title')} intro={tx(income ? 'receipts.income.intro' : 'receipts.intro')} actions={!income && mayEnter(me) ? <Link className="btn btn-primary" to="/belege/neu">{tx('receipts.new.title')}</Link> : undefined} />
      <nav className="subnav" aria-label={tx('receipts.views')}>
        <Link to="/belege" aria-current={income ? undefined : 'page'}>{tx('receipts.view.out')}</Link>
        <Link to="/belege?ansicht=eingaenge" aria-current={income ? 'page' : undefined}>{tx('receipts.income.title')}</Link>
      </nav>
      {income ? <IncomeList me={me} /> : <ReceiptList />}
    </div>
  );
}

/** The tab `belege` of one project: what was paid, and what was received. */
export function ReceiptsTab({ project, me }: TabProps) {
  const tx = useText();
  return (
    <>
      <section aria-labelledby="tab-aus">
        <div className="kopf"><h2 id="tab-aus">{tx('receipts.view.out')}</h2>{project.mayWrite && <Link className="btn btn-primary" to={`/belege/neu?foerderung=${project.id}`}>{tx('receipts.new.title')}</Link>}</div>
        <ReceiptList projectId={project.id} />
      </section>
      <section className="section" aria-labelledby="tab-ein"><h2 id="tab-ein">{tx('receipts.income.title')}</h2><IncomeList me={me} projectId={project.id} /></section>
    </>
  );
}
