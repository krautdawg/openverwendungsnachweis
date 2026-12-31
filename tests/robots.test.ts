import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { config } from '../src/server/config.ts';
import { testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

describe('search engines', () => {
  it('sends noindex on the app and the API always, and lets the landing page be indexed only with ALLOW_INDEXING=true', async () => {
    config.webDist = await mkdtemp(join(tmpdir(), 'chassis-web-'));
    await writeFile(join(config.webDist, 'index.html'), '<html><head><meta name="robots" content="noindex, nofollow" /><title>x</title></head></html>');
    const app = await buildApp(ctx.db, { serveWeb: true });
    try {
      for (const url of ['/', '/app/', '/app/personen/123', '/api/v1/health']) {
        const res = await app.inject(url);
        expect(res.headers['x-robots-tag'], url).toBe('noindex, nofollow');
      }
      expect((await app.inject('/app/anmelden')).body).toContain('<meta name="robots" content="noindex, nofollow" />');
      // Old root paths are not redirected (decisions.md: the app lives under /app).
      expect((await app.inject('/anmelden')).statusCode).toBe(404);
      config.allowIndexing = true;
      expect((await app.inject('/')).headers['x-robots-tag']).toBeUndefined();
      expect((await app.inject('/app/')).headers['x-robots-tag']).toBe('noindex, nofollow');
      expect((await app.inject('/app/')).body).toContain('noindex');
    } finally {
      config.allowIndexing = false;
      await app.close();
    }
  });
});
