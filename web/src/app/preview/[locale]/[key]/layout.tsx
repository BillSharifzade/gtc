import '@/styles/fonts.css';
import '@/styles/site.css';
import '@/styles/extra.css';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/components/SiteShell';
import { draftSite } from '@/lib/api';
import { isLocale } from '@/lib/i18n';

// The admin panel's live preview: the real site drawn with an unsaved draft. The address holds a
// key nobody can guess, the draft expires in a day, and nothing here is cached or indexed.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Предпросмотр', robots: { index: false, follow: false } };

type Props = { children: React.ReactNode; params: Promise<{ locale: string; key: string }> };

export default async function PreviewLayout({ children, params }: Props) {
  const { locale, key } = await params;
  if (!isLocale(locale)) notFound();
  const found = await draftSite(locale, key);
  if (!found) notFound();
  return <SiteShell locale={locale} site={found.site} preview>{children}</SiteShell>;
}
