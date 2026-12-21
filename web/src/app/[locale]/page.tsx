import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { HomeBody } from '@/components/Home';
import { SITE_URL, getSite, loadHome } from '@/lib/api';
import { getDict, isLocale } from '@/lib/i18n';
import { clip, pageMeta } from '@/lib/seo';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const site = await getSite(locale), seo = site.settings.seo.pages.home;
  return pageMeta(locale, '/', { title: seo?.title || getDict(locale, site).meta.siteName, description: seo?.description || clip(site.settings.texts.lead, 160), index: seo?.index !== false });
}

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const data = await loadHome(locale, await getSite(locale));
  const { site } = data, t = site.settings.texts;
  // Who we are, for search engines
  const org = {
    '@context': 'https://schema.org',
    '@type': 'EducationalOrganization',
    name: 'Green Train Center',
    url: SITE_URL,
    email: t.email,
    description: clip(t.lead, 300),
    address: site.offices.map(o => ({ '@type': 'PostalAddress', addressLocality: o.city, addressCountry: o.country, streetAddress: o.address })),
    contactPoint: site.offices.map(o => ({ '@type': 'ContactPoint', telephone: o.phone, areaServed: o.country, contactType: 'customer service' })),
  };
  return (
    <>
      <HomeBody data={data} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(org).replace(/</g, '\\u003c') }} />
    </>
  );
}
