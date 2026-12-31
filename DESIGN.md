---
name: OpenVerwendungsnachweis
description: Fördermittel abrechnen, jede Summe bis zum Beleg
colors:
  highlighter: "#dbe64c"
  highlighter-raised: "#ebf38f"
  rail-ink-muted: "#434914"
  ground: "#f2f4f1"
  sheet: "#fdfefc"
  sunk: "#e4e8e2"
  ink: "#171b16"
  ink-secondary: "#444b42"
  ink-meta: "#5a6257"
  hairline: "#d0d6cd"
  control-border: "#79826f"
  blue: "#1d46c9"
  blue-hover: "#15359c"
  blue-ink: "#fdfefc"
  blue-soft: "#e2e8fb"
  unclear-brown: "#8a4600"
  unclear-soft: "#fbe8d3"
  outside-red: "#b01f2e"
  outside-soft: "#fae1e3"
  done-green: "#2f6b45"
  done-soft: "#deeee3"
  demo-blue-grey: "#cfd6ea"
  dark-rail: "#333a12"
  dark-rail-ink: "#f2f7c4"
  dark-field: "#262c0c"
  dark-field-ink: "#e6ef77"
  dark-ground: "#111411"
  dark-sheet: "#1a1f1a"
  dark-ink: "#ecf0e9"
  dark-blue: "#a9bcff"
  dark-blue-ink: "#0f1c52"
  dark-unclear: "#f4b36a"
typography:
  display:
    fontFamily: "Encode Sans Variable, Encode Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(2.875rem, 7.5vw, 6.125rem)"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Encode Sans Variable, Encode Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(1.875rem, 1.35rem + 2.2vw, 2.75rem)"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.025em"
  amount:
    fontFamily: "Encode Sans Variable, Encode Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Encode Sans Variable, Encode Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Encode Sans Variable, Encode Sans, Segoe UI, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  base: "6px"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
  s-8: "64px"
components:
  button:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    height: "48px"
    padding: "4px 24px"
  button-primary:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.blue-ink}"
    rounded: "{rounded.base}"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.blue-hover}"
  input:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    height: "48px"
---

# Design System: OpenVerwendungsnachweis (working name)

## Overview

**Creative North Star: "Die Klammer" (the brace)**

The point touches the whole, the arms hold the parts. A total holds its receipts; a receipt holds its shares. The brace closes only when the parts add up to the whole, to the cent.

**Key characteristics**
- Amounts and braces are the picture. No photographs, no charts, no tiles, no rings.
- One typeface with a width axis: normal for reading, narrow for heads and figures.
- Highlighter is the place you are in, blue can be pressed, brown means a fact is missing. Everything else is ink on a pale page.
- Rows and lines, no cards.

## Colors

