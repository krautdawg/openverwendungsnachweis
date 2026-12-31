import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Link } from 'react-router';
import type { Retention } from '../../../../shared/vn/deadlines.ts';
import type { Inventory } from '../../../../shared/vn/proofs.ts';
import { Field } from '../../../components/Field.tsx';
import { isActive, useJobs, type Job } from '../../../components/JobTray.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import type { TabProps } from '../shared/ProjectFrame.tsx';
import { Stated } from '../shared/Parts.tsx';
import { problemText } from './index.tsx';

/** Inventory, export of everything, how long the papers stay, and the final deletion. */
export function PapersTab({ project }: TabProps) {
  return (
    <>
      <InventoryList projectId={project.id} />
      {project.mayManage && <Export projectId={project.id} />}
      <Keeping projectId={project.id} name={project.name} mayManage={project.mayManage} />
    </>
  );
}

function Failed({ retry }: { retry: () => void }) {
  const tx = useText();
  return <div className="alert alert-error" role="alert">{tx('shell.loadFailed')} <button type="button" className="linklike" onClick={retry}>{tx('vn.retry')}</button></div>;
}

function InventoryList({ projectId }: { projectId: string }) {
  const tx = useText();
  const fmt = useFormat();
  const { data, isError, refetch } = useQuery({ queryKey: ['project', projectId, 'inventory'], queryFn: () => api<Inventory>(`/projects/${projectId}/inventory`) });
  return (
    <section className="section uebersicht" aria-labelledby="nw-inv">
      <h2 id="nw-inv">{tx('proof.inventory')}</h2>
      <p className="muted">{tx('proof.inventoryWhy')}</p>
      {isError ? <Failed retry={() => void refetch()} /> : !data ? <p className="muted" aria-busy="true">{tx('vn.loading')}</p> : data.items.length === 0 ? <p>{tx('proof.inventoryNone')}</p> : (
        <>
          <table>
            <thead><tr><th scope="col">{tx('proof.inv.what')}</th><th scope="col">{tx('proof.inv.bought')}</th><th scope="col" className="r">{tx('proof.inv.count')}</th><th scope="col" className="r">{tx('proof.inv.value')}</th><th scope="col">{tx('proof.inv.place')}</th><th scope="col">{tx('proof.inv.limit')}</th></tr></thead>
            <tbody>
              {data.items.map((i) => (i.withheld ? <tr key={i.receiptId}><td colSpan={6} className="muted">{tx('proof.staffHidden')}</td></tr> : (
                <tr key={i.receiptId}>
                  <th scope="row"><Link to={`/belege/${i.receiptId}`}>{i.what}</Link><small>{i.payee}</small></th>
                  <td className="z" data-l={tx('proof.inv.bought')}>{fmt.day(i.boughtOn)}</td>
                  <td className={`r z${i.count === null ? ' unklar' : ''}`} data-l={tx('proof.inv.count')}>{i.count ?? tx('proof.inv.countOpen')}</td>
                  <td className="r z" data-l={tx('proof.inv.value')}>{fmt.cents(i.valueCents ?? 0)}{i.count !== null && i.count > 1 && <small>{tx('proof.inv.each', { amount: fmt.cents(i.eachCents ?? 0) })}</small>}</td>
                  <td data-l={tx('proof.inv.place')}>{i.place ?? tx('proof.inv.noPlace')}{i.until && <small>{tx('proof.inv.until', { day: fmt.day(i.until) })}</small>}</td>
                  <td data-l={tx('proof.inv.limit')}>{i.perFunding.map((f) => <div key={f.fundingId} className="nw-grenze">{i.perFunding.length > 1 && <small>{f.funder}</small>}<Stated state={f.state} missing={f.missing}>{f.limitCents !== null && tx('proof.inv.limitOf', { amount: fmt.euro(f.limitCents) })}</Stated></div>)}</td>
                </tr>
              )))}
            </tbody>
          </table>
          <div className="actions-row"><a className="btn" href={`/api/v1/projects/${projectId}/inventory.pdf`} download><Download size={18} aria-hidden />PDF</a><a className="btn" href={`/api/v1/projects/${projectId}/inventory.csv`} download><Download size={18} aria-hidden />CSV</a></div>
        </>
      )}
    </section>
  );
}

