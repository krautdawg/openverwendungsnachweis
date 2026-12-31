import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Files a product rewrites before it goes public (docs/BUILDING-A-PRODUCT.md, "Launch kit"). */
const ROOT = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const KIT = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/anleitung.md', 'docs/agents.md', 'server.json', 'glama.json', '.claude-plugin/marketplace.json', '.github/ISSUE_TEMPLATE/config.yml', '.github/ISSUE_TEMPLATE/fehler.yml'];
// OWNER only in capitals: every marketplace.json has a key "owner".
const PLACEHOLDER = /\bOWNER\b|\b[Oo]pen[Aa]pp\b|\bTODO\b/;

describe('launch kit', () => {
  it.each(KIT)('%s: no placeholder of the chassis is left', (file) => {
    const left = read(file).split('\n').filter((l) => PLACEHOLDER.test(l));
    expect(left).toEqual([]);
  });

  it('describes the MCP server for the registry', () => {
    const s = JSON.parse(read('server.json')) as { name: string; description: string; version: string; repository: { url: string }; remotes: { url: string }[] };
    expect(s.repository.url).toBe(`https://github.com/${s.name.replace('io.github.', '')}`);
    expect(s.description.length).toBeLessThanOrEqual(100);
    expect(s.version).toBe((JSON.parse(read('package.json')) as { version: string }).version);
    expect(s.remotes[0]!.url).toBe('https://{host}/mcp');
  });
});
