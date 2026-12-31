# Tasks: openverwendungsnachweis-core

Lanes follow design.md §7. L0 runs alone and leaves the suite green; l1 to l5 run in parallel, each in its own git worktree with its own databases, and edit only the files their lane owns; L6 runs alone last.
Before hand-off every lane runs `npm run typecheck`, `npm run lint`, its vitest folder with `--maxWorkers=2` and its own e2e spec, one after another, each heavy command under `flock ~/SaaSKiller/ops/.heavy.lock`.
A change needed outside the lane's files goes into `HANDOFF-<lane>.md` for L6. Appearance comes from `DESIGN.md`. Small commits, no push.

## 1. L0 Foundation (alone, first)

- [x] 1.1 Databases `openverwendungsnachweis_test`, `_e2e`, `E2E_PORT` 3560, package name, `brand.ts`, plugin folder name, `AGENTS.md`, CI; tokens, fonts, logo from `docs/design`, light rail checked in both themes, static font files in `pdf/letter.ts`, brace in `mailHtml`; `tokens.test.ts` agrees with `node docs/design/contrast.mjs`
- [x] 1.2 Migrations `1000` to `1003` moved unchanged, Kysely types; `foundation.test.ts` runs `schema-check.sql` and `races.sh`
- [x] 1.3 `cap.ts`, `split.ts`, `common.ts`, `states.ts` with property tests; TypeScript and SQL agree on 2,000 random receipts
- [x] 1.4 `conditions.ts` (zod per key) and `templates.ts`; every cell of design §3.3 opened again in the file, with URL, number and day read; `templates.test.ts` with a list typed separately
- [x] 1.5 `points.ts` with every row of design §3.1; `saveReceipt`, `saveIncome`, `settle` (locks, reasons fall away, one retry on deadlock), `figuresOf`; daily job for `future`
- [x] 1.6 `policy.ts`: modules `grants`, `own_grants` (raised to the level of `grants` in `loadGrants` and `capGrants`), `TAG_MODULES`, field `staff` read for `own_grants`, audit modules, labels in both languages; test: a custom role with only `grants` and a lead both see their tools, idempotent routes and restricted fields right; `projectScope` with end day; four roles
- [x] 1.7 `agentGate.ts` before every API route, closed by default, scopes, `AGENT_WRITES`, texts marked as data; settings page and `PUT /grant-settings/agents`
- [x] 1.8 `storeGrantFile`, `GET /grant-files/:id`; raw upload paths in `app.ts`; purpose `grants` unreachable through `/documents`; taken over from siblings: `errorForLog`, `acceptRawBytes`, `sendFile`, `laneTexts`, `pdf/table.ts`, `writeXlsx`
- [x] 1.9 `refusals.ts`: every constraint of design §1.1 has a code and a text in both languages; search word cut from the request log
- [x] 1.10 GDPR: name search for Art. 15 with check on screen, block for anonymising, full export, tenant purge, import rows cleaned after 14 and 90 days
- [x] 1.11 Every file and page folder of the lane table as a stub with final schemas (501 `not-built`); test: operation IDs, rights and marks equal the tables of design §2
- [x] 1.12 Shell, navigation, phone bar, overview frame, project frame with tabs, shared components (`<Klammer>`, state with source, amount, point row); keyboard and screen reader text
- [x] 1.13 `tests/vn/fixtures.ts` (the two grants of the worked example, users per role, agent per scope); `attacks.test.ts`; `words.test.ts` for the forbidden words
- [x] 1.14 Chassis tests adapted to roles and navigation; full vitest and e2e suite green; `openspec validate --all --strict`

## 2. l1 Grants

- [x] 2.1 One form for a new grant; a second funder on the same plan with its period, or a project of its own, explained in one sentence each
- [x] 2.2 Rules page: value, state, letter, place; confirm several at once; template fills without proving; the payout procedure is always asked; history; notes of the template; what version 1 does not cover
- [x] 2.3 Letters with file; extension and consent lead to the new rule or plan version
- [x] 2.4 Plan editor: lines by hand or pasted from a spreadsheet, errors per line, versions side by side, hint if expenses and income differ
- [x] 2.5 VAT question in plain words without a recommendation; day of completion
- [x] 2.6 Access per project with last day
- [x] 2.7 `tests/vn/grants/**` and `e2e/30-grants.spec.ts`

