import { ArrowLeft } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Funding, Project } from '../../../../shared/vn/grants.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { useProjects } from '../shared/queries.ts';
import { FundingFields, fundingOf } from './FundingFields.tsx';
import { problemLines, useSave, type Reopened } from './lib.ts';

const PLACED = ['name', 'funder', 'funderKind', 'reference', 'amountCents', 'letterOn', 'period.from', 'period.to', 'period.place'];

/** One form for both cases (design D1): a grant with a plan of its own, or a further funder of a plan that is already here. */
export function GrantForm({ plan }: { plan: string | null }) {
  const tx = useText();
  useTitle(tx('grants.new'));
  const nav = useNavigate();
  const projects = useProjects().data?.items ?? [];
  const [chosen, setChosen] = useState<string>();
  const [shared, setShared] = useState(!!plan);
  const projectId = chosen ?? plan ?? (projects.length === 1 ? projects[0]!.id : '');
  const { save, busy, error } = useSave();
  const err = (field: string) => error?.fieldError(field) ?? error?.fieldError(`funding.${field}`);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? '').trim();
    const period = { from: get('from'), to: get('to'), place: get('place') };
    const letterOn = get('letterOn');
    if (shared) {
      const r = await save(() => api<Funding & { reopened: Reopened }>(`/projects/${projectId}/fundings`, { method: 'POST', body: { ...fundingOf(f), letterOn, period } }));
      if (r) void nav(`/foerderungen/${projectId}/regeln`, { state: { reopened: r.reopened } });
    } else {
      // The period can come later; entered in part it is a mistake the server names.
      const r = await save(() => api<Project>('/projects', { method: 'POST', body: { name: get('name'), funding: fundingOf(f), letterOn, ...(period.from || period.to || period.place ? { period } : {}) } }));
      if (r) void nav(`/foerderungen/${r.id}/regeln`);
    }
  }

  return (
    <div className="page vn">
      <Link className="zurueck" to={plan ? `/foerderungen/${plan}/regeln` : '/foerderungen'}><ArrowLeft size={18} aria-hidden />{tx(plan ? 'grants.back' : 'nav.grants')}</Link>
      <PageHead title={tx(shared ? 'grants.newFunder' : 'grants.new')} intro={tx('grants.new.intro')} />
      <form className="form foerderform" noValidate onSubmit={(e) => void submit(e)}>
        {projects.length > 0 && (
          <fieldset className="wahl">
            <legend>{tx('grants.which')}</legend>
            <label><input type="radio" name="which" checked={!shared} onChange={() => setShared(false)} /><span><b>{tx('grants.which.own')}</b><small>{tx('grants.which.ownWhy')}</small></span></label>
            <label><input type="radio" name="which" checked={shared} onChange={() => setShared(true)} /><span><b>{tx('grants.which.shared')}</b><small>{tx('grants.which.sharedWhy')}</small></span></label>
          </fieldset>
        )}
        {shared ? (
          <div className="field">
            <label htmlFor="gf-plan">{tx('grants.which.plan')}</label>
            <select id="gf-plan" className="select" value={projectId} onChange={(e) => setChosen(e.target.value)}><option value="" disabled>{tx('grants.choose')}</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </div>
        ) : (
          <Field label={tx('grants.name')} name="name" required maxLength={200} hint={tx('grants.name.hint')} error={err('name')} />
        )}
        <FundingFields err={err} />
        <Field label={tx('grants.letterOn')} name="letterOn" type="date" required hint={tx('grants.letterOn.hint')} error={err('letterOn')} />
        <fieldset className="gruppe">
          <legend>{tx('vn.rule.period')} {!shared && tx('shell.optional')}</legend>
          <p className="muted">{tx(shared ? 'grants.period.shared' : 'grants.period.why')}</p>
          <div className="form-row">
            <Field label={tx('grants.period.from')} name="from" type="date" error={err('period.from')} />
            <Field label={tx('grants.period.to')} name="to" type="date" error={err('period.to')} />
          </div>
          <Field label={tx('grants.place')} name="place" maxLength={200} hint={tx('grants.place.hint')} error={err('period.place')} />
        </fieldset>
        {error && <div className="alert alert-error" role="alert">{problemLines(error.problem, PLACED.flatMap((p) => [p, `funding.${p}`]))}</div>}
        <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy || (shared && !projectId)}>{tx(shared ? 'grants.newFunder.save' : 'grants.new.save')}</button></div>
      </form>
    </div>
  );
}
