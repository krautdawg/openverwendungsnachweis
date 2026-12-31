import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { OFFICE_REASONS } from '../../../../shared/vn/common.ts';
import type { Point } from '../../../../shared/vn/points.ts';
import type { Receipt } from '../../../../shared/vn/receiptForms.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { Klammer, pointText, Whole } from '../shared/Parts.tsx';
import { Alert, DECISIONS, errorText, IN_RULES, isOffice, mayEnter, useReceiptName, useRefresh } from './common.tsx';
import { ReceiptForm } from './Form.tsx';
import { LeaveOut, oneReceipt, SolveButton, SolveSheet, useOutcome } from './Solve.tsx';

/** What the page before wants said here: the receipt was saved, and perhaps a paper was not. */
interface Note { saved?: boolean; problem?: string }

const Back = () => { const tx = useText(); return <Link className="zurueck" to="/belege"><ArrowLeft size={18} aria-hidden />{tx('receipts.title')}</Link>; };

/** `/belege/neu`: a new receipt; with `?gutschrift=` or `?rate=` one that belongs to another. */
export function NewReceipt({ me }: { me: Me }) {
  const tx = useText();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const credit = params.get('gutschrift');
  const parentId = credit ?? params.get('rate');
  const parent = useQuery({ ...oneReceipt(parentId ?? ''), enabled: !!parentId });
  const title = tx(credit ? 'receipts.new.credit' : parentId ? 'receipts.new.instalment' : 'receipts.new.title');
  useTitle(title);
  if (!mayEnter(me)) return <div className="page vn"><Back /><PageHead title={title} intro={tx('receipts.readOnly')} /></div>;
  if (parentId && !parent.data) return <div className="page vn"><Back /><PageHead title={title} intro={parent.isError ? tx('receipts.goneWhy') : tx('vn.loading')} /></div>;
  const p = parent.data;
  const prefill: Partial<Receipt> = !p ? {} : { payee: p.payee, invoiceNo: p.invoiceNo, invoiceOn: p.invoiceOn, ...(credit ? { creditOf: p.id, reason: tx('receipts.new.creditReason', { reason: p.reason ?? '' }).trim() } : { reason: p.reason, kind: p.kind, invoiceCents: p.invoiceCents, serviceFrom: p.serviceFrom, serviceTo: p.serviceTo }) };
  return (
    <div className="page vn">
      <Back />
      <PageHead title={title} intro={p ? tx('receipts.new.like', { no: p.ownNo ?? tx('vn.receipt.noNumber'), payee: p.payee ?? '' }) : tx('receipts.new.intro')} />
      <ReceiptForm key={parentId ?? 'new'} me={me} receipt={null} prefill={prefill} like={p} credit={!!credit} projectId={params.get('foerderung') ?? undefined} onSaved={(r, problem) => void navigate(`/belege/${r.id}`, { replace: true, state: { saved: true, problem } satisfies Note })} />
    </div>
  );
}

