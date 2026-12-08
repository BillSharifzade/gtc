'use client';
// Moving between admin screens without reloading the page, and asking before unsaved work is lost.
import { useEffect, type AnchorHTMLAttributes } from 'react';

export type Question = { title: string; text?: string; ok: string; /** The button that says no; «Отмена» by default. */ cancel?: string; danger?: boolean };
let host: ((q: Question) => Promise<boolean>) | null = null;
/** The shell registers the dialog that asks questions. */
export const bindAsk = (fn: ((q: Question) => Promise<boolean>) | null) => { host = fn; };
/** Asks a yes/no question in a dialog (never the browser's own confirm box). */
export const ask = (q: Question): Promise<boolean> => (host ? host(q) : Promise.resolve(true));

let dirty = false;

/** Opens another admin screen. With unsaved changes on the current one, asks first. */
export function go(to: string, opts: { replace?: boolean; force?: boolean } = {}) {
  const move = () => {
    const samePage = to.split('?')[0] === window.location.pathname;
    if (!samePage) dirty = false;
    window.history[opts.replace ? 'replaceState' : 'pushState'](null, '', to);
    if (!samePage) window.scrollTo(0, 0);
  };
  if (dirty && !opts.force && to.split('?')[0] !== window.location.pathname) {
    void ask({ title: 'Уйти без сохранения?', text: 'На этой странице есть несохранённые изменения — они пропадут.', ok: 'Уйти', cancel: 'Остаться' }).then(yes => { if (yes) move(); });
  } else move();
}

/** Marks the current screen as having unsaved changes (also warns on closing the tab). */
export function useDirty(on: boolean) {
  useEffect(() => {
    dirty = on;
    if (!on) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => { dirty = false; window.removeEventListener('beforeunload', warn); };
  }, [on]);
}

/** A link inside the admin panel. Other addresses behave like ordinary links. */
export function A({ href, onClick, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={href}
      {...rest}
      onClick={e => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !href.startsWith('/admin')) return;
        e.preventDefault();
        go(href);
      }}
    >
      {children}
    </a>
  );
}
