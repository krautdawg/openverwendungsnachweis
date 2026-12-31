import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, setStepUpHandler } from '../lib/api.ts';
import { confirmPasskey } from '../lib/passkeys.ts';
import { useMe } from '../lib/session.tsx';
import { useText } from '../lang/index.ts';

/**
 * Asks for a fresh confirmation when the server wants a step-up, then lets the original request go through: a code or
 * passkey, or the password of an account without a second factor (`via: 'password'`). A session whose second factor came
 * from the organisation's identity provider (#140), or an account that has neither, confirms there instead (`via:
 * 'oidc'`): a fresh sign-in, then back here to repeat the action.
 */
export function StepUpPrompt() {
  const [pending, setPending] = useState<((ok: boolean) => void) | null>(null);
  const [via, setVia] = useState<string>();
  const viaOidc = via === 'oidc';
  const field = via === 'password' ? 'password' : 'code';
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const me = useMe();
  const tx = useText();
  // Without TOTP or a passkey, the provider sign-in is the only way to confirm.
  const hasOwnFactor = (me.data?.mfa.totp ?? true) || !!me.data?.mfa.passkey;

  useEffect(() => {
    setStepUpHandler((problem) => new Promise<boolean>((resolve) => {
      setVia((problem as { via?: string }).via);
      setPending(() => resolve);
    }));
    // Back from a failed confirmation at the identity provider.
    if (location.hash.startsWith('#bestaetigung=')) {
      history.replaceState(null, '', location.pathname + location.search);
      setError(tx('shell.stepUp.oidcFailed'));
      setVia('oidc');
      setPending(() => () => {});
    }
    return () => setStepUpHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- registers once; a language switch does not re-register
  }, []);
  useEffect(() => {
    if (pending) dialog.current?.showModal();
    else dialog.current?.close();
  }, [pending]);

  const finish = (ok: boolean) => {
    pending?.(ok);
    setPending(null);
    setError(undefined);
  };
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const typed = String(new FormData(e.currentTarget).get(field) ?? '');
    try {
      if (field === 'password') await api('/auth/step-up/password', { method: 'POST', body: { password: typed } });
      else await api('/auth/step-up', { method: 'POST', body: { code: typed.trim().toLowerCase() } });
      finish(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.errors?.[0]?.message ?? err.problem.title) : tx('shell.failed'));
    }
  }
  async function passkey() {
    setBusy(true);
    setError(undefined);
    try {
      await confirmPasskey('/auth/step-up/passkey');
      finish(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : tx('shell.stepUp.passkeyCancelled'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="stepup" aria-labelledby="stepup-title" onCancel={(e) => { e.preventDefault(); finish(false); }}>
      {/* Only while it asks: what was typed must not stay in the page. */}
      {pending && <form onSubmit={submit} noValidate className="form">
        <h2 id="stepup-title">{tx('shell.stepUp.title')}</h2>
        {viaOidc && (
          <>
            <p className="muted">{tx('shell.stepUp.oidcIntro')}</p>
            {!hasOwnFactor && error && <p className="error" role="alert">{error}</p>}
            <div className="actions-row" style={{ marginTop: 0 }}>
              <a className="btn btn-primary" href={`/api/v1/auth/oidc/start?stepup=1&zurueck=${encodeURIComponent(location.pathname + location.search)}`}>{tx('shell.stepUp.oidcButton')}</a>
              {!hasOwnFactor && <button type="button" className="btn btn-ghost" onClick={() => finish(false)}>{tx('shell.cancel')}</button>}
            </div>
          </>
        )}
        {(!viaOidc || hasOwnFactor) && (
          <>
            <p className="muted">{viaOidc ? tx('shell.stepUp.orOwn') : field === 'password' ? tx('shell.stepUp.passwordIntro') : tx('shell.stepUp.intro')}</p>
            <div className="field">
              <label htmlFor="stepup-proof">{tx(`shell.stepUp.${field}`)}</label>
              <input id="stepup-proof" name={field} className="input" {...(field === 'password' ? { type: 'password', autoComplete: 'current-password' } : { inputMode: 'numeric', autoComplete: 'one-time-code' })} autoFocus aria-invalid={!!error} aria-describedby={error ? 'stepup-error' : undefined} />
              {error && <span className="error" id="stepup-error" role="alert">{error}</span>}
            </div>
            <div className="actions-row" style={{ marginTop: 0 }}>
              <button className="btn btn-primary">{tx('shell.stepUp.confirm')}</button>
              {me.data?.mfa.passkey && <button type="button" className="btn" aria-busy={busy} disabled={busy} onClick={() => void passkey()}>{tx('shell.stepUp.passkey')}</button>}
              <button type="button" className="btn btn-ghost" onClick={() => finish(false)}>{tx('shell.cancel')}</button>
            </div>
          </>
        )}
      </form>}
    </dialog>
  );
}
