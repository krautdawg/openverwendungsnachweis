# Regeln aus dem Bescheid

Jede Förderung hat acht Regeln: Zeitraum, Positionen überziehen, Nachweis abgeben, Zwischennachweis, Auszahlung ausgeben, Inventar, Aufheben und Form des Nachweises. Zu jeder gehören ein Wert, das Schreiben und die Stelle darin.

## Drei Antworten

- **Innerhalb** der eingetragenen Regel, mit Regel und Fundstelle.
- **Außerhalb** der eingetragenen Regel, mit dem Betrag, um den es geht.
- **Unklar**, mit der Angabe, die fehlt.

Eine vierte gibt es nicht. Auch „innerhalb“ heißt nur: nach dem, was Ihr eingetragen habt. Entscheiden muss die Förderstelle.

## Vorlagen

Eine Vorlage füllt leere Regeln mit den Werten aus öffentlichen Nebenbestimmungen (ANBest-P, Projektförderung). Sie beweist nichts: Bis Du eine Regel mit Deinem Bescheid verglichen hast, bleibt alles, was an ihr hängt, unklar.

| Vorlage | Fassung |
|---|---|
| Bund | ab 13.06.2019, 28.06.2024, 24.04.2025 und 08.09.2026 |
| Brandenburg | Anlage 15 in der Fassung vom 17.12.2025 |
| Nordrhein-Westfalen | gültig ab 07.06.2025, 22.04.2026 und 24.11.2026 |
| Bayern | Stand 01.06.2026 |
| Hessen | geändert am 10.09.2026, Kopie der WIBank, Stand 09/2026; für ältere Bescheide Behördenkopie eines Ministeriums, Stand 10/2025 |

Alle gelesen am 29.12.2026, Hessen 09/2026 und die beiden älteren aus Nordrhein-Westfalen am 30.12.2026. Adresse und Fundstellen stehen bei jeder Vorlage in der App und in `src/shared/vn/templates.ts`. Welche Fassung für Dich gilt, sagt Dein Bescheid, nicht das Datum von heute.

Wie das Geld ausgezahlt wird (Abruf, Anforderung, fester Plan, Erstattung), steht im Bescheid. Diese Frage füllt keine Vorlage.

## Andere Förderer

Stiftungen, Städte, Lotterien und Unternehmen haben eigene Regeln. Trag sie von Hand ein. Eine Regel, die im Schreiben fehlt, lässt Du leer; die App sagt dann „unklar“, und Du fragst nach.

## Wenn sich eine Fassung ändert

Neue Nebenbestimmungen ändern alte Bescheide nicht. Eine neue Fassung wird deshalb eine weitere Vorlage in `templates.ts`; bestehende bleiben. Jede Zelle ist in `tests/vn/templates.test.ts` ein zweites Mal von Hand eingetragen. Wer eine Vorlage ergänzt, liest den Text an der Quelle, trägt Lesetag und Fundstellen ein und ändert beide Stellen.
