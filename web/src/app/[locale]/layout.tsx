import '@/styles/fonts.css';
import '@/styles/site.css';
import '@/styles/extra.css';
import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/components/SiteShell';
import { SITE_URL, getSite } from '@/lib/api';
import { getDict, isLocale } from '@/lib/i18n';

type Props = { children: React.ReactNode; params: Promise<{ locale: string }> };

// Nothing is rendered at build time (the API is not there yet); each page is rendered on its
// first visit and then kept in the cache.
export function generateStaticParams() {
  return [];
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#000000' },
  ],
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const site = await getSite(locale), d = getDict(locale, site), seo = site.settings.seo;
  return {
    metadataBase: new URL(SITE_URL),
    title: seo.pages.home?.title || d.meta.siteName,
    description: seo.pages.home?.description || undefined,
    applicationName: d.meta.siteName,
    formatDetection: { telephone: false },
    icons: { icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico', sizes: '32x32' }], apple: '/apple-touch-icon.png' },
    verification: { google: seo.gsc || undefined, yandex: seo.ywm || undefined },
    openGraph: { siteName: d.meta.siteName, type: 'website', locale: locale === 'ru' ? 'ru_RU' : 'en_US' },
  };
}

export default async function RootLayout({ children, params }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <SiteShell locale={locale} site={await getSite(locale)}>{children}</SiteShell>;
}
