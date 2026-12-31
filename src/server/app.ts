import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { demoResetting } from './demo/reset.ts';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { actorFromRequest } from './auth/session.ts';
import { config } from './config.ts';
import type { Db } from './db.ts';
import type { Actor } from './policy.ts';
import { errorForLog, errorHandler, Problem, sendProblem } from './http/problem.ts';
import { authRoutes } from './routes/auth.ts';
import { accessRoutes } from './routes/access.ts';
import { messageRoutes } from './routes/messages.ts';
import { documentRoutes } from './routes/documents.ts';
import { guardAgents } from './vn/agentGate.ts';
import { registerIdempotency } from './http/idempotency.ts';
import { vnRoutes } from './routes/vn/index.ts';
import { privacyRoutes } from './routes/privacy.ts';
import { customFieldRoutes } from './routes/customFields.ts';
import { viewRoutes } from './routes/views.ts';
import { feedbackRoutes } from './routes/feedback.ts';
import { fullExportRoutes } from './routes/fullExport.ts';
import { jobRoutes } from './routes/jobs.ts';
import { webhookRoutes } from './routes/webhooks.ts';
import { taskRoutes } from './routes/tasks.ts';
import { operatorRoutes } from './routes/operator.ts';
import { oidcRoutes } from './routes/oidc.ts';
import { organizationRoutes } from './routes/organization.ts';
import { systemRoutes } from './routes/system.ts';
import { personRoutes } from './routes/persons.ts';
import { BRAND } from '../shared/brand.ts';
import { APP_BASE } from '../shared/appBase.ts';
import type { UiLang } from '../shared/lang.ts';
import { requestLang } from './lang/index.ts';
import { languageRoutes } from './routes/language.ts';
import { isLandingPath, registerLanding } from './landing.ts';
import { registerAgentEndpoints, registerAgentHooks } from './agents/index.ts';
import { agentRoutes } from './routes/agents.ts';
import { extensions, loadExtensions } from './extensions.ts';
import { writeGuard } from './limits.ts';
import { sourceRoutes } from './routes/source.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    /** Requests per minute and IP on login, setup and invitation endpoints. */
    authRateLimit: number;
  }
  interface FastifyRequest {
    actor: Actor | null;
    /** Interface language of this request (lang/index.ts): user preference, cookie, host default. */
    uiLang: UiLang;
  }
}

/** Body schema of every PATCH route by route pattern, so a test can check that none of them makes up values for absent fields. */
export const patchBodies = new Map<string, unknown>();

/** `GET /persons/:id/files` → `getPersonsIdFiles`; `/api/v1` is left out. */
export function operationIdOf(method: string, url: string) {
  const words = url.replace(/^\/api\/v1/, '').split(/[/._-]+/).filter(Boolean).map((w) => w.replace(/^:/, '').replace(/[^A-Za-z0-9]/g, ''));
  return method.toLowerCase() + words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
}

/** "45 Sekunden" or "3 Minuten": how long a rate-limited client waits, rounded up. */
export function waitText(ms: number) {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s <= 60) return s === 1 ? '1 Sekunde' : `${s} Sekunden`;
  const m = Math.ceil(s / 60);
  return `${m} Minuten`;
}

/** Request log lines carry method, path and host only: no visitor address (the privacy policy promises that) and no query, which holds search words. */
export const reqSerializer = (r: { method: string; url: string; host?: string; hostname?: string }) => ({ method: r.method, url: r.url.split('?')[0], host: r.host ?? r.hostname });

