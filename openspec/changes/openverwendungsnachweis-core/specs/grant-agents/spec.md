## ADDED Requirements

### Requirement: Umfang für Agenten
Das System MUSS (SHALL) Agenten und API-Schlüsseln ab Werk nur Vorhaben, Regeln, Pläne, Summen, Fristen und die Zahl offener Punkte zeigen. Namen, Zwecke und einzelne Belege und freie Texte MÜSSEN gesperrt sein, auch auf den Seiten für Personen, Aufgaben und Protokoll, bis eine Person mit Admin-Rechten sie nach Hinweis auf den Empfänger der Daten freigibt; sie kann den Zugriff auch ganz ausschalten.

#### Scenario: Agent fragt nach Belegen
- **WHEN** ein Agent im Umfang „Zahlen“ die Belegliste abruft
- **THEN** antwortet das System mit 403 `agent-scope`

#### Scenario: Agent fragt nach Aufgaben
- **WHEN** ein Agent im Umfang „Zahlen“ Aufgaben oder Personen abruft
- **THEN** antwortet das System mit 403 `agent-scope`, und kein Werkzeug dafür steht in seiner Liste

### Requirement: Was Agenten nie sehen
Das System MUSS (SHALL) Dateien, Rohzeilen aus Importen und Einzelheiten zu Personalkosten in jedem Umfang aus Antworten an Agenten heraushalten und Texte aus Belegen und Importen als Daten kennzeichnen.

#### Scenario: Gehalt
- **WHEN** ein Agent im Umfang „mit Namen“ einen Beleg der Art Personalkosten liest
- **THEN** fehlen Name, Zweck und Betrag

### Requirement: Agenten entwerfen nur
Das System MUSS (SHALL) Agenten nur Belege und Aufgaben anlegen lassen. Ein Beleg von einem Agenten MUSS offen bleiben, bis eine Person ihn bestätigt. Regeln, Pläne, Entscheidungen zu offenen Punkten und Nachweise MÜSSEN einer Person vorbehalten sein.

#### Scenario: Agent legt eine Rechnung an
- **WHEN** ein Agent einen vollständigen Beleg mit Zuordnung anlegt
- **THEN** zählt er nicht und steht als „von einem Agenten erfasst, noch nicht bestätigt“ in der Liste

#### Scenario: Agent schreibt fest
- **WHEN** ein Agent einen Nachweis festschreiben will
- **THEN** antwortet das System mit 403 `person-required`
