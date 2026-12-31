## MODIFIED Requirements

### Requirement: Gruppierte Navigation mit Zahlen offener Arbeit
Das System MUSS (SHALL) in der Leiste Übersicht und Aufgaben zeigen, dann die Gruppe „Fördermittel“ (Förderungen, Belege, Offene Punkte, Einlesen, Fristen), darunter Dokumente, Personen und Kommunikation, soweit das Recht besteht, und Einstellungen am Fuß. Einträge mit offener Arbeit MÜSSEN die Zahl am rechten Rand zeigen. Die Zahlen MÜSSEN aus einem Endpunkt kommen, `GET /api/v1/overview/counts`, der für Module ohne Leserecht `null` liefert und nur zugängliche Vorhaben zählt.

#### Scenario: Zahlen folgen den Rechten
- **WHEN** ein Zugang ohne Recht auf Personen die Zahlen lädt
- **THEN** sind die Personen-Zahlen `null`, und der Eintrag Personen fehlt in der Leiste

#### Scenario: Prüfzugang
- **WHEN** eine Prüferin mit Zugriff auf ein Vorhaben die App öffnet
- **THEN** sieht sie Förderungen, Belege, Offene Punkte und Fristen nur für dieses Vorhaben und kein Einlesen

### Requirement: Untere Leiste auf Telefonen
Das System MUSS (SHALL) auf schmalen Bildschirmen statt der Seitenleiste eine untere Leiste mit Übersicht, Offen, Förderungen, Belege und Mehr zeigen; Mehr öffnet ein Panel mit allen übrigen Einträgen, sodass jede Route der Leiste erreichbar bleibt. Die Breite legt `DESIGN.md` fest.

#### Scenario: Dokumente auf dem Telefon
- **WHEN** eine Person auf einem 390 px breiten Bildschirm „Mehr“ tippt
- **THEN** listet ein Panel unter anderem Aufgaben, Einlesen, Fristen, Dokumente und Einstellungen

### Requirement: Übersicht als Liste offener Arbeit
Das System MUSS (SHALL) die Übersicht mit „Jetzt dran“ beginnen: Fristen der nächsten 60 Tage, offene Punkte je Vorhaben, eigene Aufgaben und verbleibende Einrichtungsschritte, je Zeile mit dem Grund und einem Link dorthin, wo es erledigt wird. Danach MUSS sie je Vorhaben bewilligt, gezählt, offen und Rest zeigen. Wartet nichts, MUSS die Liste das sagen.

#### Scenario: Einrichtung offen
- **WHEN** der erste Admin direkt nach der Ersteinrichtung die Übersicht öffnet
- **THEN** zeigt sie die Schritte „Erste Förderung anlegen“, „Regeln mit dem Bescheid abgleichen“, „Belege einlesen“ und den empfohlenen zweiten Faktor
