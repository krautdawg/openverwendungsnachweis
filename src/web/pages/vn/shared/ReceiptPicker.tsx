import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import type { Receipt, receiptList } from '../../../../shared/vn/receiptForms.ts';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';

/** Finds one receipt by number, payee, purpose or amount: search field and up to eight hits as radio buttons, so arrow keys work. */
export function ReceiptPicker({ label, value, onChange, projectId, except }: { label: string; value: string | null; onChange: (r: Receipt | null) => void; projectId?: string; except?: string }) {
  const tx = useText();
  const fmt = useFormat();
  const id = useId();
  const [search, setSearch] = useState('');
  const term = search.trim();
  const qs = new URLSearchParams({ limit: '9', ...(term ? { search: term } : {}), ...(projectId ? { projectId } : {}) });
  const { data, isError } = useQuery({ queryKey: ['receipts', 'pick', qs.toString()], queryFn: () => api<z.infer<typeof receiptList>>(`/receipts?${qs}`), placeholderData: (old) => old });
  const hits = data?.items.filter((r) => r.id !== except).slice(0, 8) ?? [];
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tx('vn.pick.placeholder')} autoComplete="off" />
      <fieldset className="wahl">
        <legend className="sr-only">{label}</legend>
        {hits.map((r) => (
          <label key={r.id}>
            <input type="radio" name={`${id}-hit`} checked={value === r.id} onChange={() => onChange(r)} />
            <span>{[r.ownNo, r.payee].filter(Boolean).join(' ') || tx('vn.receipt.noNumber')}<small>{[fmt.day(r.paidOn), r.reason].filter(Boolean).join(', ')}</small></span>
            <b className="z">{r.amountCents === null ? '' : fmt.cents(r.amountCents)}</b>
          </label>
        ))}
      </fieldset>
      <p className="hint" role="status">{isError ? tx('vn.pick.failed') : data && !hits.length ? tx('vn.pick.none') : ''}</p>
      {value && <button type="button" className="linklike" onClick={() => onChange(null)}>{tx('vn.pick.clear')}</button>}
    </div>
  );
}
