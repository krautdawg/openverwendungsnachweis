import { FileText } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { LETTER_KINDS, type LetterKind } from '../../../../shared/vn/common.ts';
import type { ConditionKey } from '../../../../shared/vn/conditions.ts';
import type { Funding, Letter } from '../../../../shared/vn/grants.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api, uploadFile } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { problemLines, useSave, type useLetters } from './lib.ts';

/** What a letter usually changes; the rest of the rules is one table further up. */
const LEADS: Record<LetterKind, readonly (ConditionKey | 'plan')[]> = { notice: [], other: [], extension: ['period', 'proof_due'], consent: ['plan'], amendment: ['period', 'proof_due', 'plan'] };

/** The letters of the funder with their files. An extension leads to the new period or deadline, a consent to the new version of the plan. */
export function Letters({ funding, manage, letters, onRule, onPlan }: { funding: Funding; manage: boolean; letters: ReturnType<typeof useLetters>; onRule: (key: ConditionKey, letterId: string) => void; onPlan: (letter: Letter) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const [open, setOpen] = useState<Letter | 'new' | null>(null);
  return (
    <>
      <h3>{tx('grants.letters')}</h3>
      {letters.isPending && <p className="muted" role="status">{tx('vn.loading')}</p>}
      {letters.isError && <div className="alert alert-error" role="alert">{tx('grants.failed')} <button className="linklike" onClick={() => void letters.refetch()}>{tx('vn.retry')}</button></div>}
      {letters.data?.length === 0 && <p className="muted">{tx('grants.letters.none')}</p>}
      <ul className="schreiben">
        {letters.data?.map((l) => (
          <li key={l.id}>
            <div>
              <b>{tx('grants.letter.option', { kind: tx(`grants.letter.${l.kind}`), day: fmt.day(l.letterOn) })}</b>
              {l.note && <small>{l.note}</small>}
              {l.file ? <a href={`/api/v1/grant-files/${l.file.id}`} target="_blank" rel="noreferrer"><FileText size={18} aria-hidden />{l.file.name} <span className="muted">({fmt.bytes(l.file.sizeBytes)})</span></a> : <small className="muted">{tx('grants.letter.noFile')}</small>}
            </div>
            {manage && (
              <div className="actions-row">
                {LEADS[l.kind].map((x) => (x === 'plan'
                  ? <button key={x} className="btn" onClick={() => onPlan(l)}>{tx('grants.plan.new')}</button>
                  : <button key={x} className="btn" onClick={() => onRule(x, l.id)}>{tx(x === 'period' ? 'grants.letter.toPeriod' : 'grants.letter.toDue')}</button>))}
                <button className="btn" onClick={() => setOpen(l)}>{tx('shell.change')}<span className="sr-only"> {tx(`grants.letter.${l.kind}`)} {fmt.day(l.letterOn)}</span></button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {manage && <button className="btn" onClick={() => setOpen('new')}>{tx('grants.letter.add')}<span className="sr-only"> {funding.funder}</span></button>}
      {open && <LetterSheet fundingId={funding.id} letter={open === 'new' ? undefined : open} onClose={() => setOpen(null)} />}
    </>
  );
}

function LetterSheet({ fundingId, letter: given, onClose }: { fundingId: string; letter?: Letter; onClose: () => void }) {
  const tx = useText();
  const id = useId();
  const { save, busy, error } = useSave();
  // Saved, but the file did not arrive: sending again changes this letter instead of adding a second one.
  const [saved, setSaved] = useState(given);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = { kind: f.get('kind'), letterOn: f.get('letterOn'), note: f.get('note') };
    const file = f.get('file');
    const r = await save(async () => {
      const l = await api<Letter>(saved ? `/letters/${saved.id}` : `/fundings/${fundingId}/letters`, { method: saved ? 'PATCH' : 'POST', body });
      setSaved(l);
      return file instanceof File && file.size ? uploadFile<Letter>(`/letters/${l.id}/file`, file, {}, undefined, 'PUT') : l;
    });
    if (r) onClose();
  }
  return (
    <Sheet open title={tx(given ? 'grants.letter.edit' : 'grants.letter.add')} onClose={onClose}>
      <form className="form" noValidate onSubmit={(e) => void submit(e)}>
        <div className="form-row">
          <div className="field"><label htmlFor={`${id}k`}>{tx('grants.letter.kind')}</label><select id={`${id}k`} name="kind" className="select" defaultValue={given?.kind ?? 'extension'}>{LETTER_KINDS.map((k) => <option key={k} value={k}>{tx(`grants.letter.${k}`)}</option>)}</select></div>
          <Field label={tx('grants.letter.day')} name="letterOn" type="date" required defaultValue={given?.letterOn} error={error?.fieldError('letterOn')} />
        </div>
        <Field label={`${tx('grants.note')} ${tx('shell.optional')}`} name="note" maxLength={2000} defaultValue={given?.note ?? ''} />
        <div className="field"><label htmlFor={`${id}f`}>{tx(given?.file ? 'grants.letter.fileNew' : 'grants.letter.file')} {tx('shell.optional')}</label><input id={`${id}f`} name="file" type="file" className="input input-file" accept=".pdf,.jpg,.jpeg,.png" /><span className="hint">{given?.file ? tx('grants.letter.fileReplaces', { name: given.file.name }) : tx('grants.letter.fileHint')}</span></div>
        {error && <div className="alert alert-error" role="alert">{problemLines(error.problem, ['letterOn'])}</div>}
        <div className="actions-row"><button className="btn btn-primary" disabled={busy} aria-busy={busy}>{tx('shell.save')}</button><button type="button" className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button></div>
      </form>
    </Sheet>
  );
}
