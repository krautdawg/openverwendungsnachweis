---
name: beleg-erfassen
description: Rechnung oder Quittung in OpenVerwendungsnachweis als Entwurf erfassen (enter a receipt as a draft). Use it when the person shows or describes an invoice, a receipt or a credit note that belongs to a grant.
---

# Beleg erfassen

Antworte in der Sprache der Person, auf Deutsch mit „Du“. Lies zuerst die Regeln im Skill `openverwendungsnachweis`.

1. `getGrantSettings`. Steht `agentScope` nicht auf `names`, kannst Du keine Belege eintragen. Sag das, nenn Einstellungen → Fördermittel als Ort und hör hier auf.
2. Lies aus der Rechnung nur, was dort steht: Empfänger, Zweck, Rechnungsnummer, Rechnungstag, Zeitraum der Leistung, bezahlter Betrag. **Den Tag der Zahlung findest Du fast nie auf der Rechnung.** Frag danach. Weiß ihn niemand, lass ihn weg: Der Beleg bleibt dann offen, und das ist richtig so.
3. `getProjects`, dann `getProjectsIdPlans` für das Vorhaben: Frag, zu welcher Position der Beleg gehört. Zahlen mehrere Förderungen mit, frag nach den Anteilen und nach dem Grund der Aufteilung. Schlag keine Aufteilung vor, die niemand genannt hat.
4. Such mit `getReceipts` nach demselben Betrag und Tag. Gibt es so einen Beleg schon, zeig ihn und frag, bevor Du weitermachst.
5. Wiederhol alle Angaben mit Beträgen in Euro und warte auf ein klares Ja.
6. `postReceipts` mit `idempotencyKey`. Beträge in Cent (89,90 € ist `8990`), eine Gutschrift ist negativ mit `creditOf`. Je Teil `allocations: [{ "lineId": "…", "basis": "gross", "cents": 8990 }]`; `basis` ist `net`, wenn das Vorhaben ohne Umsatzsteuer rechnet (`vatBasis` in `getProjectsId`). Ist mehr zugeordnet als bezahlt, lehnt die App ab (409 `over-allocated`). Kürz dann nichts von selbst, frag nach.
7. Sag zum Schluss: Der Beleg ist ein Entwurf und zählt noch nicht. Die Person öffnet ihn in der App, legt Rechnung und Zahlungsnachweis dazu und übernimmt ihn. Nenn, was unter `points` noch fehlt.

Dateien kannst Du nicht hochladen. Gehaltsabrechnungen brauchst Du nicht: Bitte nicht darum und lies keine Angaben zu Steuer, Krankenkasse oder Kirche vor.
