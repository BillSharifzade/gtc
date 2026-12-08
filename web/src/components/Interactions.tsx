'use client';
// One small script layer for the whole site. Pages are rendered on the server as plain HTML;
// this component wires up what needs the browser: buttons marked with data-* attributes,
// entrance animations, clocks, the theme switch, the mobile menu and keyboard shortcuts.
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { clock } from '@/lib/format';
import type { Locale } from '@/lib/types';
import { goal } from '@/lib/client';

type Labels = { expand: string; collapse: string; close: string; today: string };
declare global {
  interface Window { __gtcReady?: boolean }
}

const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];
const whenLoaded = (fn: () => void) => {
  if (document.documentElement.classList.contains('loaded')) fn();
  else window.addEventListener('gtc-loaded', fn, { once: true });
};

/** Split-flap effect: letters shuffle once, then settle row by row. */
function flip(board: HTMLElement) {
  const items: { el: HTMLElement; final: string; pool: string; at: number; done?: boolean }[] = [];
  $$('.brow', board).forEach((row, r) => $$('.fl', row).forEach((el, c) => {
    const final = el.textContent ?? '', pool = /\d/.test(final) ? '0123456789' : 'ABCDEFGHKLMNOPRSTVX0123456789';
    items.push({ el, final, pool, at: 300 + r * 130 + c * 55 });
    el.textContent = pool[(Math.random() * pool.length) | 0];
  }));
  const t0 = performance.now();
  let last = 0;
  const tick = (now: number) => {
    if (now - last >= 55) {
      last = now;
      for (const it of items) {
        if (it.done) continue;
        if (now - t0 >= it.at) { it.el.textContent = it.final; it.el.classList.add('flip'); it.done = true; }
        else it.el.textContent = it.pool[(Math.random() * it.pool.length) | 0];
      }
    }
    if (items.some(it => !it.done)) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function Interactions({ locale, labels }: { locale: Locale; labels: Labels }) {
  const pathname = usePathname();

  // Listeners that live as long as the site is open
  useEffect(() => {
    window.__gtcReady = true;
    const root = document.documentElement;
    const tag = locale === 'ru' ? 'ru-RU' : 'en-US';

    // On a "page not found" React draws <html> anew in the browser, which undoes what the pre-paint script set.
    // That script always either adds `loaded` or removes `no-pre` (while the intro plays), so this pair means "undone".
    if (root.classList.contains('no-pre') && !root.classList.contains('loaded')) {
      try {
        const theme = localStorage.getItem('gtc-theme');
        if (theme === 'dark' || theme === 'light') root.dataset.theme = theme;
        const closed = document.querySelector<HTMLElement>('[data-abar-close]')?.dataset.abarClose;
        if (closed && localStorage.getItem('gtc-bar') === closed) root.classList.add('abar-off');
      } catch { /* private mode */ }
      root.classList.add('loaded');
    }

    const closeMenu = () => {
      const m = document.getElementById('mnav');
      if (m) m.hidden = true;
      $$('[data-menu]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    };
    const lightbox = (src: string) => {
      let d = document.getElementById('lbox') as HTMLDialogElement | null;
      if (!d) {
        d = Object.assign(document.createElement('dialog'), { id: 'lbox', className: 'lbox' });
        document.body.append(d);
      }
      d.innerHTML = `<button type="button" class="btn btn-icon" data-close aria-label="${labels.close}"><svg class="i" aria-hidden="true"><use href="#i-x"/></svg></button>`;
      d.append(Object.assign(document.createElement('img'), { src, alt: '' }));
      d.showModal();
    };

    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      // A click on the dimmed area around a dialog closes it
      if (t instanceof HTMLDialogElement) { t.close(); return; }
      if (t.closest('[data-close]')) { t.closest('dialog')?.close(); return; }
      // Calls and messengers are goals for analytics
      const link = t.closest<HTMLAnchorElement>('a[href]')?.getAttribute('href') ?? '';
      if (link.startsWith('tel:')) goal('phone');
      else if (/^https:\/\/(t\.me|wa\.me|api\.whatsapp\.com)\//.test(link)) goal('messenger');
      let el: HTMLElement | null;
      if ((el = t.closest<HTMLElement>('[data-apply]'))) {
        e.preventDefault();
        let detail: Record<string, unknown> = {};
        try { detail = JSON.parse(el.dataset.apply || '{}'); } catch { /* malformed attribute: open the general form */ }
        // On a course page the visitor may have picked a date in the price card
        const session = document.querySelector<HTMLInputElement>('input[name=sess]:checked')?.value;
        $$<HTMLDialogElement>('dialog[open]').forEach(d => d.close());
        closeMenu();
        window.dispatchEvent(new CustomEvent('gtc:apply', { detail: { ...detail, session } }));
      } else if (t.closest('[data-palette]')) {
        window.dispatchEvent(new Event('gtc:palette'));
      } else if (t.closest('[data-theme-toggle]')) {
        const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
        root.dataset.theme = next;
        try { localStorage.setItem('gtc-theme', next); } catch { /* private mode */ }
        $$<HTMLMetaElement>('meta[name=theme-color]').forEach(m => { m.media = ''; m.content = next === 'dark' ? '#000000' : '#ffffff'; });
      } else if ((el = t.closest<HTMLElement>('[data-menu]'))) {
        const m = document.getElementById('mnav');
        if (m) { m.hidden = !m.hidden; el.setAttribute('aria-expanded', String(!m.hidden)); }
      } else if (t.closest('#mnav a')) {
        closeMenu();
      } else if ((el = t.closest<HTMLElement>('[data-lightbox]'))) {
        lightbox(el.dataset.lightbox || '');
      } else if ((el = t.closest<HTMLElement>('[data-prog-all]'))) {
        const all = $$<HTMLDetailsElement>('.prog details'), open = all.some(x => !x.open);
        all.forEach(x => { x.open = open; });
        const label = el.querySelector('span');
        if (label) label.textContent = open ? labels.collapse : labels.expand;
      } else if (t.closest('[data-prog-print]')) {
        // Prints only the programme; the browser's print dialog offers "Save as PDF"
        const all = $$<HTMLDetailsElement>('.prog details'), was = all.map(x => x.open), theme = root.dataset.theme;
        all.forEach(x => { x.open = true; });
        root.classList.add('print-prog');
        root.dataset.theme = 'light';
        window.addEventListener('afterprint', () => {
          root.classList.remove('print-prog');
          root.dataset.theme = theme;
          all.forEach((x, i) => { x.open = was[i]; });
        }, { once: true });
        window.print();
      } else if ((el = t.closest<HTMLElement>('[data-abar-close]'))) {
        try { localStorage.setItem('gtc-bar', el.dataset.abarClose || ''); } catch { /* private mode */ }
        root.classList.add('abar-off');
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK') {
        e.preventDefault();
        window.dispatchEvent(new Event('gtc:palette'));
      } else if (e.key === '/' && !(e.target as HTMLElement).closest('input, textarea, select, [contenteditable]') && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        const search = document.querySelector<HTMLInputElement>('[data-cat-q]');
        if (search) search.focus(); else window.dispatchEvent(new Event('gtc:palette'));
      }
    };
    // A soft green glow follows the pointer over the direction cards
    const onMove = (e: MouseEvent) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('.dir');
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    const tick = () => {
      const now = new Date();
      const date = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'long' }).format(now);
      const time = new Intl.DateTimeFormat(tag, { hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
      $$('[data-clock]').forEach(el => { el.textContent = `${el.dataset.clock} ${date} · ${time}`; });
      $$('[data-tz]').forEach(el => { const s = el.lastElementChild; if (s) s.textContent = clock(el.dataset.tz || 'UTC', locale); });
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousemove', onMove, { passive: true });
    const timer = window.setInterval(tick, 20_000);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousemove', onMove);
      window.clearInterval(timer);
    };
  }, [locale, labels]);

  // What has to be refreshed after every navigation
  useEffect(() => {
    const root = document.documentElement;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tag = locale === 'ru' ? 'ru-RU' : 'en-US';
    const path = window.location.pathname, bare = path.replace(/^\/en(?=\/|$)/, '') || '/';

    // Menu: mark the current section, and point the language link at this same page
    $$('.nav a[data-nav], #mnav a[data-nav]').forEach(a => {
      if (bare === `/${a.dataset.nav}` || bare.startsWith(`/${a.dataset.nav}/`)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    $$<HTMLAnchorElement>('a[data-lang-switch]').forEach(a => {
      a.href = (a.dataset.langSwitch === 'en' ? (bare === '/' ? '/en' : `/en${bare}`) : bare) + window.location.search;
    });
    if (/Mac|iPhone|iPad/.test(navigator.platform)) $$('[data-kbd]').forEach(k => { k.textContent = '⌘ K'; });

    // Clocks: the board shows the visitor's date and time, office cards the office's local time
    const now = new Date();
    const date = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'long' }).format(now);
    const time = new Intl.DateTimeFormat(tag, { hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
    $$('[data-clock]').forEach(el => { el.textContent = `${el.dataset.clock} ${date} · ${time}`; });
    $$('[data-tz]').forEach(el => { const s = el.lastElementChild; if (s) s.textContent = clock(el.dataset.tz || 'UTC', locale); });

    // A date picked on the departures board arrives as ?s=<session>
    const picked = new URLSearchParams(window.location.search).get('s');
    if (picked) { const radio = document.querySelector<HTMLInputElement>(`input[name=sess][value="${CSS.escape(picked)}"]:not(:disabled)`); if (radio) radio.checked = true; }

    // Blocks fade in as they scroll into view; numbers count up
    const seen = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); }
    }), { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    const watch = () => $$('[data-rv]:not(.in)').forEach(el => seen.observe(el));
    watch();
    // Filters change a page without changing its address (news by kind): pick up the new blocks too
    const main = document.getElementById('main');
    const added = new MutationObserver(watch);
    if (main) added.observe(main, { childList: true, subtree: true });
    const nf = new Intl.NumberFormat(tag);
    const counted = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      counted.unobserve(e.target);
      const el = e.target as HTMLElement, to = Number(el.dataset.count) || 0, suffix = el.dataset.suffix || '';
      whenLoaded(() => {
        const t0 = performance.now();
        const frame = (t: number) => {
          const p = Math.min(1, (t - t0) / 1700);
          el.textContent = nf.format(Math.round(to * (1 - Math.pow(1 - p, 4)))) + suffix;
          if (p < 1) requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
    }), { threshold: 0.5 });
    if (!reduced && root.classList.contains('anim')) {
      $$('[data-count]:not([data-counted])').forEach(el => { el.dataset.counted = '1'; el.textContent = `0${el.dataset.suffix || ''}`; counted.observe(el); });
      const board = document.querySelector<HTMLElement>('[data-flip]:not([data-flipped])');
      if (board) { board.dataset.flipped = '1'; whenLoaded(() => flip(board)); }
    }
    return () => { seen.disconnect(); counted.disconnect(); added.disconnect(); };
  }, [pathname, locale]);

  // A thin progress line and a soft page entrance on navigation (not on the first load)
  useEffect(() => {
    const main = document.getElementById('main'), bar = document.getElementById('nprog');
    if (!main || !bar || !main.dataset.visited) { if (main) main.dataset.visited = '1'; return; }
    bar.classList.remove('run'); void bar.offsetWidth; bar.classList.add('run');
    main.classList.remove('enter'); void main.offsetWidth; main.classList.add('enter');
  }, [pathname]);

  return null;
}
