import type { FunderKind, LineSource } from '../../../shared/vn/common.ts';
import type { PointCode } from '../../../shared/vn/points.ts';
import type { ProofModel } from '../../vn/proofs.ts';

/** Words of the documents for the funder: always German, without "Du", without the product's name (design §6). */

/** 123456 → "1.234,56", with a true minus sign. */
export const money = (cents: number) => (cents < 0 ? '\u2212' : '') + (Math.abs(cents) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** The same for a difference: "+100,00". */
export const signed = (cents: number) => (cents > 0 ? '+' : '') + money(cents);
/** Deviation from the plan in percent; nothing to compare with → empty. */
export const percent = (actual: number, planned: number | null) => (planned ? `${actual > planned ? '+' : actual < planned ? '\u2212' : ''}${(Math.abs(actual - planned) / planned * 100).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %` : '');

/** An authority gives a grant by a notice, anyone else funds by an agreement. */
export const isGrant = (kind: FunderKind) => kind === 'federal' || kind === 'state' || kind === 'municipal';
export const proofTitle = (m: Pick<ProofModel, 'layout' | 'proof'>) => (m.layout.kind !== 'own' ? 'Zahlen zum Übertragen' : m.proof.kind === 'interim' ? 'Zwischennachweis' : 'Verwendungsnachweis');
export const documentName = (m: ProofModel, ending: string, draft = !m.proof.frozen_at) =>
  `${proofTitle(m)} ${m.project.name}${m.proof.kind === 'interim' ? ` ${m.from.slice(0, 4)}` : ''}, Fassung ${m.proof.version}${draft ? ', Entwurf' : ''}.${ending}`.replace(/[\\/:*?"<>|]/g, '-');

export const OWN = 'Eigene Darstellung des Zuwendungsempfängers, kein amtlicher Vordruck';
export const VAT = { gross: 'mit Umsatzsteuer', net: 'ohne Umsatzsteuer', mixed: 'je Beleg mit oder ohne Umsatzsteuer' } as const;
export const sourceName = (source: LineSource | null, grant: boolean) => (source ? { grant: grant ? 'Zuwendung' : 'Förderung', public: 'Andere öffentliche Mittel', third: 'Mittel Dritter', own: 'Eigenmittel' }[source] : 'Herkunft nicht angegeben');

export const POINT: Record<PointCode, string> = {
  payday: 'Tag der Zahlung fehlt', payee: 'Empfänger fehlt', reason: 'Zweck fehlt', unassigned: 'keiner Position zugeordnet', over: 'mehr zugeordnet als bezahlt', future: 'Tag der Zahlung liegt in der Zukunft', sign: 'Vorzeichen eines Anteils passt nicht',
  vat_open: 'Umsatzsteuer nicht geklärt', basis: 'Anteil mit der falschen Umsatzsteuer', net_missing: 'Nettobetrag fehlt', period_missing: 'Zeitraum nicht mit dem Bescheid abgeglichen', outside: 'außerhalb des Zeitraums bezahlt', duplicate: 'möglicherweise doppelt erfasst', agent: 'Entwurf, noch nicht bestätigt',
  payment_proof: 'Zahlungsnachweis fehlt', invoice_over: 'mehr bezahlt, als die Rechnung lautet', credit_short: 'Gutschrift nicht vollständig angerechnet',
};
/** A point of another project of the same receipt: that it exists, not where. */
export const pointWords = (p: { code: PointCode; projectId?: string }, projectId: string) => (p.projectId && p.projectId !== projectId ? 'in einem anderen Vorhaben noch offen' : POINT[p.code]);

/** Own words for the declaration every funder asks for. It is printed unticked and unsigned: ticking and signing is up to a person. */
export const CONFIRM = ['Die Ausgaben waren notwendig.', 'Es wurde wirtschaftlich und sparsam verfahren.', 'Die Angaben stimmen mit den Büchern und den Belegen überein.'];
export const CONFIRM_NOTE = 'Vom Zuwendungsempfänger anzukreuzen und zu unterschreiben. Verlangt der Förderer einen anderen Wortlaut, gilt dieser.';
