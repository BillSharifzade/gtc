// Small text helpers shared by server and client components.
import type { Dict } from './i18n';
import { count, fmt } from './i18n';
import { daysTo, seatState, seatsLeft } from './format';
import type { Locale, Mode, Office, SessionCore } from './types';

/** A non-breaking space after one- and two-letter words, so a heading never ends a line on «с» or "a". */
export const tidy = (s: string): string => s.replace(/(^|\s)([A-Za-zА-Яа-яЁё]{1,2})\s/g, '$1$2 ');

/** "через 3 дня", "завтра", "in 3 days" */
export function inDays(d: Pick<Dict, 'board' | 'plural'>, locale: Locale, iso: string, today?: string): string {
  const n = daysTo(iso, today);
  if (n <= 0) return d.board.inToday;
  if (n === 1) return d.board.inTomorrow;
  return fmt(d.board.inDays, { n: count(locale, n, d.plural.day) });
}

/** ["Алматы", "очно и онлайн"] or ["Онлайн", "с тренером в прямом эфире"] */
export function whereOf(d: Pick<Dict, 'board'>, offices: Office[], s: { office_id: string | null; mode: Mode }): [string, string] {
  const office = offices.find(o => o.id === s.office_id);
  if (!office) return [d.board.online, d.board.onlineHint];
  return [office.city, s.mode === 'hybrid' ? d.board.hybrid : s.mode === 'online' ? d.board.onlineMode : d.board.offline];
}
/** What stands in a course code's place when the course has none: its vendor's name, or GTC for the centre's own courses. */
export const codeLabel = (code: string, vendor?: { name: string; kind: string }): string => code || (vendor && vendor.kind !== 'own' ? vendor.name : 'GTC');

export const cityOf = (d: Pick<Dict, 'board'>, offices: Office[], officeId: string | null): string => offices.find(o => o.id === officeId)?.city ?? d.board.online;

/** ["few", "Осталось 4 места"] */
export function seatLabel(d: Pick<Dict, 'board' | 'plural'>, locale: Locale, s: Pick<SessionCore, 'seats' | 'booked'>): ['open' | 'few' | 'full', string] {
  const state = seatState(s);
  if (state === 'full') return [state, d.board.full];
  if (state === 'few') return [state, fmt(d.board.few, { n: count(locale, seatsLeft(s), d.plural.seat) })];
  return [state, d.board.open];
}

export type LevelGroup = 'start' | 'pro' | 'expert';
export const levelGroup = (level: string): LevelGroup => (level === 'expert' ? 'expert' : level === 'pro' ? 'pro' : 'start');

/** A payload for the application sheet, carried by any button as data-apply (see components/Interactions.tsx). */
export type ApplyRequest = {
  mode: 'course' | 'corp' | 'exam' | 'pick' | 'program' | 'event';
  course?: { slug: string; title: string };
  /** Upcoming sessions of the course that still have seats: [id, label, phone country code] */
  sessions?: [string, string, string][];
  news?: { slug: string; title: string };
};
export const applyAttr = (r: ApplyRequest): string => JSON.stringify(r);
