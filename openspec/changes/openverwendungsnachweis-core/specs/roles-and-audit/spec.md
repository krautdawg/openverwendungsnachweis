## MODIFIED Requirements

### Requirement: Modulberechtigungen und eingebaute Rollen
Das System MUSS (SHALL) je Modul `none`, `read` oder `write` vergeben (alle Förderungen, zugewiesene Förderungen, Personen, Kommunikation, Dokumente, Einstellungen, Audit, Exporte, API) und die eingebauten Rollen Vorstand, Kassenführung, Projektleitung und Prüfung mitliefern, die nicht bearbeitet, nur kopiert werden können; es gibt keine Platzbegrenzung. Projektleitung und Prüfung MÜSSEN nur die Vorhaben sehen, die ihnen zugewiesen sind, die Prüfung nur lesend.

#### Scenario: Eingebaute Rolle unveränderlich
- **WHEN** ein Admin die eingebaute Rolle Kassenführung bearbeitet
- **THEN** lehnt das System ab und bietet an, sie in eine eigene Rolle zu kopieren

#### Scenario: Projektleitung
- **WHEN** eine Projektleitung einen Beleg öffnet, der auch einem fremden Vorhaben zugeordnet ist
- **THEN** sieht sie den eigenen Anteil und „833,00 € anderswo zugeordnet“, nicht den Namen des anderen Vorhabens, und kann den Beleg nicht ändern

#### Scenario: Eigene Rolle nur mit allen Förderungen
- **WHEN** eine eigene Rolle „alle Förderungen“ lesen darf und „zugewiesene Förderungen“ auf „kein Zugriff“ steht
- **THEN** gilt das Recht auf alle auch für zugewiesene, in Oberfläche, API und Agentenwerkzeugen

### Requirement: Einschränkungen auf Feldebene
Das System MUSS (SHALL) die Felder Notizen, Geburtsdatum, E-Mail, Telefon und Personalkosten im Einzelnen sowie sensible eigene Felder je Rolle einschränken, und eingeschränkte Felder MÜSSEN in Oberfläche, API-Antworten, Exporten, E-Mail-Platzhaltern, Suchergebnissen und Audit-Diffs fehlen.

#### Scenario: Eigene Rolle sieht keine Notizen
- **WHEN** eine Person mit einer Rolle, die Notizen einschränkt, einen Personendatensatz öffnet
- **THEN** fehlen die Notizen in Oberfläche und API-Antwort

#### Scenario: Suche nach einem Namen
- **WHEN** eine Projektleitung nach dem Namen einer Beschäftigten sucht
- **THEN** findet sie keinen Beleg der Art Personalkosten

#### Scenario: Nachweis mit Personalkosten
- **WHEN** eine Projektleitung das PDF oder XLSX eines Nachweises öffnet, dessen Belegliste Personalkosten enthält
- **THEN** lehnt das System ab, und die Seite zeigt ihr nur die Summen der Position

#### Scenario: Protokoll zu Personalkosten
- **WHEN** eine Person ohne Einblick in Personalkosten das Protokoll liest und ein Beleg erst später als Personalkosten eingeordnet wurde
- **THEN** fehlen auch in den früheren Einträgen Name, Zweck und Betrag

## ADDED Requirements

### Requirement: Prüfzugang mit Enddatum
Das System MUSS (SHALL) den Zugriff auf ein Vorhaben je Person vergeben, wahlweise mit letztem Tag, und ihn danach ohne weiteres Zutun beenden.

#### Scenario: Prüfung vorbei
- **WHEN** der letzte Tag des Zugriffs gestern war
- **THEN** antwortet jede Route zu diesem Vorhaben mit 404
