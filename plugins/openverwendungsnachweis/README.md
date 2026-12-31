<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="assets/banner-compact-dark.png">
  <source media="(max-width: 600px)" srcset="assets/banner-compact-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.png">
  <img src="assets/banner-light.png" alt="OpenVerwendungsnachweis: Eine Rechnung, zwei Förderungen. Geht auf. 357,00 € Offene Bühne und 833,00 € Sommerfest ergeben 1.190,00 € für die Miete der Tonanlage.">
</picture>

# OpenVerwendungsnachweis für Claude Code: Was fehlt noch bis zum Nachweis?

Das Plugin verbindet Claude Code mit Deiner Installation von OpenVerwendungsnachweis, der quelloffenen App, mit der Vereine in Deutschland Fördermittel abrechnen. Frag, was je Position übrig ist, welche Frist kommt oder welche Angabe fehlt. Claude liest und schreibt höchstens Entwürfe und Aufgaben. Entscheiden musst Du.

[Demo](https://openverwendungsnachweis.saas-killer.de/app/anmelden) · [Anleitung](../../docs/anleitung.md) · [Quellcode](https://github.com/krautdawg/openverwendungsnachweis) · [Datenschutz](#datenschutz) · [English](#english)

## So sieht das aus

Nachgestellt mit erfundenen Angaben:

```text
> Was fehlt bei der Offenen Bühne noch bis zum Nachweis?

Vier Belege zählen noch nicht.
Unklar: Ob eine Verschiebung im Rahmen liegt. Die Regel
„Positionen überziehen“ ist noch nicht mit dem Bescheid verglichen.

Die einzelnen Belege sehe ich nicht: Euer Vorstand hat nur Summen
und Regeln freigegeben. In der App stehen sie unter „Offene Punkte“.
```

## Installieren

**Claude Code**

```text
/plugin install openverwendungsnachweis --marketplace krautdawg/openverwendungsnachweis
```

In älteren Versionen mit zwei Befehlen im Terminal:

```sh
claude plugin marketplace add krautdawg/openverwendungsnachweis
claude plugin install openverwendungsnachweis@openverwendungsnachweis
```

Claude Code fragt nach der Adresse Deiner Installation (ohne `/mcp`). Zum Ausprobieren nimmst Du die Demo `https://openverwendungsnachweis.saas-killer.de`. Beim ersten Aufruf öffnet sich der Browser: anmelden, wählen, was Claude darf, erlauben.

**Codex** (nur die Werkzeuge, ohne die Skills)

```sh
codex mcp add openverwendungsnachweis --url https://<deine-instanz>/mcp
```

**Claude Desktop, claude.ai und andere MCP-Clients:** Adresse `https://<deine-instanz>/mcp`, Schritte in [docs/agents.md](../../docs/agents.md).

## Skills

| Skill | Was er macht |
|---|---|
| `openverwendungsnachweis` | Die Regeln: Claude gibt die Antwort der App wieder, sagt bei fehlenden Angaben „unklar“ und rechnet keine Summe selbst. |
| `abrechnung-pruefen` | Vor dem Nachweis: was gezählt ist, was offen ist, was unklar ist und welche Angabe fehlt. |
| `beleg-erfassen` | Aus einer Rechnung wird ein Entwurf. Den Tag der Zahlung fragt Claude nach, übernehmen musst Du den Beleg selbst. |

## Werkzeuge des MCP-Servers

Freigabe 1 ist „Nur Summen und Regeln“ und gilt am Anfang, Freigabe 2 „Auch alles mit Namen“.

| Werkzeug | Was es tut | Freigabe |
|---|---|---|
| `getProjects`, `getProjectsIdBudget` | Vorhaben, Beträge je Position, Verschiebungen | 1 |
| `getFundingsIdConditions`, `getFundingsIdLetters` | Regeln mit Fundstelle, Schreiben | 1 |
| `getDeadlines`, `getFundingsIdPayouts` | Fristen und Auszahlungen | 1 |
| `getPoints`, `getProofsId` | Zahl der offenen Punkte, Stand des Nachweises | 1 |
| `postTasks` | Eine Aufgabe anlegen | 1 |
| `getReceipts`, `getIncomes` | Einzelne Belege und Geldeingänge | 2 |
| `postReceipts` | Einen Beleg als Entwurf eintragen | 2 |

Alle Werkzeuge: [docs/tools.md](../../docs/tools.md)

## So arbeitet es

- **Die App rechnet, nicht das Sprachmodell.** Es gibt drei Antworten: innerhalb der erfassten Grenze, außerhalb, unklar.
- **Dein Bescheid geht vor.** Eine Regel zählt erst, wenn ein Mensch sie mit dem Schreiben verglichen hat.
- **Ein Entwurf zählt nicht,** bis jemand ihn in der App übernimmt.
- **Einlesen, begründen, festschreiben und einreichen machen Menschen.** Dafür hat Claude kein Werkzeug.
- **Dateien und Gehälter bleiben zu,** auch mit Freigabe 2.
- **Er darf höchstens, was Du darfst.** Kein Token liegt in einer Datei des Plugins, und jeder Aufruf steht unter Einstellungen → Agenten. Dort trennst Du die Verbindung.

## Datenschutz

Das Plugin selbst schickt nichts an andere und sammelt nichts. Claude Code spricht nur mit der Installation, die Du nennst. Was Claude dort liest, geht an Anthropic: am Anfang Summen, Regeln, Fristen und Name und E-Mail-Adresse Deines eigenen Zugangs, mit Freigabe 2 auch Namen, Empfänger und Belege. Gib Namen erst frei, wenn das mit Eurem Datenschutz geklärt ist. Andere Assistenten schicken es an ihren Anbieter.

## Fragen

**Brauche ich eine eigene Installation?** Für echte Daten ja. [So richtest Du sie ein.](../../README.md#selbst-betreiben) Eine gehostete Ausgabe ist geplant und noch nicht buchbar.

**Sagt Claude mir, ob eine Ausgabe gefördert wird?** Nein. Das entscheidet die Förderstelle. Claude hilft Dir, die Frage zu formulieren.

**Schreibt es den Sachbericht?** Es kann Text vorschlagen, aber nur aus dem, was Du erzählst. In die App trägst Du ihn selbst ein.

**Was kostet das Plugin?** Nichts. Du brauchst ein eigenes Konto für Claude oder einen anderen Assistenten.

## Entwickeln

```sh
claude plugin validate plugins/openverwendungsnachweis --profile directory --strict
npm run docs -- --check
```

Einrichtung und Regeln: [README](../../README.md#entwickeln), [AGENTS.md](../../AGENTS.md)

## English

The plugin connects Claude Code to your installation of OpenVerwendungsnachweis, the open-source app for grant accounting in associations in Germany. Ask what is left per budget line, which deadline comes next or which fact is missing. Claude reads, and the most it writes is drafts and tasks. You decide.

[Demo](https://openverwendungsnachweis.saas-killer.com/app/anmelden) · [User guide](../../docs/guide.md) · [Connecting agents](../../docs/agents.md#english) · [All tools](../../docs/tools.md) · [Privacy](#privacy)

**Install** with the commands above. Claude Code asks for the address of your installation (without `/mcp`); to try it, use the demo `https://openverwendungsnachweis.saas-killer.com`. On the first call your browser opens: sign in, choose what Claude may do, allow.

**Three skills:** the rules of the app (`openverwendungsnachweis`), checking a grant before its proof (`abrechnung-pruefen`) and entering a receipt as a draft (`beleg-erfassen`).

**What it may read:** at first only sums, rules, deadlines and the number of open points. The board opens names and single receipts under Settings → Grants. Files and salaries always stay closed.

**Limits:** the app calculates, not the language model. It answers within the recorded limit, outside it, or unclear with the missing fact. Your grant notice comes first, and the funder decides whether a cost is covered. Importing, giving reasons, freezing and handing in are done by a person. It gives no legal advice.

### Privacy

The plugin itself sends nothing to anyone else and collects nothing. Claude Code talks only to the installation you name. What Claude reads there goes to Anthropic: at first sums, rules, deadlines and the name and e-mail address of your own account, and once the board has opened them also names, payees and receipts. Settle that with your data protection officer first. Other assistants send it to their own provider. Every call is listed under Settings → Agents, where you disconnect it.

## Über das Projekt · About

OpenVerwendungsnachweis ist ein unabhängiges Projekt von SaaS Killer, einer Marke von KI Katapult. Es gehört zu keiner Behörde und keinem Förderer und ist nicht mit Anthropic oder OpenAI verbunden. OpenVerwendungsnachweis is an independent project of SaaS Killer, a brand of KI Katapult. It belongs to no authority or funder and is not affiliated with Anthropic or OpenAI. Claude, Claude Code and Codex are names of their owners.

[AGPL-3.0-only](../../LICENSE) · [Impressum · Legal notice](https://saas-killer.com/de/impressum) · [Sicherheitslücke melden · Report a vulnerability](../../SECURITY.md)
