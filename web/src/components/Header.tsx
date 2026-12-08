import Link from 'next/link';
import { Icon, Mark } from './Icon';
import { href, type Dict } from '@/lib/i18n';
import { applyAttr } from '@/lib/ui';
import type { Locale, Site } from '@/lib/types';

export function Brand({ d, locale }: { d: Dict; locale: Locale }) {
  return (
    <Link className="brand" href={href(locale, '/')} aria-label={d.brandHome}>
      <Mark className="brand__mark" />
      <span>{d.brand}</span>
    </Link>
  );
}

/** Menu entries. Links to home-page blocks disappear when the block is switched off in the admin panel. */
export function navItems(d: Dict, locale: Locale, site: Site): { href: string; label: string; key: string }[] {
  const off = new Set(site.settings.design.sections.filter(s => !s.on).map(s => s.id));
  const home = href(locale, '/');
  const items = [
    { href: href(locale, '/courses'), label: d.nav.courses, key: 'courses' },
    { href: href(locale, '/schedule'), label: d.nav.schedule, key: 'schedule' },
    { href: href(locale, '/news'), label: d.nav.news, key: 'news' },
    ...(off.has('vue') ? [] : [{ href: `${home}#vue`, label: d.nav.exams, key: '' }]),
    ...(off.has('corp') ? [] : [{ href: `${home}#corporate`, label: d.nav.corporate, key: '' }]),
    ...(off.has('about') ? [] : [{ href: `${home}#about`, label: d.nav.about, key: '' }]),
    ...(off.has('contacts') ? [] : [{ href: `${home}#contacts`, label: d.nav.contacts, key: '' }]),
    ...site.menu_pages.map(p => ({ href: href(locale, `/${p.slug}`), label: p.title, key: p.slug })),
  ];
  return items;
}

export function Header({ d, locale, site }: { d: Dict; locale: Locale; site: Site }) {
  const items = navItems(d, locale, site), other: Locale = locale === 'ru' ? 'en' : 'ru';
  const links = items.map(it => (
    <Link key={it.href} href={it.href} data-nav={it.key || undefined}>{it.label}</Link>
  ));
  return (
    <header className="hdr">
      <div className="wrap hdr__in">
        <Brand d={d} locale={locale} />
        <nav className="nav" aria-label={d.nav.label}>{links}</nav>
        <div className="hdr__end">
          <button type="button" className="kbtn" data-palette aria-label={d.nav.search}>
            <Icon name="search" /><span>{d.nav.search}</span><kbd data-kbd>Ctrl K</kbd>
          </button>
          {/* A plain link: the script in Interactions points it at the same page in the other language */}
          <a className="lang" href={href(other, '/')} hrefLang={other} lang={other} data-lang-switch={other} aria-label={d.nav.otherLangLabel} title={d.nav.otherLang}>{other.toUpperCase()}</a>
          <button type="button" className="btn btn-ghost btn-icon" data-theme-toggle aria-label={d.nav.theme} title={d.nav.theme}>
            <Icon name="sun" className="t-l" /><Icon name="moon" className="t-d" />
          </button>
          <button type="button" className="btn btn-primary hdr__cta" data-apply={applyAttr({ mode: 'pick' })}>{d.nav.apply}</button>
          <button type="button" className="btn btn-ghost btn-icon hdr__menu" data-menu aria-expanded="false" aria-controls="mnav" aria-label={d.nav.menu}>
            <Icon name="menu" />
          </button>
        </div>
      </div>
      <div className="mnav" id="mnav" hidden>
        <div className="wrap">
          <nav aria-label={d.nav.menu}>{links}</nav>
          <button type="button" className="btn btn-primary btn-lg btn-block" data-apply={applyAttr({ mode: 'pick' })}>{d.nav.apply}</button>
        </div>
      </div>
    </header>
  );
}
