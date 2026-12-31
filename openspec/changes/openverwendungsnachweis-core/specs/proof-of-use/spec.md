## ADDED Requirements

### Requirement: Inhalt des Nachweises
Das System MUSS (SHALL) Einnahmen und Ausgaben getrennt nach den Positionen des Plans ausweisen, dazu eine Belegliste mit Zahltag, Empfänger oder Einzahler, Grund, Rechnungstag und Einzelbetrag, je Position nach Zahltag geordnet. Bei aufgeteilten Belegen MÜSSEN Zahlbetrag und Anteil nebeneinander stehen. Die Differenz MUSS „Differenz“ heißen, nicht „Rückzahlung“. Verlangt der Bescheid nur einen einfachen Nachweis, MUSS die Belegliste im Dokument entfallen.

#### Scenario: Nachweis für den Bund
- **WHEN** nach den vier Korrekturen der Nachweis erzeugt wird
- **THEN** stehen 6.100,00 €, 2.380,00 € und 522,31 €, zusammen 9.002,31 €, gleich in Nachweis, Belegliste und XLSX

#### Scenario: Einfacher Nachweis
- **WHEN** in der Form des Nachweises „ohne Belegliste“ abgeglichen ist
- **THEN** enthält das PDF Summen und Sachbericht, und die Belege bleiben in der App

### Requirement: Entwurf bleibt erkennbar
Das System MUSS (SHALL) jedes Dokument vor dem Festschreiben auf jeder Seite als „Entwurf“ kennzeichnen und die offenen Punkte darin aufführen.

#### Scenario: Zwei Tage vor der Frist
- **WHEN** noch Punkte offen sind und die Person das PDF braucht
- **THEN** bekommt sie es als Entwurf mit der Liste der offenen Punkte

### Requirement: Festschreiben
Das System MUSS (SHALL) einen Nachweis nur festschreiben, wenn kein Beleg des Vorhabens offen ist, jeder zählende Beleg einen Zahlungsnachweis oder einen Grund für dessen Fehlen hat und eine Person die Hinweise gelesen und die Zahlen bestätigt hat. Danach MÜSSEN Zeilen, Summen und Prüfsumme unverändert bleiben und die enthaltenen Belege gesperrt sein.

#### Scenario: Offener Beleg
- **WHEN** R07 noch offen ist
- **THEN** lehnt das System das Festschreiben ab und nennt R07

#### Scenario: Beleg nachträglich ändern
- **WHEN** jemand den Betrag eines enthaltenen Belegs ändert
- **THEN** lehnt das System ab und nennt den Nachweis

#### Scenario: Zahlen haben sich geändert
- **WHEN** zwischen Ansehen und Festschreiben ein Beleg dazugekommen ist
- **THEN** lehnt das System ab und zeigt die neuen Zahlen

#### Scenario: Leistung vor Beginn
- **WHEN** bei einem zählenden Beleg Rechnung oder Leistung vor dem ersten Tag des Zeitraums liegt
- **THEN** steht das als Hinweis vor dem Festschreiben, den eine Person lesen muss

#### Scenario: Belege ohne Position
- **WHEN** es Belege ohne Position gibt, die zu diesem Vorhaben gehören könnten
- **THEN** nennt ein Hinweis Zahl und Summe, und eine Person muss ihn lesen

### Requirement: Eingereicht und korrigiert
Das System MUSS (SHALL) den Tag und Weg der Einreichung von einer Person eintragen lassen und selbst nichts senden. Ein eingereichter Nachweis DARF nur durch eine neue Fassung mit Grund korrigiert werden; die eingereichte MUSS lesbar bleiben. Der Tag DARF nicht vor dem Schreiben des Förderers, vor dem Beginn des Nachweises oder in der Zukunft liegen; vor dem Festschreiben nur, wenn eine Person das bestätigt. Ein falscher Tag MUSS sich mit einem Grund berichtigen lassen.

