// The API calls this after content is saved in the admin panel, so visitors see the change at once
// instead of waiting for the one-minute cache to expire. Reachable only inside the server network
// (the reverse proxy does not expose /hooks) and protected by a shared secret.
import { revalidateTag } from 'next/cache';
import type { NextRequest } from 'next/server';
import { forgetRedirects } from '@/lib/redirect-cache';

const TAGS = ['site', 'courses', 'news', 'pages'];

export async function POST(request: NextRequest) {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret || request.headers.get('x-revalidate-secret') !== secret) {
    return Response.json({ ok: false }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as { tags?: unknown };
  const asked = Array.isArray(body.tags) ? body.tags.filter((t): t is string => typeof t === 'string' && TAGS.includes(t)) : TAGS;
  asked.forEach(tag => revalidateTag(tag, { expire: 0 }));
  // The redirects from old addresses are not a page cache: the proxy keeps them in memory
  const redirects = Array.isArray(body.tags) && body.tags.includes('redirects');
  if (redirects) forgetRedirects();
  return Response.json({ ok: true, tags: redirects ? [...asked, 'redirects'] : asked });
}
