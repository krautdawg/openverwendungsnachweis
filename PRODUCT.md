# Product

<!-- impeccable:product-schema 1 -->

Facts come from `research/openverwendungsnachweis/product.md`, `research/openverwendungsnachweis/legal.md` and `research/openverwendungsnachweis/competition/`. No interview was possible in this run. Inferred points are marked.

## Platform

web

## Users

- **Volunteer treasurer** with one to three grants (primary): evenings and weekends (inferred), laptop, phone for a photo of a receipt (inferred). Needs: what counts, what is missing, a proof that does not come back.
- **Project lead or office manager** in a small organisation: several grants, shared costs, salaries.
- **Board member who signs:** sees what is unclear before signing.
- **Accountant or tax adviser:** supplies a file, types nothing.
- **Auditor** (own or the funder's), read-only: goes from a total to a receipt.

## Product Purpose

OpenVerwendungsnachweis (working name) keeps each grant with its approved plan and conditions, assigns receipts and income to it, shows what is left per budget line, and produces the proof of use with numerical statement and list of receipts. Success: every total opens down to its receipts, and no receipt counts for more than was paid, across all grants.

## Positioning

Open source (AGPL-3.0-only), self-hostable, German and English. Fair claim from `research/openverwendungsnachweis/product.md`: "We found no licensed open-source app that lets a German association manage grants from different funders and produce the proof." Not fair: "There is none." The closest competitor is FörderFlow, in its pilot phase.

## Operating Context

- Grant rules differ by funder and change several times a year. The individual notice comes first.
- Many funders want their own form or portal; then people copy the figures across.
- Bookkeeping stays in another program or in Excel.
- Work comes in bursts: some start two weeks before the deadline with one file.
- Mistakes can mean repayment, so readers are tense and check twice (inferred).

## Capabilities and Constraints

- Built on the suite chassis (Fastify, React, Vite, plain CSS with tokens). Brand lives in `tokens.css` and `brand.ts`.
- Whole cents. The parts of a receipt never exceed its amount; the database enforces it, the screen only shows it early.
- Three statements and no fourth: inside the recorded limit, unclear with the missing fact, outside the recorded limit. An unconfirmed template value gives "unclear".
- Open points cannot be hidden, only solved or decided with a reason.
- A finished proof is frozen. A correction makes a new version. Open points are printed on a draft.
- Freezing and deciding need a person, also through MCP. Agents read grants, lines and totals; names and files are off by default.
- Second factor optional and strongly encouraged. Demo with invented people. Hosted edition in a private fork.
- Not in version 1: search for grants, bookkeeping, members, official forms, sending to portals, EU programmes, building projects, institutional funding, interest, legal or tax advice.
- Fonts self-hosted, no external requests. Light and dark theme; print and PDF always light.

## Brand Commitments

- Own identity: not the KI Katapult house style, not a sister app.
- Signature: the brace.
- Independent open-source project of KI Katapult. No coat of arms, no authority letterhead, no look-alike of an official form.

## Evidence on Hand

None: no customers, quotes, figures or endorsements. Do not invent any. All people, grants and amounts in the prototypes come from `src/server/vn/import/samples/` or are invented, and the pages say so.

## Product Principles

1. The total and its receipts are always on the same screen.
2. One receipt, one amount, however many grants share it.
3. Say what is missing before saying what is left.
4. Every limit shows where it stands in the notice.
5. Useful on the first evening, with one Excel file.

## Accessibility & Inclusion

WCAG 2.1 AA is the minimum, 2.2 AA the aim. 16 px text, 48 px controls (44 px in navigation), visible focus, no state by colour alone, reduced motion respected, both languages complete, names with any Latin accent.
