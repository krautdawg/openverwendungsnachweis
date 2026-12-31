# Design: openverwendungsnachweis-core

## Context

Repository `openverwendungsnachweis`, cloned from the suite chassis at `f5b7a72` on 29.12.2026. Read `docs/BUILDING-A-PRODUCT.md` first. The specs of this change say what must hold; this file says how.
Inputs are in the suite folder `research/openverwendungsnachweis/`: `product.md`, `legal.md`, `competition/feature-matrix.md`, `import-samples/` (invented files with expected values), `forms/` (the official texts, never copied into this repository).
`DESIGN.md`, `PRODUCT.md` and `docs/design/` (tokens, logo, fonts, prototypes) are in the repository and bind every screen. If one of them contradicts a rule on wording or data here, this file wins; §6 lists what differs in the prototypes.

Working assumptions, not decided by Tim: the name and slug, Germany only, the user is the recipient of the grant. Decided by Tim: only grant accounting and the proof, import instead of double entry, cut hard.

## Goals / Non-Goals

**Goals:** a proof whose every total opens down to its receipts; never more than 100 % of a receipt over all grants; rules that come from the notice; no statement when a needed fact is missing.

**Non-Goals:** see `proposal.md`, "Nicht in Version 1". Do not build hooks for them.

## Decisions

**D1 A project holds the plan, a funding holds the notice.** Nr. 6.2.2 ANBest-P (Bund) wants all income and all expenses of the purpose in the proof, so several funders of one plan share receipts, income and lines; each has its own period, rules, deadlines and proof. Funders with separate plans are separate projects, and a common receipt is split. For the usual case, one funder, the form creates both at once and the interface only says "Förderung".

**D2 One receipt row is one payment.** Instalments are several rows with the same invoice number. No table for bills: nothing in version 1 needs one.

**D3 A receipt counts whole or not at all.** State `open`, `counted` or `left_out`. Counting a part of an unclear receipt would make two totals that nobody can reconcile. Every save calls `settle` (§3.1), the database refuses a wrong `counted` at commit (§1). A mistake in the code shows as a refused save, never as a wrong total.

**D4 The 100 % rule is one sum.** Separate caps for gross and net would allow about 116 % (100.00 net to A and 19.00 gross to B from a bill of 119.00). The rule: `Σ(gross part × net) + Σ(net part × gross) ≤ gross × net`, in integers, without rounding. `legal.md` section 7 says it differently and is wrong there.

**D5 Rules are values with a source, append-only.** `funding_condition` holds letter, place and confirmation per value. A template fills values, a person confirms them; only confirmed values carry a statement. A new value replaces the row.

**D6 Three states, no approval.** `inside`, `outside`, `unknown` with `missing[]`. No green tick for "inside". The overrun rule of a fixed-sum grant is always `unknown`.

**D7 Nothing is stored that can be computed.** Totals, points, deadlines and states come from functions in `src/shared/vn`, used by routes, pages, PDF, XLSX and tests alike. Only a frozen proof stores copies.

**D8 A frozen proof is a copy, a filed one is history.** Draft → frozen (can go back while not filed) → filed → corrected by a new version. The database compares every copied column with what counts (`vn_counting`) at the moment of freezing, and keeps rows, plan amounts and line names from then on. A receipt that stands in two filed proofs (two funders, or an interim and the final one) needs a correction of each before its figures change; the answer `in-proof` names them all.

**D9 A missing proof of payment blocks the proof, not the running total.** Clubs keep paper; "liegt auf Papier vor" for many receipts at once is one action.

**D10 Staff costs are a field.** Kind `staff` is subject to the field restriction `staff`: name, reason, amount, files hidden, the sum of the line visible. A payslip is never asked for.

**D11 Payees are text.** No link to persons: most payees are companies, and a link would drag the person register into every receipt. Art. 15 finds them by name and says so.

**D12 Agents see figures by default, names only after a decision of the board, and draft only.** §5.

**D13 No template is applied to an existing funding.** A new version of an official text is a new entry in `templates.ts`.

## 1. Database schema

The SQL in `migrations/` of this change is binding; L0 moves the files unchanged to `/migrations`. It was run on 29.12.2026 with PostgreSQL 18.6 on top of the chassis migrations (§8).

Three columns need a word. `receipt.object_count`: number of things bought with the bill, 0 = none, null = not answered. `budget_line.source` (income only): grant, other public money, third parties, own funds; official forms ask for these groups (§3.6). `proof_row.net_cents` and `invoice_cents`: without them the frozen copy cannot explain a net share or an instalment.

| File | Tables |
|---|---|
| `1000_vn_access.sql` | `vn_settings`, `digest_sent`; four built-in roles, file purpose `grants`, job kind `project_export` |
| `1001_vn_projects.sql` | `project`, `project_access`, `funding`, `funding_letter`, `funding_condition`, `budget_line`, `plan_version`, `plan_amount` |
| `1002_vn_receipts.sql` | `import_run`, `import_row`, `import_mapping`, `receipt`, `allocation`, `receipt_reason`, `receipt_file`, `income` |
| `1003_vn_proofs.sql` | `proof`, `proof_row`, locks |

Values of `funding_condition.value`, checked by zod in `src/shared/vn/conditions.ts`:

| Key | Value |
|---|---|
| `period` | `{from, to}` |
| `overrun` | `{rule: "percent", percent}`, `{rule: "total"}` (only the total binds) or `{rule: "consent"}` |
| `proof_due` | `{date}` or `{months, count: "month_end" \| "same_day"}` |
| `interim` | `{rule: "yearly" \| "request" \| "none", months?}` or `{date}` |
| `spend` | `{procedure: "request", weeks \| months}`, `{procedure: "draw"}`, `{procedure: "schedule"}` (fixed payout days) or `{procedure: "reimburse"}` |
| `inventory` | `{overCents, basis: "net" \| "cost"}` (`cost` = gross without input tax deduction) |
| `retention` | `{years}` |
| `layout` | `{kind: "own" \| "form" \| "portal", name?, list?: false}` (`list: false` = simple proof, the notice asks for no list of receipts) |

### 1.1 Named rules and their problems

`src/server/vn/refusals.ts` maps constraint names to problem codes; the texts are in the language catalogue. Status 409 unless noted. A route finds the problem first and answers in full sentences; the constraint is the second lock.