/** `/belege/:id`: what is open about the receipt, its split, its papers, and what else can be done with it. */
export function ReceiptPage({ me, id }: { me: Me; id: string }) {
  const tx = useText();
  const fmt = useFormat();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const name = useReceiptName();
  const outcome = useOutcome();
  const { data: r, error } = useQuery(oneReceipt(id));
  const [note, setNote] = useState<Note>((useLocation().state as Note | null) ?? {});
  const [round, setRound] = useState(0);
  const [solving, setSolving] = useState<Point>();
  const [why, setWhy] = useState('');
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  /** The form holds input nobody has saved: what loads the receipt anew has to wait, or it would be lost. */
  const [touched, setTouched] = useState(false);
  const [asking, setAsking] = useState(false);
  useTitle(r ? name(r) : tx('receipts.title'));

  if (error) {
    const gone = error instanceof ApiError && error.problem.status === 404;
    return <div className="page vn"><Back /><PageHead title={tx(gone ? 'receipts.gone' : 'receipts.failed')} intro={gone ? tx('receipts.goneWhy') : errorText(tx, error)} /></div>;
  }
  if (!r) return <div className="page vn" aria-busy="true"><Back /><PageHead title={tx('receipts.title')} intro={tx('vn.loading')} /></div>;

  const saved = (problem?: string) => { setNote({ saved: true, problem }); setTouched(false); setRound((n) => n + 1); window.scrollTo({ top: 0 }); };
  async function run(work: () => Promise<unknown>, after: () => void = () => saved()) {
    setFailed(undefined);
    setBusy(true);
    try {
      await work();
      await refresh();
      after();
    } catch (err) {
      setFailed(errorText(tx, err));
    } finally {
      setBusy(false);
    }
  }
  const post = (path: string, body?: object) => run(() => api(`/receipts/${id}/${path}`, { method: 'POST', body }));

  if (r.withheld) {
    return (
      <div className="page vn">
        <Back />
        <PageHead title={tx('receipts.kind.staff')} intro={tx('receipts.withheld.long')} />
        <ul>{r.allocations.map((a) => <li key={a.id}>{a.project}: {a.line}</li>)}</ul>
      </div>
    );
  }
  const out = r.state === 'left_out';
  const edit = r.mayWrite && !out;
  return (
    <div className="page vn">
      <Back />
      <PageHead title={name(r)} intro={[r.payee, r.paidOn && tx((r.amountCents ?? 0) < 0 ? 'receipts.refundedOn' : 'receipts.paidOn', { day: fmt.day(r.paidOn) })].filter(Boolean).join(', ')} />
      <p role="status" className="meldung">{note.saved && outcome(r)} {note.saved && !note.problem && mayEnter(me) && <Link to="/belege/neu">{tx('receipts.new.next')}</Link>}</p>
      {note.problem && <Alert>{tx('receipts.savedBut')} {note.problem}</Alert>}
      {failed && <Alert>{failed}</Alert>}
      {r.proofs.length > 0 && <p className="hinweis">{tx('receipts.frozen')} <Link to={`/foerderungen/${r.proofs[0]!.projectId}/nachweis`}>{tx('receipts.frozen.open')}</Link></p>}
      {out && <div className="hinweis"><p>{tx('receipts.leave.state', { reason: r.leftOutReason ?? '' })}</p>{r.mayWrite && <button type="button" className="btn" disabled={busy} onClick={() => void post('restore')}>{tx('receipts.leave.back')}</button>}</div>}
      {r.agentDraft && <p className="hinweis">{tx('receipts.draft')}</p>}
      {!r.mayWrite && r.elsewhereCents !== 0 && <p className="hinweis">{tx('receipts.sharedReadOnly')}</p>}

      {r.points.length > 0 && (
        <section aria-labelledby="punkte">
          <h2 id="punkte" className="klein">{tx(r.state === 'open' ? 'receipts.points.open' : 'receipts.points.later')}</h2>
          <ul className="punkte">
            {r.points.map((p, i) => (
              <li key={`${p.code}${i}`}>
                <span className={p.class === 'A' ? 'unklar' : undefined}>{pointText(tx, fmt, p)}</span>
                {r.mayWrite && (DECISIONS.includes(p.code) || IN_RULES.includes(p.code)) && <SolveButton disabled={touched} me={me} receiptId={r.id} point={p} name={name(r)} onOpen={() => { setNote({}); setSolving(p); }} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      {r.reasons.length > 0 && (
        <section aria-labelledby="gruende">
          <h2 id="gruende" className="klein">{tx('receipts.reasons')}</h2>
          <ul className="punkte">
            {r.reasons.map((x) => (
              <li key={`${x.rule}${x.fundingId}`}>
                <span><b>{tx(`receipts.reason.${x.rule}`)}{x.funder && ` (${x.funder})`}</b><small>{x.reason}</small></span>
                {edit && (!OFFICE_REASONS.includes(x.rule) || isOffice(me)) && <button type="button" className="btn" disabled={busy || touched} onClick={() => void run(() => api(`/receipts/${id}/reasons/${x.rule}${x.fundingId ? `?fundingId=${x.fundingId}` : ''}`, { method: 'DELETE' }))}>{tx('receipts.reason.back')}</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {edit ? <ReceiptForm key={round} me={me} receipt={r} onTouched={() => setTouched(true)} onSaved={(_, problem) => saved(problem)} /> : <ReadOnly r={r} />}

      {edit && (
        <section className="section" aria-labelledby="mehr">
          <h2 id="mehr" className="klein">{tx('receipts.actions')}</h2>
          <p role="status" className="muted">{touched ? tx('receipts.form.saveFirst') : ''}</p>
          <div className="acts">
            {(r.amountCents ?? 0) > 0 && <><Link className="btn" to={`/belege/neu?gutschrift=${id}`}>{tx('receipts.new.credit')}</Link><Link className="btn" to={`/belege/neu?rate=${id}`}>{tx('receipts.new.instalment')}</Link></>}
            {asking ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void run(() => api(`/receipts/${id}`, { method: 'DELETE' }), () => void navigate('/belege'))}>{tx('receipts.delete.sure')}</button> : <button type="button" className="btn btn-danger" onClick={() => setAsking(true)}>{tx('receipts.delete.do')}</button>}
          </div>
          <details className="mehr"><summary>{tx('receipts.leave.do')}</summary><LeaveOut why={why} setWhy={setWhy} busy={busy || touched} onSend={() => void post('leave-out', { reason: why })} /></details>
        </section>
      )}
      {solving && <SolveSheet me={me} receiptId={id} point={solving} onClose={() => setSolving(undefined)} onDone={() => { setSolving(undefined); saved(); }} />}
    </div>
  );
}

/** The receipt for someone who may look but not change, and for one that was left out. */
function ReadOnly({ r }: { r: Receipt }) {
  const tx = useText();
  const fmt = useFormat();
  const given = r.allocations.reduce((n, a) => n + a.cents, 0) + r.elsewhereCents;
  const facts: [string, string | null][] = [
    [tx('receipts.field.ownNo'), r.ownNo], [tx('receipts.field.paidOn'), fmt.day(r.paidOn)], [tx('receipts.field.payee'), r.payee], [tx('receipts.field.reason'), r.reason], [tx('receipts.field.netCents'), r.netCents === null ? null : fmt.euro(r.netCents)], [tx('receipts.field.invoiceNo'), r.invoiceNo], [tx('receipts.field.invoiceOn'), fmt.day(r.invoiceOn)],
    [tx('receipts.field.invoiceCents'), r.invoiceCents === null ? null : fmt.euro(r.invoiceCents)], [tx('receipts.field.splitNote'), r.splitNote], [tx('receipts.part.proof'), r.paymentProof && tx(`receipts.proof.${r.paymentProof}`)], [tx('receipts.field.note'), r.note],
  ];
  return (
    <>
      <div className="aufteilung">
        <Whole cents={r.amountCents ?? 0} label={tx((r.amountCents ?? 0) < 0 ? 'receipts.split.refunded' : 'receipts.split.paid')} />
        <Klammer closed={given === r.amountCents && r.state === 'counted'} />
        <ul className="anteile">
          {r.allocations.map((a) => <li key={a.id}><span>{a.project}: {a.line}</span><b className="z">{fmt.cents(a.cents)}</b></li>)}
          {r.elsewhereCents !== 0 && <li><span>{tx('receipts.elsewhere')}</span><b className="z">{fmt.cents(r.elsewhereCents)}</b></li>}
          {!r.allocations.length && !r.elsewhereCents && <li className="unklar">{tx('vn.point.unassigned')}</li>}
        </ul>
      </div>
      <section className="angaben" aria-labelledby="angaben">
        <h2 id="angaben">{tx('receipts.facts')}</h2>
        <dl>
          {facts.filter(([, x]) => x).map(([label, x]) => <div key={label}><dt>{label}</dt><dd>{x}</dd></div>)}
          {r.files.length > 0 && <div><dt>{tx('receipts.part.files')}</dt>{r.files.map((f) => <dd key={f.id}><a href={`/api/v1/grant-files/${f.id}?inline=true`} target="_blank" rel="noreferrer">{f.name}</a></dd>)}</div>}
        </dl>
      </section>
    </>
  );
}
