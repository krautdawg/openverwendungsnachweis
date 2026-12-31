import { useId, useState, type FormEvent } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { z } from 'zod';
import type { Me, OverviewCounts } from '../../../../shared/auth.ts';
import { IMPORT_LAYOUTS } from '../../../../shared/vn/common.ts';
import type { importList, ImportPreview } from '../../../../shared/vn/imports.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api, uploadFile } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { Refusal } from './index.tsx';

export function Start({ me, mayWrite, opened }: { me: Me; mayWrite: boolean; opened: (run: ImportPreview) => void }) {
  const tx = useText();
  useTitle(tx('import.title'));
  return (
    <div className="page vn">
      <PageHead title={tx('import.title')} intro={tx('import.intro')} />
      <div className="einlesen">
        {mayWrite ? <Upload {...{ me, opened }} /> : <p className="muted">{tx('import.readOnly')}</p>}
        <section aria-labelledby="import-kinds">
          <h2 id="import-kinds">{tx('import.kinds')}</h2>
          <dl className="arten">{IMPORT_LAYOUTS.map((k) => <div key={k}><dt>{tx(`import.kind.${k}`)}</dt><dd>{tx(`import.kind.${k}.text`)}</dd></div>)}</dl>
        </section>
      </div>
      <Runs />
    </div>
  );
}

function Upload({ me, opened }: { me: Me; opened: (run: ImportPreview) => void }) {
  const tx = useText();
  const qc = useQueryClient();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();
  const [missing, setMissing] = useState(false);
  const { data: counts } = useQuery({ queryKey: ['overview-counts'], queryFn: () => api<OverviewCounts>('/overview/counts') });
  // The server decides; this only leaves out buttons that would be refused.
  const samples = me.organization.isDemo || counts?.setup.receipts === false;

  async function read(work: () => Promise<ImportPreview>) {
    setBusy(true);
    setError(undefined);
    try {
      const run = await work();
      qc.setQueryData(['imports', run.id], run);
      void qc.invalidateQueries({ queryKey: ['imports'], exact: true });
      opened(run);
    } catch (err) {
      setError(err as Error);
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const file = new FormData(e.currentTarget).get('file') as File;
    setMissing(!file.name);
    if (file.name) void read(() => uploadFile<ImportPreview>('/imports', file, {}));
  }
  return (
    <form className="form" onSubmit={submit} noValidate>
      <Refusal error={error} />
      <div className="field">
        <label htmlFor={id}>{tx('import.file')}</label>
        <input id={id} name="file" type="file" accept=".csv,.txt,.xlsx,.ods,.xml" className="input input-file" aria-invalid={missing || undefined} aria-describedby={`${id}-hint`} />
        <span id={`${id}-hint`} className={missing ? 'error' : 'hint'} role={missing ? 'alert' : undefined}>{tx(missing ? 'import.file.missing' : 'import.file.hint')}</span>
      </div>
      <div className="acts"><button className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>{tx(busy ? 'import.reading' : 'import.read')}</button></div>
      {samples && (
        <div className="muster" role="group" aria-labelledby={`${id}-sample`}>
          <p id={`${id}-sample`}>{tx('import.sample')}</p>
          <div className="acts">{IMPORT_LAYOUTS.map((sample) => <button key={sample} type="button" className="btn" disabled={busy} onClick={() => void read(() => api('/imports/sample', { method: 'POST', body: { sample } }))}>{tx(`import.sample.${sample}`)}</button>)}</div>
        </div>
      )}
    </form>
  );
}

function Runs() {
  const tx = useText();
  const fmt = useFormat();
  const q = useInfiniteQuery({
    queryKey: ['imports'],
    queryFn: ({ pageParam }) => api<z.infer<typeof importList>>(`/imports?limit=20${pageParam && `&cursor=${pageParam}`}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const runs = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section className="section" aria-labelledby="import-runs">
      <h2 id="import-runs">{tx('import.runs')}</h2>
      {q.isPending && <div className="skeleton" style={{ width: 280 }} />}
      {q.isError && <p className="alert alert-error" role="alert">{tx('import.runs.failed')}</p>}
      {q.data && !runs.length && <p className="muted">{tx('import.runs.none')}</p>}
      {!!runs.length && (
        <table className="zeilen" aria-labelledby="import-runs">
          <thead><tr><th scope="col">{tx('import.runs.file')}</th><th scope="col">{tx('import.runs.kind')}</th><th scope="col">{tx('import.runs.when')}</th><th scope="col">{tx('import.runs.status')}</th></tr></thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id}>
                <th scope="row"><Link to={`/einlesen/${r.id}`}>{r.fileName}</Link></th>
                <td data-l={tx('import.runs.kind')}>{tx(`import.kind.${r.layout}`)}</td>
                <td data-l={tx('import.runs.when')}>{fmt.dateTime(r.createdAt)}</td>
                <td data-l={tx('import.runs.status')} className={r.status === 'committed' ? 'fertig-z' : undefined}>{tx(`import.status.${r.status}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {q.hasNextPage && <div className="actions-row"><button className="btn" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{tx('import.more')}</button></div>}
    </section>
  );
}
