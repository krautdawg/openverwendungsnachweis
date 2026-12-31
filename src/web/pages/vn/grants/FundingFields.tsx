import { useId } from 'react';
import { FINANCINGS, FUNDER_KINDS } from '../../../../shared/vn/common.ts';
import type { Funding } from '../../../../shared/vn/grants.ts';
import { Field } from '../../../components/Field.tsx';
import { MoneyField } from '../../../components/MoneyField.tsx';
import { useText } from '../../../lang/index.ts';

/** Who gives how much, by which reference and in which way. `err` finds the server's message for a field. */
export function FundingFields({ of, err }: { of?: Funding; err: (field: string) => string | undefined }) {
  const tx = useText();
  const id = useId();
  return (
    <>
      <div className="form-row">
        <Field label={tx('grants.funder')} name="funder" required maxLength={200} defaultValue={of?.funder} error={err('funder')} />
        <div className="field">
          <label htmlFor={`${id}-kind`}>{tx('grants.funderKind')}</label>
          <select id={`${id}-kind`} name="funderKind" className="select" required defaultValue={of?.funderKind ?? ''} aria-invalid={!!err('funderKind') || undefined}>
            <option value="" disabled>{tx('grants.choose')}</option>
            {FUNDER_KINDS.map((k) => <option key={k} value={k}>{tx(`vn.funder.${k}`)}</option>)}
          </select>
          {err('funderKind') && <span className="error" role="alert">{tx('grants.choose')}</span>}
        </div>
      </div>
      <div className="form-row">
        <MoneyField label={tx('grants.amount')} name="amountCents" defaultCents={of?.amountCents} error={err('amountCents') && tx('grants.amount.missing')} />
        <Field label={`${tx('grants.reference')} ${tx('shell.optional')}`} name="reference" maxLength={100} defaultValue={of?.reference ?? ''} hint={tx('grants.reference.hint')} error={err('reference')} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-fin`}>{tx('grants.financing')}</label>
        <select id={`${id}-fin`} name="financing" className="select" defaultValue={of?.financing ?? ''} aria-describedby={`${id}-fin-hint`}>
          <option value="">{tx('grants.financing.unknown')}</option>
          {FINANCINGS.map((k) => <option key={k} value={k}>{tx(`grants.financing.${k}`)}</option>)}
        </select>
        <span className="hint" id={`${id}-fin-hint`}>{tx('grants.financing.hint')}</span>
      </div>
    </>
  );
}

/** The fields above as the API takes them. An amount that cannot be read is sent as null, so the server refuses it. */
export const fundingOf = (f: FormData) => ({
  funder: String(f.get('funder') ?? ''), funderKind: String(f.get('funderKind') ?? ''), reference: String(f.get('reference') ?? ''), financing: (f.get('financing') as string) || null, amountCents: f.get('amountCents') ? Number(f.get('amountCents')) : null,
});
