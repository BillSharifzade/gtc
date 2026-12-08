import type { MetadataRoute } from 'next';
import { SITE_URL, getSite, getSitemap } from '@/lib/api';
import { href } from '@/lib/i18n';

// Built on request (the API is not available while the image is being built) and cached for an hour
export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [data, site] = await Promise.all([getSitemap(), getSite('ru')]);
  // A main page hidden from search in «SEO и аналитика» is left out, like hidden courses and news are by the API
  const shown = (key: string) => site.settings.seo.pages?.[key]?.index !== false;
  const entry = (path: string, lastModified?: string, priority = 0.6): MetadataRoute.Sitemap => {
    const languages = { ru: SITE_URL + href('ru', path), en: SITE_URL + href('en', path) };
    return [
      { url: languages.ru, lastModified, priority, alternates: { languages } },
      { url: languages.en, lastModified, priority: priority - 0.1, alternates: { languages } },
    ];
  };
  return [
    ...(shown('home') ? entry('/', undefined, 1) : []),
    ...(shown('courses') ? entry('/courses', undefined, 0.9) : []),
    ...(shown('schedule') ? entry('/schedule', undefined, 0.8) : []),
    ...(shown('news') ? entry('/news', undefined, 0.7) : []),
    ...data.courses.flatMap(c => entry(`/courses/${c.slug}`, c.updated_at, 0.8)),
    ...data.news.flatMap(n => entry(`/news/${n.slug}`, n.updated_at, 0.5)),
    ...data.pages.flatMap(p => entry(`/${p.slug}`, p.updated_at, 0.5)),
  ];
}
