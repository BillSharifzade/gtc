import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NewsArticle } from '@/components/Article';
import { NewsCard } from '@/components/News';
import { SITE_URL, getNews, getNewsItem, getSite } from '@/lib/api';
import { todayISO } from '@/lib/format';
import { fmt, getDict, href, isLocale } from '@/lib/i18n';
import { clip, pageMeta } from '@/lib/seo';

type Props = { params: Promise<{ locale: string; slug: string }> };

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isLocale(locale)) return {};
  const [site, n] = await Promise.all([getSite(locale), getNewsItem(locale, slug)]), d = getDict(locale, site);
  if (!n) return { title: d.meta.notFoundTitle };
  const first = n.blocks.find(b => 'text' in b && b.text) as { text: string } | undefined;
  return pageMeta(locale, `/news/${n.slug}`, {
    title: n.seo.title || fmt(d.meta.newsTitle, { name: n.title }),
    description: n.seo.description || clip(n.excerpt || first?.text || '', 160),
    index: n.seo.index !== false,
    image: n.seo.og || n.cover || undefined,
    type: 'article',
  });
}

export default async function ArticlePage({ params }: Props) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const [site, n, all] = await Promise.all([getSite(locale), getNewsItem(locale, slug), getNews(locale)]);
  if (!n) notFound();
  const d = getDict(locale, site), t = d.news, today = todayISO(), more = all.filter(x => x.slug !== n.slug).slice(0, 3);
  const url = SITE_URL + href(locale, `/news/${n.slug}`);
  const ld = n.upcoming && (n.kind === 'event' || n.kind === 'announce')
    ? { '@context': 'https://schema.org', '@type': 'Event', name: n.title, description: n.excerpt, startDate: n.date, url, image: n.cover ? SITE_URL + n.cover : undefined, organizer: { '@type': 'Organization', name: 'Green Train Center', url: SITE_URL } }
    : { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: n.title, description: n.excerpt, datePublished: n.date, dateModified: n.updated_at, url, image: n.cover ? SITE_URL + n.cover : undefined, publisher: { '@type': 'Organization', name: 'Green Train Center', url: SITE_URL } };
  return (
    <>
      <NewsArticle n={n} site={site} d={d} locale={locale} today={today} />
      {more.length ? (
        <section className="wrap related">
          <h2>{t.more}</h2>
          <div className="ngrid">{more.map((x, i) => <NewsCard key={x.slug} item={x} index={i} d={d} locale={locale} today={today} />)}</div>
        </section>
      ) : null}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
    </>
  );
}