function Export({ projectId }: { projectId: string }) {
  const tx = useText();
  const qc = useQueryClient();
  const { data: jobs } = useJobs();
  // The job list names no project: only what was started on this page is offered here, the rest stands in the tray.
  const [started, setStarted] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const job = jobs?.find((j) => j.id === started);
  async function start() {
    setBusy(true);
    setError(undefined);
    try {
      setStarted((await api<Job>(`/projects/${projectId}/export`, { method: 'POST' })).id);
      await qc.invalidateQueries({ queryKey: ['jobs'] });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  const running = !!job && isActive(job);
  return (
    <section className="section" aria-labelledby="nw-exp">
      <h2 id="nw-exp">{tx('proof.export')}</h2>
      <p className="muted">{tx('proof.exportWhy')}</p>
      {!!error && <div className="alert alert-error" role="alert">{problemText(error, tx)}</div>}
      {job?.status === 'failed' && <div className="alert alert-error" role="alert">{job.error ?? tx('shell.failed')}</div>}
      <p role="status">{running ? tx('proof.export.running') : job?.status === 'done' ? tx('proof.export.done') : ''}</p>
      <div className="actions-row">
        {job?.status === 'done' && job.resultFileId ? <a className="btn" href={`/api/v1/grant-files/${job.resultFileId}`} download><Download size={18} aria-hidden />{tx('proof.export.download')}</a> : <button className="btn" disabled={busy || running} onClick={() => void start()}>{tx('proof.export.start')}</button>}
      </div>
    </section>
  );
}

function Keeping({ projectId, name, mayManage }: { projectId: string; name: string; mayManage: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const { data, isError, refetch } = useQuery({ queryKey: ['project', projectId, 'retention'], queryFn: () => api<Retention>(`/projects/${projectId}/retention`) });
  return (
    <section className="section" aria-labelledby="nw-ret">
      <h2 id="nw-ret">{tx('proof.keep')}</h2>
      <p className="muted">{tx('proof.keepWhy')}</p>
      {isError ? <Failed retry={() => void refetch()} /> : !data ? <p className="muted" aria-busy="true">{tx('vn.loading')}</p> : (
        <>
          <p className="nw-ende">{data.end ? tx('proof.keepUntil', { day: fmt.day(data.end) }) : tx(data.missing.includes('filed') ? 'proof.keepNotYet' : 'proof.keepUnknown')}</p>
          {!data.end && data.missing.map((m) => <p key={m} className="unklar">{tx(`vn.missing.${m}`)}</p>)}
          {data.dates.length > 0 && (
            <ul className="nw-liste">
              {data.dates.map((d, i) => (
                <li key={i}>
                  <b className={d.on ? 'z' : 'unklar'}>{d.on ? fmt.day(d.on) : tx('vn.state.unknown')}</b>
                  <span>{tx(`proof.keep.${d.source}`, { funder: d.funder ?? '' })}{d.place && <small>{d.place}</small>}{d.missing.map((m) => <small key={m}>{tx(`vn.missing.${m}`)}</small>)}</span>
                </li>
              ))}
            </ul>
          )}
          {data.notes.map((n) => <p key={n} className="muted">{tx(`vn.deadline.note.${n}`)}</p>)}
          {mayManage && (data.mayPurge ? <Purge projectId={projectId} name={name} /> : <p className="muted">{tx('proof.purgeNot')}</p>)}
        </>
      )}
    </section>
  );
}

function Purge({ projectId, name }: { projectId: string; name: string }) {
  const tx = useText();
  const qc = useQueryClient();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState<{ receipts: number; files: number; proofs: number }>();
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      setGone(await api(`/projects/${projectId}/purge`, { method: 'POST', body: { name: typed } }));
      void qc.invalidateQueries({ queryKey: ['projects'] });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  if (gone) return <p role="status">{tx('proof.purged', gone)} <Link to="/foerderungen">{tx('nav.grants')}</Link></p>;
  const wrong = error instanceof ApiError ? error.fieldError('name') : undefined;
  return (
    <form className="nw-form nw-block" onSubmit={(e) => void submit(e)}>
      <h3>{tx('proof.purge')}</h3>
      <p>{tx('proof.purgeWhy')}</p>
      <Field label={tx('proof.purgeName', { name })} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" error={wrong} />
      {!!error && !wrong && <div className="alert alert-error" role="alert">{problemText(error, tx)}</div>}
      <div className="actions-row"><button className="btn btn-danger" disabled={busy || typed.trim() !== name}>{tx('proof.purge')}</button></div>
    </form>
  );
}