| Constraint | Code | Meaning |
|---|---|---|
| `receipt_over_allocated` | `over-allocated` | more than 100 %; answer has `overCents`; nothing is saved |
| `receipt_incomplete`, `receipt_unassigned`, `receipt_period_missing`, `allocation_basis`, `allocation_net`, `allocation_sign` | `receipt-not-countable` | answer has `points[]` |
| `receipt_period` | `outside-period` | day of payment outside, no reason |
| `receipt_left_out`, `receipt_net`, `receipt_service`, `receipt_credit`, `reason_project`, `income_spent`, `proof_period`, `line_source` | 422 `invalid` | wrong input, names the field |
| `condition_fixed`, `condition_current` | `condition-changed` | someone else replaced the value |
| `condition_source`, `condition_period` | 422 `invalid` | confirmation without letter and place, end before start |
| `proof_one_draft` | `draft-exists` | there is an open draft |
| `proof_open_receipts`, `proof_payment_missing` | `points-open` | answer lists the receipts |
| `proof_rows`, `proof_incomplete` | `figures-changed` | look again, then freeze |
| `proof_fixed`, `proof_order`, `proof_correction`, `proof_row_source` | `proof-fixed` | frozen or filed |
| `receipt_in_proof` | `in-proof` | names the proof and offers a correction |
| `plan_fixed` | `plan-fixed` | make a new version of the plan; the name of a line in a frozen proof stays |

A deadlock (`40P01`) is retried once by the route helper `inOneGo`.

What the database does not check, and L2 tests instead: a possible duplicate, a day of payment in the future, instalments above the bill, the share of a credit note, an income line left unassigned, more than 100 % on a receipt that is `open`.

### 1.2 Files and data protection

- Files use purpose `grants` and only `GET /grant-files/:id`, which asks the project of the file. They never appear under Dokumente. PDF, JPEG, PNG, WebP; XML of an e-invoice as an attachment.
- An imported table or bank statement is not stored, only its SHA-256 and rows. Rows of a preview are deleted after 14 days, raw rows of a finished run after 90 days.
- **Art. 15:** `ART15_TABLES` gets receipts, incomes and proof rows whose normalised payee or payer equals the normalised name of the person, marked "nach Name gefunden". The admin sees the hits before the export.
- **Anonymise:** blocked while such a row exists; the answer names project and end of retention. `legal.md` section 9 gives the reasons.
- **Purge of a project** (§3.8) deletes its rows and every receipt and file that no other project uses. It is the only place that sets `vn.purge`; a test greps for a second one.
- Logs: `errorForLog` without values; the search word is cut from the request log. Audit rows of kind `staff` carry the ID and the field names, no values.
- Every new table has `organization_id`, so tenant purge and full export find them by themselves; `CHILDREN` needs no entry. The backup test gets every new table, `Countable` gets `project`.

## 2. API

All paths under `/api/v1`; operationId in the chassis form. "Read" = `grants:read`, or `own_grants:read` with access to the project; "write" likewise. **Office** = `grants:write`. Marks: **S** fresh confirmation, **H** hidden from agents, **N** agents only in scope `names`, **A** an agent may write it, **I** idempotency key, **R** raw bytes. All writes without A are for a person. PATCH needs `If-Match`. A project without access answers 404. A file name travels in `X-File-Name` (`uploadName`), never in the address, and every path marked R goes into the list of raw uploads in `app.ts`. Lists: 50 rows, at most 200, cursor. Money is cents, days are ISO dates.

