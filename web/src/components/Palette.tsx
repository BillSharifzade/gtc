'use client';
// Site search (Ctrl+K): courses by name or code, news, and the main sections.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from './Icon';
import { loadCourses, loadNews, openApply } from '@/lib/client';
import { ddmm } from '@/lib/format';
import { fmt, href, type Dict } from '@/lib/i18n';
import { codeLabel } from '@/lib/ui';
import type { CourseCard, Locale, NewsCard } from '@/lib/types';

type Item = { href: string; title: string; code?: string; icon?: string; note?: string };
type Props = { locale: Locale; d: Dict['palette']; sections: { label: string; href: string; icon: string }[]; vendors: { id: string; name: string; kind: string }[] };
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

export function Palette({ locale, d, sections, vendors }: Props) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [courses, setCourses] = useState<CourseCard[] | null>(null);
  const [news, setNews] = useState<NewsCard[]>([]);

  useEffect(() => {
    const toggle = () => {
      const el = dialog.current;
      if (!el) return;
      if (el.open) { el.close(); return; }
      document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(x => x.close());
      setQuery('');
      setActive(0);
      el.showModal();
      input.current?.focus();
      loadCourses(locale).then(setCourses).catch(() => setCourses([]));
      loadNews(locale).then(setNews).catch(() => {});
    };
    window.addEventListener('gtc:palette', toggle);
    return () => window.removeEventListener('gtc:palette', toggle);
  }, [locale]);

  const groups = useMemo<[string, Item[]][]>(() => {
    const q = norm(query).trim(), out: [string, Item[]][] = [];
    const courseItem = (c: CourseCard, note: string): Item => ({ href: href(locale, `/courses/${c.slug}`), title: c.title, code: codeLabel(c.code, vendors.find(v => v.id === c.vendor_id)), note });
    const pages = sections.map(s => ({ href: s.href, title: s.label, icon: s.icon }));
    if (!q) {
      const soon = (courses ?? []).filter(c => c.next).sort((a, b) => a.next!.starts_on.localeCompare(b.next!.starts_on)).slice(0, 4);
      if (soon.length) out.push([d.upcoming, soon.map(c => courseItem(c, ddmm(c.next!.starts_on)))]);
      out.push([d.sections, pages]);
      return out;
    }
    const words = q.split(/\s+/);
    const found = (courses ?? []).filter(c => { const text = norm([c.code, c.title, c.subtitle, c.exam, c.vendor_id].join(' ')); return words.every(w => text.includes(w)); }).slice(0, 8);
    if (found.length) out.push([d.courses, found.map(c => courseItem(c, c.next ? ddmm(c.next.starts_on) : d.onRequest))]);
    const posts = news.filter(n => words.every(w => norm(`${n.title} ${n.excerpt}`).includes(w))).slice(0, 4);
    if (posts.length) out.push([d.news, posts.map(n => ({ href: href(locale, `/news/${n.slug}`), title: n.title, icon: 'news', note: ddmm(n.date) }))]);
    const secs = pages.filter(p => norm(p.title).includes(q));
    if (secs.length) out.push([d.sections, secs]);
    return out;
  }, [query, courses, news, sections, vendors, d, locale]);
  const flat = groups.flatMap(g => g[1]);
  const current = Math.min(active, Math.max(0, flat.length - 1));

  const closePalette = () => (document.getElementById('pal') as HTMLDialogElement | null)?.close();
  const go = (item: Item | undefined) => {
    if (!item) return;
    closePalette();
    router.push(item.href);
  };
  const move = (i: number) => {
    if (!flat.length) return;
    const next = (i + flat.length) % flat.length;
    setActive(next);
    list.current?.querySelector(`[data-i="${next}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  let k = 0;

  return (
    <dialog ref={dialog} id="pal" className="pal" aria-label={d.label}>
      <div className="pal__in">
        <Icon name="search" />
        <input ref={input} type="text" value={query} placeholder={d.placeholder} autoComplete="off" spellCheck={false} role="combobox" aria-expanded="true" aria-controls="palList" aria-label={d.label}
          aria-activedescendant={flat.length ? `po${current}` : undefined}
          onChange={e => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); move(current + 1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(current - 1); }
            else if (e.key === 'Enter') { e.preventDefault(); go(flat[current]); }
          }} />
        <kbd>Esc</kbd>
      </div>
      <div className="pal__list" id="palList" ref={list} role="listbox" aria-label={d.results}>
        {flat.length ? groups.map(([title, items]) => (
          <div key={title} role="group" aria-label={title}>
            <p className="pal__grp label">{title}</p>
            {items.map(it => {
              const i = k++;
              return (
                <a key={it.href + i} id={`po${i}`} data-i={i} className={i === current ? 'pal__item on' : 'pal__item'} role="option" aria-selected={i === current} href={it.href}
                  onMouseMove={() => { if (i !== current) setActive(i); }}
                  onClick={e => { e.preventDefault(); go(it); }}>
                  {it.icon ? <Icon name={it.icon} /> : <code>{it.code}</code>}
                  <span className="t">{it.title}</span>
                  {it.note ? <small>{it.note}</small> : null}
                </a>
              );
            })}
          </div>
        )) : query.trim() ? (
          <p className="pal__none">
            {fmt(d.none, { q: query.trim() })}{' '}
            <button type="button" className="link" onClick={() => { closePalette(); openApply({ mode: 'pick' }); }}>{d.ask}</button>
          </p>
        ) : (
          <p className="pal__none">{d.loading}</p>
        )}
      </div>
      <div className="pal__foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> {d.select}</span><span><kbd>Enter</kbd> {d.open}</span><span><kbd>Esc</kbd> {d.close}</span>
      </div>
    </dialog>
  );
}
