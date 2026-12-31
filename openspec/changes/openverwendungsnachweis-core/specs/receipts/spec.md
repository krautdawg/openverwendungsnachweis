## ADDED Requirements

### Requirement: Ein Beleg ist eine Zahlung
Das System MUSS (SHALL) je Zeile genau eine Zahlung führen, mit Zahltag, Empfänger, Grund und Betrag und getrennt davon Rechnungstag und Rechnungsnummer. Ein Beleg zählt ganz oder gar nicht und nur, wenn Zahltag, Empfänger, Grund und Zuordnung vorliegen. Eine unbezahlte Rechnung DARF nicht als Ausgabe zählen.

#### Scenario: Rechnung ohne Zahltag
- **WHEN** die Rechnung über den Pavillon (240,00 €) ohne Zahltag erfasst ist
- **THEN** steht sie als offen mit „Zahltag fehlt“ und zählt in keiner Position

#### Scenario: Zahltag in der Zukunft
- **WHEN** ein Zahltag nach dem heutigen Tag eingetragen wird
- **THEN** bleibt der Beleg bis dahin offen

#### Scenario: Rechnung in zwei Raten
- **WHEN** eine Rechnung in zwei Raten bezahlt wird
- **THEN** sind es zwei Zeilen mit derselben Rechnungsnummer, und die App warnt, wenn die Raten den Rechnungsbetrag übersteigen

### Requirement: Höchstens hundert Prozent
Das System MUSS (SHALL) in der Datenbank verhindern, dass die Anteile eines zählenden Belegs über alle Vorhaben zusammen mehr als 100 % ergeben, brutto und netto in einer Rechnung ohne Rundung. Das MUSS für jeden Weg gelten: Formular, Einlesen, API und Agent, auch wenn zwei Personen gleichzeitig speichern. Formular, API und Agent MÜSSEN eine Aufteilung über 100 % ablehnen, ohne etwas zu speichern; nur das Einlesen DARF sie als offenen Beleg aufnehmen, der nirgends zählt.

#### Scenario: Ein Cent zu viel
- **WHEN** die Tonanlage (1.190,00 €) mit 357,00 € und 833,00 € verteilt ist und ein Cent dazukommen soll
- **THEN** lehnt das System ab, nennt 0,01 € zu viel, und die alte Aufteilung bleibt

#### Scenario: Betrag nachträglich kleiner
- **WHEN** der Betrag der verteilten Tonanlage auf 1.189,99 € gesenkt wird
- **THEN** lehnt das System ab und nennt 0,01 € zu viel

#### Scenario: Zu viel in der eingelesenen Tabelle
- **WHEN** R06 (89,90 €) in der Datei mit 89,90 € und 45,00 € verteilt ist
- **THEN** wird R06 als offener Beleg mit „45,00 € zu viel“ übernommen und zählt in keinem Vorhaben

#### Scenario: Netto und brutto gemischt
- **WHEN** ein Beleg über 119,00 € brutto und 100,00 € netto mit 60,00 € netto und 47,60 € brutto verteilt ist
- **THEN** sind genau 100 % vergeben, und jeder weitere Cent wird abgelehnt

#### Scenario: Zwei Personen gleichzeitig
- **WHEN** zwei Personen denselben Beleg über 100,00 € gleichzeitig mit je 60,00 € verschiedenen Vorhaben zuordnen
- **THEN** gelingt eine Speicherung, und die andere wird abgelehnt

### Requirement: Aufteilen auf den Cent
Das System MUSS (SHALL) nach Betrag oder Anteil aufteilen; Anteile, die zusammen 100 % sind, MÜSSEN genau den Betrag ergeben, und der Schlüssel MUSS mit seinem Grund am Beleg stehen.

#### Scenario: Dreißig zu siebzig
- **WHEN** 100,01 € zu 30 % und 70 % aufgeteilt werden
- **THEN** entstehen 30,00 € und 70,01 €

### Requirement: Offene Punkte
Das System MUSS (SHALL) jeden offenen Punkt mit Beleg, Betrag und fehlender Angabe in einer Liste zeigen, mit einem Weg zur Lösung. Ein Punkt DARF nicht ausgeblendet werden: Er wird behoben, mit einem Grund entschieden oder der Beleg wird mit Grund weggelassen.

