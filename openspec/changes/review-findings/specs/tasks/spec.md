## ADDED Requirements

### Requirement: Aufgaben nur für angenommene Zugänge
Das System MUSS (SHALL) Aufgaben nur Zugängen zuweisen, deren Einladung angenommen ist oder die sich schon angemeldet haben, und MUSS vor jeder E-Mail zu einer Aufgabe die Erweiterungen fragen, ob sie ohne die Worte der absendenden Person oder gar nicht hinausgeht.

#### Scenario: Offene Einladung
- **WHEN** jemand eine Aufgabe anlegt oder ändert und sie einem Zugang gibt, dessen Einladung noch offen ist
- **THEN** lautet die Antwort 400 am Feld `assigneeUserId`, und es geht keine E-Mail hinaus
