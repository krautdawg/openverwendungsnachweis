# Arbeiten an OpenVerwendungsnachweis

OpenVerwendungsnachweis baut auf dem Chassis der Suite auf (`0001` bis `0999` der Migrationen gehören ihm). Was jede App der Suite brauchen kann, kommt als eigener Commit ohne Fachlogik. Vertrag der ersten Version: `openspec/changes/openverwendungsnachweis-core/`. Summen kommen nur aus `figuresOf`, offene Punkte nur aus `pointsOf`, Belege und Einnahmen ändern nur `saveReceipt` und `saveIncome`.

- Verhalten steht in `openspec/specs/`. Beginne jeden Slice mit `openspec new change <name>`, archiviere ihn nach dem Merge. Prüfe mit `npx @fission-ai/openspec validate --all --strict`. Nutze nur `validate`, `list`, `show`, `new change` und `archive`.
- Ein neues Fachmodul folgt `docs/BUILDING-A-PRODUCT.md`: Migration, Modulberechtigung, Route mit zod-Schema, Audit-Event in derselben Transaktion, Seite, Navigationseintrag, Test, E2E-Spec, Demo-Seed.
- Die Oberfläche ruft nur die öffentliche API unter `/api/v1` auf. Jede UI-Aktion braucht eine Route mit zod-Schema (sie erscheint automatisch in OpenAPI).
- Bearbeite nie eine ausgelieferte Migration; lege eine neue nummerierte Datei in `migrations/` an.
- Rechtlich relevante Tage sind `date`-Spalten und `YYYY-MM-DD`-Strings. Beträge in ganzzahligen Cent.
- Tabellen mit Bezug auf `person` gehören in den Auskunftsexport (Art. 15) und in die Anonymisierung; die Tests prüfen das.
- Branding nur in `src/shared/brand.ts` und `src/web/styles/tokens.css`; E-Mails lesen keine Tokens, ihre Farben stehen in `src/server/mail/html.ts`. Styling nur mit Tokens.
- Jede E-Mail geht mit Textteil und `mailHtml()` hinaus.
- UI-Texte kommen aus den Katalogen (`src/web/lang/`, `src/server/lang/`) auf Deutsch (mit „Du“) und Englisch; kein deutsches Literal im JSX. Problemtexte bleiben deutsch im Code, die englische Zeile steht in `src/server/lang/catalog/problems.ts`.
- Die App liegt unter `/app` (`appPath()`, `appUrlFor()`), `/` gehört der Landingpage (`src/landing/`).
- Jede App hat den MCP-Server (`src/server/agents/`, produktneutral) und ein Plugin (`plugins/`). Neue Routen brauchen eine `operationId`-taugliche Beschreibung im Schema; sie werden automatisch Werkzeuge.
- Lokal: PostgreSQL auf `127.0.0.1:55440` (Datenbanken mit Präfix `openverwendungsnachweis_`), Mailpit SMTP 11125 / UI 18125, App 3400. Tests: vitest mit höchstens 4 Workern, Playwright mit 1 Worker. Starte nie zwei Testsuiten gleichzeitig.
- Befehle: `npm run dev`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`, `npm run docs` (schreibt `docs/tools.md` neu, CI prüft sie), `npm run seed:accounts`, `npm run seed:demo`.
- Geheimnisse nie ausgeben, loggen oder committen.
