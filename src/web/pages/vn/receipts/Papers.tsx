import { Camera, FileUp } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { FileRole } from '../../../../shared/vn/common.ts';
import type { Receipt } from '../../../../shared/vn/receiptForms.ts';
import { useText } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';

const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,.xml';

/** A place for papers of one kind: drop, choose or, on a phone, take a picture. The files wait in the form until it is saved. */
export function Papers({ role, stored, waiting, onAdd, onDrop, onRemove, busy }: { role: FileRole; stored: Receipt['files']; waiting: readonly File[]; onAdd: (files: File[]) => void; onDrop: (f: File) => void; onRemove?: (fileId: string) => void; busy?: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const id = useId();
  const pick = useRef<HTMLInputElement>(null);
  const shoot = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const add = (list: FileList | null) => { if (list?.length) onAdd([...list]); };
  return (
    <div className="papiere" role="group" aria-labelledby={id} data-over={over || undefined} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
      <b id={id}>{tx(role === 'bill' ? 'receipts.files.bill' : 'receipts.files.payment')}</b>
      {(stored.length > 0 || waiting.length > 0) && (
        <ul>
          {stored.map((f) => (
            <li key={f.id}>
              <a href={`/api/v1/grant-files/${f.id}?inline=true`} target="_blank" rel="noreferrer">{f.name}</a> <span className="meta">{fmt.bytes(f.sizeBytes)}</span>
              {onRemove && <button type="button" className="linklike" disabled={busy} onClick={() => onRemove(f.id)} aria-label={tx('receipts.files.removeNamed', { name: f.name })}>{tx('receipts.files.remove')}</button>}
            </li>
          ))}
          {waiting.map((f, i) => (
            <li key={`${f.name}${i}`}>
              <span>{f.name}</span> <span className="meta">{tx('receipts.files.waiting')}</span>
              <button type="button" className="linklike" disabled={busy} onClick={() => onDrop(f)} aria-label={tx('receipts.files.removeNamed', { name: f.name })}>{tx('receipts.files.remove')}</button>
            </li>
          ))}
        </ul>
      )}
      <div className="acts">
        <button type="button" className="btn" disabled={busy} aria-describedby={`${id}-how`} onClick={() => pick.current?.click()}><FileUp size={18} aria-hidden />{tx('receipts.files.choose')}</button>
        <button type="button" className="btn foto" disabled={busy} onClick={() => shoot.current?.click()}><Camera size={18} aria-hidden />{tx('receipts.files.photo')}</button>
      </div>
      <small id={`${id}-how`} className="muted">{tx('receipts.files.how')}</small>
      <input ref={pick} type="file" hidden multiple accept={ACCEPT} data-role={role} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      <input ref={shoot} type="file" hidden accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
    </div>
  );
}
