# Werkzeuge des MCP-Servers · Tools of the MCP server

51 Operationen kann ein KI-Assistent höchstens aufrufen, jede mit den Rechten der Person, die ihn verbunden hat. Freigabe 1 heißt „Nur Summen und Regeln“ und gilt am Anfang, Freigabe 2 „Auch alles mit Namen“. Mit Freigabe 2 gehen Namen und einzelne Belege an den Anbieter des Assistenten. Ein- und Ausgaben im Einzelnen: `/api/docs` jeder Installation. Einrichten: [agents.md](agents.md).

An AI assistant can call at most these 51 operations, each with the rights of the person who connected it. Release 1 is “Sums and rules only” and applies at first, release 2 “Everything with names as well”. With release 2, names and single receipts go to the provider of the assistant. The descriptions are in German, as the server sends them. Setup: [agents.md](agents.md#english).

Erzeugt mit `npm run docs`, nicht von Hand ändern. Generated, do not edit.

## auth

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getAuthMe` | Das angemeldete Konto mit seinen effektiven Rechten (GET /auth/me) | 1 |  |
| `getSettingsOidc` | Einstellungen der Anmeldung über das Organisations-Konto (ohne Geheimnis) (GET /settings/oidc) | 2 |  |

## organization

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getOrganization` | Stammdaten der Organisation (ETag für If-Match); braucht settings:read (GET /organization) | 1 |  |

## persons

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getPersons` | Personen suchen und auflisten (Name, E-Mail, Ort) (GET /persons) | 2 |  |
| `getPersonsId` | Eine Person (ETag für If-Match) (GET /persons/{id}) | 2 |  |
| `getCustomFields` | Eigene Felder (sensible nur mit Schreibrecht auf Personen) (GET /custom-fields) | 2 |  |
| `getPersonViews` | Gespeicherte Ansichten der Personenliste (eigene und mit Deiner Rolle geteilte) (GET /person-views) | 2 |  |

## access

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getRoles` | Rollen (eingebaute und eigene) (GET /roles) | 2 |  |
| `getUsers` | Zugänge zur Verwaltung (GET /users) | 2 |  |
| `getUsersIdPermissions` | Effektive Rechte eines Zugangs prüfen (GET /users/{id}/permissions) | 2 |  |
| `getApiTokens` | API-Schlüssel (GET /api-tokens) | 2 |  |
| `getAuditEvents` | Änderungsprotokoll (neueste zuerst) (GET /audit-events) | 2 |  |

## system

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getOverviewCounts` | Wartende Arbeit für Übersicht und Navigation; null, wo der Zugang das Modul nicht lesen darf (GET /overview/counts) | 1 |  |
| `getJobs` | Eigene Hintergrundaufgaben: laufende und die der letzten 24 Stunden (GET /jobs) | 2 |  |
| `getJobsId` | Eine Hintergrundaufgabe (GET /jobs/{id}) | 2 |  |
| `getWebhooks` | Webhooks mit Zustellstatistik (GET /webhooks) | 2 |  |
| `getWebhooksIdDeliveries` | Letzte 50 Zustellungen eines Webhooks (GET /webhooks/{id}/deliveries) | 2 |  |

## communication

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getMessages` | Versendete E-Mails (GET /messages) | 2 |  |
| `getMailTemplates` | Vorlagen: eigene und System-Texte (Einladung, Passwort zurücksetzen) (GET /mail-templates) | 2 |  |
| `getMessagesStatus` | Ob der Versand gerade pausiert ist (und warum) (GET /messages/status) | 2 |  |
| `getMessagesId` | Nachricht mit Zustellprotokoll (GET /messages/{id}) | 2 |  |
| `getPersonsIdDeliveries` | E-Mails an eine Person (GET /persons/{id}/deliveries) | 2 |  |

## documents

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getFolders` | Alle Ordner (GET /folders) | 2 |  |

## privacy

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getPersonsIdPrivacy` | Datenschutz einer Person: Einwilligungen, Löschsperre, was eine Anonymisierung verhindert (GET /persons/{id}/privacy) | 2 |  |
| `getPrivacyReview` | Archivierte Personen, deren letzte Änderung länger als die Löschfrist zurückliegt (zur Prüfung, nichts wird ohne Klick gelöscht) (GET /privacy/review) | 2 |  |

## tasks

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getTasks` | Aufgaben: offen (Standard), meine oder erledigt (GET /tasks) | 2 |  |
| `postTasks` | Aufgabe anlegen (die zugewiesene Person bekommt eine E-Mail) (POST /tasks) | 1 | ja · yes |
| `getTasksAssignees` | Wem eine Aufgabe gegeben werden kann (aktive Zugänge) (GET /tasks/assignees) | 2 |  |

## settings

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getGrantSettings` | Einstellungen zu Fördermitteln: Montagsmail und Zugriff für Agenten (GET /grant-settings) | 1 |  |

## projects

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getProjects` | Vorhaben mit Förderern, Summen, offenen Punkten und nächster Frist (GET /projects) | 1 |  |
| `getProjectsId` | Ein Vorhaben mit seinen Förderungen (GET /projects/{id}) | 1 |  |
| `getProjectsIdAccess` | Wer dieses Vorhaben sieht, mit letztem Tag (GET /projects/{id}/access) | 2 |  |
| `getFundingsIdLetters` | Schreiben zu einer Förderung (GET /fundings/{id}/letters) | 1 |  |
| `getGrantTemplates` | Vorlagen aus öffentlichen Nebenbestimmungen, mit Fundstellen (GET /grant-templates) | 1 |  |
| `getFundingsIdConditions` | Regeln einer Förderung mit Quelle und Stand (GET /fundings/{id}/conditions) | 1 |  |
| `getProjectsIdPlans` | Fassungen des Finanzierungsplans, neueste zuerst (GET /projects/{id}/plans) | 1 |  |

## receipts

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getReceipts` | Belege mit Aufteilung und offenen Punkten (GET /receipts) | 2 |  |
| `postReceipts` | Beleg erfassen, auch unvollständig; von einem Agenten als Entwurf (POST /receipts) | 2 | ja · yes |
| `getReceiptsId` | Ein Beleg (GET /receipts/{id}) | 2 |  |
| `getPoints` | Offene Punkte je Vorhaben (GET /points) | 1 |  |
| `getIncomes` | Geldeingänge und Rückzahlungen (GET /incomes) | 2 |  |

## imports

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getImports` | Eingelesene Dateien (GET /imports) | 1 |  |
| `getImportsId` | Eine eingelesene Datei mit Zuordnung und Wirkung (GET /imports/{id}) | 1 |  |

## proofs

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getFundingsIdProofs` | Nachweise einer Förderung, neueste zuerst (GET /fundings/{id}/proofs) | 1 |  |
| `getProofsId` | Nachweis mit Zahlen, Hinweisen und offenen Punkten (GET /proofs/{id}) | 1 |  |
| `getProjectsIdInventory` | Inventarliste: Gegenstände mit Wert, Ort und Zweckbindung (GET /projects/{id}/inventory) | 2 |  |
| `getProjectsIdRetention` | Aufbewahrung: Tage mit Quelle, spätester Tag (GET /projects/{id}/retention) | 1 |  |

## budget

| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |
|---|---|---|---|
| `getProjectsIdBudget` | Finanzierungsplan mit bewilligten, gezählten und offenen Beträgen je Position (GET /projects/{id}/budget) | 1 |  |
| `getOverviewGrants` | Vorhaben und was jetzt dran ist (GET /overview/grants) | 1 |  |
| `getDeadlines` | Fristen aus den eingetragenen Regeln, mit Quelle oder dem, was fehlt (GET /deadlines) | 1 |  |
| `getFundingsIdPayouts` | Auszahlungen und bis wann sie verbraucht sein müssen (GET /fundings/{id}/payouts) | 1 |  |
