## ADDED Requirements

### Requirement: Vorhaben mit Finanzierungsplan
Das System MUSS (SHALL) je Vorhaben genau einen Finanzierungsplan mit Positionen für Ausgaben und Einnahmen führen und beliebig viele Förderungen verschiedener Geldgeber dazu. Fördern mehrere denselben Plan, MUSS jede Ausgabe im Vorhaben einmal zählen und in den Nachweisen aller dieser Förderungen stehen.

#### Scenario: Zwei Geldgeber, ein Plan
- **WHEN** Landkreis und Stiftung dasselbe Sommerfest fördern und eine Rechnung über 1.000,00 € erfasst wird
- **THEN** sind im Vorhaben 1.000,00 € gezählt, und beide Nachweise führen die Rechnung mit 1.000,00 €

#### Scenario: Zwei Geldgeber, getrennte Positionen
- **WHEN** Bund und Stadt eigene Pläne bewilligt haben
- **THEN** sind es zwei Vorhaben, und ein gemeinsamer Beleg wird aufgeteilt

### Requirement: Regeln mit Fundstelle
Das System MUSS (SHALL) jeden Regelwert einer Förderung mit dem Schreiben und der Stelle speichern, an der er steht. Ein Wert ohne beides oder aus einer Vorlage MUSS als „noch nicht mit dem Bescheid abgeglichen“ erscheinen und DARF keine Aussage tragen. Ein geänderter Wert MUSS den alten ersetzen, ohne ihn zu löschen.

#### Scenario: Vorlage gewählt
- **WHEN** die Kassenführung die Vorlage „Bund, Fassung vom 08.09.2026“ wählt und nichts abgleicht
- **THEN** stehen dort 20 %, und die Umschichtung ist „unklar: Überschreitung noch nicht abgeglichen“

#### Scenario: Änderungsbescheid
- **WHEN** ein Änderungsbescheid den Zeitraum verlängert
- **THEN** gilt der neue Zeitraum mit seinem Schreiben, und der alte bleibt mit Datum lesbar

#### Scenario: Neue Fassung der Nebenbestimmungen
- **WHEN** eine neuere Vorlage mit einem Update der App kommt
- **THEN** ändert sich keine bestehende Förderung

### Requirement: Vorlagen nur für gelesene Texte
Das System MUSS (SHALL) Vorlagen nur für Texte anbieten, die am Original oder in einer gekennzeichneten Behördenkopie gelesen wurden, jeden Wert mit Nummer, Adresse und Lesedatum zeigen und bei allen anderen Geldgebern leere Felder lassen. Eine Vorlage DARF einen schon abgeglichenen Wert nicht überschreiben. Das Verfahren der Auszahlung (Anforderung, Abruf, feste Tage, Erstattung) MUSS eine Person wählen; die Vorlage bietet die Frist nur für die Anforderung an.

#### Scenario: Förderung aus Sachsen
- **WHEN** jemand eine Förderung aus Sachsen anlegt
- **THEN** gibt es keine Vorlage, und die App bittet um die Werte aus dem Bescheid

#### Scenario: Bund im Abrufverfahren
- **WHEN** die Vorlage Bund gewählt ist und die Kassenführung „Abruf“ angibt
- **THEN** rechnet die App keine Sechs-Wochen-Frist und sagt, dass für den Abruf eigene Bestimmungen gelten

#### Scenario: Pauschalen im Bescheid
- **WHEN** jemand eine Förderung mit Pauschalen oder Einheitskosten abrechnen will
- **THEN** sagt die Seite der Regeln, dass Version 1 das nicht abdeckt

#### Scenario: Bayern ohne Mittelfrist
- **WHEN** die Vorlage Bayern gewählt wird
- **THEN** bleibt die Frist zur Mittelverwendung leer, mit dem Hinweis, dass der Bescheid sie festlegt

### Requirement: Fassungen des Plans
Das System MUSS (SHALL) einen geänderten Plan als neue Fassung mit Tag und Schreiben anlegen und frühere Fassungen zeigen. Eine Fassung, auf der ein festgeschriebener Nachweis beruht, DARF nicht geändert werden, auch nicht der Name ihrer Positionen.

#### Scenario: Umschichtung bewilligt
- **WHEN** der Förderer eine Umschichtung schriftlich bewilligt
- **THEN** rechnet die App mit der neuen Fassung, und die alte bleibt sichtbar

### Requirement: Umsatzsteuer als Angabe des Vorhabens
Das System MUSS (SHALL) fragen, ob brutto, netto oder je Beleg gerechnet wird, ohne eine Empfehlung zu geben. Solange die Antwort fehlt, DARF kein Beleg des Vorhabens zählen.

#### Scenario: Antwort fehlt
- **WHEN** ein Beleg zugeordnet wird und die Frage offen ist
- **THEN** bleibt er offen mit dem Punkt „Umsatzsteuer nicht geklärt“
