## ADDED Requirements

### Requirement: E-Mails im Rahmen der Marke
Das System MUSS (SHALL) jede E-Mail mit einem Textteil und einem HTML-Teil im Rahmen der Marke (hell und dunkel) senden; beide Teile MÜSSEN dasselbe sagen, eingesetzte Werte MÜSSEN maskiert sein, und außer dem Logo der App DARF NICHTS nachgeladen werden.

#### Scenario: Link in die App
- **WHEN** eine Zeile einer Systemmail nur aus einem Link auf die eigene Adresse der App besteht
- **THEN** zeigt der HTML-Teil eine Schaltfläche mit der Adresse darunter

#### Scenario: Fremder Link
- **WHEN** der Link auf eine andere Adresse zeigt
- **THEN** bleibt er ein gewöhnlicher Textlink

#### Scenario: Selbst geschriebene Nachricht
- **WHEN** eine Person eine Nachricht an andere sendet
- **THEN** steht ihr Text unverändert im Rahmen, ohne Schaltfläche