## 3. l2 Receipts and income

- [x] 3.1 Entry form that saves incomplete receipts and says what is missing; bill and proof of payment by drop, camera or file
- [x] 3.2 Split by amount or share over lines and projects, remainder shown, too much refused with the input kept, key with reason; credit note with proposed split
- [x] 3.3 List with filters and totals equal to `figuresOf`, CSV; staff rows without details for a lead; "anderswo zugeordnet" without the name
- [x] 3.4 Open points by project with one way to solve each on the spot; reasons; leaving out and back; paper mark for many
- [x] 3.5 Agent drafts to confirm
- [x] 3.6 Income: payouts, own funds, third parties, repayment
- [x] 3.7 `tests/vn/receipts/**` with step 2 of the worked example, two saves at once, instalments; `e2e/31-receipts.spec.ts`

## 4. l3 Import

- [x] 4.1 Readers of design §4 copied and adapted with their tests; limits and hostile files
- [x] 4.2 Table: mapping with one column per line, remembered by header, amounts and days, error list as CSV
- [x] 4.3 Preview with effect and points per row, repeated file, equal rows; commit and undo
- [x] 4.4 Bank statement: candidates, confirm day and proof, credits
- [x] 4.5 DATEV: bank accounts named by a person, year from the header, document date as hint (first to drop)
- [x] 4.6 `tests/vn/{import,samples}/**` against `erwartung.csv`; `e2e/32-import.spec.ts`

## 5. l4 Proof

- [x] 5.1 Draft page: figures, points, notices, explanations, narrative report with saving while typing
- [x] 5.2 PDF and XLSX in the order of design §3.6, "Entwurf" on every page, long tables with repeated header, sums per page end; accessible PDF as far as the chassis writer allows
- [x] 5.3 "Zahlen zum Übertragen" with income groups, copy buttons and CSV; simple proof without list
- [x] 5.4 Freeze, back to draft, filed, correction, outcome; "seit dem Festschreiben geändert"
- [x] 5.5 Interim proof; inventory list with three states, value per object, instalments
- [x] 5.6 Project export as job; retention with the three dates; purge
- [x] 5.7 `tests/vn/proof/**` and `e2e/33-proof.spec.ts`: same totals in API, PDF text and XLSX

## 6. l5 Budget and deadlines

- [x] 6.1 `budget.ts` with `shiftOf`, never `inside` while the project runs; tests with every number of design §8
- [x] 6.2 Plan tab: five amounts per line, opened down to the receipt; shift with rule, place, limit and the test that failed
- [x] 6.3 `deadlines.ts`: proof, interim, payouts, objects, retention; list with "unklar" rows and what is missing
- [x] 6.4 Day a payout was used up
- [x] 6.5 Overview rows and counts by right; Monday mail in the brand frame, HTML and text, both languages, checked at 360 px in light and dark
- [x] 6.6 `tests/vn/budget/**` and `e2e/34-budget.spec.ts`

## 7. L6 Integration (alone, last)

- [x] 7.1 Merge l1 to l5 in this order, apply every `HANDOFF-*.md`, no stub left (test: no route answers `not-built`)
- [x] 7.2 Demo of design §6 with days relative to the reset, two accounts, three sample files; seed runs through the API functions
- [x] 7.3 Setup and first steps
- [x] 7.4 Landing page in German and English: what it does, templates with version, limits, forms of funders, hosted slot only with `HOSTED_SIGNUP_URL`
- [x] 7.5 Plugin with skills `beleg-erfassen` and `abrechnung-pruefen`; `docs/` for hosting, backup, import, rules and an example entry for the processing record; README
- [x] 7.6 `acceptance.test.ts` and `39-whole-job.spec.ts`: from the first grant to the corrected proof with 9,002.31
- [x] 7.7 Accessibility in light and dark, both languages, at 390, 768 and 1280 px; keyboard through the whole job
- [x] 7.8 Backup and restore with files; export of a whole organisation; all suites, typecheck, lint, build, image, `openspec validate --all --strict`
