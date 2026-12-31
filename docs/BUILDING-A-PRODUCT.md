# Building a product on the chassis

Every app of the suite ships the same parts. The chassis has all of them with neutral content; a new product
replaces the content, never the plumbing. The decisions behind them are D13 to D17 in `docs/decisions.md`.

| Part | Where | Mandatory |
|---|---|---|
| Own design system | `src/web/styles/tokens.css`, `src/shared/brand.ts`, logo | yes: each app has its own look |
| Landing page at `/` | `src/landing/` | yes |
| The app under `/app` | `src/web/`, `src/shared/appBase.ts` | yes (already wired) |
| German and English | `src/web/lang/`, `src/server/lang/` | yes |
| MCP server at `/mcp` | `src/server/agents/`, Settings → Agenten | yes: the owner's rule, every app has it |
| Feedback button | `src/web/components/FeedbackButton.tsx`, `FEEDBACK_TO` | yes: already wired, set the address |
| Launch kit | see step 8 | yes, before the repository goes public |
| Hosted edition | branch `cloud`, see step 9 | yes, in a private repository |
| Claude plugin | `plugins/<product>/`, `.claude-plugin/marketplace.json` | yes |

## Start a product and keep it in step with the chassis

The chassis is the upstream of every app. It stays in a private repository; each app has its own repository.

1. Start the app as a clone, so both share history: `git clone <chassis> <app>`, then point `origin` at the app's
   own repository and add the chassis as a second remote named `chassis`. Do not use GitHub's Fork button: one
   account cannot fork the same repository more than once.
2. An improvement that another app would want unchanged (sign-in, roles, mail, GDPR, shared components, security
   fixes) belongs in the chassis. Make it a commit of its own without domain code, `git cherry-pick` it into the
   chassis and run the chassis checks there. If you know beforehand that it is generic, build it in the chassis.
3. In each app: `git fetch chassis && git merge chassis/main`, then run the app's checks. Use a real merge, never
   a squash, or the same conflicts return with every merge. Merge security fixes into every app at once,
   everything else when you next work on that app.
4. Migration numbers: `0001` to `0999` belong to the chassis. An app numbers its own migrations from `1000`, so a
   later chassis migration can never take the same number or run in a different order on old and new databases.
   OpenHACCP was built before this rule and keeps its numbers `0002` to `0014`; merge chassis migrations into it
   by hand.
5. AGPL: whoever uses a deployed app over the network must be offered that app's complete source, the chassis
   code in it included. Keeping the chassis repository private does not change that.

Then work through the steps below in order. Domain modules come after (next section): copy
the shape of `tasks` (small) or `persons` (with sheet, custom fields and GDPR export). Each slice starts with
`openspec new change <name>`.

## 1. Design system and brand

Decide the look first: write a short design brief (subject, audience, one word for the feel, one signature move)
and turn it into tokens. Do not ship the chassis colours.

1. `src/web/styles/tokens.css`: colours (each as `light-dark(light, dark)`; the dark palette is its own, not the light one inverted;
   `tokens.test.ts` checks the contrast of both), fonts (the `@fontsource` imports at the top), radii, spacing, motion.
   Components use only these tokens; do not hard-code colours elsewhere. `src/web/styles/app.css` may get
   product rules, but on tokens only.
2. `src/shared/brand.ts`: `name`, `shortName`, `tagline`, `themeColor` and `themeColorDark` (= `--rail` in each theme), `problemBase`, `sourceUrl`
   (your repository: AGPL-3.0 requires offering the source to users). The web shell, PDFs, mails, the TOTP issuer,
   the passkey name, the MCP server name and the OAuth resource name read from here.
3. `src/web/public/logo.svg` and `favicon.svg`: replace the files, keep the names (served as `/app/logo.svg`).
4. Mails: every mail goes through `mailHtml` (`src/server/mail/html.ts`). Change there the colour table and the two font
   lines (a test compares the colours with `tokens.css`), and replace `src/web/public/logo-mail.png`: your logo as PNG,
   108 × 108 px, readable on the rail colour in both themes.
5. `package.json` `name`, `MAIL_FROM` in `.env.example`, the `README.md`.

`GET /source` serves the source of the running image and needs no setup.

Keep the technical `ov_` prefixes (cookie, triggers, token prefixes `ov_pat_` / `ov_oat_`); renaming them breaks
existing installations for no user gain.

## 2. Landing page

`src/landing/de.html` and `en.html` are static pages served at `/` without the app's JavaScript, in the visitor's
language (`?lang=en` switches and sets the cookie). Replace the placeholder text and `landing.css` with the
product's page; images go next to them and are served from `/`.

