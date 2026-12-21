// Server-side access to the API. Responses are cached by Next.js for a minute and refreshed in
// the background; the admin panel can also refresh them at once through /hooks/revalidate.
import type { HomeData } from '@/components/Home';
import { todayISO } from './format';
import { getDict } from './i18n';
import type { BoardSession, Course, CourseCard, Design, DictOverrides, FooterSettings, Locale, NewsCard, NewsItem, Page, Review, Site, Texts } from './types';

const API = process.env.API_URL || 'http://localhost:8080';
const REVALIDATE = 60;

export class ApiError extends Error {
  constructor(public status: number, path: string) {
    super(`API ${status} for ${path}`);
  }
}

async function get<T>(path: string, tags: string[]): Promise<T> {
  const res = await fetch(`${API}/api/v1${path}`, { next: { revalidate: REVALIDATE, tags } });
  if (!res.ok) throw new ApiError(res.status, path);
  return res.json() as Promise<T>;
}
/** Same as `get`, but a missing item is `null` instead of an error. */
async function find<T>(path: string, tags: string[]): Promise<T | null> {
  try {
    return await get<T>(path, tags);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}
const slugOk = (s: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);

export const getSite = (l: Locale) => get<Site>(`/site?lang=${l}`, ['site']);
export const getCourses = (l: Locale) => get<CourseCard[]>(`/courses?lang=${l}`, ['courses']);
// A copy cached before the two lists existed has no `goals` and `outcomes`: give the page empty ones
const whole = (c: Course | null): Course | null => (c ? { ...c, goals: c.goals ?? [], outcomes: c.outcomes ?? [] } : c);
export const getCourse = (l: Locale, slug: string) => (slugOk(slug) ? find<Course>(`/courses/${slug}?lang=${l}`, ['courses']).then(whole) : Promise.resolve(null));
export const getSessions = (l: Locale, scope: 'home' | 'schedule') => get<BoardSession[]>(`/sessions?lang=${l}&scope=${scope}`, ['courses']);
export const getNews = (l: Locale) => get<NewsCard[]>(`/news?lang=${l}`, ['news']);
export const getNewsItem = (l: Locale, slug: string) => (slugOk(slug) ? find<NewsItem>(`/news/${slug}?lang=${l}`, ['news']) : Promise.resolve(null));
export const getPage = (l: Locale, slug: string) => (slugOk(slug) ? find<Page>(`/pages/${slug}?lang=${l}`, ['pages']) : Promise.resolve(null));
export const getReviews = (l: Locale) => get<Review[]>(`/reviews?lang=${l}`, ['site']);
export type SitemapData = Record<'courses' | 'news' | 'pages', { slug: string; updated_at: string }[]>;
export const getSitemap = () => get<SitemapData>('/sitemap', ['courses', 'news', 'pages']);

/** Public address of the site, without a trailing slash. */
export const SITE_URL = (process.env.SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');
/** True on a staging copy: every page tells search engines not to index it (SITE_NOINDEX=true). */
export const NOINDEX = ['1', 'true', 'yes'].includes((process.env.SITE_NOINDEX || '').toLowerCase());

/** Everything the home page shows, for the given site settings (the saved ones, or a draft in the preview). */
export async function loadHome(locale: Locale, site: Site): Promise<HomeData> {
  const [sessions, schedule, courses, reviews, news] = await Promise.all([
    getSessions(locale, 'home'), getSessions(locale, 'schedule'), getCourses(locale), getReviews(locale), getNews(locale),
  ]);
  return { site, d: getDict(locale, site), locale, today: todayISO(), sessions, scheduleTotal: schedule.length, courses, reviews, news };
}

/** An unsaved draft from the admin panel's live preview (never cached). `null` when the key is unknown or a day old. */
export type Draft =
  | { kind: 'design'; data: Design }
  | { kind: 'texts'; data: Texts }
  | { kind: 'footer'; data: FooterSettings }
  | { kind: 'dict'; data: DictOverrides }
  | { kind: 'page'; data: Partial<Page> }
  | { kind: 'news'; data: Partial<NewsItem> }
  | { kind: 'course'; data: Record<string, unknown> };
export async function getDraft(locale: Locale, key: string): Promise<Draft | null> {
  if (!/^[0-9a-f-]{36}$/.test(key)) return null;
  const res = await fetch(`${API}/api/v1/preview/${key}?lang=${locale}`, { cache: 'no-store' });
  return res.ok ? ((await res.json()) as Draft) : null;
}
/** The saved site settings with a design, texts, footer or interface-texts draft laid over them, plus the draft itself. */
export async function draftSite(locale: Locale, key: string): Promise<{ site: Site; draft: Draft } | null> {
  const [site, draft] = await Promise.all([getSite(locale), getDraft(locale, key)]);
  if (!draft) return null;
  const settings = { ...site.settings };
  if (draft.kind === 'design') settings.design = { ...settings.design, ...draft.data };
  if (draft.kind === 'texts') settings.texts = { ...settings.texts, ...draft.data };
  if (draft.kind === 'footer') settings.footer = { ...settings.footer, ...draft.data };
  // The draft carries both languages (its "v" keeps the API from reducing it); this page needs its own
  if (draft.kind === 'dict') settings.dict = { [locale]: draft.data[locale] ?? {} };
  return { site: { ...site, settings }, draft };
}
