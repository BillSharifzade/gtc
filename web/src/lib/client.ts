// Browser-only helpers shared by the interactive components.
import type { CourseCard, Locale, NewsCard } from './types';

const cache = new Map<string, Promise<unknown>>();
function once<T>(url: string): Promise<T> {
  let p = cache.get(url) as Promise<T> | undefined;
  if (!p) {
    p = fetch(url).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<T>; });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}
/** The course list for search and the "pick a course" form; fetched once per visit. */
export const loadCourses = (locale: Locale) => once<CourseCard[]>(`/api/v1/courses?lang=${locale}`);
export const loadNews = (locale: Locale) => once<NewsCard[]>(`/api/v1/news?lang=${locale}`);

/** A short message in the corner that disappears by itself. */
export function toast(message: string) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-check"/></svg>';
  el.append(Object.assign(document.createElement('span'), { textContent: message }));
  box.append(el);
  setTimeout(() => el.remove(), 4500);
}

/** Opens the application sheet from code (buttons use the data-apply attribute instead). */
export const openApply = (detail: unknown) => window.dispatchEvent(new CustomEvent('gtc:apply', { detail }));

export type Goal = 'lead' | 'phone' | 'messenger' | 'event';
// The event names Google Analytics receives; Yandex Metrika gets the goal's own name (lead, phone, messenger, event)
const GA_EVENT: Record<Goal, string> = { lead: 'generate_lead', phone: 'phone_click', messenger: 'messenger_click', event: 'event_signup' };
type Counters = Window & { gtag?: (...a: unknown[]) => void; ym?: (...a: unknown[]) => void };
/**
 * Reports a goal to the analytics connected in the admin panel. The goals that are switched on and
 * the Metrika counter number are on <body> (data-goals, data-ym); with no analytics this does nothing.
 */
export function goal(name: Goal) {
  const { goals = '', ym = '' } = document.body.dataset;
  if (!goals.split(' ').includes(name)) return;
  const w = window as Counters;
  try {
    w.gtag?.('event', GA_EVENT[name]);
    if (ym) w.ym?.(Number(ym), 'reachGoal', name);
  } catch { /* a blocked or broken counter must never break the site */ }
}
