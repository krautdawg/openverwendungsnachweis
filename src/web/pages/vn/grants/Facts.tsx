import { useState, type FormEvent } from 'react';
import { VAT_BASES, type VatBasis } from '../../../../shared/vn/common.ts';
import type { Project } from '../../../../shared/vn/grants.ts';
import { InlineEdit } from '../../../components/InlineEdit.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { problemLines, useDone, useSave } from './lib.ts';

/** What the app needs to know about the project itself. The VAT question comes without a recommendation; without an answer nothing counts. */
export function Facts({ project }: { project: Project }) {
  const tx = useText();
  const fmt = useFormat();
  const { save, busy, error } = useSave();
  const [editing, setEditing] = useState(false);
  const [vat, setVat] = useState<VatBasis | null>(null);
  const patch = (body: object) => api<Project>(`/projects/${project.id}`, { method: 'PATCH', ifMatch: project.version, body });
  const done = useDone();
  // InlineEdit shows the error itself, so this one throws.
  const inline = async (body: object) => done(await patch(body));
  const asking = project.mayManage && (editing || !project.vatBasis);
  const chosen = vat ?? project.vatBasis;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!chosen) return;
    if (await save(() => patch({ vatBasis: chosen }))) { setEditing(false); setVat(null); }
  }
  const text = (value: string | null, field: 'name' | 'completedOn' | 'note', label: string, type: 'text' | 'date' | 'textarea') => project.mayManage
    ? <InlineEdit label={label} value={value} type={type} field={field} display={type === 'date' ? (v) => fmt.day(v) : undefined} onSave={(v) => inline({ [field]: field === 'completedOn' ? v || null : v })} />
    : <span className="wert">{(type === 'date' ? fmt.day(value) : value) || tx('grants.none')}</span>;

  return (
    <section aria-labelledby="umsatzsteuer">
      <h2 id="umsatzsteuer" tabIndex={-1}>{tx('grants.facts')}</h2>
      <dl className="fakten">
        <div>
          <dt>{tx('grants.vat')}</dt>
          <dd>
            {asking ? (
              <form onSubmit={(e) => void submit(e)}>
                <p>{tx('grants.vat.question')} {!project.vatBasis && <b className="unklar">{tx('grants.vat.open')}</b>}</p>
                <fieldset className="wahl">
                  <legend className="sr-only">{tx('grants.vat.question')}</legend>
                  {VAT_BASES.map((b) => <label key={b}><input type="radio" name="vat" checked={chosen === b} onChange={() => setVat(b)} /><span><b>{tx(`grants.vat.${b}`)}</b><small>{tx(`grants.vat.${b}Why`)}</small></span></label>)}
                </fieldset>
                <p className="muted">{tx('grants.vat.neutral')} {project.vatBasis && tx('grants.vat.effect')}</p>
                <div className="actions-row">
                  <button className="btn btn-primary" disabled={!chosen || busy}>{tx('shell.save')}</button>
                  {editing && <button type="button" className="btn btn-ghost" onClick={() => { setEditing(false); setVat(null); }}>{tx('shell.cancel')}</button>}
                </div>
              </form>
            ) : (
              <span className="wert">
                {project.vatBasis ? tx(`grants.vat.${project.vatBasis}`) : <b className="unklar">{tx('grants.vat.open')}</b>}
                {project.mayManage && <button type="button" className="btn" onClick={() => setEditing(true)}>{tx('shell.change')}<span className="sr-only"> {tx('grants.vat')}</span></button>}
              </span>
            )}
            {error && <div className="alert alert-error" role="alert">{problemLines(error.problem)}</div>}
          </dd>
        </div>
        <div><dt>{tx('grants.completedOn')}</dt><dd>{text(project.completedOn, 'completedOn', tx('grants.completedOn'), 'date')}<small className="muted">{tx('grants.completedOn.hint')}</small></dd></div>
        <div><dt>{tx('grants.name')}</dt><dd>{text(project.name, 'name', tx('grants.name'), 'text')}</dd></div>
        <div><dt>{tx('grants.note')}</dt><dd>{text(project.note, 'note', tx('grants.note'), 'textarea')}</dd></div>
      </dl>
    </section>
  );
}
