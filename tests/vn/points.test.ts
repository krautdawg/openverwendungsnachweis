import { describe, expect, it } from 'vitest';
import { counts, POINT_CODES, pointsOf, type PointCode, type PointFunding, type PointParent, type PointProject, type PointReceipt, type PointShare } from '../../src/shared/vn/points.ts';

const TODAY = '2026-07-20';
const receipt: PointReceipt = { id: '2', kind: 'bill', payee: 'Druckhaus Muster', reason: 'Plakate', invoiceNo: 'R-1', paidOn: '2026-07-01', amountCents: 11_900, netCents: 10_000, invoiceCents: null, paymentProof: 'paper', state: 'open', agentDraft: false, reasons: [] };
const shares: PointShare[] = [{ projectId: 'P', basis: 'gross', cents: 11_900 }];
const projects: PointProject[] = [{ id: 'P', vatBasis: 'gross' }, { id: 'Q', vatBasis: 'gross' }];
const fundings: PointFunding[] = [{ id: 'fP', projectId: 'P', funder: 'Bund', period: { from: '2026-03-01', to: '2026-12-31' } }, { id: 'fQ', projectId: 'Q', funder: 'Stadt', period: { from: '2026-05-01', to: '2026-08-31' } }];
interface Case { r?: Partial<PointReceipt>; s?: PointShare[]; p?: PointProject[]; f?: PointFunding[]; twins?: Parameters<typeof pointsOf>[4]; parent?: PointParent; siblings?: Parameters<typeof pointsOf>[6] }
const run = (c: Case = {}) => pointsOf({ ...receipt, ...c.r }, c.s ?? shares, c.p ?? projects, c.f ?? fundings, c.twins ?? [], c.parent ?? null, c.siblings ?? [], TODAY);
const codes = (c?: Case) => run(c).map((p) => p.code);
const other = (over: object = {}) => ({ id: '1', ownNo: 'R05', payee: ' druckhaus  MUSTER ', amountCents: 11_900, paidOn: '2026-07-01', ...over });

/** One case per row of design §3.1; the check at the end makes sure that none is missing. */
const CASES: Record<PointCode, Case> = {
  payday: { r: { paidOn: null } },
  payee: { r: { payee: null } },
  reason: { r: { reason: null } },
  unassigned: { s: [] },
  over: { s: [{ projectId: 'P', basis: 'gross', cents: 11_901 }] },
  future: { r: { paidOn: '2026-07-21' } },
  sign: { s: [{ projectId: 'P', basis: 'gross', cents: -100 }] },
  vat_open: { p: [{ id: 'P', vatBasis: null }] },
  basis: { p: [{ id: 'P', vatBasis: 'net' }] },
  net_missing: { r: { netCents: null }, p: [{ id: 'P', vatBasis: 'net' }], s: [{ projectId: 'P', basis: 'net', cents: 10_000 }] },
  period_missing: { f: [{ id: 'fP', projectId: 'P', funder: 'Bund', period: null }] },
  outside: { r: { paidOn: '2026-02-28' } },
  duplicate: { twins: [other()] },
  agent: { r: { agentDraft: true } },
  payment_proof: { r: { paymentProof: null } },
  invoice_over: { r: { invoiceCents: 20_000 }, siblings: [other({ amountCents: 8_101 })] },
  credit_short: { r: { amountCents: -11_900, netCents: -10_000 }, s: [{ projectId: 'P', basis: 'gross', cents: -3_569 }, { projectId: 'Q', basis: 'gross', cents: -8_330 }], parent: { id: '0', ownNo: 'R04', amountCents: 119_000, netCents: 100_000, shares: [{ projectId: 'P', basis: 'gross', cents: 35_700 }, { projectId: 'Q', basis: 'gross', cents: 83_300 }] } },
};

