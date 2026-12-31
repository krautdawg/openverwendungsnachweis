# Entscheidungsprotokoll

Entscheidungen beim Herauslösen des Chassis aus OpenVerein (`a90c228`), Dezember 2026. Ältere Stack-Entscheidungen stehen in `docs/adr/`; die Entscheidungen der Vereinsentwicklung stehen im OpenVerein-Repository.

| Entscheidung | Begründung |
|---|---|
| Neue Git-Historie, AGPL-3.0-only beibehalten, Herkunft in `NOTICE`. | Vorgabe; die OpenVerein-Historie ist voller Vereinslogik. |
| Mitglieder werden zu einer generischen Tabelle `person` (natürliche Person oder Organisation, Kontakt, Anschrift, Geburtsdatum, Notiz, eigene Felder, aktiv/archiviert). Keine Mitgliedsnummer, keine Gruppen, keine Bereiche. | Jedes der fünf Produkte braucht betroffene Personen (Eltern, Betreute, Grabnutzungsberechtigte, Jagdgenossen, Mitarbeitende). Gruppen und Abteilungsbereiche hingen am Verein; ein Produkt mit Bereichen baut sie passend nach. |
| Eingebaute Rollen: Admin, Mitarbeit, Lesezugriff. Module: persons, communication, documents, settings, audit, exports, api. | Kleinster Satz, der Rollen, Feldeinschränkung und die Angriffssuite sinnvoll prüft. |
| **Zweiter Faktor empfohlen, nicht Pflicht (Tim, 27.12.2026):** `MFA_MODULES` ist leer, auch Admins werden nicht gesperrt. Kritische Aktionen (Zugänge, Rollen, API-Schlüssel, Agenten, Gesamtexport, OIDC) verlangen eine frische Bestätigung: mit dem zweiten Faktor, ohne ihn mit dem Passwort, ohne beides beim Identitätsanbieter. | Niemand soll an der Einrichtung scheitern; eine gestohlene Sitzung allein genügt trotzdem für keine kritische Aktion. |
| Branding nur in `src/shared/brand.ts` und `tokens.css`; Logo und Farben je Organisation entfernt. | Vorgabe; ein Produkt hat eine Marke, nicht eine je Kunde. |
| Technische Präfixe `ov_` (Cookie `ov_session`, Trigger, SQL-Funktionen) bleiben. | Umbenennen bringt Nutzer:innen nichts und erschwert das Übernehmen von Fixes aus OpenVerein. Sichtbare Namen (Webhook-Header `x-openapp-*`, HKDF- und Lock-Namen `openapp:`) sind umbenannt. |
| Eine Baseline-Migration `0001_baseline.sql` statt 106 Migrationen. | Vorgabe; erzeugt aus dem Schema nach allen OpenVerein-Migrationen, ohne die Vereinstabellen. |
| Briefe (`POST /letters`) bleiben als Beispiel für PDF und Briefkopf; Systemmails nur Einladung und Passwort zurücksetzen. | Alle anderen Systemvorlagen gehörten zu entfernten Modulen. |
| `POST /persons` ist idempotent (Idempotency-Key Pflicht). | Hält den Idempotenz-Mechanismus mit einem echten Nutzer am Leben und getestet. |
| Webhooks bleiben, mit den Themen person, task, file. | Generisch und für Integrationen der Produkte nützlich. |
| Gespeicherte Ansichten bleiben als `person-views`; die Übersicht liefert `GET /overview/counts` (eigene Aufgaben, Einrichtungsschritte). | Generischer Rest der Vereinsübersicht. |
| `seed:accounts` legt nur an, was fehlt, und ändert keine bestehenden Zugänge oder Passwörter; mit `MULTI_TENANT` verweigert es den Dienst. | Idempotent und sicher für wiederholte Deploys; Passwörter werden nie ausgegeben. |
| Der Server migriert beim Start (wie in OpenVerein); das Image braucht kein eigenes Migrationskommando. Health-Check `GET /api/v1/health`, auch als Docker-`HEALTHCHECK`. | Ein Startpfad für Coolify, Compose und lokal. |
| noindex per Header und Meta-Tag, außer `ALLOW_INDEXING=true`. | Vorgabe; Test- und Staging-Instanzen sollen nicht in Suchmaschinen landen. |
| `ovctl`, Capacitor-Apps, MCP-Server und Agenten-Tokens, Plugins und Handbücher entfernt. | Vorgabe; der Betrieb ist in `docs/operations.md` mit Compose und Coolify beschrieben. |
| Listenrouten (`/personen/:id?`, `/kommunikation/:id?`, `/dokumente/:id?`) sind je eine Route mit optionaler ID. | Mit zwei Routen baute React Router die Liste beim Schließen des Panels neu auf und verlor die Suche; die neue E2E-Spec hat das gefunden. |
| Lokale Ports: App 3400 (E2E 3401), Postgres 55440 für Tests (Container `openapps-pg`), `docker-compose.yml` auf 55441 / 11126 / 18126. | Keine Kollision mit OpenVerein (3300, 54329, 11025, 18025) oder dem gemeinsamen `openapps-pg`. |
| vitest mit höchstens 4 Workern, Playwright mit 1 Worker. | Die E2E-Specs teilen eine Datenbank und bauen aufeinander auf; 1 liegt unter der Obergrenze 2. Der Laptop ist bei parallelen Suiten schon eingefroren. |
| OpenSpec: nur die Specs der behaltenen Fähigkeiten, neu auf das Chassis geschrieben; die Änderungshistorie (`changes/archive`) entfernt. | Die alten Anforderungen beschrieben Vereinsverhalten; geprüft gegen den Code, nicht nur umbenannt. |