export async function buildApp(db: Db, opts: { logger?: boolean; serveWeb?: boolean; authRateLimit?: number; demoSeed?: boolean } = {}) {
  await loadExtensions();
  const logger = opts.logger ? { serializers: { req: reqSerializer, err: errorForLog } } : false;
  const app = Fastify({ logger, trustProxy: config.trustProxy.length ? config.trustProxy : false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.decorate('db', db);
  app.decorate('authRateLimit', opts.authRateLimit ?? 10);
  app.decorateRequest('actor', null);
  app.decorateRequest('uiLang', 'de');

  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    // The demo seed talks to its own in-process app thousands of times; it is not a client to throttle.
    max: opts.demoSeed ? 1_000_000_000 : config.rateLimitPerMinute,
    timeWindow: '1 minute',
    errorResponseBuilder: (_req, ctx) => new Problem(429, 'rate-limited', 'Zu viele Anfragen.', `Bitte warte noch ${waitText(ctx.ttl)} und versuch es dann noch einmal.`),
  });
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: `${BRAND.name} API`, version: '1', description: `${BRAND.tagline}. Jede Aktion der Oberfläche ist auch über diese API möglich. Fehler im Format RFC 9457. POST-Anfragen an Routen, die in IDEMPOTENT_ROUTES (src/server/http/idempotency.ts) stehen, brauchen den Header \`Idempotency-Key\` (8 bis 200 Zeichen): Eine Wiederholung mit demselben Schlüssel und demselben Inhalt liefert 24 Stunden lang die erste Antwort (Header \`Idempotent-Replayed: true\`).` },
      components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'ov_session' }, token: { type: 'http', scheme: 'bearer', description: 'API-Schlüssel aus den Einstellungen (ov_…)' } } },
      security: [{ session: [] }, { token: [] }],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/api/docs' });

  const DEMO_LOCKED = /^\/api\/v1\/(auth\/password|users|roles|api-tokens|webhooks|files|mail\/test|mail\/resume|settings\/oidc|grant-settings\/agents|exports\/full|persons\/:id\/(export|anonymise))(\/|$)|^\/api\/v1\/(receipts\/:id\/files|letters\/:id\/file|imports)$/;
  const isApi = (url: string) => {
    const path = url.split('?')[0]!;
    return path === '/api' || path.startsWith('/api/');
  };

  // Every operation gets a stable id (method + route pattern) unless it names one: API clients call it by that name.
  app.addHook('onRoute', (route) => {
    if (route.schema && !route.schema.operationId) route.schema.operationId = operationIdOf(String(route.method), route.url);
  });
  app.addHook('onRoute', (route) => {
    if ([route.method].flat().includes('PATCH') && route.schema?.body) patchBodies.set(route.url, route.schema.body);
  });
  // An empty change would still write a new version and an audit event. Checked again after
  // validation, which strips unknown fields.
  const refuseEmptyPatch = async (req: FastifyRequest) => {
    const body = req.body;
    if (req.method === 'PATCH' && typeof body === 'object' && body !== null && !Array.isArray(body) && !Buffer.isBuffer(body) && !Object.keys(body).length) {
      throw new Problem(400, 'nothing-to-change', 'Nichts zu ändern.', 'Schick mindestens ein Feld mit, das sich ändern soll.');
    }
  };
  app.addHook('preValidation', refuseEmptyPatch);
  app.addHook('preHandler', refuseEmptyPatch);

  // Language before anything can fail, so every problem document can be translated (lang/index.ts).
  app.addHook('onRequest', async (req) => {
    req.uiLang = requestLang(req);
  });
  registerAgentHooks(app, db);
  // Media types are case-insensitive: every check compares this form, never the raw header.
  const mediaType = (req: FastifyRequest) => (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();

  app.addHook('onRequest', async (req, reply) => {
    // The route pattern where there is one: a percent-encoded path (/%61pi/…) is routed like the plain one.
    if (!isApi(req.routeOptions.url ?? req.url)) return;
    // CSRF: state-changing API calls must be JSON (a cross-site form cannot send that without a
    // CORS preflight we never answer) and, when the browser sends an Origin, come from this host.
    // One-click unsubscribe (RFC 8058) comes from mail programs as a form post; it carries its own token and no cookie matters.
    const oneClick = req.method === 'POST' && /^\/api\/v1\/unsubscribe\/[\w.-]+$/.test(req.url);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !oneClick) {
      const type = mediaType(req);
      // File uploads send raw bytes; octet-stream is not CORS-simple either, so it needs the same preflight.
      const upload = type === 'application/octet-stream' && /^\/api\/v1\/(files(\/[^/]+\/versions)?|persons\/[^/]+\/files|imports|letters\/[^/]+\/file|receipts\/[^/]+\/files)(\?|$)/.test(req.url);
      if (type !== 'application/json' && !upload) throw new Problem(415, 'json-required', 'Schreibende Anfragen brauchen einen JSON-Body (Content-Type: application/json).');
      const origin = req.headers.origin;
      // Bearer-token clients carry no ambient credentials, so the origin check only guards cookies.
      if (origin && new URL(origin).host !== req.headers.host) throw new Problem(403, 'cross-origin', 'Anfragen von fremden Seiten werden abgelehnt.');
    }
    // The public demo stays usable for everyone: nobody may lock others out, mint keys, or host files there.
    // Matched against the route pattern, not the raw URL, so percent-encoded paths cannot slip past.
    // While the demo is rebuilt, visitors wait (they would collide with the seed); health checks stay up.
    if (config.demoMode && !opts.demoSeed && !req.url.startsWith('/api/v1/health') && (await demoResetting(db))) throw new Problem(503, 'demo-resetting', 'Die Demo wird gerade zurückgesetzt.', 'Versuch es in einer Minute noch einmal.');
    // Any raw byte upload is locked too, whatever its route (default deny for new upload routes: Codex review of #11).
    const upload = mediaType(req) === 'application/octet-stream';
    const route = req.routeOptions.url ?? req.url;
    // The access report is a read that builds a file of everything: locked like the full export.
    const reads = ['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !route.endsWith('/persons/:id/export');
    if (config.demoMode && !opts.demoSeed && !reads && (upload || DEMO_LOCKED.test(route))) {
      throw new Problem(403, 'demo', 'In der Demo ist das gesperrt.', 'Zugänge, Rollen, API-Schlüssel, Uploads und Mailserver-Einstellungen lassen sich in der öffentlichen Demo nicht ändern.');
    }
    req.actor = await actorFromRequest(db, req, reply);
    if (req.actor?.uiLanguage) req.uiLang = req.actor.uiLanguage;
    await guardAgents(db, req);
    // The one place where an extension may refuse writes (limits.ts); no extension, no refusal.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) await writeGuard(req);
  });
  registerIdempotency(app, db);

  await app.register(
    async (api) => {
      api.get('/openapi.json', { schema: { hide: true } }, async () => app.swagger());
      await api.register(systemRoutes);
      await api.register(authRoutes);
      await api.register(organizationRoutes);
      await api.register(personRoutes);
      await api.register(accessRoutes);
      await api.register(messageRoutes);
      await api.register(documentRoutes);
      await api.register(privacyRoutes);
      await api.register(customFieldRoutes);
      await api.register(viewRoutes);
      await api.register(fullExportRoutes);
      await api.register(jobRoutes);
      await api.register(webhookRoutes);
      await api.register(taskRoutes);
      await api.register(feedbackRoutes);
      await api.register(operatorRoutes);
      await api.register(oidcRoutes);
      // The language switch and the agent routes (personal tokens, OAuth consent).
      await api.register(languageRoutes);
      await api.register(agentRoutes);
      await api.register(vnRoutes);
    },
    { prefix: '/api/v1' },
  );
  await registerAgentEndpoints(app, db);
  await registerLanding(app, db);
  await app.register(sourceRoutes);
  for (const e of extensions) if (e.plugin) await app.register(e.plugin);

  const serveWeb = opts.serveWeb ?? existsSync(config.webDist);
  // The app lives under /app (decision D13); its shell keeps the noindex meta of index.html whatever ALLOW_INDEXING says.
  const shell = serveWeb ? readFileSync(join(config.webDist, 'index.html'), 'utf8') : '';
  const sendShell = (reply: FastifyReply) => reply.header('content-security-policy', "frame-ancestors 'self'").header('cache-control', 'no-cache').type('text/html; charset=utf-8').send(shell);
  const inApp = (path: string) => path === APP_BASE || path.startsWith(`${APP_BASE}/`);
  if (serveWeb) {
    await app.register(fastifyStatic, { root: config.webDist, prefix: `${APP_BASE}/`, index: false });
    for (const url of [APP_BASE, `${APP_BASE}/`, `${APP_BASE}/index.html`]) app.get(url, { schema: { hide: true } }, async (_req, reply) => sendShell(reply));
  }
  app.addHook('onSend', async (req, reply, payload) => {
    // Answers of the API are about people: no browser or proxy keeps them, unless a route says so itself.
    if (isApi(req.routeOptions.url ?? req.url) && !reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', reply.getHeader('referrer-policy') ?? 'same-origin');
    if (String(reply.getHeader('content-type') ?? '').startsWith('text/html') && !reply.hasHeader('content-security-policy')) reply.header('content-security-policy', "frame-ancestors 'self'");
    // Search engines may index the landing page only, and only when the operator opts in (decision D14).
    if (!(config.allowIndexing && isLandingPath(req.url))) reply.header('x-robots-tag', 'noindex, nofollow');
    return payload;
  });
  app.setNotFoundHandler(async (req, reply) => {
    // Client-side routes under /app get the SPA shell; everything else gets a problem document (old root paths too).
    const path = req.url.split('?')[0]!;
    if (serveWeb && req.method === 'GET' && inApp(path) && !/\.\w+$/.test(path)) {
      return sendShell(reply);
    }
    return sendProblem(reply, new Problem(404, 'not-found', 'Diese Adresse gibt es nicht.'), req.url);
  });

  return app;
}
