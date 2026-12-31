## ADDED Requirements

### Requirement: Buchbares Angebot auf der Landingpage
Die Landingpage MUSS (SHALL) mit `HOSTED_SIGNUP_URL` auf die Anmeldung der gehosteten Ausgabe verlinken, mit der Sprache der Seite. Ohne die Variable DARF sie nur den Kontaktlink zeigen.

#### Scenario: Ohne Anmeldeadresse
- **WHEN** `HOSTED_SIGNUP_URL` leer ist
- **THEN** zeigt die Landingpage den Kontaktlink und keinen Buchungslink

#### Scenario: Mit Anmeldeadresse
- **WHEN** `HOSTED_SIGNUP_URL` gesetzt ist und jemand die englische Seite öffnet
- **THEN** führt der Buchungslink mit `lang=en` zur Anmeldeseite

### Requirement: Betreiber ohne Zugriff auf Inhalte
Mit `OPERATOR_CONTENT_EXPORT=false` MUSS (SHALL) der Gesamtexport einer Organisation über die Betreiber-API mit 404 antworten. Der eigene Gesamtexport der Organisation bleibt davon unberührt.

#### Scenario: Export abgeschaltet
- **WHEN** der Betreiber mit gültigem Token `GET /operator/tenants/:id/export.zip` aufruft
- **THEN** erhält er 404 und kein Archiv

### Requirement: Startpaket ohne Platzhalter
Eine App DARF (SHALL NOT) ihre Tests nicht bestehen, solange in README, Mitmach- und Sicherheitshinweisen, Anleitung, Issue-Formularen oder Verzeichnisdateien Platzhalter des Chassis stehen.

#### Scenario: App mit Platzhalter
- **WHEN** in einer App noch `OWNER/REPO` in `server.json` steht
- **THEN** schlägt `tests/launchKit.test.ts` fehl

### Requirement: Feedback an den Betreiber
Angemeldete Personen MÜSSEN (SHALL) mit `FEEDBACK_TO` auf jeder Seite der App Feedback geben können. Die Nachricht geht mit Name, E-Mail-Adresse, Organisation und Seite per E-Mail an diese Adresse und DARF weder in der Datenbank noch im Server- oder Änderungsprotokoll stehen. Höchstens zehn Nachrichten je Zugang und Stunde gehen hinaus. API-Schlüssel und Agenten DÜRFEN kein Feedback senden.

#### Scenario: Feedback senden
- **WHEN** eine angemeldete Person eine Nachricht abschickt
- **THEN** erhält `FEEDBACK_TO` eine E-Mail, deren Antwort an die Person geht, und nichts ist gespeichert

#### Scenario: Keine Adresse
- **WHEN** `FEEDBACK_TO` leer ist
- **THEN** fehlt der Knopf, und die Route antwortet mit 404

#### Scenario: Demo
- **WHEN** jemand in der Demo Feedback abschickt
- **THEN** geht keine E-Mail hinaus, und die App sagt das