## Übernahmen aus dem ersten Produkt der Suite (Dezember 2026)

Was das erste Produkt der SaaS-Killer-Suite für alle Apps gebaut hat, ins Chassis zurückgeholt. Die Nummern sind die der Suite; der Code verweist auf sie.

| Entscheidung | Begründung |
|---|---|
| **D13 Adressen:** Jede App läuft auf eigener Subdomain. `/` ist die Landingpage, die App (Anmeldung und jede Seite) liegt unter `/app` (`/app/anmelden`, `/app/`), die API bleibt unter `/api/v1`, die API-Doku unter `/api/docs`, MCP unter `/mcp`. Alte Pfade an der Wurzel werden nicht umgeleitet. | Landingpage und App unter einer Adresse, ohne dass die App die Wurzel belegt. `src/shared/appBase.ts`, `vite.config.ts` (`base`), `BrowserRouter basename`, `appUrlOf` für Links in Mails. |
| **D14 Landingpage:** statisches HTML je Sprache (`src/landing/de.html`, `en.html`), vom Server an `/` ausgeliefert, ohne die Single-Page-App, mit eigenem CSS auf den Design-Tokens. Suchmaschinen dürfen nur sie indexieren und nur mit `ALLOW_INDEXING=true`; `/app` und die API antworten immer mit noindex. | Schnell, ohne JavaScript, und jede App gestaltet sie selbst. Das Chassis liefert einen neutralen Platzhalter. |
| **D15 Sprachen:** Oberfläche Deutsch und Englisch in einer Instanz. Hosts in `EN_HOSTS` starten englisch, alle anderen deutsch; Besucher und Angemeldete können umschalten, die Wahl bleibt (Cookie `ui_lang`, `app_user.ui_language`). Öffentliche Demo-Zugänge speichern keine Wahl. | Eine Instanz für `.de` und `.com`. Kataloge `src/web/lang/` und `src/server/lang/`; Problemtexte werden über ihren deutschen Text übersetzt (`lang/catalog/problems.ts`). |
| **D16 MCP:** Jede App hat einen Remote-MCP-Server unter `/mcp`: OAuth für interaktive Clients und persönliche Tokens, die Werkzeugliste aus den Routen-Metadaten (OpenAPI), jeder Aufruf mit den Rechten der Person, die den Agenten verbunden hat; Einstellungsseite „Agenten“ mit Verbindungen, Aufrufen und Trennen. | Regel des Eigentümers: jede App der Suite hat die MCP-Komponente. `src/server/agents/` ist produktneutral; ein Produkt schreibt nur `agents.mcp.productGuide` und, falls nötig, `TAG_MODULES` und `AGENT_HIDDEN_PATHS` in `policy.ts`. |
| **D17 Plugin:** Jede App liefert ein Claude-Plugin unter `plugins/<produkt>/` mit `.claude-plugin/marketplace.json` im Wurzelverzeichnis. | Nutzer:innen installieren den MCP-Zugang mit einem Befehl; das Chassis hat ein Gerüst mit einem Beispiel-Skill. |
| **Demo:** zwei öffentliche Zugänge (hier Vorstand und Projektleitung) auf der Anmeldeseite, ein Tippen meldet an; die eigene Demo-Startseite ist entfernt. | Besucher sehen beide Sichten sofort; `/` gehört jetzt der Landingpage. |
| Nicht übernommen: Gültigkeit von Dokumenten (`valid_until`), Stationsgeräte, Offline-Modus mit Service Worker und Web-App-Manifest, PDF-Schriften und das UI-Kit des ersten Produkts. | Produktspezifisch; ein Produkt, das sie braucht, holt sie dort. |
| **Dunkles Design (27.12.2026):** jeder Farb-Token hat mit `light-dark()` einen hellen und einen dunklen Wert; das Gerät entscheidet, `data-theme` überschreibt. | Vorgabe des Eigentümers für jede App. Eigene dunkle Palette, Kontraste in `tokens.test.ts` geprüft. |
| **Erweiterungspunkte statt Fork-Patches (27.12.2026):** `src/cloud/server` und `src/cloud/web` werden geladen, wenn es sie gibt. | Eine gehostete Ausgabe ändert keine gemeinsamen Dateien und lässt sich mit dem öffentlichen Repository zusammenführen. |
| **`GET /source` (27.12.2026):** das Image enthält den Quellcode seines Commits. | AGPL-3.0 § 13 verlangt den Quellcode der laufenden Fassung, nicht nur einen Link auf `main`. |
| **Code von Dirk ersetzt (27.12.2026):** Passkeys, Step-up, eigene Rollen, PATCH-Schemas, Menüs und die Compose-Überlagerung aus einer Verhaltensbeschreibung neu geschrieben. Die Tabellen `webauthn_credential` und `webauthn_challenge` in `0001_baseline.sql` und ihre Typen in `db.ts` bleiben. | Damit das Chassis anders lizenziert werden kann. Die Tabellen bleiben, weil laufende Datenbanken von OpenHACCP auf derselben Baseline stehen; ihre Spalten gibt WebAuthn vor. |
