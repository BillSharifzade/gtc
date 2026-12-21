import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { NewsCard } from '@/components/News';
import { getNews, getSite } from '@/lib/api';
import { todayISO } from '@/lib/format';
import { getDict, href, isLocale } from '@/lib/i18n';
import { pageMeta } from '@/lib/seo';
import type { NewsKind } from '@/lib/types';

// Filters come from the query string, so this page is rendered for every request (its data stays cached)
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const KINDS: NewsKind[] = ['event', 'report', 'vendor', 'announce', 'article'];

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const site = await getSite(locale), d = getDict(locale, site), seo = site.settings.seo.pages.news;
  return pageMeta(locale, '/news', { title: seo?.title || `${d.news.title} — ${d.meta.siteName}`, description: seo?.description || d.news.lead, index: seo?.index !== false });
}

export default async function NewsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const [site, all, q] = await Promise.all([getSite(locale), getNews(locale), searchParams]);
  const d = getDict(locale, site), t = d.news, today = todayISO();
  const raw = Array.isArray(q.k) ? q.k[0] : q.k, kind = KINDS.find(k => k === raw);
  const list = kind ? all.filter(n => n.kind === kind) : all;
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <nav className="crumbs" aria-label={d.course.crumbs}><Link href={href(locale, '/')}>{d.course.home}</Link><span aria-hidden="true">/</span><span>{d.nav.news}</span></nav>
          <h1>{t.title}</h1>
          <p>{t.lead}</p>
          <div className="chips">
            <Link className="chip" href={href(locale, '/news')} aria-current={kind ? undefined : 'true'} scroll={false}>{t.all} <span className="muted">{all.length}</span></Link>
            {KINDS.map(k => (
              <Link key={k} className="chip" href={href(locale, `/news?k=${k}`)} aria-current={k === kind ? 'true' : undefined} scroll={false}>{t.kinds[k]} <span className="muted">{all.filter(n => n.kind === k).length}</span></Link>
            ))}
          </div>
        </div>
      </section>
      <div className="wrap nwrap">
        {list.length ? (
          <div className="ngrid">{list.map((n, i) => <NewsCard key={n.slug} item={n} index={i} d={d} locale={locale} today={today} />)}</div>
        ) : (
          <div className="empty"><span className="empty__ic"><Icon name="news" /></span><b>{t.emptyTitle}</b><p>{t.emptyText}</p></div>
        )}
      </div>
    </>
  );
}
