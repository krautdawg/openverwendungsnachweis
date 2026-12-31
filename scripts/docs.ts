// Writes docs/tools.md, the list of what an AI assistant may call, from the API. `--check` writes nothing and fails when the file is stale (CI).
import { readFileSync, writeFileSync } from 'node:fs';

// The API description is built in memory; the database is never contacted.
process.env.DATABASE_URL ??= 'postgres://docs@127.0.0.1:1/docs';
const { buildApp } = await import('../src/server/app.ts');
const { createDb } = await import('../src/server/db.ts');
const { toolsFrom } = await import('../src/server/agents/mcp.ts');
const { AGENT_NAMES, AGENT_WRITES } = await import('../src/server/policy.ts');
const { VN_TAGS, readsWithoutNames } = await import('../src/server/vn/agentGate.ts');

const FILE = new URL('../docs/tools.md', import.meta.url);
const db = createDb(process.env.DATABASE_URL);
const app = await buildApp(db, { serveWeb: false });
await app.ready();
const product = (t: { tag: string | null; path: string }) => VN_TAGS.includes(t.tag ?? '') || t.path.startsWith('/grant');
/** The release a tool needs, by the rules of guardAgents (src/server/vn/agentGate.ts); null when agents never reach it. */
const release = (t: { name: string; method: string; tag: string | null; path: string }) => {
  if (t.method !== 'GET') return !AGENT_WRITES.includes(t.name) ? null : AGENT_NAMES.includes(t.name) ? 2 : 1;
  if (readsWithoutNames(t.name)) return 1;
  return product(t) && !AGENT_NAMES.includes(t.name) ? null : 2;
};
const tools = toolsFrom(app.swagger() as unknown as Parameters<typeof toolsFrom>[0]).filter((t) => release(t));
await app.close();
await db.destroy();

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const out = [
  '# Werkzeuge des MCP-Servers · Tools of the MCP server',
  '',
  `${tools.length} Operationen kann ein KI-Assistent höchstens aufrufen, jede mit den Rechten der Person, die ihn verbunden hat. Freigabe 1 heißt „Nur Summen und Regeln“ und gilt am Anfang, Freigabe 2 „Auch alles mit Namen“. Mit Freigabe 2 gehen Namen und einzelne Belege an den Anbieter des Assistenten. Ein- und Ausgaben im Einzelnen: \`/api/docs\` jeder Installation. Einrichten: [agents.md](agents.md).`,
  '',
  `An AI assistant can call at most these ${tools.length} operations, each with the rights of the person who connected it. Release 1 is “Sums and rules only” and applies at first, release 2 “Everything with names as well”. With release 2, names and single receipts go to the provider of the assistant. The descriptions are in German, as the server sends them. Setup: [agents.md](agents.md#english).`,
  '',
  'Erzeugt mit `npm run docs`, nicht von Hand ändern. Generated, do not edit.',
];
for (const tag of new Set(tools.map((t) => t.tag))) {
  out.push('', `## ${tag}`, '', '| Werkzeug · Tool | Was es tut · What it does | Freigabe · Release | Schreibt · Writes |', '|---|---|---|---|');
  for (const t of tools.filter((x) => x.tag === tag)) out.push(`| \`${t.name}\` | ${cell(t.description)} | ${release(t)} | ${t.method === 'GET' ? '' : 'ja · yes'} |`);
}
const text = out.join('\n') + '\n';

let old = '';
try { old = readFileSync(FILE, 'utf8'); } catch { /* first run */ }
if (process.argv.includes('--check')) {
  if (old !== text) {
    console.error('docs/tools.md ist veraltet. Führ npm run docs aus und committe das Ergebnis.');
    process.exit(1);
  }
} else writeFileSync(FILE, text);
