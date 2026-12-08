'use client';
// Inside the admin panel's preview frame: redraw the page when the draft changes, and keep the
// person on the page they are editing (links to other pages would leave the draft behind).
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { toast } from '@/lib/client';
import type { Locale } from '@/lib/types';

const show = (id: unknown, smooth: boolean) => {
  if (typeof id !== 'string' || !/^[a-z-]+$/.test(id)) return;
  document.getElementById(id)?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
};

/** The intro, on request: the admin panel's «Посмотреть» button next to the intro switch. */
function intro() {
  const root = document.documentElement, pct = document.getElementById('prePct'), bar = document.getElementById('preBar');
  if (!pct || !bar) return;
  root.classList.remove('loaded', 'no-pre');
  const t0 = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / 1100);
    pct.textContent = `00${Math.round(p * 100)}`.slice(-3);
    bar.style.transform = `scaleX(${p})`;
    if (p < 1) requestAnimationFrame(step);
    else root.classList.add('loaded');
  };
  requestAnimationFrame(step);
}

export function PreviewBridge({ locale }: { locale: Locale }) {
  const router = useRouter();
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || !e.data) return;
      if (e.data.type === 'gtc-preview') router.refresh();
      else if (e.data.type === 'gtc-preview-scroll') show(e.data.scroll, !e.data.instant);
      else if (e.data.type === 'gtc-preview-intro') intro();
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!a) return;
      const href = a.getAttribute('href') ?? '';
      if (href.startsWith('#')) return;
      e.preventDefault();
      e.stopPropagation();
      // A link to a block of this page still scrolls to it
      const hash = href.includes('#') ? href.slice(href.indexOf('#') + 1) : '';
      if (hash && document.getElementById(hash)) show(hash, true);
      else toast(locale === 'ru' ? 'Это предпросмотр: переходы по ссылкам отключены' : 'This is a preview: links are switched off');
    };
    window.addEventListener('message', onMessage);
    document.addEventListener('click', onClick, true);
    // Tell the admin panel the page is listening: it answers with the block to show and any newer draft
    if (window.parent !== window) window.parent.postMessage({ type: 'gtc-preview-ready' }, window.location.origin);
    return () => { window.removeEventListener('message', onMessage); document.removeEventListener('click', onClick, true); };
  }, [router, locale]);
  return null;
}
