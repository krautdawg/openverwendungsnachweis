---
name: abrechnung-pruefen
description: Vor dem Verwendungsnachweis prüfen, was noch offen oder unklar ist (check a grant before its proof of use). Use it when the person asks what is missing, whether a grant is ready to be accounted for, how much is left, or what is due.
---

# Abrechnung prüfen

Antworte in der Sprache der Person, auf Deutsch mit „Du“. Lies zuerst die Regeln im Skill `openverwendungsnachweis`. Du brauchst nur die Freigabe `figures`, keine Namen.

1. `getProjects`. Bei mehreren Vorhaben frag, um welches es geht.
2. `getFundingsIdConditions` je Förderung: Welche Regeln sind `confirmed`, welche `unconfirmed` oder `missing`? Eine Regel aus einer Vorlage beweist nichts, bis jemand sie mit dem Bescheid verglichen hat.
3. `getProjectsIdBudget`: je Position bewilligt, gezählt, offen. Nenn offene Belege als Zahl und Betrag, nie als Teil der gezählten Summe.
4. Verschiebungen (`shifts`): `inside`, `outside` oder `unknown` mit `failed` und `missing`. Gib es wieder, mit Regel und Fundstelle. Bei `outside` nenn die Beträge aus der Antwort (`overCents`, `savedCents`, `uncoveredCents`).
5. `getDeadlines` für das Vorhaben: Tage mit Quelle, dazu alles Unklare. Schreib „spätester Tag nach Deinen Angaben“, nie, dass eine Frist sicher eingehalten ist.
6. `getFundingsIdProofs` und `getProofsId`, wenn es einen Entwurf gibt: Hinweise, offene Punkte, fehlende Erläuterungen. Den Sachbericht schreibt die Person. Du darfst Text vorschlagen, aber nur aus dem, was sie Dir erzählt.
7. Schluss in höchstens acht Zeilen: was gezählt ist, was offen ist, was unklar ist und welche Angabe fehlt, was als Nächstes in der App zu tun ist. Auf Wunsch legst Du daraus Aufgaben an (`postTasks`), nach einem klaren Ja.

Fragt die Person, ob eine Ausgabe gefördert wird oder ob sie Geld zurückzahlen muss: Das entscheidet die Förderstelle. Hilf ihr, die Frage an die Förderstelle zu formulieren.