**Core** (L0: `src/server/routes/vn/core.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| GET, PATCH `/grant-settings` | settings | | `digestMail`; agent scope read only |
| PUT `/grant-settings/agents` | admin | S | `scope, understood: true` |
| GET `/grant-files/:id` | read, `staff` for staff receipts | H | bytes |

**Grants** (l1: `projects.ts`, `conditions.ts`, `plans.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| GET `/projects` | read | | name, funders, sums, number of points, next deadline |
| POST `/projects` | office | I | `name, vatBasis?, completedOn?, funding{funder, funderKind, reference?, financing?, amountCents}, letterOn, period?{from, to, place}, template?, lines?[]` → project with first funding, letter, plan version 1 |
| GET, PATCH `/projects/:id` | read, office | | `vatBasis` or `completedOn` settle or compute again; answer has `reopened[]` |
| DELETE `/projects/:id` | office | | only without receipts, income and proofs; 409 `project-used` |
| GET `/projects/:id/access`, PUT, DELETE `/projects/:id/access/:userId` | office | | `until?` |
| POST `/projects/:id/fundings` | office | I | funding, `letterOn`, `period` (required here) → `reopened[]` |
| PATCH, DELETE `/fundings/:id` | office | | delete only without proof and if it is not the last |
| GET, POST `/fundings/:id/letters`, PATCH `/letters/:id` | read, office | I | `kind, letterOn, note` |
| PUT `/letters/:id/file` | office | H R | file |
| GET `/grant-templates` | read | | key, version, source URL, day read, copy mark, values with place, notes |
| POST `/fundings/:id/template` | office | | `key` → fills only keys without a confirmed value |
| GET `/fundings/:id/conditions` | read | | current values with source and state, `history?` |
| PUT `/fundings/:id/conditions/:key` | office | | `value, letterId?, place?, confirmed` → replaces the row; `reopened[]` |
| POST `/fundings/:id/conditions/confirm` | office | | `items[{key, letterId, place}]` |
| POST `/projects/:id/plans/parse` | office | | pasted text → lines, errors; writes nothing |
| POST `/projects/:id/plans`, PATCH `/plans/:id` | office | I | `approvedOn, letterId?, note?, lines[{id?, kind, label, cents, source?}]`; 409 `plan-fixed`; a line with receipts cannot be left out |
| GET `/projects/:id/plans` | read | | versions with amounts |

**Receipts and income** (l2: `receipts.ts`, `incomes.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| GET `/receipts` | read | N | `projectId, lineId, state, point, search, from, to, cursor`; shares of projects without access only as `elsewhereCents` |
| POST `/receipts` | write | A I N | fields, `allocations[{lineId, cents \| shareBp, basis}]`, `splitNote?` → receipt with `state, points[]`; 409 `over-allocated` |
| GET, PATCH, DELETE `/receipts/:id` | read, write | N | delete only while in no proof, with audit; 409 `over-allocated` if the new amount is below its shares |
| PUT `/receipts/:id/allocations` | write | | the whole set; 409 `over-allocated` |
| POST `/receipts/:id/confirm` | write | | takes over an agent draft |
| POST `/receipts/:id/leave-out`, `/receipts/:id/restore` | write | | `reason` |
| PUT, DELETE `/receipts/:id/reasons/:rule` | write; `period` only office | | `fundingId?, reason`; a reason for a day answers one funder |
| POST `/receipts/:id/files`, DELETE `/receipts/:id/files/:fileId` | write | H R | `role`; `payment` sets `payment_proof = file` |
| POST `/receipts/payment-proof` | write | | `ids[]`, `kind: "paper"`; at most 200 |
| GET `/points` | read | N | points by project with receipt, amount, code, facts, next step; `counts` without N |
| GET `/receipts.csv` | read | H | same filter; logged |
| GET, POST `/incomes`, PATCH, DELETE `/incomes/:id` | read, write | I N | `projectId, lineId, fundingId?, receivedOn, cents, payer, reason` |

A lead changes a receipt only if all its shares are in own projects; otherwise 403 `shared-receipt`.

**Import** (l3: `imports.ts`; all office)

| Method and path | Marks | Request → response |
|---|---|---|
| GET `/imports`, GET `/imports/:id` | | runs; header, layout, mapping, counts per decision, repeated file |
| POST `/imports` | H R | `?layout` → preview |
| POST `/imports/sample` | I | one of the three samples; only in the demo or without receipts |
| PUT `/imports/:id/mapping` | | `sheet, columns, lineColumns{header: lineId}, bankAccounts[], costCentres{}` → computed again |
| GET `/imports/:id/rows`, GET `/imports/:id/errors.csv` | H | `decision, cursor` |
| PATCH `/imports/:id/rows/:rowNo` | | `decision, matchId?, projectId?, lineId?` |
| POST `/imports/:id/commit` | | `expected: {new, match, income, skip}`; 409 `import-changed` |
| POST `/imports/:id/undo` | | 409 `import-used` names the first changed receipt |
| DELETE `/imports/:id` | | drops a preview |

**Proof** (l4: `proofs.ts`, `inventory.ts`, `closing.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| GET `/fundings/:id/proofs`, POST | read, office | I | `kind, from, to` |
| GET `/proofs/:id` | read | N for rows | draft: live figures, `points[]`, `notices[]`, `figuresHash`; frozen: its copy, `changedSince` |
| PATCH `/proofs/:id` | office | | `report, explanations, seen[]` |
| GET `/proofs/:id.pdf`, `/proofs/:id.xlsx`, `/proofs/:id/transfer.csv` | read | H | draft is marked, a frozen one is the stored file |
| POST `/proofs/:id/freeze` | office | S | `figuresHash, confirmed: true` |
| POST `/proofs/:id/unfreeze` | office | | not once filed |
| POST `/proofs/:id/file` | office | S | `filedOn, how`; `alreadyFiled` for a day before the freezing, `reason` to correct the day later |
| POST `/proofs/:id/correct` | office | S | `reason` → new draft |
| PUT `/proofs/:id/outcome` | office | | `on, text` |
| DELETE `/proofs/:id` | office | | draft only |
| GET `/projects/:id/inventory`, `/projects/:id/inventory.pdf`, `.csv` | read | H for files | objects with state |
| POST `/projects/:id/export` | office | H | job → ZIP |
| GET `/projects/:id/retention` | read | | dates with source, latest, `mayPurge` |
| POST `/projects/:id/purge` | office | S H | `name` typed again; 409 `retention-running`, `legal-hold` |

**Budget and deadlines** (l5: `budget.ts`, `deadlines.ts`)

| Method and path | Right | Marks | Request → response |
|---|---|---|---|
| GET `/projects/:id/budget` | read | | lines with five amounts, income, difference, shift per funding |
| GET `/deadlines` | read | | `until` → day or `unknown`, words, rule, source, missing |
| GET `/fundings/:id/payouts`, PUT `/payouts/:incomeId/spent` | read, office | | `spentOn` |
| GET `/overview/grants` | read | | rows for "Jetzt dran" and the projects |

## 3. Rules and engines

Pure functions in `src/shared/vn`, no clock and no database inside: `today` is a parameter (Europe/Berlin).

### 3.1 Points and settling (`points.ts`, `src/server/vn/receipts.ts`, L0)

`pointsOf(receipt, allocations, projects, fundings, twins, parent, siblings, today): Point[]`; `Point = {code, class: "A" | "B", cents?, projectId?, facts}`.

| Code | Class | When | Solved by |
|---|---|---|---|
| `payday`, `payee`, `reason`, `unassigned` | A | missing | entering it |
| `over` | A | §D4 violated, only possible after an import; `cents` = excess in the receipt's gross or net | allocation |
| `future` | A | day of payment after today: not yet a payment | the day itself (daily job settles it), or correction |
| `sign` | A | share and payment have different signs | allocation |
| `vat_open`, `basis`, `net_missing` | A | VAT question open; share in the wrong basis; net amount missing | project or receipt |
| `period_missing` | A | a funder of the project has no confirmed period | condition |
| `outside` | A | day of payment outside the period of a funder; one point per funder without a reason | reason by office, or leaving out |
| `duplicate` | A | same normalised payee, day and amount as one that counts, or as an open one saved earlier; a counted receipt is never opened by another one | reason, or leaving out |
| `agent` | A | draft of an agent | confirmation by a person |
| `payment_proof` | B | no file, paper or statement | file or paper mark |
| `invoice_over` | B | paid rows of this payee and number exceed `invoice_cents` | reason or correction |
| `credit_short` | B | a project's share of a credit is below `floor(\|credit\| × share ÷ amount)` of the original; also when the credit has no share in that project at all | allocation |

**Too much is refused, not parked.** A write by form, API or agent that makes or enlarges an excess, a lower amount included, answers 409 `over-allocated` and saves nothing; the form keeps the input. Only the import stores such a row, as `open` with the point `over`, because the file is a fact. Other fields of that receipt can be changed while the excess is there.

A = counts nowhere. B = counts, but no proof can be frozen. Text normalised with NFKC, lower case, single spaces.

`settle(trx, receiptIds)`: takes an advisory lock on organisation, day and amount (duplicates), then the receipts and projects in ID order, computes the points, sets `counted` or `open`, never touches `left_out`. It runs in the transaction of every write to receipts, allocations, reasons, conditions, `vat_basis` and fundings. Changing amount, day, payee or invoice number deletes the reasons first. A counted receipt whose amount, day, payee or number changes is judged like a new one. Other receipts that change their state by it get an audit entry `receipt.settled` with the cause. If settling would open a receipt in a frozen proof, the write is refused with `in-proof`.

### 3.2 Splitting (`split.ts`, L0)

`splitCents(total: bigint, bp: number[])`: floor each share on the absolute amount, give the remaining cents by largest remainder, ties to the first line, put the sign back. Below 10,000 basis points the target is `floor(total × Σbp ÷ 10000)`.

### 3.3 Conditions and templates (`conditions.ts`, `templates.ts`, L0)

`conditionsOf(funding)` gives per key `{value, state: "confirmed" | "unconfirmed" | "missing", source}`. Functions take only `confirmed` values and put everything else into `missing[]`.

Values read in the texts under `forms/` on 28. and 29.12.2026; the URL of each file is in `forms/manifest.tsv` and goes into `templates.ts`:

| Template | overrun | proof_due | interim | spend, only for payouts on request | inventory | retention |
|---|---|---|---|---|---|---|
| Bund 2019, 2024, 2025, 2026 | 20 % (1.2) | 6, month_end (6.1) | yearly, 4 (6.1) | 6 weeks (8.5) | 800 € net (4.2) | 5 (6.5) |
| Brandenburg, as amended 17.12.2025 | 30 % (1.2) | 6, month_end (6.1) | yearly, 4 (6.1) | 3 months (1.4, 5.4) | 800 € net (4.2) | 10 (6.6) |
| NRW, 7.6.2025 to 21.4.2026, read on 30.12.2026 | total (1.2) | 6, month_end (6.1) | yearly, 4 (6.1) | 2 months (8.5) | 800 € net (4.2) | 5 (6.8) |
| NRW, 22.4.2026 to 23.11.2026, read on 30.12.2026 | total (1.2) | 6, month_end (6.1) | yearly, 4 (6.1) | 2 months (8.5) | 800 € net (4.2) | 5 (6.8) |
| NRW from 24.11.2026 | total (1.2) | 6, month_end (6.1) | request, 4 (6.1) | 4 months (8.5) | 1,000 € net (4.2) | 5 (6.10) |
| Bayern, as of 1.6.2026 | consent (1.2) | 6, same_day (7.1) | none stated | not stated | 800 € net (4.2) | 5 (6.2) |
| Hessen, WIBank copy, 09/2026, read on 30.12.2026 | 50 % (1.2) | 6, month_end (6.1) | yearly, 4 (6.1) | 3 months (8.5) | 800 €, `cost` (4.2) | 5 (6.8) |
| Hessen, ministry copy, 10/2025 | 50 % (1.2) | 6, month_end (6.1) | yearly, 4 (6.1) | 3 months (8.5) | 800 €, `cost` (4.2) | 5 (6.8) |

L0 opens every cell again in the file before typing it in, and writes "Behördenkopie" for Hessen. **A template never fills `spend`.** Nr. 1.4 of the Bund texts calls the draw procedure (Abruf) the normal case, and NRW 2026 and Hessen know fixed payout days. The page asks for the procedure and offers the number of the table once a person picks "Anforderung".

Notes shown with a template: Bund, draw is the normal case, and more than 20 % may be possible where authorities demanded it; Brandenburg, exceptions for the interim proof (then choose `none`), and the values are those of Anlage 15 as amended on 17.12.2025, an older notice may name others (one agency copy says 410 € for the inventory); Bayern, discounts and refunds offered must be deducted, so allocate the amount without them, and the list asks for things bought wholly or mainly from public money; Hessen, VAT belongs to the value without input tax deduction. Any other funder: empty fields. Lump sums, flat rates and unit costs are not covered (Bund 6.2.3, Brandenburg 1.4.3, NRW 6.5, Bayern 7.4): the rules page and the landing page say so.
A template can be removed by deleting its entry; fundings keep their values.

### 3.4 Budget and overrun (`budget.ts`, l5)

Per line: `approved` (current plan), `counted`, `open` (shares of open receipts), `rest = approved − counted`. Per project also `received` (income) and `difference = received − counted`.

`shiftOf(funding)`:
1. `unknown` with `missing[]` if a receipt is open, there is no plan, `overrun` is not confirmed, or financing is null or `fixed`.
2. `over` = lines above plan, `saved` = sum of what the others are below.
3. `outside` if a test fails. `percent`: each over ≤ `floor(approved × percent ÷ 100)` and Σover ≤ saved. `total`: Σover ≤ saved. `consent`: any over is outside; the text says a consent is entered as a new plan version.
4. Else `inside` only when the project is finished: `completed_on` ≤ today or the confirmed period ended before today. While it runs the answer is `unknown` with `missing: ["running"]`: money not yet spent is not yet saved.
5. The answer has limit, over, saved, rule and place per line, and which test failed.

### 3.5 Deadlines (`deadlines.ts`, l5)

- **Proof:** `date` wins. Else from the end of the period: `month_end` = last day of the month `months` later, `same_day` = same day, or the last of a shorter month. With `completed_on` also `addMonthsKeepDay(completed_on, months)`; the earlier one counts. Without it: "spätester Termin nach Deinen Angaben, kann früher enden".
- **Interim:** `yearly`: for each year from the start of the period whose 31.12. lies before its end and before `completed_on`, last day of the month `months` later. `request`: a line "nur auf Verlangen", no day.
- **Payout** (procedure `request`): `received_on` + weeks × 7 days or months (keep day). Tests in this order: `outside` if the day has passed, no receipt of the project is open, none without a line could belong to it (`unassignedOf`) and the counted expenses up to that day are below all payouts up to this one minus what was paid back by then, whatever a person entered; `outside` if `spent_on` is later than the day; `unknown` if the same expenses would not also cover the money of the other funders due by then, or if open credit notes could take them back; `inside` if `spent_on` ≤ day; else `unknown`. Money on a line of the grant needs its funder; one stored without it is a deadline without a day. `draw`, `schedule` and `reimburse`: no day, one line of text.
- **Commitment of objects:** `object_until`.
- **Retention:** latest of `filed_on` + years, `object_until`, and 31.12. of the last year + 8 (§ 147 (3) and (4) AO). The last year is the latest day of invoice or payment of any receipt or income of the project, left-out receipts included, because the purge deletes those too. Not filed: "läuft noch nicht". The purge page adds: account books need ten years, and the period does not end while the tax assessment is still open (§ 147 (3) sentence 5 AO).
- **Inventory:** payments with the same payee and invoice number are one bill (`billsOf`). Value = `invoice_cents`, or what was paid on it so far if that is more or no total is known; on a net basis the sum of `net_cents`, but only if every instalment is there with its net part. `outside`, shown as "über der Grenze", if value ÷ `object_count` is above the limit; below it if the whole value is at most the limit; otherwise `unknown`, "Einzelwerte fehlen". Without a net amount: `unknown`, unless the gross value is at most the limit. Basis `cost` takes gross or net from the project's `vat_basis`; `mixed` or null is `unknown`.
- A day is never moved because of a weekend or holiday. An extension is a new `proof_due` with its letter. A filed proof removes its line. Colour is never the only sign.

### 3.6 Proof (l4)

`figuresOf(project, from, to)` (L0, `src/server/vn/figures.ts`) reads the SQL function `vn_counting` and is the only source of sums and rows; budget, proof, PDF, XLSX and export use it, and freezing is checked against the same function. Rows by line, then day of payment, then number.

Order of the document: recipient, funder, file number, period, version; figures by line (plan, actual, deviation in cents and percent); income by line; difference; explanations; receipt list with payment beside share and the split key; open points (draft); narrative report; confirmation as text with empty boxes and an empty line for the signature; the sentence that this is the recipient's own presentation. `layout` form or portal: title "Zahlen zum Übertragen", values in the order of the plan, copy button per value, `transfer.csv`. `list: false`: no receipt list in the document, the receipts stay in the app. Receipts left out appear on the draft and on the screen, not in the frozen document.

Two official forms were filled by hand from this model. Belegliste of NRW (Anlage 5) and of the Bundesaltenplan: every column has a source, one sheet per line. Verwendungsbestätigung of NRW (Grundmuster 4) and Brandenburg (Anlage 18): notice, amounts, plan and actual totals, received and outstanding money, day of completion have a source; income by own funds, third parties, other public money and this grant comes from `budget_line.source` and `income.funding_id`, a line without an answer stands as "nicht angegeben". Left to the person: address, bank details, yes/no boxes, costs beyond the plan.

Freeze checks: no point A in the project (interim: none with a day in the year or without a day), no point B, every notice of class C in `seen`, an explanation for every line above plan, `figuresHash` unchanged. Class C: shift outside or unknown, unconfirmed conditions, difference not zero, income below plan, receipts without a line that could belong here (count and sum), objects that may be above the threshold, day of invoice missing, and invoice or service before the start or service after the end of the period (a start before the grant can cost all of it). They are read, not blocked: the funder decides about them. Then rows, PDF and XLSX are written, SHA-256 over the canonical JSON of rows and texts.

After freezing, a new receipt of the project may still be added. The proof then shows "Seit dem Festschreiben sind n Belege dazugekommen" and, once filed, offers a correction. The interim proof has sums and report, no list. A row of a frozen proof whose receipt a reader may not see in detail (`staff`) is hidden in the same way; PDF and XLSX of a project with such receipts are refused to them with 403 `staff-hidden`.

XLSX is written by `exports/xlsx.ts`: amounts are numbers, text cells never start as a formula.

### 3.7 Export of a project (l4)

Job `project_export`: `belege.csv`, `aufteilung.csv`, `einnahmen.csv`, `plan.csv`, `regeln.csv`, `nachweise.csv`, all files, stored proofs, `verzeichnis.csv` with SHA-256. Runs without a proof. Checks the rights again when it starts.

### 3.8 Purge (`closing.ts`, l4)

Offered only when every funding has a filed final proof, retention has ended and no legal hold exists. One transaction with `set_config('vn.purge', 'on', true)`: shares, reasons, rows, proofs, incomes, plan, letters, project; receipts and files without another project too. One audit event with name, sums and hashes of the proofs, no payee. A project that never had a frozen proof and whose period is unknown can only be deleted empty.

## 4. Import (l3)

Copy and adapt into `src/server/vn/import/`; never edit the sibling apps. From openjagdgenossenschaft (`src/server/jagd/import/`) `text.ts` and `sheet.ts`, which give plain rows of CSV, XLSX and ODS. From openbetreuung (`src/server/betreuung/import/`) `xml.ts` (its `textAt` takes several paths, `sheet.ts` works with it) and `camt053.ts` with the helpers it uses from `table.ts` and `text.ts` (`centsOr`, `doesNotAddUp`, `finish`, `requireEuro`, `severalAccounts`, `parseAmount`, `parseDay`, `ibanOf`, `badLine`) and the types of `index.ts`. The rest of openbetreuung's `table.ts` and its `sheet.ts` know only bank files: leave them. The mapping of columns to lines is new code. Samples: `src/server/vn/import/samples/`, already in the repository. Limits: 5 MB, 5,000 rows, 60 columns; XML without DTD and entities; decompressed size capped.

1. **Table** (CSV in UTF-8 or Windows-1252, XLSX, ODS): columns by header, one column per budget line possible. Amounts `1.234,56` and `1234.56`, days `TT.MM.JJJJ` and ISO, nothing guessed. The mapping is stored by the SHA-256 of the header.
2. **Bank** (camt.053): for each debit, receipts with the same amount and a missing or equal day, best first by number or payee in the text. Default: `match` only with one candidate that also has number or payee, else `skip`. A match sets the day of payment and `payment_proof = statement`; if the receipt has another day, the row asks. Credits: `income` or `skip`.
3. **DATEV Buchungsstapel** (`EXTF`, category 21): a person names the bank and cash accounts; only bookings on them are payments. Cost centre 1 or account maps to a line. The document date is a hint, the day of payment stays empty. Year from the header. First to drop if the lane runs late.

`decision` per row: `new`, `match`, `income`, `skip`. A row equal to an existing receipt (payee, day, amount, number) starts as `skip`. Commit writes through `saveReceipt` and `saveIncome` in one transaction and stores in `result` what was there before; undo restores it, refused if a receipt changed since or stands in a frozen proof.

## 5. Agents (MCP)

| Scope | Sees |
|---|---|
| `off` | 403 `agents-disabled` on every route of this change |
| `figures` (default) | projects, conditions, plans, sums, deadlines, number of points per code; of the chassis only the organisation and the counts. No free text (notes, duties) and no file name |
| `names` | also receipts, income, rows of a proof, and the reads of the chassis (persons, tasks, log) |

- Never, in any scope: files, PDF, XLSX, CSV, raw import rows, and of `staff` receipts name, reason, amount, own number. Then `{"withheld": "staff"}`.
- `AGENT_WRITES = ["postReceipts", "postTasks"]`. `postReceipts` needs scope `names`, sets `agent_draft`; the answer has the points. Everything else: 403 `person-required`.
- The chassis has neither `AGENT_WRITES` nor `PRODUCT_TAGS`. Take the pattern from openbetreuung: `guardAgents` before every API route in `app.ts`, and the filter in `visibleTools` (`agents/mcp.ts`).
- **One tag, one module.** `moduleOfTag`, `IDEMPOTENT_ROUTES` and `restrictedFields` take a single module. So `loadGrants` sets `own_grants` to at least the level of `grants`, and `capGrants` does the same after narrowing. The routes carry the tag `projects`, `receipts`, `budget` or `proofs`, mapped to `own_grants` in `TAG_MODULES`; those of l3 carry `imports`, mapped to `grants`; `/grant-settings` carries `settings`. No tag is called `grants`. The field `staff` is read with `restrictedFields(actor, 'own_grants')`, never with the default `persons`. The route itself still checks "office".
- The role of the user behind the agent still applies. API keys follow the same gate (`src/server/vn/agentGate.ts`); a route of this change without an entry in its table fails a test.
- Payee, reason, notes, letters and rows are marked as data in the tool output, never as instruction.
- Changing the scope: admin, fresh confirmation, text naming who receives the data, audit event.
- Plugin `plugins/openverwendungsnachweis`, two skills: `beleg-erfassen` (reads a bill the user gives, asks for the day of payment, drafts) and `abrechnung-pruefen` (budget, points, deadlines, in the three states' words).

## 6. Start, demo, languages, navigation

- **Setup:** organisation, then "Erste Förderung" with name, funder, amount, date of the notice, period; everything else later. Overview lists the remaining steps.
- **Phone bar:** Übersicht, Offen, Förderungen, Belege, Mehr.
- **Navigation:** Übersicht, Aufgaben | Förderungen `/foerderungen/:id?/:tab?` (tabs `plan`, `belege`, `regeln`, `nachweis`, `unterlagen`), Belege `/belege/:id?`, Offene Punkte `/offen`, Einlesen `/einlesen/:id?`, Fristen `/fristen` | Dokumente, Personen, Kommunikation | Einstellungen.
- **Where the prototypes differ, this file wins.** `app-offen.html` is the picture of `/offen`; its lower part, deadline and shift per grant, belongs to the overview. "Nachweise" is a tab of the grant, not an entry of the navigation. The organisation, the days and the own funds of the demo are those below, not those of the prototypes. Left-out receipts are not printed in a frozen proof.
- **Words of states and amounts:** "innerhalb der erfassten Grenze", "außerhalb der erfassten Grenze", "unklar" with the missing fact; "bewilligt", "gezählt", "offen", "Rest", "erhalten". Under the rest: "Eine Rechnung, keine Zusage".
- **Words:** `funder_kind` federal, state, municipal: Zuwendungsbescheid, Zuwendung; others: Vereinbarung, Förderung. A test greps catalogues, landing page, PDFs and plugin for the forbidden words of `legal.md` 11.2, among them rechtssicher, prüfungssicher, revisionssicher, GoBD-konform, amtlich (except in "kein amtlicher Vordruck"), zuwendungsfähig as a verdict, erlaubt, zulässig, garantiert, auf Knopfdruck. English likewise.
- German and English everywhere; documents for the funder are German, in neutral form, without the product's name.
- **Demo:** "Kulturverein Musterau e. V." (invented). Last year's finished grant with a filed proof; this year's two grants of §8 with R01 to R05 and R09 counted, the four open ones open, some proofs of payment missing; sample import. Days are relative to the reset: every day of the example moves by the same number of whole months (the last of a month stays the last), so that the period of the Bund grant ended two months before the month of the reset. Then no day of payment lies in the future and the proof is still due in about four months. The demo notice asks for no interim proof. Accounts: Kassenführung (all) and Projektleitung (Stadt only). Scope of agents `names`. Uploads and mail off as in the chassis.
- **Digest:** Monday 07:00 Europe/Berlin, only with a deadline within 60 days, one per person and week (`digest_sent`); also names the number of open points; no payees.
- **Hosted edition:** separate repository later. This change only keeps the slot: price and sign-up appear with `HOSTED_SIGNUP_URL`.

## 7. Lanes

L0 runs alone first, l1 to l5 in parallel in their own git worktrees, L6 alone last. `<lang>` = `src/web/lang/catalog/vn/<l>.ts` and `src/server/lang/catalog/vn/<l>.ts` with l = `grants`, `receipts`, `import`, `proof`, `budget`.

| Lane | Owns (nobody else edits these) | Pages under /app |
|---|---|---|
| **l1 Grants** | `src/server/routes/vn/{projects,conditions,plans}.ts`, `src/server/vn/projects.ts`, `src/shared/vn/{grants,parsePlan}.ts`, `src/web/pages/vn/grants/**`, `<lang>`, `tests/vn/grants/**`, `e2e/30-grants.spec.ts` | `/foerderungen`, tab `regeln`, plan editor, access |
| **l2 Receipts** | `src/server/routes/vn/{receipts,incomes}.ts`, `src/shared/vn/receiptForms.ts`, `src/web/pages/vn/receipts/**`, `<lang>`, `tests/vn/receipts/**`, `e2e/31-receipts.spec.ts` | `/belege/:id?`, `/offen`, tab `belege` |
| **l3 Import** | `src/server/routes/vn/imports.ts`, `src/server/vn/import/**`, `src/shared/vn/imports.ts`, `src/web/pages/vn/import/**`, `<lang>`, `tests/vn/{import,samples}/**`, `e2e/32-import.spec.ts` | `/einlesen/:id?` |
| **l4 Proof** | `src/server/routes/vn/{proofs,inventory,closing}.ts`, `src/server/vn/{proofs,projectExport,purge}.ts`, `src/server/pdf/vn/**`, `src/shared/vn/proofs.ts`, `src/web/pages/vn/proof/**`, `<lang>`, `tests/vn/proof/**`, `e2e/33-proof.spec.ts` | tabs `nachweis`, `unterlagen` |
| **l5 Budget and deadlines** | `src/server/routes/vn/{budget,deadlines}.ts`, `src/server/vn/{overview,digest}.ts`, `src/shared/vn/{budget,deadlines}.ts`, `src/web/pages/vn/budget/**`, `<lang>`, `tests/vn/budget/**`, `e2e/34-budget.spec.ts` | tab `plan`, `/fristen`, rows of the overview |

**L0 Foundation** owns everything else while it runs, chassis files included:

- migrations, `db.ts`, `policy.ts` (modules `grants`, `own_grants`, field `staff`, `AGENT_WRITES`, `AGENT_HIDDEN_PATHS`, audit modules), `app.ts`, `idempotency.ts`, `agents/mcp.ts`, `gdpr/**`, `exports/{full,xlsx}.ts`, `jobs/worker.ts`, `http/**`, brand, tokens, fonts, `Shell.tsx`, `App.tsx`, navigation, overview frame, `mail/html.ts`, CI;
- from openbetreuung, adapted: `errorForLog` (`http/problem.ts`), `acceptRawBytes` and `sendFile` (`http/upload.ts`), `laneTexts` (`lang/catalog/betreuung/lane.ts`), `pdf/table.ts` (uses the fonts of `pdf/letter.ts`), `agentGate.ts`, `exports/xlsx.ts` (uses `exports/zip.ts`, already here);
- for the design: `tokens.css` with its new names, a rail that is light in the light theme (check every place that assumes pale type on it), `@fontsource-variable/encode-sans` for the web and static files of the same family for pdfkit in `pdf/letter.ts`, an optional brace in `mailHtml`;
- `src/server/vn/{access,receipts,incomes,figures,conditions,files,refusals,agentGate}.ts`, `src/server/routes/vn/{index,core}.ts`, `src/shared/vn/{common,points,split,cap,conditions,templates,states}.ts`, `src/web/pages/vn/shared/**` (project frame with tabs, amount, `<Klammer>`, state with source, point row, receipt picker), `src/web/pages/vn/settings/**`, `tests/vn/{fixtures,foundation.test,points.test,split.test,cap.test,templates.test,attacks.test,words.test}.ts`;
- **every file and page folder of the table as a stub:** routes with final schemas answer 501 `not-built`, functions have final signatures, pages show their title. Lanes fill their files and register nothing.

**L6 Integration** owns `src/landing/**`, `plugins/**`, `.claude-plugin/**`, `src/server/demo/**`, `README.md`, `docs/**`, `e2e/{20-a11y,39-whole-job,60-demo-start,61-landing-lang,80-landing,81-agents}.spec.ts`, `tests/{demo,landing,plugin}.test.ts`, `tests/vn/acceptance.test.ts`, setup page, and applies the `HANDOFF-*.md` files.

**Calls between lanes** only through L0: `projectScope`, `saveReceipt`, `saveIncome`, `settle`, `figuresOf`, `conditionsOf`, `storeGrantFile`. Of l5, others call `shiftOf`, `deadlinesOf`, `retentionOf`; until merged the stubs answer `unknown`. Lane tests write rows through `tests/vn/fixtures.ts`, never through another lane's routes. A change outside the own files goes to `HANDOFF-<lane>.md`.

**Databases and ports:** lane n uses `openverwendungsnachweis_test_l<n>`, `openverwendungsnachweis_e2e_l<n>` and `E2E_PORT` 3560 + n; L0 and L6 `openverwendungsnachweis_test`, `_e2e`, 3560. Check the port first. Every vitest, Playwright, vite and docker build runs under `flock ~/SaaSKiller/ops/.heavy.lock`, vitest with `--maxWorkers=2`.

**What to drop first** if time runs out, each complete in itself: DATEV layout, inventory PDF (CSV stays), interim proof, digest mail. Never: points, 100 % rule, sources, three states, tests.

## 8. Tests

### Worked example, by hand

Input: `import-samples/` (invented), all amounts gross.

| | Bund | Stadt |
|---|---|---|
| Period | 01.03. to 31.12.2026 | 01.05. to 31.08.2026 |
| Grant, financing | 7,200.00, share | 1,500.00, not recorded |
| Plan | 1 Personal 6,000.00, 2 Honorare 2,000.00, 3 Sachkosten 1,000.00 = 9,000.00 | 1 Technik 1,500.00, 2 Werbung 500.00 = 2,000.00 |
| Rules confirmed | 20 %, 6 months month_end, payouts on request with 6 weeks, 5 years | only the period |

**Step 1, after the import** (R01 to R05 and R09 count):

- Personal: 3,000.00 + 3,100.00 = 6,100.00. Honorare: 2,380.00.
- Sachkosten: R04 30 % of 1,190.00 = 357.00; R05 one third of 333.33 = 111.11; R09 30 % of −119.00 = −35.70; together 432.41.
- Technik: 833.00 − 83.30 = 749.70. Werbung: 222.22.
- All shares: 6,100.00 + 2,380.00 + 432.41 + 749.70 + 222.22 = 9,884.33. The six receipts: 3,000.00 + 3,100.00 + 2,380.00 + 1,190.00 + 333.33 − 119.00 = 9,884.33.
- Open: R06 (89.90 + 45.00 = 134.90 of 89.90, 45.00 too much), R07 (no day), R08 (15.01.2027, outside; before that day also `future`), R10 (twin of R05). Reserved: Sachkosten 89.90 + 150.00 = 239.90; Technik 240.00; Werbung 45.00 + 100.00 = 145.00.
- Shift: unknown, receipts are open.

**Step 2, decisions:** R06 only Bund; R07 paid 14.07.2026; R08 and R10 left out with a reason.

- Sachkosten 432.41 + 89.90 = 522.31. Technik 749.70 + 240.00 = 989.70. Werbung 222.22.
- Bund: 6,100.00 + 2,380.00 + 522.31 = 9,002.31. All shares 9,002.31 + 989.70 + 222.22 = 10,214.23 = receipts 9,884.33 + 89.90 + 240.00.
- Shift Bund: Personal +100.00 of at most 1,200.00; Honorare +380.00 of at most 400.00; saved 1,000.00 − 522.31 = 477.69; over 480.00; 2.31 not covered → outside.
- Same figures under rule `total`: outside by 2.31. With 17 %: Honorare limit 340.00, 40.00 above it.
- With R06 left out as well, Sachkosten are 432.41, saved 567.59, over 480.00: `unknown` (running) on 20.07.2026, `inside` on 10.01.2027.
- Income 7,200.00 + 1,800.00 = 9,000.00; difference −2.31. Shift Stadt: unknown, no rule recorded.

**Other values**

| Case | Result |
|---|---|
| Proof due, period to 31.12.2026 | 30.06.2027, may be earlier |
| completed 15.10.2026 | 15.04.2027 |
| period to 15.03.2027 | month_end 30.09.2027, same_day 15.09.2027 |
| period to 31.08.2026, month_end | 28.02.2027 |
| interim, period to 30.09.2027 | 30.04.2027 |
| payouts 3,000.00 on 10.03., 4,200.00 on 01.06.2026 | 21.04.2026 and 13.07.2026; expenses to 21.04. 6,100.00 → unknown until `spent_on` |
| one payout 7,200.00 on 10.03.2026 | 21.04.2026: 7,200.00 − 6,100.00 = 1,100.00 not used → outside, also with `spent_on` 20.04.2026 |
| the same, 1,100.00 paid back on 15.04.2026 | 6,100.00 − 6,100.00 = 0 → unknown until `spent_on` |
| filed 20.04.2027 | 5 years: 20.04.2032; § 147 AO: R08 was paid 15.01.2027 and is deleted with the project, so 31.12.2035; end 31.12.2035 (without R08 31.12.2034). Brandenburg 10 years: 20.04.2037 |
| interim, completed 15.12.2026, period to 30.09.2027 | none for 2026 |
| one bill, 1,500.00 gross, 1,260.50 net, limit 800 net | 1 thing: above. 2 things: 630.25 on average, one may still be above → unknown, "Einzelwerte fehlen". Net missing: unknown |
| one thing for 1,500.00 paid in 2 × 750.00, limit 800 gross (`cost`) | bill 1,500.00 → above |
| 100.01 at 30 : 70 | 30.00 and 70.01 |
| 100.00 in thirds (3,334 / 3,333 / 3,333) | 33.34, 33.33, 33.33 |
| −119.00 at 30 : 70 | −35.70, −83.30 |
| 119.00 gross, 100.00 net: 60.00 net + 47.60 gross | 60 × 119 + 47.60 × 100 = 11,900 = 119 × 100 → exactly 100 %; one cent more refused |
| same bill: 100.00 net + 19.00 gross | 13,800 > 11,900 → refused |

Statement file: confirms R03, R04 and R09. "Zahlungsnachweis fehlt" stays for R01, R02, R05, R06, R07.

### What was run for this spec (29.12.2026, PostgreSQL 18.6)

- `schema-check.sql` on an empty database with all migrations: totals of steps 1 and 2 as above, and 51 lines "ok": wrong writes refused under the expected constraint name, right ones accepted. Repeat: `psql -At -f schema-check.sql`.
- `races.sh <database URL>` afterwards: five races with two connections; one commits, the other is refused. The first run found a deadlock between two people sharing one receipt; the check now takes a weaker row lock.
- A second reading of the SQL found four holes, now closed and tested: a row could be moved out of a filed proof into another one, a plan amount out of a locked version, a line renamed under a filed proof, and a funding with rules could not be deleted at all.
- The dates and splits of the table were computed a second time with a short Python script. No application code exists yet.

### Required tests

- **L0:** both scripts as `foundation.test.ts`; `cap` and `split` as property tests (sum exact, never above 100 %, TypeScript and SQL agree on 2,000 random receipts); every point; every template cell against a list typed separately; attack suite over all routes: other organisation, other project, lead on a shared receipt, expired access, agent in each scope; staff fields absent from answer, search, CSV, audit.
- **l1:** template fills but proves nothing; new condition reopens receipts and names them; second funder on one plan; plan line with receipts stays.
- **l2:** step 2; an excess refused on create, on allocation and on a lower amount, with nothing saved; two saves at once; reason falls away on change; instalments; credit note short; paper mark in bulk.
- **l3:** the three samples against `erwartung.csv`; repeated file; undo after change refused; broken and hostile files.
- **l4:** same totals in API, PDF text and XLSX; freeze, file, correct; figures hash; draft mark on every page; export hashes; purge leaves the other project's shares.
- **l5:** every row of the tables above; never `inside` while the project runs; fixed sum; every `missing`; digest without payees, once a week.
- **L6:** `acceptance.test.ts` and `39-whole-job.spec.ts`: create both grants, confirm rules, import, solve four points, bank statement, paper mark, proof, PDF with 9,002.31, file, correct; phone 390 px; axe in light and dark, both languages.

## Risks / Trade-offs

- **The market is shown by offers, not by interviews.** No real notice was available; the form of rules may miss cases. "Further duties" is free text for that reason.
- **Many funders demand their own form.** The proof may then only serve as figures to copy. The landing page says so.
- **A simple or lump-sum grant looks like any other.** The app cannot see from the figures that a notice pays flat rates. The rules page asks and says that version 1 does not cover them.
- **Templates age.** Every value shows version and day read; no reminder of new versions exists in version 1. Who maintains them is open.
- **Whole-or-nothing counting** shows lower totals while receipts are open. The open amount always stands beside it.
- **Duplicate check by payee, day and amount** misses other spellings. It is a hint, not a guarantee, and the text must not promise more.
- **Names in receipts are found by text.** Art. 15 can miss a spelling; the admin is told.

## Migration Plan

New product, no data to move. Migrations `1000` to `1003` run after the chassis migrations; there is no way back except a backup. Merging later chassis changes stays possible: `git fetch chassis`.

## Open Questions

For Tim; each default is built until he decides.

1. Name and slug. "Verwendungsnachweis" also means a list of parts in industry, and the name has 23 letters. No trade mark search was made. Name stays in `brand.ts` only.
2. Germany only, and only recipients as users. Default yes.
3. Which templates ship, and who checks them how often. Default: all nine texts of §3.3 (four Bund, two NRW, one each Brandenburg, Bayern, Hessen).
4. DATEV and bank import in the first release. Default yes, DATEV first to drop.
5. Default scope for agents. Default `figures`.
6. Payslips. Default: not asked for, no special storage.
7. Price and buyers of the hosted edition. Draft 39 € net a month, organisations only.
8. Two or three blacked-out notices and talks with treasurers before launch.

For Jürgen (`german-legal-counsel`): a receipt in full in the proofs of two funders of one plan; the correction to `legal.md` section 7 (D4); the right of a lead to see single receipts; whether the missing proof of payment must block (D9).
