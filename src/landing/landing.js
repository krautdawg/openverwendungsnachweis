// The two things to try on the landing page; the page says the same without this file. Whole cents, as in the app.
const en = document.documentElement.lang === 'en';
const [group, point] = en ? [',', '.'] : ['.', ','];
const SHAPE = en ? /^\s*(\d{1,3}(?:,\d{3})+|\d{1,7})(?:\.(\d{1,2}))?\s*$/ : /^\s*(\d{1,3}(?:\.\d{3})+|\d{1,7})(?:,(\d{1,2}))?\s*$/;
const cents = (text) => { const m = SHAPE.exec(text); return m ? Number(m[1].replaceAll(group, '')) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null; };
const euro = (c) => { const n = `${String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+$)/g, group)}${point}${String(c % 100).padStart(2, '0')}`; return en ? `€${n}` : `${n}\u00a0€`; };
const SAY = en
  ? { bad: 'Please enter an amount such as 45.00.', over: (a) => `${a} too much. Like this the receipt counts nowhere.`, under: (a) => `${a} not assigned yet.`, even: (a) => `Adds up: ${a}, to the cent.` }
  : { bad: 'Bitte einen Betrag wie 45,00 eintragen.', over: (a) => `${a} zu viel. So zählt der Beleg nirgends.`, under: (a) => `${a} sind noch nicht zugeordnet.`, even: (a) => `Geht auf: ${a}, auf den Cent.` };

const kette = document.querySelector('[data-kette]');
kette.addEventListener('click', (e) => {
  const chosen = e.target.closest('[data-pos]');
  if (!chosen) return;
  for (const b of kette.querySelectorAll('[data-pos]')) b.setAttribute('aria-pressed', String(b === chosen));
  for (const l of kette.querySelectorAll('[data-belege]')) l.hidden = l.dataset.belege !== chosen.dataset.pos;
  kette.querySelector('.k-mittel').style.setProperty('--p', (Number(chosen.dataset.pos) * 2 + 1) / 6);
});

const probe = document.querySelector('[data-probe]');
const check = () => {
  const whole = Number(probe.dataset.ganz);
  const fields = [...probe.querySelectorAll('input')];
  const parts = fields.map((f) => cents(f.value));
  fields.forEach((f, i) => f.setAttribute('aria-invalid', String(parts[i] === null)));
  const bad = parts.includes(null);
  const sum = parts.reduce((a, b) => a + b, 0);
  const even = !bad && sum === whole;
  probe.querySelector('.klammer').classList.toggle('offen', !even);
  const out = probe.querySelector('[role=status]');
  out.classList.toggle('unklar', !even);
  out.textContent = bad ? SAY.bad : sum > whole ? SAY.over(euro(sum - whole)) : sum < whole ? SAY.under(euro(whole - sum)) : SAY.even(euro(whole));
};
probe.addEventListener('input', check);
probe.addEventListener('submit', (e) => { e.preventDefault(); check(); });
