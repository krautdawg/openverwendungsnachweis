import type { ReactNode } from 'react';
import type { Point } from '../../../../shared/vn/points.ts';
import type { Missing, RuleState } from '../../../../shared/vn/states.ts';
import { useText, type Tx } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';

type Fmt = ReturnType<typeof useFormat>;

/**
 * The brace (DESIGN.md). `closed` is a computed fact: the parts add up to the whole and none of them is open. It is silent
 * for screen readers, so the words beside it have to say the same. `lies`: always point up, otherwise only on phones.
 */
export const Klammer = ({ closed, lies }: { closed: boolean; lies?: boolean }) => <span className={`klammer ${lies ? 'liegt' : 'dreht'}${closed ? '' : ' offen'}`} aria-hidden="true" />;

/** The total in front of its brace, and a word on what it is. */
export const Whole = ({ cents, label }: { cents: number; label: ReactNode }) => <p className="ganz"><b className="z">{useFormat().euro(cents)}</b><span>{label}</span></p>;

/** Where a rule comes from: the place in the notice and the day of the letter; without them, that nobody has compared it yet. */
export function Source({ place, letterOn }: { place: string | null; letterOn: string | null }) {
  const tx = useText();
  const fmt = useFormat();
  if (!place) return <small>{tx('vn.source.none')}</small>;
  return <small>{letterOn ? tx('vn.source.letter', { place, day: fmt.day(letterOn) }) : place}</small>;
}

/** One of the three answers about a rule: ink, red or brown, always with its word, what is missing and where the rule stands. */
export function Stated({ state, missing, children, source }: { state: RuleState; missing: readonly Missing[]; children?: ReactNode; source?: { place: string | null; letterOn: string | null } }) {
  const tx = useText();
  return (
    <>
      <b className={state === 'unknown' ? 'unklar' : state === 'outside' ? 'ausser' : undefined}>{tx(`vn.state.${state}`)}</b>
      {children && <small>{children}</small>}
      {missing.map((m) => <small key={m}>{tx(`vn.missing.${m}`)}</small>)}
      {source && state !== 'unknown' && <Source {...source} />}
    </>
  );
}

export interface Amounts { approvedCents: number | null; countedCents: number; openCents: number; restCents: number | null }
/** The four amounts of a project. The rest is a calculation and says so. `open`: a word on what is open. */
export function AmountStrip({ approvedCents, countedCents, openCents, restCents, open }: Amounts & { open?: ReactNode }) {
  const tx = useText();
  const fmt = useFormat();
  const row = (label: string, cents: number | null, small?: ReactNode, unclear?: boolean) => (
    <div><dt>{label}</dt><dd className={`z${unclear ? ' unklar' : ''}`}>{cents === null ? tx('vn.noPlan') : fmt.cents(cents)}{small && <small>{small}</small>}</dd></div>
  );
  return (
    <dl className="zahlen">
      {row(tx('vn.amount.approved'), approvedCents)}
      {row(tx('vn.amount.counted'), countedCents)}
      {row(tx('vn.amount.rest'), restCents, restCents === null ? undefined : tx('vn.amount.restNote'))}
      {row(tx('vn.amount.open'), openCents, open, openCents !== 0)}
    </dl>
  );
}

/** What an open point says, with its amounts and days in the reader's language. */
export function pointText(tx: Tx, fmt: Fmt, p: Point): string {
  const f = p.facts;
  const day = (v: unknown) => fmt.day(typeof v === 'string' ? v : null);
  const euro = (v: unknown) => fmt.euro(typeof v === 'number' ? v : 0);
  const no = f.ownNo ?? tx('vn.receipt.noNumber');
  switch (p.code) {
    case 'over': return tx(f.basis === 'net' ? 'vn.point.over.net' : 'vn.point.over', { amount: euro(p.cents) });
    case 'future': return tx('vn.point.future', { day: day(f.paidOn) });
    case 'basis': return tx(f.basis === 'net' ? 'vn.point.basis.net' : 'vn.point.basis');
    case 'period_missing': return f.funder ? tx('vn.point.period_missing.funder', { funder: f.funder }) : tx('vn.point.period_missing');
    case 'outside': return tx('vn.point.outside', { day: day(f.paidOn), funder: f.funder ?? '', from: day(f.from), to: day(f.to) });
    case 'duplicate': return tx('vn.point.duplicate', { no });
    case 'invoice_over': return tx('vn.point.invoice_over', { paid: euro(f.paidCents), invoice: euro(f.invoiceCents) });
    case 'credit_short': return tx('vn.point.credit_short', { amount: euro(p.cents), no });
    default: return tx(`vn.point.${p.code}`);
  }
}

/** The open brace around a list of receipts that do not count yet. Children are `PointRow`s. */
export function OpenList({ cents, label, children }: { cents: number; label: string; children: ReactNode }) {
  const tx = useText();
  return (
    <section className="offene" aria-label={label}>
      <Whole cents={cents} label={tx('vn.open.nowhere')} />
      <Klammer closed={false} />
      <ol>{children}</ol>
    </section>
  );
}

/** One receipt with what is missing, its amount, and one button named after what to do. `amountCents` null: kept back from this person. */
export function PointRow({ title, points, hint, amountCents, action }: { title: ReactNode; points: readonly Point[]; hint?: ReactNode; amountCents: number | null; action: ReactNode }) {
  const tx = useText();
  const fmt = useFormat();
  return (
    <li>
      <div>
        <h2>{title}</h2>
        {points.map((p, i) => <p key={`${p.code}${i}`} className={p.class === 'A' ? 'unklar' : undefined}>{pointText(tx, fmt, p)}</p>)}
        {hint && <small>{hint}</small>}
      </div>
      <b className="z">{amountCents === null ? <span className="sr-only">{tx('vn.withheld')}</span> : fmt.cents(amountCents)}</b>
      {action}
    </li>
  );
}
