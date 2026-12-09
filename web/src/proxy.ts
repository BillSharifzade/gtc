// Runs before every page request.
//  - Russian is the default language and has no prefix: /courses is rewritten to /ru/courses
//    inside the app, and /ru/courses redirects to /courses. English lives under /en.
//  - Addresses from the old WordPress site redirect to their new pages (the list is edited
//    in the admin panel and comes from the API).
import { NextResponse, type NextRequest } from 'next/server';
import { redirectCache as C } from '@/lib/redirect-cache';

const API = process.env.API_URL || 'http://localhost:8080';
const TTL = 60_000;

async function load() {
  const changes = C.changes;
  let fresh = false;
  try {
    const res = await fetch(`${API}/api/v1/redirects`, { signal: AbortSignal.timeout(1500), cache: 'no-store' });
    if (res.ok) {
      const rows = (await res.json()) as { from: string; to: string }[];
      C.map = new Map(rows.map(r => [r.from, r.to]));
      fresh = true;
    }
  } catch {
    // The API is unreachable: keep the list we already have
  } finally {
    // If the list was edited while we were asking, this copy may predate the edit: leave it marked as old
    if (C.changes === changes) C.loadedAt = Date.now();
    else if (!fresh) C.loadedAt = Date.now() - TTL + 5_000; // the API did not answer: try again soon, not on every request
    C.loading = null;
  }
}
async function oldSiteRedirects() {
  if (Date.now() - C.loadedAt > TTL) {
    C.loading ??= load();
    // The first request, and the first one after the list was edited, wait; other refreshes happen in the background
    if (!C.loadedAt) await C.loading;
  }
  return C.map;
}

export async function proxy(request: NextRequest) {
  const url = request.nextUrl;
  const { pathname, search } = url;

  if (pathname === '/ru' || pathname.startsWith('/ru/')) {
    return NextResponse.redirect(new URL((pathname.slice(3) || '/') + search, request.url), 308);
  }
  // Addresses never end with a slash (old-site ones did)
  const trimmed = pathname.length > 1 && pathname.endsWith('/') ? pathname.replace(/\/+$/, '') || '/' : pathname;
  const english = trimmed === '/en' || trimmed.startsWith('/en/');

  // The old site had its own addresses in both languages (/courses/<long-name>, /en/courses/<long-name>)
  const to = (await oldSiteRedirects()).get(trimmed);
  if (to) return NextResponse.redirect(new URL(to, request.url), 301);
  if (trimmed !== pathname) return NextResponse.redirect(new URL(trimmed + search, request.url), 308);
  if (english) return NextResponse.next();

  url.pathname = pathname === '/' ? '/ru' : `/ru${pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  // Everything except the API, media, internal hooks, the admin panel, draft previews, Next.js internals and files with an extension
  matcher: ['/((?!api/|media/|hooks/|admin(?:/|$)|preview/|_next/|fonts/|.*\\.[\\w]+$).*)'],
};
