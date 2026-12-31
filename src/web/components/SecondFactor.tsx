import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Me } from '../../shared/auth.ts';
import { api } from '../lib/api.ts';
import { useSetMe } from '../lib/session.tsx';
import { useText } from '../lang/index.ts';

const SETTINGS = '/einstellungen/sicherheit';

/** Puts the recommendation of a second factor (a row of the open work) off for 30 days. */
export function RemindLater() {
  const tx = useText();
  const qc = useQueryClient();
  const setMe = useSetMe();
  async function postpone() {
    setMe(await api<Me>('/auth/second-factor/postpone', { method: 'POST' }));
    await qc.invalidateQueries({ queryKey: ['overview-counts'] });
    // The button is gone now: focus must not fall back to the top of the document.
    document.getElementById('main')?.focus();
  }
  return <button type="button" className="linklike later" onClick={() => void postpone()}>{tx('shell.factor.later')}</button>;
}

/** Before agent access is granted: the one place where the recommendation is urgent. */
export function AgentFactorHint({ me }: { me: Me }) {
  const tx = useText();
  if (me.mfa.enrolled) return null;
  return (
    <div className="alert alert-strong" role="note">
      <strong>{tx('shell.factor.agent')}</strong> {tx('shell.factor.agentWhy')} <Link to={SETTINGS}>{tx('shell.factor.passkey')}</Link>
    </div>
  );
}
