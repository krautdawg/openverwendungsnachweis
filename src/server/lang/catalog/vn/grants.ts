import { laneTexts } from './lane.ts';

/**
 * Server texts of lane l1, projects, rules and plans. `de` and `en` hold the same keys, all starting with `grants.` (mails, files; read with msg()).
 * `problems` pairs every German title, detail and field message of the lane's routes with its English.
 */
export const grantsTexts = laneTexts({
  de: {},
  en: {},
  problems: [
    ['Dieser Wert passt nicht zu dieser Regel.', 'This value does not fit this rule.'],
    ['Dieses Schreiben gehört nicht zu dieser Förderung.', 'This letter does not belong to this grant.'],
    ['Dieses Schreiben gehört nicht zu diesem Vorhaben.', 'This letter does not belong to this project.'],
    ['Diese Vorlage gibt es nicht.', 'This template does not exist.'],
    ['Jede Regel kommt höchstens einmal vor.', 'Each rule can appear only once.'],
    ['Eine Position bleibt bei den Ausgaben oder bei den Einnahmen.', 'A line stays with the expenses or with the income.'],
    ['Diese Position steht schon da.', 'This line is already there.'],
    ['Zu „{label}“ gibt es Belege oder Einnahmen.', 'There are receipts or income for “{label}”.'],
    ['Lass die Position im Plan, notfalls mit 0,00 €, oder ordne die Belege vorher um. Es wurde nichts gespeichert.', 'Leave the line in the budget, with €0.00 if need be, or move the receipts first. Nothing was saved.'],
    ['Zu dieser Förderung gibt es Belege, Einnahmen oder einen Nachweis.', 'This grant has receipts, income or a proof.'],
    ['Löschen geht nur, solange sie leer ist. Danach bleiben die Unterlagen bis zum Ende der Aufbewahrung.', 'It can only be deleted while it is empty. After that the papers stay until the end of retention.'],
    ['Die Rolle dieser Person sieht keine Förderungen.', 'The role of this person sees no grants.'],
    ['Gib ihr unter Einstellungen → Zugänge zuerst eine passende Rolle, zum Beispiel Projektleitung oder Prüfung.', 'First give them a fitting role under Settings → Accounts, for example project lead or examiner.'],
    ['Das ist der einzige Förderer.', 'This is the only funder.'],
    ['Lösche stattdessen die ganze Förderung, wenn sie noch leer ist.', 'Delete the whole grant instead if it is still empty.'],
    ['Zu diesem Förderer gibt es Auszahlungen oder einen Nachweis.', 'This funder has payouts or a proof.'],
    ['Deshalb lässt er sich nicht mehr löschen.', 'That is why it can no longer be deleted.'],
  ],
});
