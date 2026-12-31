// Whole cents in the browser: the split of one receipt on the landing page and in the app. The server checks it again.
const cent = (s) => { const m = /^\s*(\d{1,3}(?:\.\d{3})+|\d{1,7})(?:,(\d{1,2}))?\s*$/.exec(s); return m ? Number(m[1].replaceAll('.', '')) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null; };
const eur = (c) => `${String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+$)/g, '.')},${String(c % 100).padStart(2, '0')}\u00a0€`;
