import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ADMIN_ROLE } from '../../../../shared/access.ts';
import type { Me } from '../../../../shared/auth.ts';
import { AGENT_SCOPES, type AgentScope } from '../../../../shared/vn/common.ts';
import type { GrantSettings as Settings } from '../../../../shared/vn/settings.ts';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';

const KEY = ['grant-settings'];

/** Settings → Fördermittel: the Monday mail, and what agents may read. Changing the scope takes an admin, the tick and a fresh confirmation. */
export function GrantSettings({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  const qc = useQueryClient();
  useTitle(tx('vn.settings.title'));
  const { data, isError, refetch } = useQuery({ queryKey: KEY, queryFn: () => api<Settings>('/grant-settings') });
  const [chosen, setChosen] = useState<AgentScope>();
  const [understood, setUnderstood] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<'digest' | 'agents'>();
  const [busy, setBusy] = useState(false);
  const admin = me.roles.includes(ADMIN_ROLE);

  async function save(what: 'digest' | 'agents', send: () => Promise<Settings>) {
    setError(undefined);
    setSaved(undefined);
    setBusy(true);
    try {
      qc.setQueryData(KEY, await send());
      setSaved(what);
      if (what === 'agents') { setChosen(undefined); setUnderstood(false); }
    } catch (err) {
      setError(err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : tx('shell.tryAgain'));
      void refetch();
    } finally {
      setBusy(false);
    }
  }

  if (isError) return <div className="alert alert-error" role="alert">{tx('shell.loadFailed')} <button type="button" className="linklike" onClick={() => void refetch()}>{tx('vn.retry')}</button></div>;
  if (!data) return null;
  const scope = chosen ?? data.agentScope;
  return (
    <div className="einst">
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <section aria-labelledby="gs-mail">
        <h2 id="gs-mail">{tx('vn.settings.digest.title')}</h2>
        <label className="check"><input type="checkbox" checked={data.digestMail} disabled={busy || me.permissions.settings !== 'write'} aria-describedby="gs-mail-why" onChange={(e) => { const digestMail = e.target.checked; void save('digest', () => api<Settings>('/grant-settings', { method: 'PATCH', ifMatch: data.version, body: { digestMail } })); }} /> {tx('vn.settings.digest')}</label>
        <p className="muted" id="gs-mail-why">{tx('vn.settings.digest.why')}</p>
        <p role="status">{saved === 'digest' && tx('vn.settings.saved')}</p>
      </section>
      <section aria-labelledby="gs-agents">
        <h2 id="gs-agents">{tx('vn.settings.agents.title')}</h2>
        <p className="muted">{tx('vn.settings.agents.intro')}</p>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void save('agents', () => api<Settings>('/grant-settings/agents', { method: 'PUT', body: { scope, understood } })); }}>
          <fieldset className="wahl" disabled={!admin || busy}>
            <legend className="sr-only">{tx('vn.settings.agents.title')}</legend>
            {AGENT_SCOPES.map((s) => (
              <label key={s}>
                <input type="radio" name="scope" value={s} checked={scope === s} onChange={() => { setChosen(s); setSaved(undefined); }} />
                <span><b>{tx(`vn.settings.agents.${s}`)}</b><small>{tx(`vn.settings.agents.${s}Why`)}</small></span>
              </label>
            ))}
          </fieldset>
          <p className="muted">{data.agentScopeAt ? tx('vn.settings.agents.since', { day: fmt.date(data.agentScopeAt) }) : tx('vn.settings.agents.default')} {!admin && tx('vn.settings.agents.readOnly')}</p>
          {admin && scope !== data.agentScope && (
            <>
              <label className="check"><input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} /> {tx('vn.settings.agents.understood')}</label>
              <div className="actions-row"><button className="btn btn-primary" disabled={!understood || busy}>{tx('vn.settings.agents.save')}</button></div>
            </>
          )}
          <p role="status">{saved === 'agents' && tx('vn.settings.saved')}</p>
        </form>
      </section>
    </div>
  );
}
