## ADDED Requirements

### Requirement: Fünf Beträge mit festen Namen
Das System MUSS (SHALL) je Position bewilligt, gezählt, offen und Rest und je Vorhaben zusätzlich erhalten zeigen. „Rest“ MUSS bewilligt minus gezählt sein und den Zusatz „Eine Rechnung, keine Zusage“ tragen, und offene Belege MÜSSEN daneben stehen. Jede Summe MUSS sich bis zu ihren Belegen öffnen lassen und in Oberfläche, PDF, XLSX und API gleich sein.

#### Scenario: Sachkosten nach dem Einlesen
- **WHEN** die Beispieltabelle eingelesen ist
- **THEN** zeigt „3 Sachkosten“ 1.000,00 € bewilligt, 432,41 € gezählt, 239,90 € offen und 567,59 € Rest

### Requirement: Drei Zustände
Das System MUSS (SHALL) jede Aussage zu Umschichtung, Mittelverwendung und Inventar als „innerhalb der erfassten Grenze“, „außerhalb der erfassten Grenze“ oder „unklar“ mit der fehlenden Angabe ausgeben und Regel und Fundstelle dazu zeigen. Es DARF nicht „erlaubt“, „zuwendungsfähig“ oder „fristgerecht“ sagen, und kein Zustand DARF nur an der Farbe erkennbar sein.

#### Scenario: Grenze eingehalten, Ausgleich fehlt
- **WHEN** beim Bund Personal um 100,00 € und Honorare um 380,00 € über dem Plan liegen, 477,69 € gespart sind und 20 % abgeglichen sind
- **THEN** ist die Umschichtung außerhalb der erfassten Grenze, weil 2,31 € nicht ausgeglichen sind

#### Scenario: Offene Belege
- **WHEN** im Vorhaben noch ein Beleg offen ist
- **THEN** ist die Umschichtung unklar

#### Scenario: Beleg ohne Position
- **WHEN** ein offener Beleg keiner Position zugeordnet ist und sein Zahltag im Zeitraum des Vorhabens liegt
- **THEN** ist die Umschichtung unklar, und neben dem Plan steht, wie viele Belege ohne Position hierher gehören könnten

#### Scenario: Vorhaben läuft noch
- **WHEN** alle Überschreitungen unter der Grenze liegen und gedeckt wären, das Vorhaben aber weder fertig noch sein Zeitraum vorbei ist
- **THEN** ist die Umschichtung unklar, weil erst am Ende feststeht, was die anderen Positionen einsparen

#### Scenario: Festbetrag
- **WHEN** die Förderung ein Festbetrag ist
- **THEN** wendet die App keine Grenze an und verweist auf den Bescheid

### Requirement: Frist für den Nachweis
Das System MUSS (SHALL) ein Datum aus dem Bescheid jeder Berechnung vorziehen, sonst nach der abgeglichenen Regel rechnen und den Termin „spätester Termin nach Deinen Angaben“ nennen. Fehlt der Tag, an dem der Zweck erfüllt war, MUSS dort stehen, dass die Frist früher enden kann. Ein Termin DARF wegen Wochenende oder Feiertag nie nach hinten rücken.

#### Scenario: Bund, Fertigstellung offen
- **WHEN** der Zeitraum am 31.12.2026 endet und der Tag der Fertigstellung fehlt
- **THEN** steht dort 30.06.2027, „kann früher sein: Tag der Fertigstellung fehlt“

#### Scenario: Früher fertig
- **WHEN** als Fertigstellung der 15.10.2026 eingetragen wird
- **THEN** ist der Termin der 15.04.2027

#### Scenario: Zwei Rechenwege
- **WHEN** der Zeitraum am 15.03.2027 endet
- **THEN** ergibt die Regel „Ende des sechsten Folgemonats“ den 30.09.2027 und die Regel „sechs Monate nach Ablauf“ den 15.09.2027

#### Scenario: Stadt ohne Regel
- **WHEN** im Bescheid der Stadt keine Frist erfasst ist
- **THEN** steht dort „unklar: keine Frist erfasst“

### Requirement: Verwendung ausgezahlter Mittel
Das System MUSS (SHALL) je Auszahlung im Anforderungsverfahren den Tag zeigen, bis zu dem sie nach der erfassten Regel verbraucht sein muss. Außerhalb der Regel DARF es nur melden, wenn selbst alle gezählten Ausgaben zusammen nicht reichen und kein Beleg offen ist; innerhalb nur, wenn eine Person den Tag des Verbrauchs eingetragen hat und die gezählten Ausgaben dem nicht widersprechen. Dieselben Ausgaben DÜRFEN dabei nicht für das Geld mehrerer Förderer stehen. Eine Auszahlung MUSS ihren Förderer nennen. Rückzahlungen MÜSSEN abgezogen werden. Bei Abruf, festen Auszahlungstagen und Erstattung DARF kein Tag berechnet werden.

#### Scenario: Zu viel auf einmal abgerufen
- **WHEN** am 10.03.2026 7.200,00 € ausgezahlt wurden, sechs Wochen gelten und bis zum 21.04.2026 insgesamt 6.100,00 € ausgegeben sind
- **THEN** meldet die App 1.100,00 € als nicht rechtzeitig verbraucht, auch wenn jemand den 20.04.2026 als Tag des Verbrauchs eingetragen hat

#### Scenario: Genug Ausgaben, Anteil unklar
- **WHEN** am 10.03.2026 3.000,00 € ausgezahlt wurden und bis zum 21.04.2026 6.100,00 € ausgegeben sind
- **THEN** ist die Verwendung unklar, bis eine Person den Tag einträgt

#### Scenario: Zwei Förderer
- **WHEN** bis zum selben Tag 3.000,00 € des einen und 3.500,00 € des anderen Förderers verbraucht sein müssen und 6.100,00 € ausgegeben sind
- **THEN** ist die Verwendung unklar, auch wenn eine Person den Tag eingetragen hat

#### Scenario: Auszahlung ohne Förderer
- **WHEN** ein Vorhaben zwei Förderer hat und jemand eine Auszahlung ohne Förderer speichert oder einliest
- **THEN** lehnt das System ab und fragt nach dem Förderer

### Requirement: Fristenliste und Wochenmail
Das System MUSS (SHALL) alle Termine aus den Daten berechnen, erledigte entfernen und höchstens einmal je Woche eine Mail an Personen mit Zugriff senden, wenn in den nächsten 60 Tagen etwas ansteht. Die Mail DARF keine Zahlungsempfänger nennen.

#### Scenario: Nachweis eingereicht
- **WHEN** der Nachweis als eingereicht vermerkt ist
- **THEN** verschwindet seine Frist aus Liste und Mail
