import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { z } from 'zod';
import type { accessRow } from '../../../../shared/vn/grants.ts';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { problemLines, useSave } from './lib.ts';

type Row = z.infer<typeof accessRow>;

/** Who sees this grant. People whose role sees every grant are listed and cannot be changed here; for the others access ends by itself after its last day. */
export function Access({ projectId }: { projectId: string }) {
  const tx = useText();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: ['project', projectId, 'access'], queryFn: () => api<Row[]>(`/projects/${projectId}/access`) });
  return (
    <section aria-labelledby="zugang">
      <h2 id="zugang" tabIndex={-1}>{tx('grants.access')}</h2>
      <p className="muted">{tx('grants.access.why')}</p>
      {isPending && <p className="muted" role="status">{tx('vn.loading')}</p>}
      {isError && <div className="alert alert-error" role="alert">{tx('grants.failed')} <button className="linklike" onClick={() => void refetch()}>{tx('vn.retry')}</button></div>}
      <ul className="zugang">{data?.map((u) => <Person key={`${u.userId}${u.until}${u.has}`} projectId={projectId} user={u} />)}</ul>
    </section>
  );
}

function Person({ projectId, user }: { projectId: string; user: Row }) {
  const tx = useText();
  const fmt = useFormat();
  const [until, setUntil] = useState(user.until ?? '');
  const { save, busy, error } = useSave();
  const path = `/projects/${projectId}/access/${user.userId}`;
  const over = !!user.until && user.until < todayLocal();
  const state = user.every ? 'every' : !user.has ? 'no' : over ? 'over' : user.until ? 'until' : 'open';
  return (
    <li>
      <div><b>{user.name}</b><small className={over ? 'unklar' : 'muted'}>{tx(`grants.access.${state}`, { day: user.until ? fmt.day(user.until) : '' })}</small></div>
      {!user.every && (
        <form className="actions-row" onSubmit={(e) => { e.preventDefault(); void save(() => api(path, { method: 'PUT', body: { until: until || null } })); }}>
          <label><span>{tx('grants.access.lastDay')} {tx('shell.optional')}<span className="sr-only"> {user.name}</span></span><input type="date" className="input" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
          <button className="btn" disabled={busy || (user.has && until === (user.until ?? ''))}>{tx(user.has ? 'grants.access.change' : 'grants.access.give')}<span className="sr-only"> {user.name}</span></button>
          {user.has && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void save(() => api(path, { method: 'DELETE' }))}>{tx('grants.access.take')}<span className="sr-only"> {user.name}</span></button>}
        </form>
      )}
      {error && <div className="alert alert-error" role="alert">{problemLines(error.problem)}</div>}
    </li>
  );
}
