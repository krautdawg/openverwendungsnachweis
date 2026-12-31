for (const kette of document.querySelectorAll('[data-kette]')) kette.addEventListener('click', (e) => {
  const k = e.target.closest('[data-pos]'); if (!k) return;
  const n = k.dataset.pos;
  for (const b of kette.querySelectorAll('[data-pos]')) b.setAttribute('aria-pressed', String(b === k));
  for (const l of kette.querySelectorAll('[data-belege]')) l.hidden = l.dataset.belege !== n;
  kette.querySelector('.k-mittel').style.setProperty('--p', (Number(n) * 2 + 1) / 6);
});
