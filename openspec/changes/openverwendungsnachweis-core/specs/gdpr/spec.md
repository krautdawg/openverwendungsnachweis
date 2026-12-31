## MODIFIED Requirements

### Requirement: Anonymisierung
Das System MUSS (SHALL) eine Person anonymisieren, indem Name, Anschrift, Kontaktdaten, Notizen, eigene Felder, Einwilligungen, Aufgaben und löschbare Dateien gelöscht oder ersetzt werden; der Personendatensatz behält eine opake ID, und Dateien innerhalb ihrer Aufbewahrungsfrist bleiben bis zu deren Ende. Unter Löschsperre MUSS die Anonymisierung gesperrt sein, ebenso solange ein Beleg oder Geldeingang mit dem Namen der Person zu einem Vorhaben gehört, das noch gespeichert ist; die Antwort MUSS das Vorhaben und das Ende seiner Aufbewahrung nennen.

#### Scenario: Durch Löschsperre blockiert
- **WHEN** ein Admin eine Person unter Löschsperre anonymisiert
- **THEN** lehnt das System ab und nennt die Sperre

#### Scenario: Honorar im Nachweis
- **WHEN** ein Referent die Löschung verlangt und sein Honorar in einem Vorhaben steht
- **THEN** lehnt das System ab und nennt Vorhaben und Ende der Aufbewahrung

#### Scenario: Anonymisierte Person
- **WHEN** eine Person ohne Sperre anonymisiert wird
- **THEN** zeigt ihr Datensatz keine personenbezogenen Daten mehr, und das Audit-Protokoll enthält das Ereignis ohne ihren Namen

### Requirement: Auskunftsexport für Betroffene
Das System MUSS (SHALL) Admins für eine Person ein ZIP mit maschinenlesbarem JSON und einem menschenlesbaren PDF aller Daten über sie erzeugen lassen, einschließlich Stammdaten, eigener Felder, Einwilligungen, Dateien, Aufgaben, versendeter E-Mails, Audit-Einträgen über sie und der Belege und Geldeingänge mit ihrem Namen. Jede Tabelle mit Bezug auf eine Person MUSS im Export vorkommen. Weil Belege nur den Namen tragen, MUSS der Export diese Treffer als „nach Name gefunden, bitte prüfen“ kennzeichnen.

#### Scenario: Vollständiger Export
- **WHEN** ein Admin „Auskunft (Art. 15)“ für eine Person wählt
- **THEN** enthält das ZIP JSON und PDF mit allen Daten über diese Person

#### Scenario: Gleicher Name
- **WHEN** zwei Personen denselben Namen haben und ein Beleg ihn trägt
- **THEN** steht der Beleg mit dem Hinweis zur Prüfung im Export, und die Prüfung auf dem Bildschirm kommt vor dem Herunterladen
