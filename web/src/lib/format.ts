// Dates and money. API dates are plain "YYYY-MM-DD"; they are handled as UTC so the server
// and the visitor's browser always show the same day.
import type { Locale, SessionCore } from './types';

const DAY = 864e5;
const tag = (l: Locale) => (l === 'ru' ? 'ru-RU' : 'en-US');
export const parseDay = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const p2 = (n: number) => String(n).padStart(2, '0');

/** Today's date in the site's time zone, as "YYYY-MM-DD". */
export function todayISO(tz = process.env.NEXT_PUBLIC_SITE_TZ || 'Asia/Almaty'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export const daysTo = (iso: string, today = todayISO()): number => Math.round((+parseDay(iso) - +parseDay(today)) / DAY);

/** "30.11" */
export const ddmm = (iso: string): string => { const d = parseDay(iso); return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}`; };
/** "30.11 – 04.12" */
export const range = (from: string, to: string): string => `${ddmm(from)} – ${ddmm(to)}`;
/** "30 ноября" / "November 30"; the year is added when it is not the current one */
export function longDate(locale: Locale, iso: string, withYear: boolean | 'auto' = false): string {
  const d = parseDay(iso), year = withYear === 'auto' ? d.getUTCFullYear() !== parseDay(todayISO()).getUTCFullYear() : withYear;
  const s = new Intl.DateTimeFormat(tag(locale), { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d);
  return year ? (locale === 'ru' ? `${s} ${d.getUTCFullYear()}` : `${s}, ${d.getUTCFullYear()}`) : s;
}
/** "пн" / "Mon" */
export const weekday = (locale: Locale, iso: string, style: 'short' | 'long' = 'short'): string =>
  new Intl.DateTimeFormat(tag(locale), { weekday: style, timeZone: 'UTC' }).format(parseDay(iso));
/** "Декабрь 2026" / "December 2026" */
export function monthTitle(locale: Locale, iso: string): string {
  const d = parseDay(iso), m = new Intl.DateTimeFormat(tag(locale), { month: 'long', timeZone: 'UTC' }).format(d);
  return `${m.charAt(0).toUpperCase()}${m.slice(1)} ${d.getUTCFullYear()}`;
}
/** Current time in an office: "14:05" */
export function clock(tz: string, locale: Locale = 'ru'): string {
  try { return new Intl.DateTimeFormat(tag(locale), { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(new Date()); } catch { return ''; }
}

const CUR: Record<string, string> = { USD: '$', KZT: '₸', KGS: 'сом', UZS: 'сум', TJS: 'сомони' };
const CUR_EN: Record<string, string> = { USD: '$', KZT: '₸', KGS: 'KGS', UZS: 'UZS', TJS: 'TJS' };
/** "2 000 $" / "$2,000"; empty when the price is on request */
export function price(locale: Locale, value: number | null, currency: string): string {
  if (!value) return '';
  const n = new Intl.NumberFormat(tag(locale), { maximumFractionDigits: 0 }).format(value);
  if (locale === 'ru') return `${n} ${CUR[currency] ?? currency}`;
  return currency === 'USD' || currency === 'KZT' ? `${CUR_EN[currency]}${n}` : `${n} ${CUR_EN[currency] ?? currency}`;
}

export type SeatState = 'open' | 'few' | 'full';
export const seatsLeft = (s: Pick<SessionCore, 'seats' | 'booked'>): number => Math.max(0, s.seats - s.booked);
export const seatState = (s: Pick<SessionCore, 'seats' | 'booked'>): SeatState => { const left = seatsLeft(s); return left <= 0 ? 'full' : left <= 4 ? 'few' : 'open'; };

export const digits = (s: string): string => s.replace(/\D/g, '');
/** Phone number groups after the country code, by country code. */
export const PHONE: Record<string, number[]> = { '992': [2, 3, 2, 2], '7': [3, 3, 2, 2], '996': [3, 2, 2, 2], '998': [2, 3, 2, 2] };
export const phoneHint = (cc: string): string => (PHONE[cc] ?? PHONE['992']).map(n => '0'.repeat(n)).join(' ');
/** Groups a national number as the visitor types: "901234567" → "90 123 45 67" */
export function formatPhone(raw: string, cc: string): string {
  const groups = PHONE[cc] ?? PHONE['992'], max = groups.reduce((a, b) => a + b, 0);
  let d = digits(raw);
  if (d.length > max && d.startsWith(cc)) d = d.slice(cc.length);
  d = d.slice(0, max);
  const out: string[] = [];
  let i = 0;
  for (const g of groups) { if (i >= d.length) break; out.push(d.slice(i, i + g)); i += g; }
  return out.join(' ');
}
