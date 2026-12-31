document.querySelector('[data-theme-toggle]').addEventListener('click', () => {
  const r = document.documentElement, dunkel = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  r.dataset.theme = dunkel ? 'light' : 'dark';
});
