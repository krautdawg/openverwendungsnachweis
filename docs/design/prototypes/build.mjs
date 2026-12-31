// Builds the static prototypes from the invented files in src/server/vn/import/samples, so every amount agrees on every page.
// Run: node build.mjs   Writes the .html and .txt files, tokens.css and favicon.svg next to itself.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { klammerPfad } from './klammer.mjs';
const here = (f) => new URL(f, import.meta.url);
const icons = JSON.parse(readFileSync(here('./icons.json'), 'utf8')); // Lucide, ISC licence
const i = (n) => { assert.ok(icons[n], n); return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${icons[n]}</svg>`; };
const mark = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true">${readFileSync(here('../logo.svg'), 'utf8').match(/<path[\s\S]*(?=<\/svg>)/)[0]}</svg>`;
const NAME = 'OpenVerwendungsnachweis'; // working name, one place to change it
const NAME_WBR = 'Open<wbr>Verwendungs<wbr>nachweis';
const VEREIN = 'Sommerbühne Beispielstadt e. V.';

/* ---------- Money in whole cents, from the sample import ---------- */
const cent = (s) => { const m = /^(-?)([\d.]+),(\d\d)$/.exec(s); assert.ok(m, s); return (m[1] ? -1 : 1) * (Number(m[2].replaceAll('.', '')) * 100 + Number(m[3])); };
const eur = (c) => `${c < 0 ? '−' : ''}${String(Math.floor(Math.abs(c) / 100)).replace(/\B(?=(\d{3})+$)/g, '.')},${String(Math.abs(c) % 100).padStart(2, '0')}`;
const E = (c) => `${eur(c)}&nbsp;€`;
const sum = (a, f = (x) => x) => a.reduce((s, x) => s + f(x), 0);
const csv = (f, enc) => { const [h, ...r] = new TextDecoder(enc).decode(readFileSync(here(`../../../src/server/vn/import/samples/${f}`))).trim().split(/\r?\n/).map((l) => l.split(';')); return r.map((z) => Object.fromEntries(h.map((k, n) => [k, z[n] ?? '']))); };
const POS = ['Bund 1 Personal', 'Bund 2 Honorare', 'Bund 3 Sachkosten', 'Stadt 1 Technik', 'Stadt 2 Werbung'];
const ALLE = csv('excel-belegliste.csv', 'windows-1252').map((r) => ({ nr: r.Beleg, zahlung: r['Zahlung am'], rechnung: r['Rechnung vom'], wer: r['Empfänger'], zweck: r.Zweck, betrag: cent(r.Betrag), teile: Object.fromEntries(POS.filter((p) => r[p]).map((p) => [p, cent(r[p])])) }));
const B = Object.fromEntries(ALLE.map((b) => [b.nr, b]));
const PLAN = Object.fromEntries(csv('finanzplan.csv', 'utf-8').map((r) => [`${r['Förderung']} ${r.Position}`, cent(r.Bewilligt)]));
const OFFEN = { R06: `${E(4500)} mehr zugeordnet, als bezahlt wurde`, R07: 'Es fehlt der Tag der Zahlung', R08: 'Bezahlt nach dem Ende des Zeitraums', R10: 'Vielleicht doppelt, wie R05' };
const gezaehlt = (pos, belege) => sum(belege, (b) => b.teile[pos] ?? 0);
const STAND1 = ALLE.filter((b) => !OFFEN[b.nr]);
// After the corrections of design.md, section 8
const STAND2 = [...STAND1, { ...B.R06, teile: { 'Bund 3 Sachkosten': 8990 } }, { ...B.R07, zahlung: '14.07.2026' }];
const tagzahl = (d) => d.split('.').reverse().join('');
STAND2.sort((a, b) => tagzahl(a.zahlung).localeCompare(tagzahl(b.zahlung)));
for (const r of csv('erwartung.csv', 'utf-8')) { const st = r.Stand === '1' ? STAND1 : STAND2, p = `${r['Förderung']} ${r.Position}`; assert.equal(gezaehlt(p, st), cent(r.Ist), `${r.Stand} ${p}`); assert.deepEqual(st.filter((b) => b.teile[p] !== undefined).map((b) => b.nr).sort(), r.Belege.split(' ')); }
for (const b of STAND2) assert.ok(Math.abs(sum(Object.values(b.teile))) <= Math.abs(b.betrag), b.nr);
const BUND = POS.slice(0, 3), STADT = POS.slice(3);
const g1 = (ps) => sum(ps, (p) => gezaehlt(p, STAND1)), g2 = (ps) => sum(ps, (p) => gezaehlt(p, STAND2));
const plan = (ps) => sum(ps, (p) => PLAN[p]);
const offenSumme = sum(Object.keys(OFFEN), (n) => B[n].betrag), alleSumme = sum(ALLE, (b) => b.betrag);
assert.deepEqual([g1(BUND), g2(BUND), g1(STADT), offenSumme], [891241, 900231, 97192, 81323]);
assert.equal(sum(STAND1, (b) => b.betrag) + offenSumme, alleSumme); assert.equal(sum(STAND1, (b) => b.betrag), g1(POS));
const kurz = (p) => p.replace(/^\S+ /, ''), wort = (p) => p.replace(/^\S+ \d /, '');

const kl = (c = '', st = '') => `<span class="klammer${c ? ` ${c}` : ''}"${st ? ` style="${st}"` : ''} aria-hidden="true"></span>`;
const page = (o) => `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${o.title}</title>
<meta name="description" content="${o.desc}">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${o.css}">
</head>
<body${o.body ? ` class="${o.body}"` : ''}>
${o.html}
</body>
</html>
`;

/* ---------- Landing page ---------- */
const bild = (n, alt, w, h, schmal = '') => `<picture>${schmal ? `<source media="(max-width: 640px) and (prefers-color-scheme: dark)" srcset="img/${schmal}-dark.png"><source media="(max-width: 640px)" srcset="img/${schmal}.png">` : ''}<source media="(prefers-color-scheme: dark)" srcset="img/${n}-dark.png"><img src="img/${n}.png" width="${w}" height="${h}" loading="lazy" alt="${alt}"></picture>`;
const kurzZweck = { R01: 'Gehalt März', R02: 'Gehalt April', R03: 'Workshopleitung', R04: 'Tonanlage', R05: 'Plakate', R06: 'Bürobedarf', R09: 'Gutschrift Tonanlage' };
const heroBelege = (p) => STAND2.filter((b) => b.teile[p] !== undefined).map((b) => `<li><span class="nr">${b.nr}</span><span>${kurzZweck[b.nr]}${b.teile[p] !== b.betrag ? ` <small>Teil von ${eur(b.betrag)}</small>` : ''}</span><b class="z">${eur(b.teile[p])}</b></li>`).join('');
const REGELN = [
  ['Eine Position überziehen, wenn Du woanders sparst', ['20 %', '30 %', 'ohne Prozentgrenze']],
  ['Geld nach der Auszahlung ausgeben', ['6 Wochen', '3 Monate', '4 Monate']],
  ['Belege aufheben', ['5 Jahre', '10 Jahre', '5 Jahre']],
];
const LAND = [['Bund', '8. September 2026'], ['Brandenburg', 'Dezember 2025'], ['Nordrhein-Westfalen', '24. November 2026']];
const landing = page({
  title: `${NAME}: Fördermittel abrechnen, Beleg für Beleg`, desc: 'Quelloffene App für Vereine, die Fördermittel abrechnen: Jede Summe im Verwendungsnachweis lässt sich bis zu ihren Belegen öffnen.', css: 'landing.css',
  html: `<a class="skip" href="#main">Zum Inhalt</a>
<main id="main">
<section class="hero"><div class="container">
  <header class="top"><a class="wordmark" href="#main">${mark}<span>${NAME}</span></a><nav aria-label="Seite"><a class="breit" href="#offen">Quellcode</a><a href="#main" lang="en">English</a></nav></header>
  <h1>Jede Summe zeigt ihre Belege</h1>
  <div class="los"><p>Der Verwendungsnachweis für Fördermittel, in dem kein Beleg zu viel zählt.</p><a class="btn btn--primary" href="app-offen.html">Demo öffnen</a></div>
  <div class="kette" data-kette>
    <p class="ganz"><b class="z">${E(g2(BUND))}</b><span>Ausgaben im Nachweis an den Bund</span></p>
    ${kl('frueh k-gross')}
    <ul class="positionen">${BUND.map((p, n) => `<li><button type="button" data-pos="${n}" aria-pressed="${n === 2}" aria-controls="hb"><span>${wort(p)}</span><b class="z">${eur(gezaehlt(p, STAND2))}</b></button></li>`).join('')}</ul>
    ${kl('frueh k-mittel', '--p:0.8333')}
    <div class="hb" id="hb" aria-live="polite">${BUND.map((p, n) => `<ol data-belege="${n}" aria-label="Belege zu ${wort(p)}"${n === 2 ? '' : ' hidden'}>${heroBelege(p)}</ol>`).join('')}</div>
  </div>
</div></section>
<section class="teilen container" aria-labelledby="t2">
  <div class="kopf"><h2 id="t2">Aus ${eur(B.R06.betrag)} werden nie ${eur(sum(Object.values(B.R06.teile)))}</h2><p>Zwei Förderungen, ein Beleg. Ändere einen Teil, bis die Klammer schließt.</p></div>
  <form class="probe" data-probe data-ganz="${B.R06.betrag}" novalidate>
    <p class="ganz"><b class="z">${E(B.R06.betrag)}</b><span>Bürobedarf, Papier Probe e. K.</span></p>
    ${kl('dreht k-mittel offen')}
    <div class="teile">
      <p><label for="a">Bund, Sachkosten</label><input class="z" id="a" inputmode="decimal" autocomplete="off" value="${eur(B.R06.teile['Bund 3 Sachkosten'])}" aria-describedby="erg"></p>
      <p><label for="b">Stadt, Werbung</label><input class="z" id="b" inputmode="decimal" autocomplete="off" value="${eur(B.R06.teile['Stadt 2 Werbung'])}" aria-describedby="erg"></p>
    </div>
    <p class="ergebnis unklar" id="erg" role="status">${E(4500)} zu viel. So zählt der Beleg nirgends.</p>
  </form>
</section>
<section class="unklarheit" aria-labelledby="t3"><div class="container">
  <div class="kopf"><h2 id="t3">Unklar heißt:<br>Eine Angabe fehlt</h2><p>Die App nennt sie Dir. Ob eine Ausgabe förderfähig ist, entscheidet Deine Förderstelle.</p></div>
  <figure>${bild('offen', 'Offene Punkte in der App: Vier Belege zählen noch nicht, bei jedem steht, was fehlt', 1280, 860, 'offen-390')}</figure>
</div></section>
<section class="regeln" aria-labelledby="t4"><div class="container">
  <h2 id="t4">Bund, Brandenburg und NRW zählen verschieden</h2>
  <table><thead><tr><td></td>${LAND.map(([l, d]) => `<th scope="col">${l}<small>ANBest-P, ${d}</small></th>`).join('')}</tr></thead>
  <tbody>${REGELN.map(([t, w]) => `<tr><th scope="row">${t}</th>${w.map((x, n) => `<td data-land="${LAND[n][0]}"><span${x.length > 10 ? ' class="lang"' : ''}>${x}</span></td>`).join('')}</tr>`).join('')}</tbody></table>
  <p class="fein">Vorrang hat Dein Bescheid. Auszug für Projektförderung, gelesen am 28. Dezember 2026; Festbeträge und Abrufverfahren weichen ab.</p>
</div></section>
<section class="papier container" aria-labelledby="t5">
  <figure><img src="img/nachweis.png" width="1588" height="2246" loading="lazy" alt="Gedruckter Verwendungsnachweis: drei Positionen, jede mit einer Klammer um ihre Belege, zusammen 9.002,31 Euro"></figure>
  <div><h2 id="t5">Das Blatt für die Förderstelle</h2><p>Zahlen und Belegliste kommen aus denselben Belegen. Den Sachbericht schreibst Du.</p><p><a class="btn" href="nachweis-beispiel.pdf">Muster als PDF</a></p></div>
</section>
<section class="excel container" aria-labelledby="t6">
  <div class="kopf"><h2 id="t6">Deine Excel-Liste reicht zum Anfangen</h2><p>Eine Zeile wird ein Beleg, auch wenn zwei Förderungen ihn bezahlen.</p></div>
  <div class="blatt" tabindex="0" role="region" aria-label="Zeilen aus einer Excel-Liste"><table><thead><tr><th scope="col">Beleg</th><th scope="col" class="breit">Zahlung am</th><th scope="col" class="breit">Empfänger</th><th scope="col" class="r">Betrag</th><th scope="col" class="r">Bund Sachkosten</th><th scope="col" class="r">Stadt Technik</th></tr></thead>
  <tbody><tr><td>${B.R04.nr}</td><td class="z breit">${B.R04.zahlung}</td><td class="breit">${B.R04.wer}</td><td class="r z">${eur(B.R04.betrag)}</td><td class="r z">${eur(B.R04.teile['Bund 3 Sachkosten'])}</td><td class="r z">${eur(B.R04.teile['Stadt 1 Technik'])}</td></tr>
  <tr><td>${B.R09.nr}</td><td class="z breit">${B.R09.zahlung}</td><td class="breit">${B.R09.wer}, Gutschrift</td><td class="r z">${eur(B.R09.betrag)}</td><td class="r z">${eur(B.R09.teile['Bund 3 Sachkosten'])}</td><td class="r z">${eur(B.R09.teile['Stadt 1 Technik'])}</td></tr></tbody></table></div>
  <div class="wird"><p class="ganz"><b class="z">${eur(B.R04.betrag)}</b><span>Beleg R04</span></p>${kl('dreht')}<ul><li><b class="z">${eur(B.R04.teile['Bund 3 Sachkosten'])}</b> Bund</li><li><b class="z">${eur(B.R04.teile['Stadt 1 Technik'])}</b> Stadt</li></ul><p class="auch">Oder aus DATEV-Buchungen und Kontoauszügen. Deine Buchhaltung bleibt, wo sie ist.</p></div>
</section>
</main>
<footer class="schluss" id="offen"><div class="container">
  <h2>Was dabei ist und was fehlt</h2>
  <div class="summe">
  <dl><div><dt>Selbst betreiben</dt><dd>Quelloffen unter AGPL. <a href="#offen">Quellcode ansehen</a></dd></div><div><dt>Betreiben lassen</dt><dd>Server und Sicherung übernehmen wir. <a href="#offen">Nachricht schreiben</a></dd></div><div><dt>Claude über MCP</dt><dd>Assistenten lesen Summen. Festschreiben kannst nur Du.</dd></div><div><dt>Fehlt in Version 1</dt><dd>EU-Programme, Bauförderung, amtliche Formulare, Abgabe im Portal.</dd></div></dl>
  ${kl('zu frueh k-gross')}
  <p class="ganz"><b>Klammer zu</b><a class="btn btn--primary" href="app-offen.html">Demo öffnen</a></p>
  </div>
  <div class="fuss"><p>Alle Personen, Förderungen und Beträge sind erfunden. ${NAME} ist ein Open-Source-Projekt von KI Katapult, keine Behörde.</p><nav aria-label="Rechtliches"><a href="#main">Impressum</a><a href="#main">Datenschutz</a></nav></div>
</div></footer>
<script src="geld.js"></script><script src="probe.js"></script><script src="landing.js"></script>` });

/* ---------- App ---------- */
const NAV = [['circle-question-mark', 'Offene Punkte', 'app-offen.html', 4], ['landmark', 'Förderungen', 'app-foerderung.html'], ['receipt-text', 'Belege', 'app-beleg.html'], ['file-check', 'Nachweise', 'pdf-nachweis.html'], ['banknote', 'Einnahmen'], ['file-up', 'Import'], ['settings', 'Einstellungen']];
const app = ({ nav, title, desc, main }) => page({ title: `${title}, ${NAME}`, desc, css: 'app.css', body: 'app', html: `<a class="skip" href="#main">Zum Inhalt</a>
<div class="demo" role="region" aria-label="Demo">Demo: Alle Personen, Förderungen und Beträge sind erfunden.</div>
<div class="shell">
<header class="rail"><a class="wordmark" href="app-offen.html" aria-label="${NAME}">${mark}<span>${NAME_WBR}</span></a>
<nav aria-label="Hauptmenü">${NAV.map(([ic, t, h = '#main', n], k) => `<a href="${h}"${k === nav ? ' aria-current="page"' : ''}>${i(ic)}<span>${t}</span>${n ? `<b class="z">${n}</b>` : ''}</a>`).join('')}</nav>
<div class="rail-fuss"><p><b>Jale Beispiel</b>${VEREIN}</p><button type="button">${i('message-square')}Feedback</button><button type="button" data-theme-toggle>${i('sun-moon')}Hell oder dunkel</button></div></header>
<main id="main" tabindex="-1">${main}
</main></div>
<nav class="tabs" aria-label="Hauptmenü">${NAV.slice(0, 4).map(([ic, t, h = '#main'], k) => `<a href="${h}"${k === nav ? ' aria-current="page"' : ''}>${i(ic)}${t.replace('Offene Punkte', 'Offen')}</a>`).join('')}<a href="#main"${nav > 3 ? ' aria-current="page"' : ''}>${i('ellipsis')}Mehr</a></nav>
<script src="geld.js"></script><script src="probe.js"></script><script src="app.js"></script>` });

const TUN = { R06: ['Aufteilung ändern', 'app-beleg.html'], R07: ['Tag eintragen'], R08: ['Entscheiden'], R10: ['Vergleichen'] };
const offen = app({ nav: 0, title: 'Offene Punkte', desc: 'Belege, die noch nicht zählen, und Aussagen, für die eine Angabe fehlt.', main: `
<header class="page-head"><h1>Vier Belege zählen noch nicht</h1><p>Montag, 18. Januar 2027. ${E(g1(POS))} sind gezählt, ${E(offenSumme)} sind offen, zusammen ${E(alleSumme)}.</p></header>
<section class="offene" aria-label="Offene Belege">
<p class="ganz"><b class="z">${E(offenSumme)}</b><span>noch in keinem Nachweis</span></p>
${kl('dreht offen')}
<ol>${Object.entries(OFFEN).map(([n, g]) => `<li><div><h2>${n} ${B[n].zweck}</h2><p class="unklar">${g}</p><small>${n === 'R06' ? '89,90 beim Bund und 45,00 bei der Stadt' : n === 'R07' ? 'Rechnung vom 10.07.2026, Kontoauszug fehlt' : n === 'R08' ? 'Zahlung am 15.01.2027, Zeitraum bis 31.12.2026' : 'Gleicher Empfänger, Tag und Betrag'}</small></div><b class="z">${eur(B[n].betrag)}</b><a class="btn" href="${TUN[n][1] ?? '#main'}">${TUN[n][0]}</a></li>`).join('')}</ol></section>
<section class="aussagen" aria-labelledby="au"><h2 id="au">Was sich noch nicht sagen lässt</h2>
<table><thead><tr><th scope="col">Förderung</th><th scope="col">Frist für den Nachweis</th><th scope="col">Verschiebung zwischen Positionen</th></tr></thead><tbody>
<tr><th scope="row"><a href="app-foerderung.html">Bund</a><small class="z">${eur(g1(BUND))} von ${eur(plan(BUND))}</small></th><td data-l="Frist"><b>Spätestens 30. Juni 2027</b><small>Vielleicht früher. Es fehlt der Tag, an dem das Projekt fertig war.</small></td><td data-l="Verschiebung"><b class="unklar">Unklar</b><small>R06 und R08 sind noch offen.</small></td></tr>
<tr><th scope="row"><a href="#main">Stadt</a><small class="z">${eur(g1(STADT))} von ${eur(plan(STADT))}</small></th><td data-l="Frist"><b class="unklar">Unklar</b><small>Im Bescheid ist keine Frist erfasst.</small></td><td data-l="Verschiebung"><b class="unklar">Unklar</b><small>Es fehlt die Grenze aus dem Bescheid.</small></td></tr>
</tbody></table></section>` });

const uebrig = (p) => { const d = gezaehlt(p, STAND1) - PLAN[p]; return d > 0 ? `<b>${eur(d)} darüber</b>` : `${eur(-d)} Rest`; };
const zeile = (b, p, grund) => `<tr${grund ? ' class="offen-z"' : ''}><td class="nr"><a href="${b.nr === 'R06' ? 'app-beleg.html' : '#main'}">${b.nr}</a></td><td class="tag z">${b.zahlung}</td><td class="was">${b.zweck}<small>${b.wer}${b.teile[p] !== b.betrag && !grund ? `, Teil von ${eur(b.betrag)}` : ''}</small>${grund ? `<small class="unklar">${grund}</small>` : ''}</td><td class="r z">${grund ? `<span class="vh">zählt nicht: </span>` : ''}${eur(b.teile[p])}</td></tr>`;
const position = (p) => { const z = STAND1.filter((b) => b.teile[p] !== undefined).sort((a, b) => tagzahl(a.zahlung).localeCompare(tagzahl(b.zahlung))), o = Object.keys(OFFEN).filter((n) => p.startsWith('Bund') && B[n].teile[p] !== undefined); return `<li><div class="pos-kopf"><h3>${kurz(p)}</h3><p class="gross z">${eur(gezaehlt(p, STAND1))}</p><p class="z meta">bewilligt ${eur(PLAN[p])}, ${uebrig(p)}</p></div>${kl(`dreht${o.length ? ' offen' : ''}`)}<table><thead><tr>${['Beleg', 'Zahlung am', 'Zweck', 'Betrag'].map((t) => `<th scope="col"><span class="vh">${t}</span></th>`).join('')}</tr></thead><tbody>${z.map((b) => zeile(b, p)).join('')}${o.map((n) => zeile(B[n], p, n === 'R06' ? 'Zählt nicht: zu viel zugeordnet' : 'Zählt nicht: nach dem Zeitraum bezahlt')).join('')}</tbody></table></li>`; };
const ueber = sum(BUND, (p) => Math.max(0, gezaehlt(p, STAND1) - PLAN[p]));
assert.equal(ueber, 48000);
const foerderung = app({ nav: 1, title: 'Bund: Sommerbühne', desc: 'Eine Förderung mit Finanzierungsplan, Belegen und den Grenzen aus dem Bescheid.', main: `
<header class="page-head mit-knopf"><div><p><a class="zurueck" href="#main">${i('arrow-left')}Förderungen</a></p><h1>Bund: Sommerbühne</h1><p>Bescheid vom 12. Februar 2026, Zeitraum 1. März bis 31. Dezember 2026</p></div><a class="btn btn--primary" href="pdf-nachweis.html">Entwurf ansehen</a></header>
<dl class="zahlen"><div><dt>Bewilligte Ausgaben</dt><dd class="z">${eur(plan(BUND))}</dd></div><div><dt>Gezählt</dt><dd class="z">${eur(g1(BUND))}</dd></div><div><dt>Rest</dt><dd class="z">${eur(plan(BUND) - g1(BUND))}<small>Eine Rechnung, keine Zusage</small></dd></div><div><dt>Noch offen</dt><dd class="z unklar">${eur(B.R06.teile[BUND[2]] + B.R08.teile[BUND[2]])}<small>R06 und R08</small></dd></div></dl>
<section aria-labelledby="ausg"><h2 class="vh" id="ausg">Ausgaben nach Finanzierungsplan</h2><ol class="plan">${BUND.map(position).join('')}</ol></section>
<section class="grenzen" aria-labelledby="gr"><h2 id="gr">Grenzen aus dem Bescheid</h2>
<table><thead><tr><th scope="col">Was</th><th scope="col">Erfasst</th><th scope="col">Stand heute</th></tr></thead><tbody>
<tr><th scope="row">Positionen überziehen</th><td data-l="Erfasst">bis 20 %, wenn an anderer Stelle gespart<small>Bescheid, Seite 3, Nr. 1.2 ANBest-P (24. April 2025)</small></td><td data-l="Stand heute"><b class="unklar">Unklar</b><small>${eur(ueber)} überzogen. Was in Sachkosten übrig bleibt, hängt an R06 und R08.</small></td></tr>
<tr><th scope="row">Nachweis abgeben</th><td data-l="Erfasst">sechs Monate nach Projektende<small>Bescheid, Seite 4, Nr. 6.1 ANBest-P</small></td><td data-l="Stand heute"><b>Spätestens 30. Juni 2027</b><small>Vielleicht früher: Tag der Fertigstellung fehlt.</small></td></tr>
<tr><th scope="row">Auszahlung ausgeben</th><td data-l="Erfasst">sechs Wochen<small>Aus der Vorlage, noch nicht mit dem Bescheid verglichen</small></td><td data-l="Stand heute"><b class="unklar">Unklar</b><small>Erst den Wert im Bescheid prüfen.</small></td></tr>
</tbody></table></section>` });

const wahl = (sel) => `<option>${sel}</option>${POS.map((p) => p.replace(' ', ': ')).filter((p) => p !== sel).map((p) => `<option>${p}</option>`).join('')}`;
const teil = (n, sel, v) => `<fieldset class="teil"><legend class="vh">Teil ${n}</legend><p><label for="p${n}">Förderung und Position</label><select id="p${n}">${wahl(sel)}</select></p><p><label for="t${n}">Betrag in Euro</label><input class="z" id="t${n}" data-teil inputmode="decimal" autocomplete="off" value="${v}" aria-describedby="erg"></p><button type="button" class="btn weg" data-weg aria-label="Teil ${n} entfernen">${i('trash')}</button></fieldset>`;
const beleg = app({ nav: 2, title: 'R06 Bürobedarf', desc: 'Ein Beleg und seine Aufteilung auf Förderungen.', main: `
<header class="page-head"><p><a class="zurueck" href="app-offen.html">${i('arrow-left')}Offene Punkte</a></p><h1>R06 Bürobedarf</h1><p>Papier Probe e. K., bezahlt am 28. Juni 2026</p></header>
<form class="aufteilung" data-probe data-ganz="${B.R06.betrag}" novalidate aria-label="Aufteilung">
<p class="ganz"><b class="z">${E(B.R06.betrag)}</b><span>bezahlt</span></p>
${kl('dreht offen')}
<div class="teile">${teil(1, 'Bund: 3 Sachkosten', eur(B.R06.teile[BUND[2]]))}${teil(2, 'Stadt: 2 Werbung', eur(B.R06.teile[STADT[1]]))}
<button type="button" class="btn">${i('plus')}Teil hinzufügen</button></div>
<div class="fertig"><p class="ergebnis unklar" id="erg" role="status">${E(4500)} zu viel. So zählt der Beleg nirgends.</p>
<p><label for="weil">Warum diese Aufteilung?</label><input id="weil" autocomplete="off" aria-describedby="weilh"><small id="weilh">Steht später in der Belegliste, zum Beispiel „nach Einsatztagen“.</small></p>
<p class="acts"><button type="submit" class="btn btn--primary">Aufteilung speichern</button><button type="button" class="btn">Beleg weglassen</button></p></div>
</form>
<section class="angaben" aria-labelledby="an"><h2 id="an">Angaben zum Beleg</h2><dl>
<div><dt>Rechnung vom</dt><dd>28. Juni 2026</dd></div><div><dt>Zahlung am</dt><dd>28. Juni 2026</dd></div><div><dt>Umsatzsteuer</dt><dd class="unklar">nicht erfasst</dd></div>
<div><dt>Datei</dt><dd><a href="#main">${i('paperclip')}r06.pdf</a></dd></div><div><dt>Zahlungsnachweis</dt><dd>Kontoauszug Juni 2026</dd></div><div><dt>Herkunft</dt><dd>excel-belegliste.csv, Zeile 7</dd></div></dl></section>` });

const bausteine = app({ nav: 6, title: 'Bausteine', desc: 'Klammer, Aussagen, Knöpfe, Felder und Zustände auf einer Seite.', main: `
<header class="page-head"><h1>Bausteine</h1><p>Für den Bau, nicht Teil der App.</p></header>
<section class="muster"><h2>Die Klammer</h2><div class="proben">
<div><div class="k-probe"><b class="z">90,00</b>${kl()}<ul class="z"><li>60,00</li><li>30,00</li></ul></div><p><b>Geschlossen.</b> Die Teile ergeben das Ganze auf den Cent.</p></div>
<div><div class="k-probe"><b class="z">60,00</b>${kl('offen')}<ul class="z"><li>60,00</li><li class="unklar">30,00 unklar</li></ul></div><p><b>Offen.</b> Ein Teil zählt nicht. Der Grund steht als Text daneben.</p></div>
<div><div class="k-probe lange"><b class="z">90,00</b>${kl('', '--p:0.2')}<ul class="z"><li>40,00</li><li>20,00</li><li>10,00</li><li>10,00</li><li>10,00</li></ul></div><p><b>Lange Liste.</b> Die Spitze rückt zur Zeile der Summe.</p></div>
<div><div class="k-probe quer"><b class="z">90,00</b>${kl('liegt')}<ul class="z"><li>60,00</li><li>30,00</li></ul></div><p><b>Liegend.</b> Auf dem Telefon: Ganzes oben, Teile unten.</p></div></div></section>
<section class="muster"><h2>Drei Aussagen, keine vierte</h2><dl class="drei"><div><dt>Innerhalb der erfassten Grenze</dt><dd>100,00 von höchstens 1.200,00 überzogen. Bescheid, Seite 3.</dd></div><div><dt class="unklar">Unklar</dt><dd>Es fehlt die Grenze aus dem Bescheid.</dd></div><div><dt class="ausser">Außerhalb der erfassten Grenze</dt><dd>2,31 € sind nicht durch Einsparungen gedeckt. Frag die Förderstelle.</dd></div></dl></section>
<section class="muster"><h2>Knöpfe</h2><p class="acts"><button type="button" class="btn btn--primary">Nachweis festschreiben</button><button type="button" class="btn">Entwurf drucken</button><button type="button" class="btn btn--primary" disabled>Festschreiben</button><button type="button" class="btn btn--weg">Import zurücknehmen</button></p></section>
<section class="muster"><h2>Felder</h2><div class="felder"><p><label for="f1">Frist für den Nachweis</label><input id="f1" value="31.03.2027" autocomplete="off"><small>So, wie sie im Bescheid steht.</small></p><p><label for="f2">Betrag in Euro</label><input id="f2" class="z" value="12,5O" autocomplete="off" aria-invalid="true" aria-describedby="f2e"><small class="unklar" id="f2e">Hier steht ein Buchstabe. Noch nichts gespeichert.</small></p></div></section>
<section class="muster"><h2>Zustände</h2><div class="zust">
<div><h3>Noch keine Förderung</h3><p>Leg den ersten Bescheid an oder lies Deine Excel-Liste ein.</p><p class="acts"><button type="button" class="btn">${i('file-up')}Liste einlesen</button></p></div>
<div aria-busy="true"><h3>Belege werden geladen</h3><p class="laden" aria-hidden="true"><i></i><i></i><i></i></p></div>
<div><h3>${i('cloud-off')}Keine Verbindung</h3><p>Deine Aufteilung ist noch nicht gespeichert. Lass die Seite offen.</p><p class="acts"><button type="button" class="btn">Noch einmal versuchen</button></p></div>
<div><h3 class="ok">${i('check')}Fassung 1 festgeschrieben</h3><p>Von Jale Beispiel am 20. Januar 2027. Eine Korrektur wird Fassung 2.</p></div></div></section>` });

/* ---------- PDF: the finished proof, one sheet of figures and one list of receipts ---------- */
const ZH = 27; // height of one receipt row on paper, px
const svgKl = (h, k = 16) => `<svg class="kl" width="${k}" height="${h}" viewBox="0 0 ${k} ${h}" aria-hidden="true"><path d="${klammerPfad(h, k)}"/></svg>`;
const EIN = [['Zuwendung des Bundes', PLAN['Bund Zuwendung'], 720000], ['Eigenmittel', PLAN['Bund Eigenmittel'], g2(BUND) - 720000]];
assert.deepEqual([sum(EIN, (e) => e[1]), sum(EIN, (e) => e[2])], [plan(BUND), g2(BUND)]);
const abw = (d) => (d > 0 ? `+${eur(d)}` : eur(d));
const gedeckt = BUND.map((p) => gezaehlt(p, STAND2) - PLAN[p]); assert.deepEqual(gedeckt, [10000, 38000, -47769]);
const fuss = (n) => `<footer><p>Eigene Darstellung des Zuwendungsempfängers, kein amtlicher Vordruck. Muster, alles erfunden.</p><p>Fassung 1, Seite ${n} von 2</p></footer>`;
const pdf = page({ title: 'Verwendungsnachweis Bund: Sommerbühne, Fassung 1', desc: 'Muster eines Verwendungsnachweises mit Belegliste.', css: 'pdf.css', html: `<main tabindex="0" aria-label="Muster des Nachweises">
<div class="a4">
<header><div><p>${VEREIN}</p><h1>Verwendungsnachweis</h1><p>Zahlenmäßiger Nachweis, Projekt Sommerbühne</p></div><dl><div><dt>Zuwendungsbescheid</dt><dd>12.02.2026</dd></div><div><dt>Aktenzeichen</dt><dd>MUSTER-26-104</dd></div><div><dt>Bewilligungszeitraum</dt><dd>01.03. bis 31.12.2026</dd></div><div><dt>Festgeschrieben</dt><dd>20.01.2027</dd></div></dl></header>
<section class="ausgaben"><h2>Ausgaben</h2>
<div class="spalten" aria-hidden="true"><span>Position, bewilligt</span><span>Gezählt</span><span></span><span>Belege in der Folge ihrer Zahlung</span></div>
${BUND.map((p) => { const z = STAND2.filter((b) => b.teile[p] !== undefined), h = Math.max(z.length * ZH, 62); return `<div class="posten"><div><h3>${kurz(p)}</h3><p class="z">${eur(PLAN[p])}, Abweichung ${abw(gezaehlt(p, STAND2) - PLAN[p])}</p></div><p class="ist z">${eur(gezaehlt(p, STAND2))}</p>${svgKl(h)}<ul style="min-height:${h}px">${z.map((b) => `<li><span>${b.nr}</span><span class="z">${b.zahlung.slice(0, 6)}</span><span>${kurzZweck[b.nr]}</span><b class="z">${eur(b.teile[p])}</b></li>`).join('')}</ul></div>`; }).join('\n')}
<div class="gesamt"><p>Ausgaben zusammen<small class="z">bewilligt ${eur(plan(BUND))}, Abweichung ${abw(g2(BUND) - plan(BUND))}</small></p><p class="z">${E(g2(BUND))}</p></div></section>
<section class="ein"><h2>Einnahmen</h2><table><thead><tr><th scope="col">Herkunft</th><th scope="col" class="r">Bewilligt</th><th scope="col" class="r">Tatsächlich</th></tr></thead><tbody>${EIN.map(([t, a, b]) => `<tr><td>${t}</td><td class="r z">${eur(a)}</td><td class="r z">${eur(b)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Einnahmen zusammen</td><td class="r z">${eur(plan(BUND))}</td><td class="r z">${eur(g2(BUND))}</td></tr></tfoot></table></section>
<section class="erkl"><h2>Erläuterung</h2><p>Personal und Honorare liegen zusammen ${eur(48000)} über dem Plan, Sachkosten ${eur(47769)} darunter. Es fehlen ${eur(231)} Deckung aus Einsparungen. Entschieden am 19.01.2027: Zustimmung der Förderstelle, Schreiben vom 15.01.2027 liegt bei.</p></section>
<div class="unter"><p><span></span>Ort, Datum</p><p><span></span>Unterschrift, vertretungsberechtigt</p></div>
${fuss(1)}</div>
<div class="a4">
<header class="klein"><div><p>${VEREIN}</p><h2 class="titel">Belegliste</h2></div><p class="z">MUSTER-26-104, Fassung 1</p></header>
<table class="liste"><thead><tr><th scope="col">Beleg</th><th scope="col">Zahlung</th><th scope="col">Rechnung</th><th scope="col">Empfänger und Zweck</th><th scope="col" class="r">Belegbetrag</th><th scope="col" class="r">Hier gezählt</th></tr></thead>
${BUND.map((p) => `<tbody><tr class="grp"><th scope="rowgroup" colspan="5">${kurz(p)}</th><td class="r z">${eur(gezaehlt(p, STAND2))}</td></tr>${STAND2.filter((b) => b.teile[p] !== undefined).map((b) => { const andere = Object.entries(b.teile).filter(([q]) => q !== p); return `<tr><td>${b.nr}</td><td class="z">${b.zahlung}</td><td class="z">${b.rechnung}</td><td>${b.wer}<small>${b.zweck}${andere.map(([q, c]) => `. ${eur(c)} bei der Förderung der Stadt`).join('')}${b.nr === 'R04' ? ', nach Einsatztagen' : b.nr === 'R05' ? ', ein Drittel zu zwei Dritteln' : ''}</small></td><td class="r z">${eur(b.betrag)}</td><td class="r z"><b>${eur(b.teile[p])}</b></td></tr>`; }).join('')}</tbody>`).join('\n')}
<tfoot><tr><td colspan="5">Zusammen, gleich der Summe auf Seite 1</td><td class="r z">${E(g2(BUND))}</td></tr></tfoot></table>
<section class="erkl"><h2>Nicht gezählt</h2><p>R08 Dokumentation, ${eur(B.R08.betrag)}: bezahlt am 15.01.2027, nach dem Bewilligungszeitraum. Weggelassen am 19.01.2027 von Jale Beispiel.</p></section>
${fuss(2)}</div>
</main>` });

/* ---------- E-mail: one frame, the brace as its one optional field ---------- */
const C = { ground: ['#f2f4f1', '#111411'], sheet: ['#fdfefc', '#1a1f1a'], field: ['#dbe64c', '#333a12'], onField: ['#171b16', '#f2f7c4'], ink: ['#171b16', '#ecf0e9'], meta: ['#5a6257', '#a1aa9c'], brace: ['#171b16', '#dbe64c'], warn: ['#8a4600', '#f4b36a'], accent: ['#1d46c9', '#a9bcff'], onAccent: ['#fdfefc', '#0f1c52'] };
const tokensCss = readFileSync(here('../tokens.css'), 'utf8');
for (const [k, t] of Object.entries({ ground: 'ground', sheet: 'surface', field: 'rail', onField: 'rail-ink', ink: 'ink', meta: 'ink-3', brace: 'klammer', warn: 'warn', accent: 'accent', onAccent: 'accent-ink' })) assert.ok(tokensCss.includes(`--${t}: light-dark(${C[k].join(', ')})`), `mail colour ${k} differs from tokens.css`);
const F = "font-family:'Encode Sans','Segoe UI',-apple-system,Roboto,Arial,sans-serif;";
const flach = (t) => t.replaceAll('&nbsp;', '\u00a0');
/** The brace in a mail: table borders. Without rounded corners (Outlook) it is a square bracket and still reads. Open: the last arm is dashed and has no end. */
const mailKlammer = (whole, label, parts, open) => {
  const mitte = Math.ceil(parts.length / 2);
  const links = (von, bis, inhalt, fuss) => `<td rowspan="${bis - von}" class="ink" valign="${fuss ? 'top' : 'bottom'}" style="padding:0;${F}color:${C.ink[0]}">${inhalt}</td><td rowspan="${bis - von}" class="brace" width="10" style="padding:0;font-size:0;line-height:0;${fuss ? '' : `border-bottom:3px solid ${C.brace[0]}`}">&nbsp;</td>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-collapse:separate">${parts.map(([a, b, unklar], n) => `<tr>${n === 0 ? links(0, mitte, `<span style="font-size:26px;line-height:30px;font-weight:700;white-space:nowrap">${whole}</span>&nbsp;`, false) : n === mitte ? links(mitte, parts.length, `<span class="meta" style="font-size:15px;line-height:20px;color:${C.meta[0]}">${label}</span>`, true) : ''}<td class="brace" width="10" style="padding:0;font-size:0;line-height:0;border-left:3px ${open && n === parts.length - 1 ? 'dashed' : 'solid'} ${C.brace[0]};${n === 0 ? `border-top:3px solid ${C.brace[0]};border-top-left-radius:10px;` : ''}${n === parts.length - 1 && !open ? `border-bottom:3px solid ${C.brace[0]};border-bottom-left-radius:10px;` : ''}">&nbsp;</td><td class="ink" width="100%" style="padding:9px 0 9px 8px;${F}font-size:16px;line-height:22px;color:${C.ink[0]}"><b>${a}</b><br><span class="${unklar ? 'warn' : 'meta'}" style="color:${unklar ? C.warn[0] : C.meta[0]}">${b}</span></td></tr>`).join('')}</table>`;
};
function mail({ lang, subject, hallo, p, whole, label, parts, button, url, foot }) {
  const text = [subject, hallo, p[0], `${flach(whole)} ${label}:\n${parts.map(([a, b]) => `- ${flach(a)}: ${flach(b)}`).join('\n')}`, ...p.slice(1), `${button}: ${url}`, foot, NAME].join('\n\n') + '\n';
  const para = (s) => `<p class="ink" style="margin:0 0 20px;${F}font-size:17px;line-height:26px;color:${C.ink[0]}">${s}</p>`;
  const dark = `.ground{background:${C.ground[1]}!important}.sheet{background:${C.sheet[1]}!important}.field{background:${C.field[1]}!important;color:${C.onField[1]}!important}.ink{color:${C.ink[1]}!important}.meta{color:${C.meta[1]}!important}.warn{color:${C.warn[1]}!important}.brace{border-color:${C.brace[1]}!important}.button{background:${C.accent[1]}!important}.button a{color:${C.onAccent[1]}!important}`;
  const html = `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${subject}</title>
<style>:root{color-scheme:light dark}@media (prefers-color-scheme:dark){${dark}}</style></head>
<body class="ground" style="margin:0;padding:0;background:${C.ground[0]}">
<table role="presentation" class="ground" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ground[0]}"><tr><td align="center" style="padding:16px 8px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;text-align:left">
<tr><td class="field" style="padding:12px 24px;background:${C.field[0]};${F}font-weight:700;font-size:18px;line-height:36px;color:${C.onField[0]}"><img src="logo-mail.png" width="36" height="36" alt="" style="border:0;vertical-align:middle;margin-right:10px">${NAME}</td></tr>
<tr><td class="sheet" style="padding:28px 24px 12px;background:${C.sheet[0]}">
<h1 class="ink" style="margin:0 0 20px;${F}font-weight:700;font-size:26px;line-height:32px;color:${C.ink[0]}">${subject}</h1>
${para(hallo)}
${para(p[0])}
${mailKlammer(whole, label, parts, true)}
${p.slice(1).map(para).join('\n')}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0"><tr><td class="button" style="border-radius:6px;background:${C.accent[0]};mso-padding-alt:12px 24px"><a href="${url}" style="display:inline-block;padding:12px 24px;mso-padding-alt:0;${F}font-weight:700;font-size:17px;line-height:24px;color:${C.onAccent[0]};text-decoration:none">${button}</a></td></tr></table>
<p class="meta" style="margin:0 0 20px;${F}font-size:15px;line-height:22px;color:${C.meta[0]};overflow-wrap:anywhere">${url}</p>
<p class="meta" style="margin:0 0 16px;${F}font-size:15px;line-height:22px;color:${C.meta[0]}">${foot}</p>
</td></tr></table></td></tr></table>
</body></html>
`;
  writeFileSync(here(`./mail-offen.${lang}.html`), html); writeFileSync(here(`./mail-offen.${lang}.txt`), text);
}
const en = (c) => `€${eur(c).replaceAll('.', ' ').replace(',', '.').replace(' ', ',')}`;
mail({ lang: 'de', subject: 'Vier Belege zählen noch nicht', hallo: 'Hallo Jale,', p: ['in Deinen beiden Förderungen fehlen Angaben. Bis dahin stehen diese Belege in keinem Nachweis:', 'Der Nachweis für den Bund ist spätestens am 30. Juni 2027 fällig. Vielleicht früher, denn der Tag der Fertigstellung ist nicht erfasst. Für die Stadt ist keine Frist erfasst.'], whole: E(offenSumme), label: 'noch offen', parts: [['R06', `${E(4500)} zu viel zugeordnet`, 1], ['R07', 'Tag der Zahlung fehlt', 1], ['R08', 'nach dem Zeitraum bezahlt', 1], ['R10', 'vielleicht doppelt', 1]], button: 'Offene Punkte ansehen', url: 'https://openverwendungsnachweis.example/app/offen', foot: `Diese Mail gehört zu ${VEREIN} Empfänger und Dateien stehen nur in der App. Erinnerungen stellst Du in Deinem Profil ein.` });
mail({ lang: 'en', subject: 'Four receipts do not count yet', hallo: 'Hello Jale,', p: ['Some facts are missing in your two grants. Until they are there, these receipts are in no proof of use:', 'The proof of use for the federal grant is due on 30 June 2027 at the latest. It may be earlier, because the completion date is not recorded. No deadline is recorded for the city grant.'], whole: en(offenSumme), label: 'still open', parts: [['R06', `${en(4500)} too much assigned`, 1], ['R07', 'payment date missing', 1], ['R08', 'paid after the grant period', 1], ['R10', 'possible duplicate', 1]], button: 'View open points', url: 'https://openverwendungsnachweis.example/app/offen?lang=en', foot: `This e-mail belongs to ${VEREIN} Payees and files are only in the app. You can set reminders in your profile.` });

for (const [f, h] of Object.entries({ 'index.html': landing, 'app-offen.html': offen, 'app-foerderung.html': foerderung, 'app-beleg.html': beleg, 'app-bausteine.html': bausteine, 'pdf-nachweis.html': pdf })) writeFileSync(here(`./${f}`), h);
writeFileSync(here('./tokens.css'), tokensCss.replace(/@import '@fontsource[^\n]*\n/, '')); // the prototypes load the font files from ../fonts
writeFileSync(here('./favicon.svg'), readFileSync(here('../favicon.svg')));
console.log('built');
