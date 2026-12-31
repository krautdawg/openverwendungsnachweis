## ADDED Requirements

### Requirement: Landingpage und App
Das System MUSS (SHALL) unter `/` eine Landingpage und unter `/app` die App ausliefern, beide vollständig auf Deutsch und Englisch, hell und dunkel. Der erste Satz MUSS „Fördermittel“ oder „Zuwendung“ enthalten, weil „Verwendungsnachweis“ auch Stücklisten meint. Das Angebot zum gehosteten Betrieb DARF nur mit `HOSTED_SIGNUP_URL` erscheinen.

#### Scenario: Selbst betrieben
- **WHEN** `HOSTED_SIGNUP_URL` fehlt
- **THEN** zeigt die Landingpage kein Angebot und keinen Preis

### Requirement: Ehrliche Aussagen
Das System MUSS (SHALL) nennen, für welche Geldgeber es Vorlagen mit welcher Fassung gibt, was nicht abgedeckt ist (darunter EU-Programme, Pauschalen und Bau) und dass viele Förderer ihr eigenes Formular verlangen. Auf „rechtssicher“, „prüfungssicher“, „GoBD-konform“, „amtlich“, „für alle Förderprogramme“, das Versprechen vermiedener Rückforderungen, erfundene Zahlen und Kundenstimmen MUSS es verzichten.

#### Scenario: Besucherin mit EU-Förderung
- **WHEN** eine Besucherin nach EU-Programmen sucht
- **THEN** liest sie, dass Version 1 sie nicht abdeckt

### Requirement: Demo mit Einlesen
Das System MUSS (SHALL) einen erfundenen Verein mit der Beispieltabelle, offenen Belegen, einem eingereichten Nachweis aus dem Vorjahr und Terminen relativ zum Zurücksetzen zeigen, mit Einlesen der Beispieldateien ohne Hochladen.

#### Scenario: Demo ausprobieren
- **WHEN** eine Besucherin das Beispiel einliest und die vier Belege klärt
- **THEN** bekommt sie das PDF mit 9.002,31 €
