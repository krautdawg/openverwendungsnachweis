import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { patchBodies } from '../src/server/app.ts';
import { patchOf } from '../src/shared/patch.ts';
import { client, reset, setupOrganization, testApp } from './helpers.ts';

describe('patchOf', () => {
  const trimmed = z.string().trim();
  const input = z.object({
    name: z.string().min(2),
    tags: z.array(z.string()).default([]),
    nested: z.number().nullable().default(3).optional().nullable(),
    pre: trimmed.prefault('x'),
    ruled: z.number().default(1).refine((n) => n < 10),
    piped: z.string().default('a').transform((s) => s.length),
    text: z.string().nullish().transform((s) => s ?? null),
  });
  const patch = patchOf(input);

  it('leaves absent fields absent, whatever wraps the default', () => {
    expect(Object.keys(patch.parse({}))).toEqual([]);
    expect(Object.keys(patch.strict().parse({ name: 'ab' }))).toEqual(['name']);
    expect(patch.extend({ done: z.boolean().optional() }).parse({ done: true })).toEqual({ done: true });
  });

  it('still validates and converts what was sent', () => {
    expect(patch.parse({ tags: ['a'], nested: null, pre: ' y ', ruled: 2, piped: 'abc', text: null })).toEqual({ tags: ['a'], nested: null, pre: 'y', ruled: 2, piped: 3, text: null });
    expect(patch.safeParse({ name: 'a' }).success).toBe(false);
    expect(patch.safeParse({ ruled: 10 }).success).toBe(false);
    expect(patch.strict().safeParse({ other: 1 }).success).toBe(false);
    expect(patchOf(z.strictObject({ a: z.string() })).safeParse({ other: 1 }).success).toBe(false);
    expectTypeOf<z.infer<typeof patch>>().toEqualTypeOf<{ name?: string; tags?: string[]; nested?: number | null; pre?: string; ruled?: number; piped?: number; text?: string | null }>();
  });
});

describe('PATCH routes', () => {
  let ctx: Awaited<ReturnType<typeof testApp>>;
  let admin: ReturnType<typeof client>;
  beforeAll(async () => {
    ctx = await testApp();
    await reset(ctx.db);
    admin = client(ctx.app, { cookie: (await setupOrganization(ctx.app)).cookie });
  });
  afterAll(() => ctx.close());

  it('no body schema makes up values for fields that were not sent', () => {
    expect([...patchBodies.keys()]).toEqual(expect.arrayContaining(['/api/v1/roles/:id', '/api/v1/persons/:id', '/api/v1/tasks/:id']));
    for (const [url, schema] of patchBodies) {
      const r = (schema as z.ZodType).safeParse({});
      if (r.success) expect(Object.keys(r.data as object), url).toEqual([]);
    }
  });

  it('an empty change is refused everywhere and leaves no audit event', async () => {
    const count = async () => (await ctx.db.selectFrom('audit_event').select('id').execute()).length;
    const before = await count();
    // The operator API answers 404 to everyone but the operator, before any body is read.
    for (const url of [...patchBodies.keys()].filter((u) => !u.includes('/operator/'))) {
      const r = await admin.patch(url.replace('/api/v1', '').replace(/:\w+/g, crypto.randomUUID()), {});
      expect(r.status, url).toBe(400);
      expect(r.body, url).toMatchObject({ title: 'Nichts zu ändern.', detail: 'Schick mindestens ein Feld mit, das sich ändern soll.' });
      expect(r.body.type, url).toMatch(/nothing-to-change$/);
    }
    const role = (await admin.get('/roles')).body[0];
    expect((await admin.patch(`/roles/${role.id}`, { unbekannt: 1 })).body.type).toMatch(/nothing-to-change$/);
    expect(await count()).toBe(before);
  });
});
