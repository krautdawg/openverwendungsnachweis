## ADDED Requirements

### Requirement: Eigene Tabelle einlesen
Das System MUSS (SHALL) CSV-, XLSX- und ODS-Dateien mit frei zugeordneten Spalten einlesen, auch mit einer Spalte je Position, und die Zuordnung für Dateien mit gleichem Kopf merken. Eine Zeile mit mehreren Positionen MUSS ein Beleg mit mehreren Anteilen werden.

#### Scenario: Beispieltabelle
- **WHEN** die Beispieltabelle in Windows-1252 mit fünf Positionsspalten eingelesen wird
- **THEN** zählen beim Bund 6.100,00 €, 2.380,00 € und 432,41 €, bei der Stadt 749,70 € und 222,22 €, und vier Belege sind offen

#### Scenario: Unlesbarer Betrag
- **WHEN** in einer Zeile „ca. 50“ als Betrag steht
- **THEN** steht sie mit Zeilennummer in der Fehlerliste, und nichts wird geraten

### Requirement: Vorschau, Übernahme, Rücknahme
Das System MUSS (SHALL) vor der Übernahme je Zeile zeigen, was entsteht und welche Punkte offen sind, dieselbe Datei und gleiche Zeilen erkennen und einen ganzen Lauf zurücknehmen lassen, solange keiner seiner Belege geändert oder in einem festgeschriebenen Nachweis enthalten ist.

#### Scenario: Dieselbe Datei noch einmal
- **WHEN** die Datei ein zweites Mal gewählt wird
- **THEN** warnt die App mit dem Tag des ersten Laufs, und alle Zeilen stehen auf „auslassen“

### Requirement: Kontoauszug bestätigt Zahlungen
Das System MUSS (SHALL) aus einer camt.053-Datei Zahlungen mit gleichem Betrag vorhandenen Belegen vorschlagen und nach Bestätigung Zahltag und Zahlungsnachweis setzen. Zeilen ohne Treffer MÜSSEN auf „auslassen“ stehen.

#### Scenario: Honorar bestätigt
- **WHEN** der Auszug am 20.05.2026 eine Zahlung über 2.380,00 € mit „R03“ enthält
- **THEN** schlägt die App Beleg R03 vor

### Requirement: DATEV-Datei als Vorschlag
Das System MUSS (SHALL) aus einem Buchungsstapel nur Buchungen auf den von der Person genannten Bank- und Kassenkonten als Zahlung lesen, das Belegdatum nur als Hinweis zeigen und den Zahltag offen lassen.

#### Scenario: Lieferantenrechnung
- **WHEN** R04 als Rechnung gegen den Lieferanten und als Zahlung von der Bank in der Datei steht
- **THEN** entsteht ein Beleg, nicht zwei
