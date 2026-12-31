<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="plugins/openverwendungsnachweis/assets/banner-compact-dark.png">
  <source media="(max-width: 600px)" srcset="plugins/openverwendungsnachweis/assets/banner-compact-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="plugins/openverwendungsnachweis/assets/banner-dark.png">
  <img src="plugins/openverwendungsnachweis/assets/banner-light.png" alt="OpenVerwendungsnachweis: Eine Rechnung, zwei Förderungen. Geht auf. 357,00 € und 833,00 € ergeben 1.190,00 €.">
</picture>

# OpenVerwendungsnachweis

Quelloffene Web-App, mit der Vereine und andere Empfänger von Fördermitteln in Deutschland ihre Zuwendungen abrechnen: Finanzierungsplan, Belege und Einnahmen je Förderung, Grenzen und Fristen aus dem Bescheid, am Ende der Verwendungsnachweis. [English summary](#english)

![Offene Punkte in der App: Vier Belege zählen noch nicht, bei jedem steht, was fehlt. Alle Angaben erfunden.](src/landing/img/offen.png)

**[Demo öffnen](https://openverwendungsnachweis.saas-killer.de/app/anmelden)**: ein erfundener Verein mit drei Förderungen, ohne Registrierung. Bitte keine echten Daten eintragen. **[Muster eines Nachweises (PDF)](src/landing/beispiel-verwendungsnachweis.pdf)**

## Was die App macht

- **Jede Summe zeigt ihre Belege.** Vom Betrag im Nachweis kommst Du bis zur einzelnen Zahlung. Gerechnet wird in ganzen Cent.
- **Ein Beleg zählt nie zu viel.** Zahlen zwei Förderungen dieselbe Rechnung, teilst Du sie auf. Mehr als bezahlt wurde, lehnt die Datenbank ab, über alle Förderungen hinweg.
- **Unklar bleibt unklar.** Fehlt eine Angabe, nennt die App sie und zeigt die Summe nicht als gesichert. Es gibt drei Antworten: innerhalb der eingetragenen Regel, außerhalb, unklar.
- **Regeln mit Fundstelle.** Vorlagen für Bund, Brandenburg, Nordrhein-Westfalen, Bayern und Hessen füllen die Regeln. Sie gelten erst, wenn Du sie mit Deinem Bescheid verglichen hast. Andere Förderer trägst Du von Hand ein.
- **Dateien einlesen:** eigene Tabelle (CSV, XLSX, ODS), Kontoauszug (CAMT.053), DATEV-Buchungsstapel. Erst die Vorschau, dann die Übernahme, und die lässt sich zurücknehmen.
- **Der Nachweis:** Entwurf mit allen offenen Punkten, dann festgeschrieben als PDF und XLSX, mit Zahlen zum Übertragen in das Formular der Förderstelle. Eine Korrektur wird die nächste Fassung.
- **Unterlagen:** Inventarliste, Schreiben, Belege und Nachweise als ZIP, Aufbewahrung mit Quelle, befristeter Zugang für die Prüfung.

**Nicht dabei** sind EU-Programme, Pauschalen, Bauförderung, institutionelle Förderung, Zinsen, Formulare der Behörden und die Abgabe in Portalen. Die App ist keine Buchhaltung und keine Rechtsberatung. Ob eine Ausgabe gefördert wird, entscheidet die Förderstelle.

**Stand:** Version 0.1.0. Noch keine Organisation hat damit gearbeitet. Behalte Deine Tabelle am Anfang daneben. Was drin ist und was fehlt: [Versionshinweise](docs/releases/v0.1.0.md)

**Anleitung:** [docs/anleitung.md](docs/anleitung.md) · **Dateien einlesen:** [docs/einlesen.md](docs/einlesen.md) · **Regeln und Vorlagen:** [docs/regeln.md](docs/regeln.md) · **Muster fürs Verarbeitungsverzeichnis:** [docs/verarbeitungsverzeichnis.md](docs/verarbeitungsverzeichnis.md) · **Mitmachen, Fehler melden:** [CONTRIBUTING.md](CONTRIBUTING.md)

## KI-Assistenten (MCP-Server)

Unter `/mcp` arbeitet ein Assistent wie Claude mit den Rechten der Person, die ihn verbunden hat. Am Anfang liest er nur Summen, Regeln und Fristen. Namen und einzelne Belege gibt der Vorstand frei; dann kann er auch Belege als Entwurf eintragen. Begründen, einlesen, festschreiben und einreichen kann nur ein Mensch. Anleitung: [docs/agents.md](docs/agents.md) · Alle Werkzeuge: [docs/tools.md](docs/tools.md) · Überblick für Sprachmodelle: [llms.txt](llms.txt)

```sh
claude mcp add --transport http openverwendungsnachweis https://<deine-instanz>/mcp
```

Das Plugin für Claude Code bringt Skills zum Erfassen eines Belegs und zur Prüfung vor dem Nachweis mit: [plugins/openverwendungsnachweis/README.md](plugins/openverwendungsnachweis/README.md)

## Selbst betreiben

```sh
git clone https://github.com/krautdawg/openverwendungsnachweis && cd openverwendungsnachweis
install -m 600 /dev/null deploy/.env
# in deploy/.env eintragen: DOMAIN, POSTGRES_PASSWORD, DATA_KEY (openssl rand -base64 32), SMTP_URL, MAIL_FROM
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
# https://<DOMAIN>/app/ öffnen und die Organisation anlegen
```

Betrieb, Sicherung, Zurückspielen und Updates: [docs/operations.md](docs/operations.md). Eine gehostete Ausgabe ist geplant und noch nicht buchbar.

## Entwickeln

Node 24 führt TypeScript direkt aus, Fastify 5 + zod, Kysely + pg auf PostgreSQL 18, React 19 + Vite, CSS mit Tokens, vitest, Playwright, ein Docker-Image.

### Lokal starten

```sh
cp .env.example .env              # Werte prüfen; Geheimnisse nie committen
npm ci
npm run dev                       # startet Postgres und Mailpit (docker compose), migriert, API + Vite
```

App: http://localhost:5173/app/ (Vite, leitet `/api`, `/mcp`, `/oauth` und `/.well-known` an 3400 weiter). Landingpage: http://localhost:3400/ (nach `npm run build`). Mailpit: http://localhost:18126. API-Doku: http://localhost:3400/api/docs. Demo-Daten: `DEMO_MODE=true npm run seed:demo` (nur in eine leere Datenbank, Zugänge stehen auf der Anmeldeseite). Zugänge ohne Klicken: `npm run seed:accounts`, siehe [docs/operations.md](docs/operations.md#zugänge-ohne-klicken-anlegen).

### Prüfen

```sh
npm run typecheck
npm run lint
npm run docs -- --check           # docs/tools.md passt zum Code; ohne --check schreibt der Befehl die Datei neu
npm test                          # vitest, braucht Postgres (TEST_DATABASE_URL) und Mailpit
npm run test:e2e                  # Playwright, baut und startet die App auf 3560
npm run build && docker build -t openverwendungsnachweis .
npx @fission-ai/openspec validate --all --strict
```

Starte immer nur eine Testsuite auf einmal. Fachlicher Entwurf mit durchgerechnetem Beispiel: `openspec/changes/openverwendungsnachweis-core/`, als Test `tests/vn/acceptance.test.ts`. Gestaltung: [DESIGN.md](DESIGN.md). Regeln im Code: [AGENTS.md](AGENTS.md). Entscheidungen: [docs/decisions.md](docs/decisions.md).

## English

OpenVerwendungsnachweis is an open-source web app for associations and other recipients of grants in Germany. It keeps each grant with its approved plan, receipts and income, applies the limits and deadlines of the grant notice, and produces the proof of use (Verwendungsnachweis). Every total opens down to its receipts, and a receipt shared by several grants never counts for more than was paid. When a fact is missing the app says "unclear" and names it. App, landing page, mails and guides are in German and English; the proof itself is in German. [Open the demo](https://openverwendungsnachweis.saas-killer.com/app/anmelden) (invented data, no registration) · [User guide](docs/guide.md) · [Connecting agents](docs/agents.md#english) · [Plugin for Claude Code](plugins/openverwendungsnachweis/README.md#english)

Version 0.1.0; no organisation has worked with it yet. Not included: EU programmes, lump sums, building projects, forms of the authorities, filing in portals. It is neither bookkeeping nor legal advice; your funder decides whether a cost is covered.

## Lizenz

[AGPL-3.0-only](LICENSE), Herkunft in [NOTICE](NOTICE). Aufgebaut auf dem gemeinsamen Chassis der SaaS-Killer-Suite, abgeleitet aus [OpenVerein](https://github.com/KI-Klub-Werder-e-V/openverein) (`a90c228`), ohne die Vereinsfunktionen (`MODULES.md`).
