import type { MetadataRoute } from 'next';
import { NOINDEX, SITE_URL } from '@/lib/api';

// Read the environment when asked, not when the image is built
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  // A staging copy must stay out of search engines until launch
  if (NOINDEX) return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/preview/', '/api/', '/hooks/'] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