### Surfaces
- **Ground** (#f2f4f1), **sheet** (#fdfefc) for inputs and buttons, **sunk** (#e4e8e2) for hover, wells and skeletons.
- **Highlighter** (`--rail`, `--feld` #dbe64c): navigation, phone bars, mail header, first and last field of the landing page. Ink on it 12.8:1, muted 7.0:1, blue 5.5:1. Never used for a state.
- **Band** (`--band`): ink ground with pale type, once on the landing page.

### Ink
- **Ink** (#171b16): 15.7:1 on ground. **Secondary** (#444b42): 8.1:1. **Meta** (#5a6257): 5.7:1. **Control border** (#79826f): 3.6:1 on ground.
- **The brace** (`--klammer`) is ink by day and highlighter by night.

### Meaning
- **Blue** (#1d46c9): primary button, links, focus; 6.8:1 on ground, its text 7.4:1. One filled button per screen.
- **Brown** (`--warn` #8a4600, 6.4:1): unclear. Always with the word or the missing fact.
- **Red** (`--danger` #b01f2e, 6.1:1): outside a recorded limit, final deletion, failed save. Never for a credit note: a negative amount is ink with a minus sign.
- **Green** (`--ok` #2f6b45, 5.7:1): finished work only, such as "Fassung 1 festgeschrieben" or a completed import. **Never for a cost, a budget shift, a rest or a deadline.** "Within the recorded limit" is set in plain ink.
- **Blue-grey:** the demo banner and nothing else.

### Dark theme
Its own palette, not an inversion. Ground #111411, sheet #1a1f1a, navigation olive #333a12, landing field #262c0c with highlighter type (11.7:1). Ink 16.0:1, meta 7.7:1, blue becomes #a9bcff (10.0:1) with dark text (8.6:1), brown becomes #f4b36a (10.1:1). The bright area of the day turns into the bright line of the night: the brace. Receipt pictures, QR codes and the signature field stay a white plate.

All figures come from `node docs/design/contrast.mjs` (rounded down). It checks the pairs of the chassis `tokens.test.ts` plus this product's own. All pass in both themes; the lowest text pair is 5.1:1 (meta on sunk), the lowest edge 3.6:1 (control border on ground).

**How it switches.** Each colour is `light-dark(light, dark)`. The system decides, `data-theme="light|dark"` on `<html>` overrides. Print and PDF are always light; e-mails follow the reader's mail program.

## Typography

One family: **Encode Sans** (variable, weight 100 to 900, width 75 to 125 %). SIL Open Font License 1.1, self-hosted through `@fontsource-variable/encode-sans` 6.0.2, import `standard.css`. Files (Latin, Latin Extended) and licence are in `docs/design/fonts/`. None of the twelve measured products and no sister app uses it.

- **Why this one:** clear figures, all the same width with `tabular-nums`, and a narrow cut that lets "Verwendungsnachweis" and "Bewilligungszeitraum" fit without hyphens.
- **Width:** 100 % for running text, `--eng` (87 %) for heads, buttons and every amount (class `.z`).
- **Weights:** 400 and 700, nothing else.
- **Scale:** page title 30 to 44 px, section head and totals 24, row head 19, text 16, dense tables 15, meta and table heads 14. Landing: headline 46 to 98, section heads 34 to 56, totals 44 to 76.
- **Amounts:** German format with two decimals, right-aligned in columns, true minus sign (U+2212), "€" only at the total, not in every row. In English "€9,002.31".
- Heads: one colour, sentence case, no label above. Prose up to 65ch.

## The brace

CSS class `.klammer` in `docs/design/prototypes/base.css` (masks, so any height works and the colour is a token). For paper: `klammerPfad(h, k, p)` in `docs/design/prototypes/klammer.mjs`, one filled path that pdfkit accepts as well.

| Form | Class | Used for |
|---|---|---|
| standing, point left | `.klammer` | total and its receipts, receipt and its parts |
| open | `.offen` | a part is unclear, too much, or not assigned; the second arm is dashed and has no end |
| closing, point right | `.zu` | end of the landing page only |
| lying, point up | `.liegt`; `.dreht` at 760 px or less, `.frueh` at 960 px or less | phones and small tablets: whole above, parts below |

- **`--k`** is the width: 24 px in a grant, 32 to 40 px for one receipt, up to 64 px on the landing page, 16 px on paper. Use multiples of 8, so that its line (one eighth of the width) falls on whole pixels. The brace needs a height of 3.5 times `--k`, the open one 6 times, so that at least two dashes show.
- **`--p`** places the point, 0 to 1. Default is the middle. With more than about eight rows it moves up to the line of the total, so the total stays in view.
- **Closed is a computed fact:** `sum(parts) = whole` in cents and nothing in it is open. A brace is never drawn closed from hope, a rounding or a missing value.
- **Never decoration.** No brace around a menu, a quote or a heading. If there is no whole and no parts, there is no brace.
- **At most two levels in the app,** three only in the hero.
- **Read aloud:** the brace is `aria-hidden`. The words carry it: "zählt nicht: zu viel zugeordnet", "45,00 € zu viel".
- **Without colour:** closed and open differ in shape, so a grey printer is enough.
- **Motion:** none. When a sum closes, the brace closes at once.

**Logo.** A brace and three amounts. `docs/design/logo.svg` follows the system theme, `favicon.svg` stands on highlighter, `docs/design/prototypes/logo-mail.png` is the 108 px version.

## Layout

8 px grid with a 4 px half step. App: 248 px navigation, work area up to 1240 px. **Below 1101 px** a top bar and a 64 px tab bar with five entries (Übersicht, Offen, Förderungen, Belege, Mehr). At 760 px and less the brace lies down and rows stack.

Landing container 1288 px; coloured fields run edge to edge.

## Elevation & Depth

Flat. Shadows only for things that float (sheet, menus) and under the picture of the printed page.

## Shapes

6 px corners on controls. Rows 1 px, totals on paper 3 px. No pills, no coloured side stripes, no cards.

## Components

Shown in `docs/design/prototypes/`; states in `docs/design/prototypes/app-bausteine.html`.

- **Offene Punkte** (`app-offen.html`), page `/offen`; the overview uses the same rows and starts with what is due: the title counts them, the sentence below adds up counted, open and all receipts. One open brace around the list. Each row: receipt, the missing fact in brown, the amount, one button named after what to do. Then, per grant, deadline and budget shift with their missing facts.
- **Grant** (`app-foerderung.html`): approved, counted, rest, open. Under the rest stands "Eine Rechnung, keine Zusage". Then the plan, one brace per line. Receipts that do not count stand last, in grey figures with the reason. Then the limits with page, number and version of the text; a template value that nobody has compared with the notice gives "unklar".
- **Receipt** (`app-beleg.html`): the split. Sum and brace follow each keystroke. Too much: the form stays, the cursor goes to the field, nothing is saved. Too little: the open rest is named and may be saved, but the receipt is an open point.
- **Statement** (`.aussagen`, `.drei`): "Innerhalb der erfassten Grenze" in ink, "Unklar" in brown, "Außerhalb der erfassten Grenze" in red, each with a reason. There is no fourth.
- **Deadline:** always "Spätestens …" plus what could make it earlier. No countdown, no tick.
- **Fields:** label above, help below, 48 px. An error says what is wrong and that nothing was saved.
- **Empty, loading, offline, frozen:** a heading that says what is the case, and one action where there is one.
- **Tables on phones** become blocks with the column name above the value. Receipts keep number, day, purpose, amount in one row.

## PDF

A4, always light, black print. Sample: `docs/design/prototypes/nachweis-beispiel.pdf`, two pages.

- **Page 1:** sender, "Verwendungsnachweis", notice, reference number, period, date of freezing. Expenses by plan line, each with approved, deviation, counted, brace and receipts. Total. Income by source. Explanation of deviations and decisions. Place, date, signature.
- **Page 2:** list of receipts, grouped by plan line and ordered by payment date: number, payment, invoice, payee and purpose, amount of the receipt, amount counted here. A shared receipt names the other share and the key. The last line repeats the total of page 1. A draft also lists what was left out, and why; the frozen document does not.
- **Up to eight receipts per line** stand in the brace on page 1. With more, the brace holds one row, "14 Belege, Seite 2 und 3", and the list carries the detail.
- **Text** 14 px (about 10.5 pt), notes 12.5 px, footer 12 px. Room for a pen above the signature.
- **Every page** carries "Eigene Darstellung des Zuwendungsempfängers, kein amtlicher Vordruck", the version and the page number. No coat of arms, no authority letterhead.
- **A draft** says "Entwurf" in the title and lists the open points before the signature; the braces concerned stay open.
- **Confirmation wording** depends on the funder's text (`research/openverwendungsnachweis/legal.md`, 6.2). It is not in the sample; the app prints it from the recorded conditions and leaves it unsigned.
- Interim proof, inventory list and drafts use the same head, foot and tables. The interim proof has no list of receipts, so its lines have no brace.

## E-Mails

One frame for every mail the app or the hosted edition sends: sign-in, invitation, password, reminder, frozen proof, trial, invoice, feedback. The sample is `docs/design/prototypes/mail-offen.{de,en}.html` with `.txt`.

- **Frame.** Highlighter bar with logo and name, white sheet, at most 600 px wide, 8 px margin at 360 px. Tables only, colours inline, dark values in one media query. Only the logo is an image, and the mail works without it.
- **The brace** is the one optional field of the frame: whole, label, parts, open or closed. It is made of table borders. Where rounded corners are missing (Outlook) it turns into a square bracket and still reads. Mails about open points or a frozen proof have it; sign-in, invitation, password, trial and feedback mails do not. An invoice of the hosted edition may use it for its items.
- **Type.** Encode Sans is named first, but mail programs will mostly show Segoe UI, Roboto or Arial. Text 17 px, notes 15 px, title 26 px.
- **Order.** Subject as title, greeting, one sentence why, the brace, deadlines with what is missing, one button, the same address as text, who sends it.
- **Postcard rule.** Receipt numbers, the missing fact and totals may appear. Never: payees, names of employees, purposes, files, bank details.
- **Tone.** "Du" and first name. No pressure, no praise, no countdown. A deadline is always "spätestens" and never "sicher".
- **Both parts say the same.** The plain-text part lists the receipts line by line. German and English are both complete.
- **Dark.** Set for programs that support `prefers-color-scheme`. Others may recolour the mail, so no meaning hangs on colour.

## For the builder

- Paths `research/…` are in the suite folder, not in this repository. Where the prototypes differ in navigation, demo names or printed lists, `design.md` section 6 of the change `openverwendungsnachweis-core` wins.
- `docs/design/tokens.css` replaces `src/web/styles/tokens.css`: every chassis name is there. New names: `--klammer`, `--feld`, `--feld-ink`, `--band`, `--band-ink`, `--eng`. Set `BRAND.themeColor` to `#dbe64c` and `themeColorDark` to `#333a12`. Install `@fontsource-variable/encode-sans`.
- The navigation is **light** in the light theme. `--rail-ink` and `--rail-ink-muted` therefore have two values; check places in the chassis that assume white type on the rail.
- Port `.klammer` with its six tiles as one component `<Klammer offen p k />`. Compute `offen` on the server from cents, never from formatted text.
- `mailHtml` builds mails from plain text: it needs one optional field for the brace, the colour table and the font lines.
- pdfkit needs static font files; `@fontsource/encode-sans` has them, also in the narrow cut `@fontsource/encode-sans-semi-condensed` (not tested here). Draw the brace with `doc.path(klammerPfad(h, k))`. The sample PDF is printed by Chrome.
- `build.mjs` reads the sample files in `src/server/vn/import/samples/` and stops if a total differs from `erwartung.csv`. The interactive split in `docs/design/prototypes/probe.js` works in whole cents; the server has to check it again.
- The landing page works without its script; then Sachkosten is open and the split shows the case "too much". Wire both hosted slots (`interest`, `signup`), the footer placeholders and the English page in the build. The links to source, contact, imprint and privacy are placeholders.
- The three funders on the page come from `research/openverwendungsnachweis/legal.md`, 5.1, read 28.12.2026. Take them from the same dated data as the templates, so that they cannot drift apart.
- Not drawn: list of grants, list of receipts, income, import with column mapping, freezing dialog, settings, search, sheets.

## Do's and Don'ts

- Do show a total and its receipts on the same screen.
- Do name the missing fact beside "unklar".
- Do name page, number and version beside a limit.
- Do print open points on a draft.
- Don't close a brace that does not add up.
- Don't use the brace as decoration.
- Don't use green, a tick or a stamp for a cost, a shift, a rest or a deadline.
- Don’t label a cost "förderfähig". Don’t write "erlaubt", "prüfungssicher", "rechtssicher", "auf Knopfdruck" or "im Griff" (full list: `research/openverwendungsnachweis/legal.md`, 11.2).
- Don't show charts, rings or progress bars for money.
- Don't imitate an official form.
- Don't hard-code a colour or font outside `tokens.css` (mail and PDF mirrors in the server are the exception).
