## MODIFIED Requirements

### Requirement: Zweiter Faktor für Admins und geschützte Module
Das System MUSS (SHALL) allen Zugängen, auch Admins, einen zweiten Faktor (TOTP oder Passkey) dringend empfehlen und DARF ohne ihn kein Modul und keine Rolle sperren. Nur wenn der Betrieb ein Modul in `MFA_MODULES` einträgt (ausgeliefert leer), MUSS für jeden Zugriff darauf bei jeder Anfrage ein Faktor eingerichtet sein. Die Erst-Einrichtung MUSS zehn gehashte Einmal-Wiederherstellungscodes ausgeben.

#### Scenario: Ohne zweiten Faktor arbeiten
- **WHEN** ein Admin ohne zweiten Faktor sich mit seinem Passwort anmeldet
- **THEN** sind alle Module seiner Rolle offen, und das System empfiehlt den zweiten Faktor

#### Scenario: Geschütztes Modul ohne zweiten Faktor
- **WHEN** ein Produkt ein Modul in `MFA_MODULES` einträgt und eine Benutzer:in mit Zugriff darauf keinen zweiten Faktor eingerichtet hat
- **THEN** werden Anfragen an dieses Modul mit 403 abgelehnt, bis der Faktor eingerichtet ist

#### Scenario: TOTP bei der Anmeldung geprüft
- **WHEN** eine Benutzer:in mit eingerichtetem TOTP ein korrektes Passwort eingibt
- **THEN** wird die Sitzung erst nach einem gültigen TOTP-Code oder Wiederherstellungscode angelegt

#### Scenario: Zugang mit Passkey statt App
- **WHEN** ein Admin als einzigen Faktor einen Passkey hat und sich mit Passwort oder über das Organisations-Konto anmeldet
- **THEN** kommt vor der Sitzung der Schritt mit dem Passkey, und er erfüllt auch die Pflicht für ein Modul in `MFA_MODULES`

#### Scenario: Wiederherstellungscode nur einmal nutzbar
- **WHEN** ein Wiederherstellungscode einmal benutzt wurde
- **THEN** schlägt eine erneute Nutzung fehl

### Requirement: Kritische Aktionen frisch bestätigen (Step-up)
Kritisch sind: Zugänge anlegen, einladen und ändern, den zweiten Faktor einer Person zurücksetzen, Rollen anlegen, ändern und löschen, API-Schlüssel und Agenten-Tokens anlegen, einen Agenten verbinden, die Anmeldung über den Identitätsanbieter ändern, der Gesamtexport und was ein Produkt dazu erklärt. Dafür MUSS (SHALL) die Person diese Sitzung vor höchstens zehn Minuten bestätigt haben; die Anmeldung selbst zählt nicht als Bestätigung mit dem Passwort. Der Server entscheidet, womit: Zugänge mit zweitem Faktor mit Passkey, App-Code oder Wiederherstellungscode und nie mit dem Passwort; Zugänge ohne zweiten Faktor mit ihrem Passwort; Zugänge ohne beides mit einer neuen Anmeldung beim Identitätsanbieter. Falsche Passwörter MÜSSEN wie bei der Anmeldung zählen und sperren, und jede Bestätigung und jeder Fehlversuch MUSS im Audit-Protokoll stehen.

#### Scenario: Veralteter zweiter Faktor
- **WHEN** ein Admin, dessen letzte TOTP-Prüfung 25 Minuten zurückliegt, eine Rolle ändert
- **THEN** fragt das System vor dem Anwenden der Änderung nach einem frischen Code

#### Scenario: Bestätigung mit dem Passwort
- **WHEN** ein Admin ohne zweiten Faktor eine Rolle ändert und sein Passwort eingibt
- **THEN** wird die Änderung angewendet, und zehn Minuten lang fragt das System nicht wieder

#### Scenario: Passwort trotz zweitem Faktor
- **WHEN** ein Zugang mit zweitem Faktor eine Aktion mit dem Passwort bestätigen will
- **THEN** lehnt das System mit 409 ab, und nichts ist bestätigt

#### Scenario: Gestohlene Sitzung
- **WHEN** jemand nur die Sitzung hat und fünfmal ein falsches Passwort eingibt
- **THEN** ist der Zugang wie bei der Anmeldung gesperrt, diese Sitzung beendet und keine kritische Aktion ausgeführt

#### Scenario: Zugang ohne Passwort und ohne Faktor
- **WHEN** eine Person, die sich nur über den Identitätsanbieter anmeldet, eine kritische Aktion ausführt
- **THEN** verlangt das System eine neue Anmeldung beim Anbieter, die nur für dieselbe Person und mit einer Anmeldezeit der letzten fünf Minuten zählt

### Requirement: Zurücksetzen eines zweiten Faktors durch einen Admin
Das System MUSS (SHALL) einem Admin (mit erneuter Bestätigung (Step-up)) erlauben, den zweiten Faktor einer anderen Benutzer:in zurückzusetzen, deren Sitzungen zu beenden und ein Audit-Ereignis zu schreiben; Benutzer:innen setzen ihren eigenen Faktor über die Einrichtung zurück.

#### Scenario: Verlorenes Handy
- **WHEN** ein Admin den zweiten Faktor einer Mitarbeiterin zurücksetzt, die ihr Handy verloren hat
- **THEN** enden die Sitzungen der Mitarbeiterin, und nach der nächsten Anmeldung empfiehlt ihr das System wieder einen zweiten Faktor

