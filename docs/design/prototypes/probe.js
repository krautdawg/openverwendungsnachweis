for (const form of document.querySelectorAll('[data-probe]')) {
  const ganz = Number(form.dataset.ganz), erg = form.querySelector('[role=status]'), kl = form.querySelector('.klammer');
  const felder = () => [...form.querySelectorAll('.teile input')];
  const pruefe = () => {
    const f = felder(), w = f.map((x) => cent(x.value)), schlecht = w.indexOf(null), s = w.reduce((a, b) => a + b, 0);
    const geht = schlecht < 0 && s === ganz;
    f.forEach((x, n) => x.setAttribute('aria-invalid', String(w[n] === null)));
    kl.classList.toggle('offen', !geht); erg.classList.toggle('unklar', !geht);
    erg.textContent = schlecht >= 0 ? 'Bitte einen Betrag wie 45,00 eintragen.' : s > ganz ? `${eur(s - ganz)} zu viel. So zählt der Beleg nirgends.` : s < ganz ? `${eur(ganz - s)} sind noch nicht zugeordnet.` : `Geht auf: ${eur(ganz)}, auf den Cent.`;
    return { schlecht, zuviel: s > ganz };
  };
  form.addEventListener('input', pruefe);
  form.addEventListener('click', (e) => { const k = e.target.closest('[data-weg]'); if (!k) return; k.closest('fieldset').remove(); pruefe(); felder()[0]?.focus(); });
  form.addEventListener('submit', (e) => { e.preventDefault(); const r = pruefe(); if (r.schlecht >= 0 || r.zuviel) felder()[Math.max(0, r.schlecht)]?.focus(); else erg.textContent = 'Im Prototyp wird nichts gespeichert.'; });
}
