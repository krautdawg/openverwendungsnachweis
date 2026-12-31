import { laneTexts } from './lane.ts';

/**
 * Server texts of lane l4, proofs, inventory, export and purge. `de` and `en` hold the same keys, all starting with `proof.` (mails, files; read with msg()).
 * `problems` pairs every German title, detail and field message of the lane's routes with its English.
 */
export const proofTexts = laneTexts({
  de: {},
  en: {},
  problems: [
    ['Ein Zwischennachweis gilt für ein Kalenderjahr.', 'An interim proof covers one calendar year.'],
    ['Diesen Nachweis gibt es schon.', 'This proof exists already.'],
    ['Beginne dort eine Korrektur, wenn sich etwas geändert hat.', 'Start a correction there if something changed.'],
    ['Diese Position gehört nicht zu diesem Vorhaben.', 'This line does not belong to this project.'],
    ['Es fehlt der Finanzierungsplan.', 'The budget is missing.'],
    ['Der Nachweis stellt die Zahlen dem Plan gegenüber. Trage ihn zuerst ein.', 'The proof compares the figures with the budget. Enter it first.'],
    ['Es sind noch Punkte offen.', 'There are still open points.'],
    ['Kläre zuerst: {receipts}.', 'Settle first: {receipts}.'],
    ['Es gibt Hinweise, die noch niemand gelesen hat.', 'There are notices nobody has read yet.'],
    ['Lies sie, und hake sie ab. Dann kannst Du festschreiben.', 'Read them and tick them off. Then you can freeze.'],
    ['Bei einer Position über dem Plan fehlt die Erläuterung.', 'A line above the budget has no explanation.'],
    ['Schreib zu jeder Position über dem Plan, wie es dazu kam.', 'Write for each line above the budget how it came about.'],
    ['Dieser Tag liegt in der Zukunft.', 'This day is in the future.'],
    ['Dieser Tag liegt vor dem Schreiben des Förderers oder vor dem Beginn des Nachweises.', "This day is before the funder's letter or before the start of the proof."],
    ['Dieser Tag liegt vor dem Festschreiben. Bestätige, dass der Nachweis schon vorher so eingereicht wurde.', 'This day is before the freezing. Confirm that the proof had been filed like this before.'],
    ['Ein Zwischennachweis gilt für das ganze Jahr, soweit der Zeitraum reicht: {from} bis {to}.', 'An interim proof covers the whole year as far as the period goes: {from} to {to}.'],
    ['Für dieses Vorhaben gilt eine Löschsperre.', 'This project is under a legal hold.'],
    ['Hebe sie zuerst bei der Person oder Datei auf.', 'Lift it at the person or file first.'],
    ['Die Unterlagen müssen noch bleiben.', 'The papers still have to stay.'],
    ['Löschen geht erst, wenn jeder Schlussnachweis eingereicht und die Aufbewahrung vorbei ist.', 'Deleting is possible only when every final proof was handed in and the papers no longer have to be kept.'],
    ['Das ist nicht der Name des Vorhabens.', 'This is not the name of the project.'],
    ['Zu dieser Aufgabe fehlt das Vorhaben.', 'This job names no project.'],
    ['Das Vorhaben wurde inzwischen gelöscht.', 'The project was deleted meanwhile.'],
  ],
});