### Requirement: MFA des Identitätsanbieters als zweiter Faktor
Das System MUSS (SHALL), wenn der Betrieb es einschaltet (standardmäßig aus), eine OIDC-Anmeldung als zweiten Faktor anerkennen, deren ID-Token MFA belegt: `amr` enthält einen vom Betrieb als MFA genannten Wert (Standard `mfa`) oder `acr` einen genannten Wert. Eine Kombination anderer `amr`-Werte DARF NICHT als MFA gelten, denn `amr` nennt Methoden, keine Anzahl von Faktoren (RFC 8176). Eine solche Sitzung MUSS für die Pflicht zum zweiten Faktor als abgesichert gelten, ihre letzte Bestätigung ist `auth_time` des Tokens. Für kritische Aktionen MUSS eine ältere Bestätigung durch eine neue Anmeldung beim Anbieter (`prompt=login`, `max_age=0`) erneuert werden können, die nur für dieselbe Person mit MFA-Nachweis und einer Anmeldezeit der letzten fünf Minuten zählt. Ohne Nachweis MUSS ein eingerichteter zweiter Faktor wie bisher verlangt werden; Passwort-Anmeldungen ändern sich nicht. Startet der Server mit ausgeschalteter Einstellung, MUSS er alle Sitzungen löschen, die sich auf den Nachweis des Anbieters gestützt haben.

#### Scenario: Token belegt MFA
- **WHEN** die Einstellung an ist und sich ein Admin ohne TOTP über OIDC mit `amr` = `mfa` anmeldet
- **THEN** erhält er eine Sitzung, die als mit zweitem Faktor bestätigt gilt, ohne TOTP-Schritt

#### Scenario: Kein Nachweis
- **WHEN** ein Zugang TOTP eingerichtet hat und das ID-Token keinen konfigurierten `amr`- oder `acr`-Wert trägt, etwa eine passwortlose SMS-Anmeldung mit `amr` = `otp` und `sms`
- **THEN** verlangt das System TOTP wie bisher

#### Scenario: Vertrauen beim Neustart ausgeschaltet
- **WHEN** der Server mit ausgeschalteter Einstellung startet und noch Sitzungen mit Nachweis des Anbieters bestehen, auch ungenutzte
- **THEN** löscht er sie, sodass sie auch nach einem späteren Wiedereinschalten nicht mehr gelten

#### Scenario: Step-up beim Anbieter
- **WHEN** die Anmeldezeit einer solchen Sitzung älter als zehn Minuten ist und die Person eine kritische Aktion ausführt
- **THEN** fordert das System eine neue Anmeldung beim Anbieter, und eine Anmeldung einer anderen Person oder mit veralteter `auth_time` bestätigt nicht

### Requirement: Passkeys einrichten und verwalten
Das System MUSS (SHALL) jeder Person mit Sitzung erlauben, unter Einstellungen → Sicherheit eigene Passkeys anzulegen, zu sehen und zu löschen. Für den ersten zweiten Faktor eines Zugangs MUSS das Passwort eingegeben werden, bei einem Zugang ohne Passwort eine neue Anmeldung beim Identitätsanbieter bestätigen, für jeden weiteren Passkey und für das Löschen eine frische Bestätigung (Step-up). Ein neuer Passkey ohne Namen wird nach Browser und Betriebssystem benannt.

#### Scenario: Erster Passkey
- **WHEN** eine Person ohne zweiten Faktor ihr Passwort eingibt und der Browser einen Passkey anlegt
- **THEN** speichert das System nur dessen öffentlichen Teil, zeigt einmalig zehn Wiederherstellungscodes und beendet die übrigen Sitzungen der Person

#### Scenario: Übernommene Sitzung
- **WHEN** jemand nur die Sitzung, aber nicht das Passwort hat und einen Passkey anlegen will
- **THEN** antwortet das System mit einem Fehler am Feld Passwort und speichert nichts

#### Scenario: Kein Faktor mehr übrig
- **WHEN** der letzte Passkey gelöscht wird und keine Authenticator-App eingerichtet ist
- **THEN** löscht das System die Wiederherstellungscodes mit und behandelt den Zugang wie einen ohne zweiten Faktor

### Requirement: Hinweis auf fehlenden zweiten Faktor
Das System MUSS (SHALL) einer Person ohne zweiten Faktor die Einrichtung ruhig und ohne Dialog empfehlen: auf den Startseiten und als Zeile in der offenen Arbeit, mit dem Grund in einem Satz und dem Passkey zuerst. Die Person MUSS die Empfehlung verschieben können; sie kehrt nach 30 Tagen zurück. Einstellungen → Sicherheit MUSS den Stand immer zeigen. Bevor eine Person ohne zweiten Faktor einem Agenten Zugriff gibt, MUSS ein deutlicherer Hinweis stehen. Keine Aktion DARF wegen des fehlenden Faktors gesperrt sein. Der Hinweis nach dem Anlegen eines Zugangs MUSS sagen, ob der Einladungslink per E-Mail verschickt wurde.

#### Scenario: Erster Admin ohne zweiten Faktor
- **WHEN** der Admin direkt nach der Ersteinrichtung Einstellungen → Zugänge öffnet
- **THEN** kann er einen Zugang anlegen und bestätigt das mit seinem Passwort, und die Startseite empfiehlt „Zweiten Faktor einrichten“

#### Scenario: Verschoben
- **WHEN** eine Person „In 30 Tagen erinnern“ wählt
- **THEN** verschwindet die Empfehlung auf allen Geräten und erscheint nach 30 Tagen wieder, solange kein Faktor eingerichtet ist

#### Scenario: Einladung verschickt
- **WHEN** ein Admin einen Zugang anlegt und die Einladungs-E-Mail verschickt wurde
- **THEN** sagt der Hinweis, dass der Link per E-Mail unterwegs ist, und zeigt ihn einmal zum Weitergeben, falls die E-Mail nicht ankommt
