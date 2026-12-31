# Mitmachen bei OpenVerwendungsnachweis

Sicherheitslücken bitte **nicht** als Issue melden, sondern wie in [SECURITY.md](SECURITY.md) beschrieben.

## Du nutzt OpenVerwendungsnachweis

Schreib ein [Issue](https://github.com/krautdawg/openverwendungsnachweis/issues/new/choose): was nicht klappt, was fehlt. Du musst nichts programmieren können.

Bitte poste keine echten Belege, Bescheide, Namen, Gehälter oder Zugangsdaten, auch nicht in Screenshots.

Besonders hilft uns: welcher Förderer etwas anders verlangt als die App, mit der Stelle in den öffentlichen Nebenbestimmungen, und welche Datei sich nicht einlesen lässt (schreib die Überschriften der Spalten ab, nicht den Inhalt).

## Du willst Code beitragen

Voraussetzungen: Node 24 und Docker. Einrichtung und Prüfbefehle stehen im README unter [Lokal starten](README.md#lokal-starten) und [Prüfen](README.md#prüfen), die Regeln im Code in [AGENTS.md](AGENTS.md).

1. Beschreib größere Änderungen zuerst in einem Issue.
2. Ändert sich das Verhalten, leg einen OpenSpec-Change an: `npx @fission-ai/openspec new change <name>`. Reine Doku- und Tippfehlerkorrekturen brauchen keinen.
3. Halte den Pull Request klein und bei einem Thema. `npm run typecheck`, `npm run lint` und `npm test` müssen durchlaufen, bei geänderten Abläufen in der Oberfläche auch `npm run test:e2e`.

Die Regelvorlagen pflegt die Community: Melde eine neue Fassung der ANBest-P mit dem Formular „Regelvorlage neu oder veraltet“. Eine Vorlage für Regeln braucht den Link zum amtlichen Text, die Fassung mit Datum und die Stelle je Wert. Die App nennt keine Ausgabe gefördert, keine Verschiebung erlaubt und keine Frist sicher.

## Lizenz

OpenVerwendungsnachweis steht unter der [AGPL-3.0](LICENSE). Mit Deinem Beitrag stimmst Du zu, dass er unter dieser Lizenz veröffentlicht wird.

## English

Issues and pull requests in English are welcome. Report vulnerabilities privately ([SECURITY.md](SECURITY.md)), and never post real receipts, notices, names or salaries. Setup and checks are in the [README](README.md#lokal-starten), code rules in [AGENTS.md](AGENTS.md) (both German). Describe larger changes in an issue first. The community maintains the rule templates: report a new edition with the issue form for rule templates. A template for rules needs a link to the official text, its version and the place of every value. Contributions are published under the [AGPL-3.0](LICENSE).
