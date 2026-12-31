import { Problem } from '../http/problem.ts';

/** Wrong input: 422 `invalid`, with the field and what is expected there. */
export const field = (name: string, message: string) => new Problem(422, 'invalid', 'Diese Angabe passt nicht.', undefined, { errors: [{ field: name, message }] });

const notCountable = (detail: string) => new Problem(409, 'receipt-not-countable', 'Der Beleg kann so nicht zählen.', detail, { points: [] });
const proofFixed = (detail: string) => new Problem(409, 'proof-fixed', 'Dieser Nachweis ist festgeschrieben.', detail);
const pointsOpen = (detail: string) => new Problem(409, 'points-open', 'Es sind noch Punkte offen.', detail);
const changed = () => new Problem(409, 'condition-changed', 'Jemand hat diese Regel inzwischen geändert.', 'Lade die Seite neu, und sieh Dir den neuen Wert an.');
const lineSource = () => field('source', 'Eine Herkunft haben nur Positionen für Einnahmen.');

/**
 * What the named constraints and triggers of migrations 1000 to 1003 mean for a person (design §1.1). The error handler
 * asks here first. A route finds the problem before and says more, for example by how many cents a split is too high;
 * this is the second lock.
 */
export const REFUSALS: Record<string, () => Problem> = {
  receipt_over_allocated: () => new Problem(409, 'over-allocated', 'Es ist mehr verteilt, als der Beleg hergibt.', 'Alle Anteile zusammen ergeben höchstens 100 %. Es wurde nichts gespeichert.'),
  receipt_incomplete: () => notCountable('Zahltag, Empfänger oder Grund fehlt, oder der Entwurf eines Agenten ist noch nicht bestätigt.'),
  receipt_unassigned: () => notCountable('Er ist noch keiner Position zugeordnet.'),
  receipt_period_missing: () => notCountable('Für das Vorhaben ist noch kein Zeitraum mit dem Bescheid abgeglichen.'),
  allocation_basis: () => notCountable('Der Anteil ist brutto und das Vorhaben rechnet netto, oder umgekehrt. Vielleicht ist die Umsatzsteuer auch noch nicht geklärt.'),
  allocation_net: () => notCountable('Für einen Netto-Anteil fehlt der Nettobetrag des Belegs.'),
  allocation_sign: () => notCountable('Zahlung und Anteil haben verschiedene Vorzeichen.'),
  receipt_period: () => new Problem(409, 'outside-period', 'Der Zahltag liegt außerhalb des Bewilligungszeitraums.', 'Trage einen Grund ein, wenn der Förderer die Zahlung trotzdem anerkennt, oder lass den Beleg weg.'),
  receipt_left_out: () => field('reason', 'Zum Weglassen gehört ein Grund, sonst nicht.'),
  receipt_net: () => field('netCents', 'Der Nettobetrag ist höchstens so hoch wie der Zahlbetrag und hat dasselbe Vorzeichen.'),
  receipt_service: () => field('serviceTo', 'Das Ende der Leistung liegt vor ihrem Beginn.'),
  receipt_credit: () => field('creditOf', 'Nur eine Gutschrift mit negativem Betrag gehört zu einem anderen Beleg.'),
  reason_funding: () => field('fundingId', 'Zu diesem Grund gehört ein Förderer nur, wenn es um den Zeitraum geht.'),
  income_spent: () => field('spentOn', 'Einen Tag des Verbrauchs hat nur eine Auszahlung der Förderung.'),
  proof_period: () => field('to', 'Das Ende liegt vor dem Beginn.'),
  line_source: lineSource,
  condition_fixed: changed,
  condition_current: changed,
  condition_source: () => field('place', 'Zum Abgleichen gehören das Schreiben und die Stelle, an der der Wert steht.'),
  condition_period: () => field('to', 'Das Ende liegt vor dem Beginn.'),
  proof_one_draft: () => new Problem(409, 'draft-exists', 'Es gibt schon einen Entwurf für diesen Nachweis.', 'Arbeite dort weiter, oder lösche ihn zuerst.'),
  proof_open_receipts: () => pointsOpen('Ein Beleg ist noch nicht entschieden.'),
  proof_credit_open: () => pointsOpen('Eine Gutschrift fehlt noch in diesem Vorhaben.'),
  proof_payment_missing: () => pointsOpen('Bei einem Beleg fehlt der Zahlungsnachweis.'),
  proof_rows: () => new Problem(409, 'figures-changed', 'Die Zahlen haben sich inzwischen geändert.', 'Sieh sie Dir noch einmal an, dann kannst Du festschreiben.'),
  proof_incomplete: () => new Problem(409, 'figures-changed', 'Die Zahlen haben sich inzwischen geändert.', 'Sieh sie Dir noch einmal an, dann kannst Du festschreiben.'),
  proof_fixed: () => proofFixed('Seine Zeilen und Summen bleiben, wie sie sind.'),
  proof_order: () => proofFixed('Dieser Schritt passt nicht zu seinem Stand. Lade die Seite neu.'),
  proof_correction: () => proofFixed('Eine Korrektur braucht einen Grund und die Fassung, die sie ersetzt.'),
  proof_row_source: () => proofFixed('Eine Zeile gehört entweder zu einem Beleg oder zu einem Geldeingang.'),
  receipt_in_proof: () => new Problem(409, 'in-proof', 'Das steht in einem festgeschriebenen Nachweis.', 'Beginne dort zuerst eine Korrektur, dann kannst Du es ändern.', { proofs: [] }),
  plan_fixed: () => new Problem(409, 'plan-fixed', 'Auf diesem Plan beruht ein festgeschriebener Nachweis.', 'Lege eine neue Fassung an. Die Namen der Positionen bleiben.'),
};

/** The problem for a named constraint, or null when it is none of ours (the chassis then answers `conflict`). */
export const refusalOf = (constraint: string | undefined): Problem | null => (constraint && Object.hasOwn(REFUSALS, constraint) ? REFUSALS[constraint]!() : null);

/** A split above 100 %: nothing was saved. `basis` says whether the excess is gross or net. */
export const overAllocated = (overCents: number, basis: 'gross' | 'net') => new Problem(409, 'over-allocated', 'Es ist mehr verteilt, als der Beleg hergibt.', 'Alle Anteile zusammen ergeben höchstens 100 %. Es wurde nichts gespeichert.', { overCents, basis });
