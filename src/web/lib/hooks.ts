import { useEffect } from 'react';

export function todayLocal() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
}

/**
 * Keeps dropdown menus (`<details class="menu">` with a `.menu-list`) inside the window: a menu opens upwards where it
 * does not fit below, and gets no taller than the side it opens to. One listener for the page, so menus added later count too.
 */
export function useMenuFlip() {
  useEffect(() => {
    const onToggle = (e: Event) => {
      const menu = e.target;
      if (!(menu instanceof HTMLDetailsElement) || !menu.matches('.menu')) return;
      const list = menu.querySelector<HTMLElement>('.menu-list');
      if (!list) return;
      // Measure as the stylesheet places it, not as the last opening left it.
      menu.classList.remove('menu-up');
      list.style.maxHeight = '';
      const css = getComputedStyle(list);
      if (!menu.open || css.position === 'fixed') return;
      const gap = 8;
      const { top, height } = list.getBoundingClientRect();
      const below = window.innerHeight - top - gap;
      const above = menu.getBoundingClientRect().top - gap;
      const up = height > below && above > below;
      menu.classList.toggle('menu-up', up);
      // Also when it fits now: content may still be loading.
      list.style.maxHeight = `${Math.max(0, Math.min(up ? above : below, parseFloat(css.maxHeight) || Infinity))}px`;
    };
    // `toggle` does not bubble; the capture phase still passes the document.
    document.addEventListener('toggle', onToggle, true);
    return () => document.removeEventListener('toggle', onToggle, true);
  }, []);
}
