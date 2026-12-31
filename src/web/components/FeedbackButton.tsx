import { useEffect, useId, useState, type FormEvent } from 'react';
import { MessageSquareText } from 'lucide-react';
import { useLocation } from 'react-router';
import { FEEDBACK_KINDS, type FeedbackInput } from '../../shared/feedback.ts';
import { api } from '../lib/api.ts';
import { useText } from '../lang/index.ts';
import { Sheet } from './Sheet.tsx';

const EMPTY = { kind: 'problem' as FeedbackInput['kind'], message: '', wantsReply: false };

/** On every page of the shell: one mail to the operator, nothing stored. The draft survives closing and a failed send. */
export function FeedbackButton({ demo }: { demo: boolean }) {
  const tx = useText();
  const { pathname } = useLocation();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [thanks, setThanks] = useState('');

  useEffect(() => {
    if (!thanks) return;
    const timer = setTimeout(() => setThanks(''), 5000);
    return () => clearTimeout(timer);
  }, [thanks]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { sent } = await api<{ sent: boolean }>('/feedback', { method: 'POST', body: { ...draft, page: pathname } });
      setDraft(EMPTY);
      setThanks(tx(sent ? 'shell.feedback.thanks' : 'shell.feedback.demo'));
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : tx('shell.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="feedback">
        <p role="status" className={thanks ? 'feedback-thanks' : 'sr-only'}>{thanks}</p>
        <button type="button" className="btn" aria-haspopup="dialog" onClick={() => { setError(''); setThanks(''); setOpen(true); }}><MessageSquareText size={16} aria-hidden /><span>{tx('shell.feedback')}</span></button>
      </div>
      <Sheet title={tx('shell.feedback.title')} open={open} onClose={() => setOpen(false)}
        footer={<><button type="submit" form={formId} className="btn btn-primary" disabled={busy}>{tx('shell.feedback.send')}</button><button type="button" className="btn" onClick={() => setOpen(false)}>{tx('shell.cancel')}</button></>}>
        <form id={formId} className="feedback-form" onSubmit={(e) => void send(e)}>
          <p>{tx('shell.feedback.intro')}</p>
          {demo && <p><strong>{tx('shell.feedback.demo')}</strong></p>}
          <fieldset className="choice">
            <legend>{tx('shell.feedback.kind')}</legend>
            {FEEDBACK_KINDS.map((k) => <label key={k}><input type="radio" name="kind" checked={draft.kind === k} onChange={() => setDraft({ ...draft, kind: k })} /><span className="o">{tx(`shell.feedback.${k}`)}</span></label>)}
          </fieldset>
          <div className="field">
            <label htmlFor={`${formId}-m`}>{tx('shell.feedback.message')}</label>
            <textarea id={`${formId}-m`} className="textarea" rows={6} required minLength={5} maxLength={4000} value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} />
          </div>
          <label className="check"><input type="checkbox" checked={draft.wantsReply} onChange={(e) => setDraft({ ...draft, wantsReply: e.target.checked })} /> {tx('shell.feedback.reply')}</label>
          <p className="muted">{tx('shell.feedback.data')}</p>
          {error && <p className="job-error" role="alert">{error}</p>}
        </form>
      </Sheet>
    </>
  );
}
