import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { COLUMNS, type ImportMapping, type ImportPreview } from '../../../../shared/vn/imports.ts';
import { useText } from '../../../lang/index.ts';

type Line = ImportPreview['lines'][number];
/** The lines of all plans below their project; its name stands behind the line too, because a closed list shows only the line. */
export function LineOptions({ lines, prefix = '' }: { lines: readonly Line[]; prefix?: string }) {
  const projects = [...new Map(lines.map((l) => [l.projectId, l.project]))];
  // Money on the line of the grant needs its funder: with several of them the line stands there once for each.
  return projects.map(([id, name]) => (
    <optgroup key={id} label={name}>
      {lines.filter((l) => l.projectId === id).flatMap((l) => (l.funders.length ? l.funders.map((f) => <option key={f.id} value={`${l.id}|${f.id}`}>{l.label}, {f.funder} ({l.project})</option>) : <option key={l.id} value={prefix + l.id}>{l.label} ({l.project})</option>))}
    </optgroup>
  ));
}

/** What each column or account of the file means. `first`: nothing works without it, so it stands open at the top. */
export function Mapping({ d, first, busy, discard, save }: { d: ImportPreview; first: boolean; busy: boolean; discard: ReactNode; save: (m: ImportMapping) => Promise<boolean> }) {
  const tx = useText();
  const id = useId();
  const expense = d.lines.filter((l) => l.kind === 'expense');
  // One entry per column of the file: "c:amount" or "l:<line>".
  const [meaning, setMeaning] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(Object.entries(d.mapping.columns ?? {}).map(([c, h]) => [h, `c:${c}`])), ...Object.fromEntries(Object.entries(d.mapping.lineColumns ?? {}).map(([h, line]) => [h, `l:${line}`])),
  }));
  const [banks, setBanks] = useState(d.mapping.bankAccounts ?? []);
  const [targets, setTargets] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(d.mapping.costCentres ?? {}).map(([k, t]) => [k, t.lineId])));
  const datev = d.layout === 'datev';
  const keys = datev ? [...new Set([...d.costCentres, ...d.accounts.filter((a) => !banks.includes(a))])] : d.costCentres;

  const mean = (header: string, value: string) => setMeaning((old) => ({
    // A meaning such as the amount has one column: it moves, it is never there twice.
    ...Object.fromEntries(Object.entries(old).filter(([, v]) => !value.startsWith('c:') || v !== value)), [header]: value,
  }));
  function submit(e: FormEvent) {
    e.preventDefault();
    const of = (kind: string) => Object.entries(meaning).filter(([, v]) => v.startsWith(kind)).map(([h, v]) => [h, v.slice(2)] as const);
    const costCentres = Object.fromEntries(Object.entries(targets).flatMap(([k, lineId]) => { const l = expense.find((x) => x.id === lineId); return l ? [[k, { projectId: l.projectId, lineId }]] : []; }));
    void save({ ...(datev ? { bankAccounts: banks } : { columns: Object.fromEntries(of('c:').map(([h, c]) => [c, h])), lineColumns: Object.fromEntries(of('l:')) }), costCentres });
  }
  const title = tx(datev ? 'import.map.accounts' : 'import.map');
  const form = (
    <form className="form zuordnung" onSubmit={submit} noValidate>
      <p>{tx(d.mappingFrom === 'last_time' ? 'import.map.lastTime' : datev ? 'import.map.accounts.intro' : 'import.map.intro')}</p>
      {d.sheets.length > 1 && (
        <div className="field">
          <label htmlFor={`${id}-sheet`}>{tx('import.map.sheet')}</label>
          <select id={`${id}-sheet`} className="select" value={d.mapping.sheet ?? ''} onChange={(e) => void save({ sheet: e.target.value })}>{d.sheets.map((s) => <option key={s}>{s}</option>)}</select>
        </div>
      )}
      {datev ? (
        <fieldset className="konten">
          <legend>{tx('import.map.banks')}</legend>
          {d.accounts.map((a) => <label key={a} className="check"><input type="checkbox" checked={banks.includes(a)} onChange={(e) => setBanks(e.target.checked ? [...banks, a] : banks.filter((b) => b !== a))} /><span className="z">{a}</span></label>)}
        </fieldset>
      ) : (
        <table className="zeilen spalten">
          <caption className="sr-only">{tx('import.map')}</caption>
          <thead><tr><th scope="col">{tx('import.map.column')}</th><th scope="col">{tx('import.map.meaning')}</th></tr></thead>
          <tbody>
            {d.header.map((h, i) => (
              <tr key={h}>
                <th scope="row" id={`${id}-h${i}`}>{h}</th>
                <td>
                  <select className="select" aria-labelledby={`${id}-h${i}`} value={meaning[h] ?? ''} onChange={(e) => mean(h, e.target.value)}>
                    <option value="">{tx('import.map.none')}</option>
                    <optgroup label={tx('import.map.fields')}>{COLUMNS.map((c) => <option key={c} value={`c:${c}`}>{tx(`import.column.${c}`)}</option>)}</optgroup>
                    <LineOptions lines={expense} prefix="l:" />
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {keys.length > 0 && (
        <table className="zeilen spalten">
          <caption>{tx(datev ? 'import.map.targets.datev' : 'import.map.targets')}</caption>
          <thead className="sr-only"><tr><th scope="col">{tx('import.map.targets')}</th><th scope="col">{tx('import.rows.line')}</th></tr></thead>
          <tbody>
            {keys.map((k, i) => (
              <tr key={k}>
                <th scope="row" id={`${id}-k${i}`}>{k}</th>
                <td><select className="select" aria-labelledby={`${id}-k${i}`} value={targets[k] ?? ''} onChange={(e) => setTargets({ ...targets, [k]: e.target.value })}><option value="">{tx('import.rows.noLine')}</option><LineOptions lines={expense} /></select></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="acts"><button className={`btn${first ? ' btn-primary' : ''}`} disabled={busy} aria-busy={busy || undefined}>{tx('import.map.save')}</button>{discard}</div>
    </form>
  );
  return first ? <section className="section" aria-label={title}>{form}</section> : <details className="section klapp"><summary>{title}</summary>{form}</details>;
}