- Keep the placeholders the server fills: `%FOOTER%` (operator line, imprint, privacy, from `OPERATOR_LINE`,
  `IMPRINT_URL`, `PRIVACY_URL`), `%CONTACT_URL%` and `%INTEREST_NOTE%` (hosted-offer contact, `CONTACT_URL`).
- The section on the hosted version has two variants: `<!--interest-->…<!--/interest-->` (contact link) and
  `<!--signup-->…<!--/signup-->` (booking, `%HOSTED_SIGNUP_URL%`). The server shows the second only when
  `HOSTED_SIGNUP_URL` is set. Keep the price out of the first and write it, with its VAT, into the second.
- The main call to action opens the demo: `href="/app/"`. The language link points at `/?lang=en` / `/?lang=de`.
- `landing.css` is built by Vite to `/app/assets/landing.css`; keep the `<link>` as it is.
- `robots.txt` and `sitemap.xml` use `%ORIGIN%`. Indexing happens only with `ALLOW_INDEXING=true`.
- Tests: `tests/landing.test.ts` and `e2e/80-landing.spec.ts` check the slot, both languages and the footer. Adapt
  their copy checks to the new text.

## 3. The app under /app

Already wired: `APP_BASE` in `src/shared/appBase.ts`, `base: '/app/'` in `vite.config.ts`, `basename` in
`src/web/main.tsx`, `appUrlOf` / `appUrlFor` in `src/server/tenant.ts` for links in mails. Use `appPath()` for
any absolute link to an app page outside React Router, and `appUrlFor()` for links in mails and PDFs. Never
link to a page at the root.

## 4. German and English

One instance serves both languages. Hosts in `EN_HOSTS` start in English; everyone can switch (`LangSwitch`), the
choice is kept in the `ui_lang` cookie and, signed in, in `app_user.ui_language`.

1. Web texts: add `src/web/lang/catalog/product.ts` with `de` and `en` objects (keys prefixed with your area,
   e.g. `checks.title`) and merge it in `src/web/lang/index.ts`. In components use `const tx = useText()` and
   `tx('checks.title', { n })`. No German literal in JSX: `tests/english-shell.test.ts` fails on one.
2. Server texts (mails, PDFs, demo labels): add keys to `src/server/lang/catalog/server.ts` (or a new catalog file
   merged in `src/server/lang/index.ts`) and call `msg(req.uiLang, key)`.
3. Problem texts stay German in code (`new Problem(404, 'not-found', 'Kontrolle nicht gefunden.')`). Add the
   English line to `src/server/lang/catalog/problems.ts`; `tests/english-server.test.ts` lists every text that
   has none.
4. System mails take the recipient's language (`sendSystemMail(…, lang)`).
5. Write German with "Du". Domain terms in English follow the product's market, not a literal translation.

## 5. MCP server

