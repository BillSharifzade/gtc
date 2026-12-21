import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CATALOG_DEFAULT, Catalog, type CatalogState } from '@/components/Catalog';
import { getCourses, getSite } from '@/lib/api';
import { count, getDict, isLocale } from '@/lib/i18n';
import { pageMeta } from '@/lib/seo';

type Search = Record<string, string | string[] | undefined>;
// Filters come from the query string, so this page is rendered for every request (its data stays cached)
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Search> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const [site, courses] = await Promise.all([getSite(locale), getCourses(locale)]), d = getDict(locale, site), seo = site.settings.seo.pages.courses;
  return pageMeta(locale, '/courses', {
    title: seo?.title || `${d.catalog.title} — ${d.meta.siteName}`,
    description: seo?.description || `${count(locale, courses.length, d.plural.course)}: ${site.vendors.map(v => v.name).join(', ')}.`,
    index: seo?.index !== false,
  });
}

export default async function CatalogPage({ params, searchParams }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const [site, courses, q] = await Promise.all([getSite(locale), getCourses(locale), searchParams]);
  const d = getDict(locale, site), vendor = site.vendors.find(v => v.id === one(q.v));
  // Filters arrive in the address, so a filtered catalog opens exactly as it was shared
  const initial: CatalogState = {
    ...CATALOG_DEFAULT,
    v: vendor?.id ?? 'all',
    c: vendor?.categories.some(c => c.id === one(q.c)) ? one(q.c) : 'all',
    d: site.directions.some(x => x.id === one(q.d)) ? one(q.d) : 'all',
    lvl: ['start', 'pro', 'expert'].includes(one(q.lvl)) ? one(q.lvl) : 'all',
    len: ['short', 'long'].includes(one(q.len)) ? one(q.len) : 'all',
    q: one(q.q).slice(0, 80),
    ex: one(q.ex) === '1',
    dated: one(q.dated) === '1',
    sort: ['date', 'name', 'days', 'price'].includes(one(q.sort)) ? one(q.sort) : 'date',
  };
  const D = site.settings.design;
  return (
    <Catalog
      locale={locale}
      d={{ catalog: d.catalog, finder: d.finder, plural: d.plural, board: d.board, course: d.course }}
      courses={courses}
      vendors={site.vendors}
      directions={site.directions}
      offices={site.offices}
      filters={site.settings.catalog.filters}
      initial={initial}
      threads={D.threads ? D.threadsLevel : null}
    />
  );
}
