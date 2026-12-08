// The body of a news item and of a custom page. Used by their public pages and by the admin
// panel's preview of an unsaved draft.
import Link from 'next/link';
import { Blocks } from './Blocks';
import { longDate, weekday } from '@/lib/format';
import { href, type Dict } from '@/lib/i18n';
import { applyAttr, inDays, tidy } from '@/lib/ui';
import type { Locale, NewsItem, Page, Site } from '@/lib/types';

type Common = { site: Site; d: Dict; locale: Locale };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function NewsArticle({ n, site, d, locale, today }: Common & { n: NewsItem; today: string }) {
  const t = d.news;
  return (
    <article className="art">
      <nav className="crumbs" aria-label={d.course.crumbs}><Link href={href(locale, '/')}>{d.course.home}</Link><span aria-hidden="true">/</span><Link href={href(locale, '/news')}>{d.nav.news}</Link></nav>
      <p className="art__meta"><span className={`nkind nk-${n.kind}`}>{t.kinds[n.kind]}</span><time dateTime={n.date}>{weekday(locale, n.date, 'long')}, {longDate(locale, n.date, true)}</time></p>
      <h1>{tidy(n.title)}</h1>
      {n.excerpt ? <p className="art__lead">{n.excerpt}</p> : null}
      {n.cover ? <figure className="art__cover tone"><img src={n.cover} alt="" fetchPriority="high" decoding="async" /></figure> : null}
      {n.registration && n.upcoming ? (
        <section className="pb pb-cta">
          <div><h2>{t.regOpen}</h2><p>{cap(inDays(d, locale, n.date, today))}, {longDate(locale, n.date)} · {t.regLimited}</p></div>
          <button type="button" className="btn btn-primary btn-lg" data-apply={applyAttr({ mode: 'event', news: { slug: n.slug, title: n.title } })}>{t.register}</button>
        </section>
      ) : null}
      <Blocks blocks={n.blocks} d={d} locale={locale} stats={site.settings.texts.stats} />
    </article>
  );
}

export function PageArticle({ p, site, d, locale }: Common & { p: Pick<Page, 'title' | 'blocks'> }) {
  return (
    <div className="art">
      <nav className="crumbs" aria-label={d.course.crumbs}><Link href={href(locale, '/')}>{d.course.home}</Link><span aria-hidden="true">/</span><span>{p.title}</span></nav>
      {p.blocks[0]?.type === 'hero' ? null : <h1>{p.title}</h1>}
      <Blocks blocks={p.blocks} d={d} locale={locale} stats={site.settings.texts.stats} page />
    </div>
  );
}
