// Everything that is not a built-in section: a page made in the admin panel (/about), or a 404.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageArticle } from '@/components/Article';
import { getPage, getSite } from '@/lib/api';
import { fmt, getDict, isLocale } from '@/lib/i18n';
import { clip, pageMeta } from '@/lib/seo';

type Props = { params: Promise<{ locale: string; rest: string[] }> };

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, rest } = await params;
  if (!isLocale(locale)) return {};
  const [site, p] = await Promise.all([getSite(locale), rest.length === 1 ? getPage(locale, rest[0]) : null]), d = getDict(locale, site);
  if (!p) return { title: d.meta.notFoundTitle, robots: { index: false } };
  const first = p.blocks.find(b => 'text' in b && b.text) as { text: string } | undefined;
  return pageMeta(locale, `/${p.slug}`, { title: p.seo.title || fmt(d.meta.pageTitle, { name: p.title }), description: p.seo.description || clip(first?.text || '', 160), index: p.seo.index !== false, image: p.seo.og });
}

export default async function CustomPage({ params }: Props) {
  const { locale, rest } = await params;
  if (!isLocale(locale) || rest.length !== 1) notFound();
  const [site, p] = await Promise.all([getSite(locale), getPage(locale, rest[0])]);
  if (!p) notFound();
  const d = getDict(locale, site);
  return (
    <PageArticle p={p} site={site} d={d} locale={locale} />
  );
}