#### Scenario: Falscher Tag
- **WHEN** jemand den 01.12.2016 statt des 01.12.2026 als Tag der Einreichung einträgt
- **THEN** lehnt das System ab, weil der Tag vor dem Schreiben des Förderers liegt

#### Scenario: Rückfrage des Förderers
- **WHEN** nach der Einreichung eine Korrektur beginnt
- **THEN** entsteht Fassung 2 als Entwurf, und Fassung 1 zeigt weiter ihre Zahlen

### Requirement: Kein amtliches Aussehen
Das System MUSS (SHALL) eigene Dokumente mit dem Vermerk „Eigene Darstellung des Zuwendungsempfängers, kein amtlicher Vordruck“ erzeugen, ohne Wappen und ohne nachgebaute Formulare. Verlangt der Förderer ein Formular oder Portal, MUSS das Dokument „Zahlen zum Übertragen“ heißen und die Werte in der Reihenfolge des Plans zum Kopieren und als CSV anbieten. Die Bestätigung MUSS ungekreuzt und ununterschrieben gedruckt werden.

#### Scenario: Portal des Förderers
- **WHEN** im Bescheid ein Portal verlangt ist
- **THEN** bietet die App die Zahlen zum Übertragen an, Einnahmen auch nach Zuwendung, öffentlichen Mitteln, Mitteln Dritter und Eigenmitteln, und nennt das PDF nicht Verwendungsnachweis

### Requirement: Zwischennachweis
Das System MUSS (SHALL) für ein Kalenderjahr einen Zwischennachweis mit Summen je Position und Sachbericht ohne Belegliste erzeugen.

#### Scenario: Vorhaben über zwei Jahre
- **WHEN** ein Vorhaben vom 01.10.2026 bis zum 30.09.2027 läuft und die abgeglichene Regel vier Monate nennt
- **THEN** ist der Zwischennachweis für 2026 bis zum 30.04.2027 fällig

### Requirement: Inventarliste
Das System MUSS (SHALL) gekaufte Gegenstände mit Tag, Wert, Standort und Bindung aufführen und sagen, ob der Wert je Gegenstand über der erfassten Grenze liegt; bei Raten zählt die ganze Rechnung, auch wenn ihr Gesamtbetrag nicht eingetragen ist. Fehlt die Grenze, der Nettowert oder bei mehreren Gegenständen der Einzelwert, MUSS es „unklar“ sagen.

#### Scenario: Nettowert fehlt
- **WHEN** ein Gegenstand für 900,00 € brutto erfasst ist und der Nettowert fehlt
- **THEN** ist er unklar, solange die Grenze netto gilt

### Requirement: Vollständige Unterlagen je Vorhaben
Das System MUSS (SHALL) je Vorhaben ein ZIP mit allen Listen als CSV, allen Dateien im Original, allen Nachweisen und einem Verzeichnis mit Prüfsummen erzeugen, jederzeit und ohne Nachweis.

#### Scenario: Prüfung im Haus
- **WHEN** die Bewilligungsbehörde gespeicherte Daten verlangt
- **THEN** erzeugt die Kassenführung das ZIP in einem Schritt

### Requirement: Aufbewahrung ohne automatisches Löschen
Das System MUSS (SHALL) das Ende der Aufbewahrung ab dem Tag der Einreichung als spätesten der erfassten Termine zeigen und ein Vorhaben mit festgeschriebenem Nachweis erst danach von einer Person löschen lassen. Es DARF nie selbst löschen.

#### Scenario: Eingereicht im April 2027
- **WHEN** der Nachweis am 20.04.2027 eingereicht wurde, fünf Jahre gelten und der letzte Beleg, auch wenn er weggelassen wurde, am 15.01.2027 bezahlt wurde
- **THEN** nennt die App den 20.04.2032 nach dem Bescheid, den 31.12.2035 nach § 147 AO und den späteren als Ende

#### Scenario: Noch nicht eingereicht
- **WHEN** kein Tag der Einreichung erfasst ist
- **THEN** steht dort „läuft noch nicht“
