# Agenten verbinden (MCP) · Connecting agents (MCP)

[Deutsch](#deutsch) · [English](#english) · [Für Entwickler:innen](#für-entwicklerinnen)

Der Name in den Beispielen, `openverwendungsnachweis`, ist frei wählbar. Der MCP-Server ist derselbe in jeder App der Suite (Entscheidung D16 in `docs/decisions.md`).

## Deutsch

Die App hat einen MCP-Server unter `https://<deine-instanz>/mcp`. Ein KI-Assistent wie Claude arbeitet darüber mit Deinem Zugang: Er sieht und darf genau das, was Du siehst und darfst, auf Wunsch weniger. Jeder Aufruf steht unter **Einstellungen → Agenten**.

Was ein Agent lesen darf, legt der Vorstand unter **Einstellungen → Fördermittel** fest: nichts, nur Summen und Regeln (so ist es am Anfang) oder auch alles mit Namen: einzelne Belege, Personen, Aufgaben und das Protokoll. Ohne diese Freigabe fehlen auch Notizen und Dateinamen. Mit Namen kann er Belege als Entwurf eintragen, die ein Mensch bestätigt. Aufgaben kann er anlegen. Alles andere ändert nur ein Mensch.

Was er nicht kann: Zugänge, Rollen, API-Schlüssel oder Agenten-Tokens verwalten, wichtige Aktionen ausführen, die Du frisch bestätigen musst, die Auskunft nach Art. 15, den Gesamtexport oder den Inhalt gespeicherter Dateien holen. Was ein Agent anlegt oder ändert, trägt Deinen Namen mit dem Zusatz „Agent: …“, auch im Änderungsprotokoll.

### Claude Code

```sh
claude mcp add --transport http openverwendungsnachweis https://<deine-instanz>/mcp
```

Beim ersten Aufruf öffnet sich der Browser: Melde Dich an, wähle „Nur lesen“ oder „Lesen und ändern“ und die Gültigkeit, dann **Erlauben**. Bequemer geht es mit dem Plugin: Es bringt drei Skills mit, für die Regeln der App, das Erfassen eines Belegs als Entwurf und die Prüfung vor dem Nachweis ([plugins/openverwendungsnachweis](../plugins/openverwendungsnachweis/README.md)).

### Claude Desktop und claude.ai

Einstellungen → Konnektoren → **Eigenen Konnektor hinzufügen**. URL: `https://<deine-instanz>/mcp`. Danach **Verbinden**, anmelden, erlauben.

### Skripte und Programme ohne OAuth

Unter **Einstellungen → Agenten → Token für Skripte** erstellst Du ein Token (`ov_pat_…`). Es wird nur einmal angezeigt. Schick es als Kopfzeile `Authorization: Bearer <Token>` an `/mcp` oder an die API (`/api/v1`, Beschreibung unter `/api/docs`). Du kannst es auf „Nur lesen“ und auf bestimmte Bereiche beschränken. Ein neues Passwort beendet alle Deine Tokens und Verbindungen.

### Fragen, die gut gehen

- „Was fehlt bei der Offenen Bühne noch bis zum Nachweis?“
- „Wie viel ist je Position übrig, und welche Beträge sind noch offen?“
- „Welche Regeln haben wir noch nicht mit dem Bescheid verglichen?“
- „Trag diese Rechnung als Entwurf ein.“ (nur mit Freigabe für Namen)

Der Assistent gibt die Antwort der App wieder: innerhalb, außerhalb oder unklar. Ob eine Ausgabe gefördert wird, sagt er nicht, das entscheidet die Förderstelle.

### Was der Anbieter sieht

Was ein Assistent liest, geht an seinen Anbieter. Darum gibt der Vorstand Namen ausdrücklich frei und bestätigt das frisch. Halt die Freigabe im Verarbeitungsverzeichnis fest ([Muster](verarbeitungsverzeichnis.md)).

### Trennen

**Einstellungen → Agenten → Trennen** beim jeweiligen Agenten. Das wirkt sofort: Der nächste Aufruf bekommt 401. Ein gesperrter Zugang nimmt alle seine Agenten mit.

### Öffentliche Demo

In der Demo kannst Du mit einem der beiden Demo-Zugänge (Vorstand oder Projektleitung) einen Agenten verbinden. Der Zugang gehört allen Besuchern: Jeder sieht die Agenten der anderen und kann sie trennen. Ab dem elften Token fällt das älteste weg, und mit jedem Zurücksetzen der Demo sind alle Tokens weg. Gib keine echten Daten ein.

## English

The app has an MCP server at `https://<your-instance>/mcp`. An AI assistant such as Claude works through it with your account: it sees and may do exactly what you see and may do, or less if you choose. Every call is listed under **Settings → Agents**.

The board decides under **Settings → Grants** what an agent may read: nothing, only sums and rules (the start setting), or everything with names as well: single receipts, people, tasks and the log. Without that release, notes and file names are missing too. With names it can enter receipts as drafts that a person confirms. It can create tasks. Everything else is changed only by a person.

What it cannot do: manage accounts, roles, API keys or agent tokens, take critical actions that you must confirm afresh, or fetch the Art. 15 access report, the full export or the content of stored files. What an agent creates or changes carries your name with the note "Agent: …", in the audit log as well.

### Claude Code

```sh
claude mcp add --transport http openverwendungsnachweis https://<your-instance>/mcp
```

On first use your browser opens: sign in, choose "Read only" or "Read and change" and how long it is valid, then **Allow**. The [plugin](../plugins/openverwendungsnachweis/README.md#english) does this in one step and adds three skills: the rules of the app, entering a receipt as a draft, and checking a grant before its proof.

### Claude Desktop and claude.ai

Settings → Connectors → **Add custom connector**. URL: `https://<your-instance>/mcp`. Then **Connect**, sign in, allow.

### Scripts and programs without OAuth

Under **Settings → Agents → Token for scripts** you create a token (`ov_pat_…`). It is shown only once. Send it as the header `Authorization: Bearer <token>` to `/mcp` or to the API (`/api/v1`, described at `/api/docs`). You can limit it to read only and to certain areas. A new password ends all your tokens and connections.

### Questions that work well

"What is still missing before the proof for the open stage?", "How much is left per budget line, and which amounts are open?", "Which rules have we not compared with the notice yet?", and, with names released, "Enter this invoice as a draft."

The assistant repeats the app's answer: inside the rule, outside the rule, or unclear. It does not say whether a cost is covered; your funder decides that. What an assistant reads goes to its provider, which is why the board has to release names explicitly.

### Disconnecting

**Settings → Agents → Disconnect** next to the agent. It takes effect at once: the next call gets 401. A locked account takes all its agents with it.

### Public demo

In the demo you can connect an agent with one of the two demo accounts (board or project lead). The account belongs to every visitor: everyone sees the others' agents and can disconnect them. From the eleventh token on the oldest one goes, and every reset of the demo removes all tokens. Do not enter real data.

## Für Entwickler:innen

- `src/server/agents/index.ts`: `registerAgentHooks` (vor dem Actor-Hook: Token auflösen, Rate-Limit, Aufrufprotokoll) und `registerAgentEndpoints` (MCP und OAuth); `app.ts` ruft beide.
- `src/server/agents/mcp.ts`: Werkzeuge aus dem OpenAPI-Dokument, eines je `operationId`; über 60 sichtbaren Operationen drei Meta-Werkzeuge (`search_operations`, `describe_operation`, `call_operation`). Jeder Aufruf läuft als interne Anfrage derselben Route mit dem Token, also mit Rechten, Validierung, Idempotenz und Audit.
- `src/server/agents/oauth.ts`: OAuth 2.1 (Metadaten, dynamische Registrierung, PKCE S256, Zustimmung unter `/app/verbinden`, Token nur für `/mcp`).
- `src/server/agents/tokens.ts`: persönliche Tokens `ov_pat_`, OAuth-Tokens `ov_oat_`, höchstens 10 aktive je Zugang, nur der Hash gespeichert, Aufrufe 90 Tage.
- Produktteil in `src/server/policy.ts`: `TAG_MODULES` (API-Tags, die kein Modul sind) und `AGENT_HIDDEN_PATHS` (Pfade, die nie Werkzeug werden).
- Tests: `tests/agents/`, E2E `e2e/81-agents.spec.ts`.