describe('points', () => {
  it('a complete receipt has none', () => {
    expect(run()).toEqual([]);
    expect(run({ r: { paidOn: TODAY } })).toEqual([]);
  });

  it.each(Object.entries(CASES))('%s', (code, c) => {
    expect(codes(c)).toEqual([code]);
    expect(counts(run(c))).toBe(['payment_proof', 'invoice_over', 'credit_short'].includes(code));
  });

  it('every code has its case', () => expect(Object.keys(CASES).sort()).toEqual([...POINT_CODES].sort()));

  it('say by how much', () => {
    const at = (code: PointCode) => run(CASES[code])[0]!;
    expect(at('over')).toMatchObject({ cents: 1, facts: { basis: 'gross' } });
    expect(at('invoice_over')).toMatchObject({ cents: 1, facts: { paidCents: 20_001, invoiceCents: 20_000 } });
    expect(at('credit_short')).toMatchObject({ cents: 1, projectId: 'P', facts: { ownNo: 'R04' } });
    expect(at('outside')).toMatchObject({ projectId: 'P', facts: { funder: 'Bund', from: '2026-03-01', to: '2026-12-31' } });
    expect(at('duplicate').facts).toEqual({ receiptId: '1', ownNo: 'R05' });
  });

  it('a reason answers its own question and no other', () => {
    expect(codes({ ...CASES.outside, r: { ...CASES.outside.r, reasons: [{ rule: 'period', fundingId: 'fP' }] } })).toEqual([]);
    expect(codes({ ...CASES.outside, r: { ...CASES.outside.r, reasons: [{ rule: 'period', fundingId: 'fQ' }] } })).toEqual(['outside']);
    expect(codes({ ...CASES.duplicate, r: { reasons: [{ rule: 'duplicate', fundingId: null }] } })).toEqual([]);
    expect(codes({ r: { paymentProof: null, reasons: [{ rule: 'payment', fundingId: null }] } })).toEqual([]);
    expect(codes({ ...CASES.invoice_over, r: { ...CASES.invoice_over.r, reasons: [{ rule: 'invoice', fundingId: null }] } })).toEqual([]);
    expect(codes({ ...CASES.payday, r: { paidOn: null, reasons: [{ rule: 'period', fundingId: 'fP' }, { rule: 'duplicate', fundingId: null }] } })).toEqual(['payday']);
  });

  it('each funder of a project has a say about the period', () => {
    const second: PointFunding = { id: 'f2', projectId: 'P', funder: 'Stiftung', period: { from: '2026-07-02', to: '2026-12-31' } };
    expect(run({ f: [...fundings, second] })).toMatchObject([{ code: 'outside', facts: { funder: 'Stiftung' } }]);
    // One funder's word does not speak for the other.
    const both = { f: [...fundings, second], r: { paidOn: '2026-02-28' } };
    expect(run(both)).toMatchObject([{ code: 'outside', fundingId: 'fP' }, { code: 'outside', fundingId: 'f2' }]);
    expect(run({ ...both, r: { ...both.r, reasons: [{ rule: 'period', fundingId: 'fP' }] } })).toMatchObject([{ code: 'outside', fundingId: 'f2' }]);
    expect(codes({ f: [] })).toEqual(['period_missing']);
    expect(codes({ r: { paidOn: '2026-05-01' } })).toEqual([]);
  });

  it('of two equal receipts the one that counts is never the duplicate, whichever is older', () => {
    const later = other({ id: '3' });
    expect(codes({ twins: [later] })).toEqual([]);
    expect(codes({ twins: [{ ...later, state: 'counted' }] })).toEqual(['duplicate']);
    expect(codes({ r: { state: 'counted' }, twins: [other({ state: 'counted' }), { ...later, state: 'counted' }] })).toEqual([]);
  });

  it('a mixed project takes both kinds of shares, up to exactly 100 %', () => {
    const p: PointProject[] = [{ id: 'P', vatBasis: 'mixed' }];
    expect(codes({ p, s: [{ projectId: 'P', basis: 'net', cents: 6_000 }, { projectId: 'P', basis: 'gross', cents: 4_760 }] })).toEqual([]);
    expect(codes({ p, s: [{ projectId: 'P', basis: 'net', cents: 10_000 }, { projectId: 'P', basis: 'gross', cents: 1_900 }] })).toEqual(['over']);
  });

  it('nothing is asked about a receipt that was left out', () => expect(run({ r: { state: 'left_out', paidOn: null, payee: null } })).toEqual([]));
});