Every app has it (the owner's rule). The server, OAuth, personal tokens, the call log and the settings page
"Agenten" are product-neutral; the tools are generated from the OpenAPI document, one per `operationId`, so every
route with a `schema` becomes a tool and runs with the rights of the person who connected the agent.

1. Write `agents.mcp.productGuide` in `src/server/lang/catalog/agents.ts` (de and en): the domain in two
   sentences, the main operationIds and what needs the person's confirmation. `getAuthMe` stays the first call.
2. `src/server/policy.ts`: `TAG_MODULES` maps API tags that are not module names to the module that guards them;
   `AGENT_HIDDEN_PATHS` matches paths that must never become tools (raw uploads, device endpoints, anything an
   agent must not call). Routes for people only call `requirePerson(actor)`.
3. Second factor: recommended, not required. Modules listed in `MFA_MODULES` stay closed, to agents too, until the
   person has one.
4. Web: add your module keys to the `agents.module.*` labels in `src/web/lang/catalog/agents.ts` so the token form
   can limit them.
5. Tests: extend `tests/agents/mcp.test.ts` with one tool call of your domain (list and write through MCP, the
   audit row says "Agent: …"). `e2e/81-agents.spec.ts` covers the settings page and the consent page.
6. Document it for users in `docs/agents.md` (replace `openapp`, list what an agent can do in your domain).

## 6. Claude plugin

`plugins/openapp/` and `.claude-plugin/marketplace.json` are the skeleton.

1. Rename the folder, the plugin name in `.claude-plugin/plugin.json`, the server key in `.mcp.json`, the skill
   folder `skills/<product>/` and the entry in `.claude-plugin/marketplace.json`; replace `OWNER/REPO`.
2. `.mcp.json` keeps `"type": "http"` and `"url": "${user_config.instance_url}/mcp"`; `plugin.json` keeps the
   `userConfig` entry that asks for the address. No token in any file: sign-in is OAuth.
3. Write `skills/<product>/SKILL.md` for the domain: when to use it, the first call, finding tools, what needs a
   yes, a table of domain terms. Replace `icon.svg` with the product's mark.
4. `tests/plugin.test.ts` checks that marketplace, manifest, MCP config and skill fit together.

## 7. Demo

`DEMO_MODE=true` seeds a made-up organisation and shows two public accounts on the sign-in page, admin and staff
(`src/server/demo/login.ts`, labels in `src/server/lang/catalog/server.ts`). Give them your product's domain and
role names, and extend `src/server/demo/seed.ts` with believable data of your domain.

## 8. Launch kit

`CONTRIBUTING.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/`, `docs/anleitung.md` (user guide), `server.json` (MCP
registry) and `glama.json` (Glama directory) are written in neutral words.

1. Replace `OWNER/REPO`, `OWNER`, `openapp`, `OpenApp` and the demo address `demo.openapp.example`.
2. Write the user guide: every line starting with `TODO` names what belongs there. Write for the person who uses the
   app, not for the one who installs it.
3. In the issue forms, name a real page of your app in the example steps, and add the one question your support needs.
4. `server.json`: `version` follows `package.json`; the description has at most 100 characters.
5. `tests/launchKit.test.ts` passes in the chassis and fails in an app until no placeholder is left.
6. On GitHub, switch on private vulnerability reporting: `SECURITY.md` sends people there.

## 9. Hosted edition

Sign-up, trial, Stripe billing, contract pages and the operator console are the same code for every product. They
live on the chassis branch `cloud` and **never** in `main`: public app repositories are cloned from `main` and must not contain them.

1. The hosted edition is a private repository `<app>-cloud`: a clone of the app that merges `chassis/cloud`
   (`git fetch chassis && git merge chassis/cloud`). Never merge it back into the app; a shared fix goes into the
   chassis (`main` or `cloud`) and comes back by merge.
2. Everything about your product goes into `src/cloud.product.ts`, the contract texts into `src/cloud.legal/`.
   `docs/cloud/README.md` on that branch lists each step up to the first live payment.
3. In the app itself you only need: `assertCanAdd(tx, organizationId, '<what>')` before each insert that a plan limits
   (extend `Countable` in `src/server/limits.ts`), `HOSTED_SIGNUP_URL` on the public installation, and
   `OPERATOR_CONTENT_EXPORT=false` on the hosted one, so the operator cannot download a customer's content.

## 10. Feedback button

Already wired: signed-in people see it on every page of the shell, phone included; the message goes by mail to
`FEEDBACK_TO` and is stored nowhere, not in a log either. Without the address there is no button, and the demo sends
nothing. Set the address on every installation you run and name the mail in the privacy policy.

## 11. Security baseline

Every app meets this before it is published (owner, 2026-12-29). Most of it comes with the chassis; check it, do not rebuild it.

- **Encrypted at rest:** uploaded files and exports by the app (`src/server/files/store.ts`, always through `putBlob` and `getBlob`), secrets in the database with `src/server/crypto.ts`. The database lies on an encrypted disk: hosted edition with `ops/cloud/encrypted-disk.sh` (branch `cloud`), self-hosters are told so in `docs/operations.md`.
- **Encrypted on the way:** HTTPS only, secure cookies.
- **Backups:** encrypted before they leave the server, expire after 35 days, one restore rehearsed. The key is not in the backup, and a copy of the server's system disk must not be enough to fetch one.
- **Access:** Argon2id, at least 12 characters, second factor offered and encouraged, sign-in attempts limited, roles checked on the server, every query bound to the organisation with a test that attacks it.
- **Secrets:** none in the repository, logs, mails or reports; gitleaks before publishing.
- **Dependencies:** no known critical or high hole at release (`npm audit --omit=dev`).
- **Honest texts:** contract and privacy notice name only what really runs, checked on the server and not from memory.

## Add a domain module

Example: a module `checks` (recurring checks). Names below are placeholders.

1. **Migration** — `migrations/1000_checks.sql` (app migrations start at `1000`, see above). Never edit a shipped migration. Every table carries
   `organization_id uuid not null references organization(id)`, `created_at`, `updated_at` with the
   `ov_bump_updated_at` trigger (copy from the `task` table in `0001_baseline.sql`). Legally relevant days are
   `date` columns. Add the Kysely type for the table to `src/server/db.ts`.
2. **Permission** — add `'checks'` to `MODULES` in `src/server/policy.ts` and its label to `MODULE_LABEL` in
   `src/shared/access.ts`. Give the built-in roles access in the same migration: `create or replace function
   ov_seed_builtin_roles(org uuid)` with the new key, and for existing organisations
   `alter table role disable trigger role_builtin_immutable; update role set permissions = permissions ||
   '{"checks":"write"}' where builtin_key in ('admin','staff'); alter table role enable trigger role_builtin_immutable;`.
   Second factor mandatory for it? Add it to `MFA_MODULES` (every access then needs one).
3. **Shared schemas** — `src/shared/checks.ts`: zod schemas for input, patch and DTO. The web app and the server
   import the same file.
4. **Server route** — `src/server/routes/checks.ts` exporting a `FastifyPluginAsyncZod`; register it in
   `src/server/app.ts` next to `taskRoutes`. In each handler: `requireActor(req)`, `requirePermission(actor,
   'checks', 'read' | 'write')`, query with `where('organization_id', '=', actor.organizationId)`. Every route has
   `schema: { tags, summary, body/params/querystring, response }` so it lands in OpenAPI. PATCH takes `If-Match`
   (`assertIfMatch`, `setETag` from `src/server/http/`). Errors are `Problem` (RFC 9457). Creating money-like or
   duplicate-sensitive records? Add the path to `IDEMPOTENT_ROUTES`.
5. **Audit event** — in the same transaction as the write:
   `await audit(tx, actor.organizationId, actor, { action: 'check.created', entityType: 'check', entityId, diff })`.
   For a row about a person pass `personId` too, so an erasure finds the entry, and add the entity type to
   `AUDIT_MODULES` (`src/server/policy.ts`), so the audit log shows its values only to readers of that module.
   Webhooks follow from the audit event once you add the topic to `WEBHOOK_TOPICS` in `src/shared/webhooks.ts`.
6. **GDPR** — a table that references `person` must be in the Art. 15 export (`ART15_TABLES` and the export in
   `src/server/routes/privacy.ts`) and be cleared by anonymisation (`src/server/gdpr/service.ts`). A table without
   `organization_id` must be listed in `CHILDREN` in `src/server/exports/full.ts`. Tests fail until you do.
7. **Web page** — `src/web/pages/Checks.tsx` with `useTitle`, `PageHead`, a table and a `Sheet` for one record,
   `InlineEdit` for single values, every text through `useText()` in German and English. Call the API through `api()` from `src/web/lib/api.ts` with react-query. Add the
   route in `src/web/App.tsx` as one route with an optional id (`/kontrollen/:id?`), so opening a sheet does not
   remount the list.
8. **Nav entry** — add `{ label: 'nav.checks', path, icon, keywords, module: 'checks', group: 'main' }` (label is a
   catalog key) to `nav` in
   `src/web/lib/nav.ts`. Rename the group in `NAV_GROUPS` after your domain. The command palette reads the same
   list. Waiting work goes into `GET /overview/counts`, `navCount` and `waitingRows` (`src/web/lib/waiting.ts`).
9. **Test** — `tests/checks.test.ts` with `testApp()`, `reset()`, `setupOrganization()` and `userWithRole()` from
   `tests/helpers.ts`: create, read, a 403 for a role without access, the audit row. `tests/attacks.test.ts` walks
   every route with restricted roles; check it still passes.
10. **E2E spec** — `e2e/NN-checks.spec.ts` using `signIn(page)` from `e2e/helpers.ts`. Add the page to the
    route list in `e2e/20-a11y.spec.ts` so axe checks it.
11. **Demo seed** — extend `src/server/demo/seed.ts`: it creates demo data through the public API (`call('POST',
    '/checks', …)`), so the seed exercises the same validation as users do.
12. **Spec** — a requirement with scenarios in `openspec/changes/<name>/specs/<capability>/spec.md`; archive the
    change after the merge. `npx @fission-ai/openspec validate --all --strict` must pass.

## Removing what you do not need

Delete rather than hide: the route, the page, the nav entry, its tests and e2e spec, the module key, and a
migration that drops the tables. `MODULES.md` lists what came out of OpenVerein and where to find it.

## Checks before a release

```sh
npm run typecheck && npm run lint && npm test     # one suite at a time
npm run test:e2e
npm run build && docker build -t <product> .
npx @fission-ai/openspec validate --all --strict
```
