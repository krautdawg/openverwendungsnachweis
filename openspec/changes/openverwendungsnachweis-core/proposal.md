## Why

Wer eine Zuwendung bekommt, muss am Ende belegen, wofür das Geld ausgegeben wurde: Zahlung für Zahlung, nach den Positionen des Finanzierungsplans. Kleine Vereine und Träger führen das meist in einer Tabelle (Annahme, durch Hilfen der Förderer gestützt, nicht durch Befragung). Dort reißt die Summenkette, sobald ein Beleg auf zwei Förderungen verteilt ist, und niemand merkt es.

Die Regeln dafür stehen nicht im Gesetz, sondern im Bescheid und seinen Nebenbestimmungen, und sie unterscheiden sich: Eine Position darf beim Bund um 20 % überschritten werden, in Brandenburg um 30 %, in Hessen um 50 %; NRW nennt keinen Prozentsatz, Bayern verlangt eine Erlaubnis. Eine eingebaute „deutsche Regel“ wäre für viele falsch.

Version 1 gibt ein prüfbares Versprechen: **Jede Summe im Verwendungsnachweis lässt sich bis zu ihren Belegen öffnen, und kein Beleg zählt über alle Förderungen zusammen mehr, als bezahlt wurde.** Fehlt eine Angabe, sagt die App „unklar“ und nennt sie.

Grundlagen: `legal.md`, `product.md` und `competition/feature-matrix.md` im Suite-Ordner `research/openverwendungsnachweis/`.

## What Changes

- **Vorhaben und Förderungen:** ein Finanzierungsplan je Vorhaben, je Geldgeber ein Bescheid mit eigenen Regeln. Fördern zwei denselben Plan, stehen alle Ausgaben einmal im Vorhaben und in beiden Nachweisen.
- **Regeln mit Fundstelle:** Zeitraum, Überschreitung, Fristen, Mittelverwendung, Inventar, Aufbewahrung und Form des Nachweises sind Werte der Förderung mit Schreiben und Stelle. Vorlagen für Bund (vier Fassungen), Brandenburg, NRW (drei), Bayern und Hessen (zwei) füllen nur vor; ein nicht abgeglichener Wert führt nie zu einer Aussage.
- **Belege:** Zahlung, Rechnung, Datei, Aufteilung nach Betrag oder Anteil über Positionen und Förderungen. Die Datenbank erzwingt höchstens 100 % je Beleg, brutto und netto zusammen.
- **Offene Punkte:** eine Liste mit allem, was fehlt oder nicht stimmt. Ein offener Beleg zählt nirgends, bis er gelöst oder mit Grund entschieden ist.
- **Einlesen:** eigene Tabelle (CSV, XLSX, ODS) mit einer Spalte je Position, Kontoauszug (camt.053) zum Bestätigen der Zahltage, DATEV-Buchungsstapel.
- **Nachweis:** zahlenmäßiger Nachweis, Belegliste, Sachbericht als Textfeld, Zwischennachweis, Inventarliste; PDF, XLSX, ZIP. Festgeschrieben, als eingereicht vermerkt, danach nur mit neuer Fassung korrigiert.
- **Fristen:** Nachweis, Zwischennachweis, Verwendung ausgezahlter Mittel, Aufbewahrung; Liste und Wochenmail.
- **Prüfzugang:** nur lesen, nur zugewiesene Vorhaben, mit Enddatum.
- **Agenten:** ab Werk nur Pläne, Summen und Fristen, keine Namen; erfasste Belege bleiben Entwurf, bis eine Person sie bestätigt.
- **BREAKING:** eingebaute Rollen bekommen neue Module und Namen (Vorstand, Kassenführung, Prüfung), dazu kommt „Projektleitung“. Navigation und Übersicht des Chassis werden ersetzt.

### Nicht in Version 1

Fördersuche und Anträge, allgemeine Buchhaltung, Lohnabrechnung, Mitglieder, Übermittlung an Portale, nachgebaute amtliche Vordrucke, Auslesen von Bescheiden oder Belegen durch KI, Weitergabe von Mitteln an Dritte, Pauschalen und Einheitskosten, Kostenbasis (ANBest-P-Kosten), institutionelle Förderung, Bau, Kommunen als Empfänger, EU-Programme, Vergabeprüfung, Zinsen, geschätzte Kürzung oder Rückforderung, ehrenamtliche Stunden als Eigenleistung, Mittelabruf als Dokument, Fremdwährung, Zugang für Förderer.

### Gehosteter Betrieb

Er entsteht getrennt im privaten Fork. Entwurf: 39 € netto im Monat, ein Tarif (Tim entscheidet). Die Landingpage zeigt ihn nur mit `HOSTED_SIGNUP_URL`.

## Capabilities

### New Capabilities

- `grants`: Vorhaben, Förderungen, Schreiben, Regeln mit Fundstelle, Vorlagen, Finanzierungsplan
- `receipts`: Belege, Aufteilung, offene Punkte, Geldeingänge
- `receipt-import`: Übernahme aus Tabelle, Kontoauszug und DATEV-Datei
- `budget-deadlines`: Soll und Ist, drei Zustände, Fristen, Wochenmail
- `proof-of-use`: Nachweis, Festschreiben, Korrektur, Unterlagen, Aufbewahrung
- `grant-agents`: Grenzen für Agenten und API-Schlüssel
- `public-site`: Landingpage, Demo, Wortwahl

### Modified Capabilities

- `platform`: Navigation, untere Leiste, Übersicht
- `roles-and-audit`: Module `grants` und `own_grants`, vierte Rolle, Feld Personalkosten
- `gdpr`: Auskunft und Sperre für Namen in Belegen

## Impact

- **Modulrechte:** `grants` (alle Vorhaben), `own_grants` (nur zugewiesene). Frische Bestätigung verlangen: Nachweis festschreiben, als eingereicht vermerken, Korrektur beginnen, Vorhaben löschen, Umfang für Agenten ändern.
- **Audit-Ereignisse:** `project.*`, `project_access.*`, `funding.*`, `condition.*`, `plan.*`, `receipt.*`, `income.*`, `import.*`, `proof.*`, `agents.scope_changed`. Namen aus Personalkosten stehen in keinem Audit-Eintrag.
- **DSGVO:** neue personenbezogene Daten: Zahlungsempfänger und Einzahler, Zweck und Betrag, Personalkosten je Person und Monat, Dateien. Auskunft nach Art. 15 sucht über den Namen; die Anonymisierung ist gesperrt, solange ein Beleg mit diesem Namen aufbewahrt wird. Gehaltsabrechnungen verlangt die App nicht.
- **Code:** Migrationen `1000` bis `1003`, `src/server/vn`, `src/server/routes/vn`, `src/shared/vn`, `src/web/pages/vn`, Landingpage, Demo, Plugin.
- **Abhängigkeiten:** kein neues Paket außer der Schrift Encode Sans (`DESIGN.md`), als Webschrift und als feste Dateien für das PDF.
- **Offen, Annahmen von Claude:** Name, nur Deutschland, Sicht der Empfänger, Auswahl und Pflege der Vorlagen. Siehe `design.md`, Open Questions.
