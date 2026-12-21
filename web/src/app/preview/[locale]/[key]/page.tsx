import { notFound } from 'next/navigation';
import { NewsArticle, PageArticle } from '@/components/Article';
import { HomeBody } from '@/components/Home';
import { draftSite, loadHome } from '@/lib/api';
import { todayISO } from '@/lib/format';
import { getDict, isLocale } from '@/lib/i18n';
import type { NewsItem } from '@/lib/types';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string; key: string }> };

export default async function PreviewPage({ params }: Props) {
  const { locale, key } = await params;
  if (!isLocale(locale)) notFound();
  const found = await draftSite(locale, key);
  if (!found) notFound();
  const { site, draft } = found, d = getDict(locale, site), today = todayISO();

  // Design, home-page texts, the footer and interface texts are previewed on the home page
  if (draft.kind === 'design' || draft.kind === 'texts' || draft.kind === 'footer' || draft.kind === 'dict') return <HomeBody data={await loadHome(locale, site)} />;
  if (draft.kind === 'page') return <PageArticle p={{ title: draft.data.title ?? '', blocks: draft.data.blocks ?? [] }} site={site} d={d} locale={locale} />;
  if (draft.kind === 'news') {
    const n = draft.data, date = n.date || today;
    const item: NewsItem = {
      slug: n.slug ?? '', kind: n.kind ?? 'event', date, title: n.title ?? '', excerpt: n.excerpt ?? '', cover: n.cover ?? '',
      registration: !!n.registration, upcoming: date >= today, blocks: n.blocks ?? [], seo: {}, updated_at: '',
    };
    return <NewsArticle n={item} site={site} d={d} locale={locale} today={today} />;
  }
  notFound();
}