#### Scenario: Beispielliste
- **WHEN** die zehn Belege der Beispieltabelle eingelesen sind
- **THEN** sind vier offen: R06 mit 45,00 € zu viel, R07 ohne Zahltag, R08 nach Ende des Zeitraums bezahlt, R10 als mögliche Dublette zu R05

#### Scenario: Grund für einen Tag außerhalb
- **WHEN** der Förderer die Zahlung nach dem Ende schriftlich anerkannt hat und die Kassenführung das als Grund einträgt
- **THEN** zählt der Beleg, und der Grund steht in der Belegliste

#### Scenario: Zwei Förderer mit verschiedenen Zeiträumen
- **WHEN** ein Zahltag außerhalb der Zeiträume beider Förderer liegt und nur für einen ein Grund eingetragen ist
- **THEN** bleibt der Beleg offen, und der Grund steht nur im Nachweis für diesen Förderer

#### Scenario: Gezählter Beleg und Dublette
- **WHEN** jemand einen anderen Beleg so ändert, dass er einem gezählten gleicht
- **THEN** wird der geänderte offen, und der gezählte zählt weiter

#### Scenario: Beleg danach geändert
- **WHEN** der Betrag dieses Belegs geändert wird
- **THEN** fällt der Grund weg, und der Punkt ist wieder offen

### Requirement: Gutschriften
Das System MUSS (SHALL) Gutschriften und Erstattungen als negative Zahlung führen, mit dem ursprünglichen Beleg verbinden können und dessen Aufteilung vorschlagen. Fehlt einem Vorhaben sein Teil der Gutschrift, MUSS ein offener Punkt das Festschreiben verhindern.

#### Scenario: Gutschrift Tonanlage
- **WHEN** 119,00 € zu einem Beleg gutgeschrieben werden, der 30 zu 70 verteilt ist
- **THEN** schlägt die App −35,70 € und −83,30 € vor

#### Scenario: Gutschrift ohne Zuordnung
- **WHEN** die Gutschrift zu einem Beleg des Vorhabens keiner oder nur einer fremden Position zugeordnet ist
- **THEN** steht sie dort als offener Punkt, und der Nachweis lässt sich nicht festschreiben

### Requirement: Zahlungsnachweis
Das System MUSS (SHALL) je Beleg festhalten, ob der Zahlungsnachweis als Datei, auf Papier oder durch den eingelesenen Kontoauszug vorliegt. Fehlt er, zählt der Beleg in den laufenden Summen, aber der Nachweis DARF nicht festgeschrieben werden, bis die Kassenführung einen Grund nennt. Der Grund MUSS in der Belegliste stehen.

#### Scenario: Quittung verloren
- **WHEN** die Kassenführung bei einem Beleg einträgt, warum der Zahlungsnachweis fehlt
- **THEN** lässt sich der Nachweis festschreiben, und in der Belegliste steht „Zahlungsnachweis fehlt“ mit dem Grund

#### Scenario: Ordner auf dem Regal
- **WHEN** die Kassenführung für fünf Belege „liegt auf Papier vor“ wählt
- **THEN** ist der Punkt für diese fünf erledigt, und das Protokoll nennt Person und Zeit

### Requirement: Personalkosten
Das System MUSS (SHALL) Personalkosten als Betrag je Person und Monat erfassen lassen, ohne eine Gehaltsabrechnung zu verlangen, und vor dem Hochladen sagen, dass sie nicht gebraucht wird.

#### Scenario: Projektleitung ohne Einblick
- **WHEN** eine Person mit der Rolle Projektleitung die Belege ihres Vorhabens öffnet
- **THEN** sieht sie bei Personalkosten weder Name noch Betrag noch Datei, nur die Summe der Position

### Requirement: Geldeingänge
Das System MUSS (SHALL) Auszahlungen der Förderung, Eigenmittel und Mittel Dritter mit Tag, Einzahler, Grund und Betrag je Einnahmeposition führen. Geplante Einnahmen DÜRFEN nie als erhalten erscheinen.

#### Scenario: Eigenmittel nur geplant
- **WHEN** im Plan 1.800,00 € Eigenmittel stehen und keine gebucht sind
- **THEN** zeigt die App 0,00 € erhalten
