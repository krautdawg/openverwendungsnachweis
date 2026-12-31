import { useState } from 'react';
import type { LineKind } from '../../../../shared/vn/common.ts';
import { LINE_KINDS } from '../../../../shared/vn/common.ts';
import type { PlanDto, Project } from '../../../../shared/vn/grants.ts';
import { useText } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';
import { usePlans } from '../shared/queries.ts';
import { PlanEditor } from './PlanEditor.tsx';

/** A letter that changes the plan: the new version starts with it. */
export interface PlanStart { letterId: string; approvedOn: string }

const sum = (p: PlanDto, kind: LineKind) => p.lines.filter((l) => l.kind === kind).reduce((s, l) => s + l.cents, 0);

/** The approved plan: its versions side by side, the newest first, and the editor for a new or not yet fixed one. */
export function PlanSection({ project, start, onDone }: { project: Project; start?: PlanStart; onDone: () => void }) {
  const tx = useText();
  const { data, isPending, isError, refetch } = usePlans(project.id);
  const [edit, setEdit] = useState<'new' | 'fix' | null>(start ? 'new' : null);
  const newest = data?.[0];
  const close = () => { setEdit(null); onDone(); };
  // Coming from a letter, the editor is what the reader asked for.
  const arrive = (el: HTMLElement | null) => { if (el && start) { el.scrollIntoView(); el.focus({ preventScroll: true }); } };
  return (
    <section aria-labelledby="plan">
      <h2 id="plan" tabIndex={-1} ref={arrive}>{tx('grants.plan')}</h2>
      {isPending && <p className="muted" role="status">{tx('vn.loading')}</p>}
      {isError && <div className="alert alert-error" role="alert">{tx('grants.failed')} <button className="linklike" onClick={() => void refetch()}>{tx('vn.retry')}</button></div>}
      {data && !newest && !edit && <p className="muted">{tx('grants.plan.none')}</p>}
      {newest && <Versions plans={data} />}
      {data && project.mayManage && (edit
        ? <PlanEditor key={edit} project={project} from={newest} fix={edit === 'fix'} start={start} onClose={close} />
        : (
          <div className="actions-row">
            <button className="btn" onClick={() => setEdit('new')}>{tx(newest ? 'grants.plan.new' : 'grants.plan.first')}</button>
            {newest && !newest.fixed && <button className="btn" onClick={() => setEdit('fix')}>{tx('grants.plan.fix', { version: newest.version })}</button>}
          </div>
        ))}
    </section>
  );
}

function Versions({ plans }: { plans: PlanDto[] }) {
  const tx = useText();
  const fmt = useFormat();
  // A line keeps its id through all versions; names and order come from the newest version that has it.
  const lines = (kind: LineKind) => [...new Map(plans.toReversed().flatMap((p) => p.lines).filter((l) => l.kind === kind).map((l) => [l.id, l])).values()].sort((a, b) => rank(a.id) - rank(b.id));
  const rank = (id: string) => { const i = plans[0]!.lines.findIndex((l) => l.id === id); return i < 0 ? 1e6 : i; };
  const off = sum(plans[0]!, 'expense') - sum(plans[0]!, 'income');
  return (
    <>
      <div className="table-wrap fassungen" tabIndex={0} role="region" aria-label={tx('grants.plan.versions')}>
        <table>
          <thead><tr><th scope="col">{tx('grants.plan.line')}</th>{plans.map((p) => <th key={p.id} scope="col" className="r">{tx('grants.plan.version', { version: p.version })}<small>{tx('grants.plan.of', { day: fmt.day(p.approvedOn) })}</small>{p.fixed && <small>{tx('grants.plan.fixed')}</small>}</th>)}</tr></thead>
          {LINE_KINDS.map((kind) => (
            <tbody key={kind}>
              <tr className="summe"><th scope="row">{tx(`grants.plan.${kind}`)}</th>{plans.map((p) => <td key={p.id} className="r z">{fmt.euro(sum(p, kind))}</td>)}</tr>
              {lines(kind).map((l) => (
                <tr key={l.id}>
                  <th scope="row">{l.label}{l.source && <small>{tx(`grants.source.${l.source}`)}</small>}</th>
                  {plans.map((p, i) => {
                    const cents = p.lines.find((x) => x.id === l.id)?.cents;
                    const older = plans[i + 1]?.lines.find((x) => x.id === l.id)?.cents;
                    return <td key={p.id} className="r z">{cents === undefined ? tx('grants.plan.notIn') : fmt.cents(cents)}{plans[i + 1] && cents !== undefined && older !== undefined && cents !== older && <small>{cents > older ? '+' : ''}{fmt.cents(cents - older)}</small>}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {off !== 0 && <p className="unklar">{tx('grants.plan.differs', { expense: fmt.euro(sum(plans[0]!, 'expense')), income: fmt.euro(sum(plans[0]!, 'income')) })}</p>}
    </>
  );
}
