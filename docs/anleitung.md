# Anleitung

[English](guide.md)

Für alle, die im Verein oder in einer kleinen Organisation in Deutschland Fördermittel abrechnen. Fett gedruckte Wörter stehen genau so in der App. In der [Demo](https://openverwendungsnachweis.saas-killer.de/app/anmelden) kannst Du alles ansehen, der Verein darin ist erfunden. Trag dort nichts Echtes ein. Wie Du die App auf einem Server einrichtest, steht in [operations.md](operations.md).

Du bekommst das Geld und rechnest es ab: Dafür ist die App da. Sie prüft keine Nachweise für die Förderstelle.

## Das Wichtigste zuerst

- Dein Bescheid geht vor. Die App rechnet mit den Regeln, die Du einträgst und mit dem Schreiben vergleichst. Ob eine Ausgabe gefördert wird, entscheidet die Förderstelle.
- Es gibt drei Antworten: **Innerhalb der erfassten Grenze**, **Außerhalb der erfassten Grenze** und **Unklar**. Bei „Unklar“ fehlt etwas, und die App sagt, was.
- Ein Beleg zählt nie für mehr, als bezahlt wurde, auch wenn mehrere Förderungen ihn sich teilen.

In der **Übersicht** steht unter **Jetzt dran**, was als Nächstes wartet, und unter **Deine Förderungen** der Stand jedes Vorhabens.

## 1. Einrichten

Leg Bescheid und Finanzierungsplan bereit.

1. Wer die App als Erstes öffnet, legt die Organisation und den ersten Zugang an.
2. **Förderungen → Förderung anlegen**: Name, Förderer, **Bewilligter Betrag**, **Datum des Schreibens** und Zeitraum. Was Du noch nicht weißt, lässt Du leer.
3. Zahlen mehrere Förderer für denselben Finanzierungsplan? Dann ist es ein Vorhaben mit mehreren Förderern. Wähl bei **Hat das Geld einen eigenen Finanzierungsplan?** die zweite Antwort. Jeder Förderer bekommt später seinen eigenen Nachweis.
4. Beantworte unter **Regeln** die Frage nach der **Umsatzsteuer**: **Mit Umsatzsteuer**, **Ohne Umsatzsteuer** oder **Je Beleg verschieden**. Vorher zählt kein Beleg.
5. **Plan eintragen**: Kopier die Zeilen aus Deiner Tabelle in das Feld **Aus einer Tabelle einfügen**, wähl **Zeilen lesen**, sieh sie durch und dann **Plan speichern**.
6. Vergleich die Regeln mit dem Bescheid (nächster Abschnitt).
7. **Einstellungen → Sicherheit**: Richte einen zweiten Faktor ein, am einfachsten mit **Passkey hinzufügen**. Er ist keine Pflicht, aber sehr empfohlen. Bewahr die Wiederherstellungscodes getrennt vom Handy auf.
8. **Einstellungen → Zugänge**: Mit **Zugang anlegen** holst Du andere dazu. Der Link in der Einladung gilt sieben Tage.

## 2. Regeln aus dem Bescheid

Jede Förderung hat acht Regeln: **Zeitraum**, **Positionen überziehen**, **Nachweis abgeben**, **Zwischennachweis**, **Auszahlung ausgeben**, **Inventarliste**, **Unterlagen aufbewahren** und **Form des Nachweises**.

1. Leg unter **Schreiben** mit **Schreiben eintragen** den Bescheid an, am besten mit der Datei.
2. **Aus einer Vorlage füllen** trägt übliche Werte ein. Vorlagen gibt es für Bund, Brandenburg, Nordrhein-Westfalen, Bayern und Hessen. Für alle anderen Förderer trägst Du die Werte selbst ein.
3. Öffne jede Regel mit **Vergleichen** oder **Eintragen**. Schlag im Bescheid nach, trag die **Stelle im Schreiben** ein und setz den Haken bei **Ich habe im Schreiben nachgesehen: Es steht dort so.**

Ohne diesen Haken ist die Regel gespeichert, zählt aber nicht. Das gilt auch für Werte aus einer Vorlage. Kommt ein Änderungsbescheid, trägst Du ihn als neues Schreiben ein und passt die Regel an. **Frühere Werte ansehen** zeigt, was vorher galt.

Woher die Vorlagen stammen und was sie nicht wissen: [regeln.md](regeln.md).

## 3. Belege und Geldeingänge

**Belege → Beleg erfassen**. Wichtig ist der **Tag der Zahlung**: der Tag der Abbuchung oder Barzahlung, nicht der Rechnung.

- Aufteilen: Mit **Teil hinzufügen** verteilst Du einen Beleg auf mehrere Positionen oder Förderungen, **in Euro** oder **in Prozent**. Unter **Warum diese Aufteilung?** schreibst Du den Grund; er steht später in der Belegliste.
- Zahlung belegen: Lad den Kontoauszug hoch oder setz den Haken **Liegt auf Papier vor**. Gibt es keinen, nennt die Kassenführung den Grund; er steht dann in der Belegliste.
- Erstattung bekommen? Wähl **Gutschrift oder Erstattung** und den Beleg, zu dem sie gehört. Sie wird abgezogen.
- Personalkosten: Trag den gezahlten Betrag ein. Lade keine Gehaltsabrechnungen hoch.
- Geld vom Förderer: **Geldeingang erfassen**, mit dem Förderer, der ausgezahlt hat. Daraus rechnet die App, bis wann es ausgegeben sein muss.

Hast Du schon eine Liste, lies sie ein: **Einlesen**, Datei wählen, **Datei ansehen**. Es geht mit einer Tabelle (CSV, XLSX, ODS), einem Kontoauszug (CAMT.053) und einem DATEV-Buchungsstapel. Bis Du **Übernehmen** wählst, ist nichts gespeichert. Danach hilft **Übernahme zurücknehmen**, solange niemand diese Belege geändert hat, höchstens 90 Tage. Mehr dazu: [einlesen.md](einlesen.md).

## 4. Offene Punkte

Hier steht jeder Beleg, der noch nicht zählt, mit dem Grund und dem nächsten Schritt.

| Dort steht zum Beispiel | Was Du tust |
|---|---|
| **Es fehlt der Tag der Zahlung** | **Tag eintragen**. Er steht auf dem Kontoauszug. |
| **Noch keiner Position zugeordnet** | **Zuordnen** und die Position im Plan wählen. |
| **Der Zeitraum ist noch nicht mit dem Schreiben verglichen** | **Zeitraum vergleichen**, siehe Abschnitt 2. |
| „Bezahlt am …, der Zeitraum von … geht vom … bis …“ | **Entscheiden**: Frag im Zweifel den Förderer. Schreib den Grund auf, warum er trotzdem zählt, oder lass den Beleg weg. |
| „Vielleicht doppelt, wie …“ | **Vergleichen**: Lass den doppelten weg, oder schreib auf, warum es zwei sind. |
| **Es fehlt der Beleg für die Zahlung** | **Zahlung belegen**. Der Beleg zählt schon, der Nachweis geht aber erst danach. |
| **Von einem Agenten eingetragen, noch von niemandem geprüft** | **Entwurf prüfen**, dann **Geprüft, übernehmen**. |

Deine Begründung steht später im Nachweis. Hat das Vorhaben mehrere Förderer, gilt sie nur für den, bei dem Du sie einträgst. **Beleg weglassen** löscht nichts: Mit **Zurückholen** ist er wieder da.

## 5. Wo stehen wir?

Unter **Plan** siehst Du je Position, was **Bewilligt**, **Gezählt** und **Offen** ist und den **Rest**. Klapp eine Position auf, dann stehen ihre Belege da. Der Rest ist **Eine Rechnung, keine Zusage**: Nicht jeder Rest gehört Euch.

Liegt eine Position über dem Plan, zeigt die App, ob das innerhalb der Grenze liegt, die Du eingetragen hast. Hat der Förderer einer Änderung zugestimmt, leg eine **Neue Fassung des Plans** an.

## 6. Fristen

Unter **Fristen** stehen Nachweis, Zwischennachweis, Auszahlungen und das Ende der Aufbewahrung, jeweils mit der Regel dahinter. Fehlt eine Angabe, steht dort **Unklar** statt eines Tages. Liegt in den nächsten 60 Tagen etwas an, kommt auf Wunsch die **Mail am Montag** (**Einstellungen → Fördermittel**).

Trag **Vorhaben fertig am** ein, sobald Ihr fertig seid. Bei vielen Förderern läuft die Frist ab diesem Tag, wenn er vor dem Ende des Zeitraums liegt.

## 7. Der Verwendungsnachweis

1. **Nachweis → Nachweis anfangen**, Art wählen, **Entwurf anlegen**. Zahlen und Belegliste kommen aus Deinen Belegen.
2. Klär die offenen Punkte. Lies die **Hinweise** und hake sie ab.
3. Schreib den **Sachbericht** und zu jeder Position über dem Plan eine Erläuterung. Das nimmt Dir die App nicht ab.
4. **Festschreiben**. Ab jetzt ändern sich Zahlen, Texte und Dateien nicht mehr. Solange Du nichts eingereicht hast, bringt Dich **Zurück zum Entwurf** zurück.
5. Lad PDF oder XLSX herunter, unterschreib und reich selbst ein. Die App schickt nichts an die Förderstelle. Will sie ihr eigenes Formular, kopierst Du die Zahlen aus **Zahlen zum Übertragen**.
6. **Als eingereicht eintragen**, mit Tag und Weg. Ab dann läuft die Aufbewahrung. Einen falschen Tag änderst Du mit **Tag der Abgabe berichtigen**.
7. Kommt Post vom Förderer, hältst Du ihn mit **Ergebnis der Prüfung eintragen** fest. Muss etwas neu, wähl **Korrektur beginnen**: Es entsteht eine neue Fassung, die alte bleibt.

## 8. Jemand will die Unterlagen sehen

Unter **Unterlagen** steht die **Inventarliste**. **ZIP zusammenstellen** packt Nachweise, Schreiben und Belege zusammen; die Datei liegt sieben Tage bereit.

Einer Prüferin legst Du einen Zugang mit der Rolle Prüfung an. Bei der Förderung unter **Wer das sieht** wählst Du **Zugang geben** und trägst **Letzter Tag** ein.

| Rolle | Sieht | Darf |
|---|---|---|
| Vorstand | alles, auch das Protokoll | alles, auch Einstellungen und Zugänge |
| Kassenführung | alle Förderungen, Personen, Dokumente | bearbeiten, keine Einstellungen |
| Projektleitung | nur zugeteilte Förderungen, keine einzelnen Gehälter | dort Belege erfassen |
| Prüfung | nur zugeteilte Förderungen, bis zum letzten Tag | nichts ändern |

## 9. Aufheben, löschen, mitnehmen

**Aufbewahrung** nennt den Tag, bis zu dem die Papiere bleiben, und woher er kommt. Fehlt eine Angabe, bleibt alles. **Vorhaben endgültig löschen** geht erst nach diesem Tag.

Unter **Einstellungen → Gesamtexport** wählst Du **Gesamtexport erstellen** und bekommst alle Daten und Dateien als ZIP. Was darin steht: [export-schema.md](export-schema.md).

## 10. Mit einem KI-Assistenten

Du kannst Claude oder einen anderen Assistenten verbinden: [agents.md](agents.md). Am Anfang gilt **Nur Summen und Regeln**. Der Vorstand kann unter **Einstellungen → Fördermittel** auf **Nichts** oder **Auch alles mit Namen** stellen. Beim letzten gehen Namen und Belege an den Anbieter des Assistenten; klär das vorher. Er trägt höchstens Entwürfe und Aufgaben ein. Dateien und Gehälter sieht er nie.

## 11. Wenn die App Nein sagt

| Meldung | Was los ist | Was hilft |
|---|---|---|
| „Es ist mehr verteilt, als der Beleg hergibt.“ | Die Teile sind zusammen größer als die Zahlung. | Aufteilung kleiner machen. Teile in anderen Förderungen zählen mit. |
| „Das steht in einem festgeschriebenen Nachweis.“ | Der Beleg gehört zu einem fertigen Nachweis. | **Zurück zum Entwurf**, oder nach dem Einreichen **Korrektur beginnen**. |
| „Es sind noch Punkte offen.“ | Der Nachweis ist noch nicht fertig. | Die Liste darunter abarbeiten. |
| „Die Datei ist zu groß.“ | Beim Einlesen gehen 5 MB, 5.000 Zeilen und 60 Spalten. | Datei teilen, zum Beispiel nach Monaten. |
| „Diese Tabelle lässt sich nicht öffnen.“ | Sie hat ein Passwort oder das alte Format XLS. | Ohne Passwort als XLSX oder ODS speichern. |
| „Die Datei geht nicht auf.“ | Anfang und Buchungen ergeben nicht den Endbestand. | Kontoauszug bei der Bank noch einmal laden. |
| „In der Datei stehen mehrere Konten.“ | Die App liest ein Konto je Datei. | Jedes Konto einzeln herunterladen. |
| „Die Vorschau stimmt nicht mehr.“ | Inzwischen hat jemand etwas geändert. | Zeilen noch einmal durchsehen. |
| „Diese Übernahme lässt sich nicht mehr zurücknehmen.“ | Die Zeilen der Datei sind nach 90 Tagen gelöscht. | Belege einzeln ändern oder löschen. |
| „Die Unterlagen müssen noch bleiben.“ | Ein Nachweis fehlt, oder die Aufbewahrung läuft. | Warten. |
| „Für dieses Vorhaben gilt eine Löschsperre.“ | Jemand hat eine Person oder Datei gesperrt. | Die Sperre dort aufheben, wenn der Grund weg ist. |
| „In der Demo ist das gesperrt.“ | Uploads, Einlesen eigener Dateien und Zugänge sind dort aus. | Dafür brauchst Du eine eigene Installation. |

Dateien zu Belegen und Schreiben dürfen höchstens 20 MB haben. Nach fünf falschen Passwörtern sperrt die Anmeldung für eine Minute, dann jedes Mal doppelt so lange, höchstens eine Stunde. Sie sagt nur, dass E-Mail oder Passwort nicht stimmen.

## 12. Die Wörter der App

| Wort | Bedeutung | Englisch | In API und MCP |
|---|---|---|---|
| Vorhaben | Das, wofür das Geld ist. Hat einen Finanzierungsplan | project | `getProjects` |
| Förderung | Das Geld eines Förderers für ein Vorhaben | grant | `fundings` |
| Bescheid, Schreiben | Der Brief, in dem Betrag und Bedingungen stehen | grant notice, letter | `getFundingsIdLetters` |
| Position | Eine Zeile im Finanzierungsplan | budget line | `lineId` |
| Zeitraum | Von wann bis wann Ausgaben zählen (im Bescheid „Bewilligungszeitraum“) | period | `getFundingsIdConditions` |
| Gezählt, offen | Geht in die Summe ein; es fehlt noch etwas | counted, open | `getPoints` |
| Verschiebung | Eine Position kostet mehr, andere weniger | shift | `shifts` |
| Auszahlung | Geld, das der Förderer überwiesen hat | payout | `getFundingsIdPayouts` |
| Verwendungsnachweis | Abrechnung und Bericht am Ende | proof of use | `getFundingsIdProofs` |
| Zwischennachweis | Dasselbe für ein Kalenderjahr | interim proof | `getProofsId` |
| Sachbericht | Dein Text: was Ihr gemacht und erreicht habt | narrative report | |

## 13. Was die App nicht macht

- Keine EU-Programme, Pauschalen, Bauförderung, institutionelle Förderung, keine Weitergabe von Geld an andere.
- Sie rechnet keine Zinsen aus und füllt keine Formulare der Behörden.
- Sie gibt nichts in Portalen ab. Einreichen musst Du selbst.
- Sie sucht keine Förderprogramme und schreibt keine Anträge.
- Sie ist keine Buchhaltung und keine Rechtsberatung.
- Der Nachweis selbst ist auf Deutsch, auch wenn Du die App auf Englisch nutzt.

## Datenschutz

Auf Belegen stehen Namen, bei Personalkosten auch Gehälter. Lade nur hoch, was der Nachweis braucht. Ein Muster für Euer Verarbeitungsverzeichnis: [verarbeitungsverzeichnis.md](verarbeitungsverzeichnis.md).

## Etwas fehlt oder ist unklar?

Nutz **Feedback** in der App, wenn Eure Installation den Knopf hat, oder schreib ein [Issue](https://github.com/krautdawg/openverwendungsnachweis/issues/new/choose). Häng keine echten Belege, Bescheide oder Gehaltsdaten an.
