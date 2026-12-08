// Russian wording helpers for the admin panel (its interface is Russian only).
import type { LeadKind, LeadStatus, Loc, Mode } from './types';

export const plural = (n: number, f: [string, string, string]): string =>
  f[n % 10 === 1 && n % 100 !== 11 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 1 : 2];
export const count = (n: number, f: [string, string, string]): string => `${n} ${plural(n, f)}`;
export const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const clip = (s: string, n: number): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t;
};
/** The Russian text of a translatable value (lists and tables in the panel are in Russian). */
export const ru = (v: Loc | string | null | undefined): string => (typeof v === 'string' ? v : (v?.ru ?? ''));

export const ST: Record<LeadStatus, string> = { new: 'Новая', work: 'В работе', enrolled: 'Записан', declined: 'Отказ' };
export const MODES: Record<Mode, string> = { offline: 'очно', online: 'онлайн', hybrid: 'очно и онлайн' };
export const KIND_TOPIC: Record<LeadKind, string> = {
  course: 'Курс', corp: 'Обучение команды', exam: 'Экзамен Pearson VUE', pick: 'Подбор курса', program: 'Программа курса', event: 'Мероприятие',
};

const p2 = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTH_NAMES = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
export const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
export const WDL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

/** A calendar day "2026-12-14" as a date (UTC midnight, so it never shifts with the time zone). */
export const day = (iso: string): Date => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
export const isoDay = (d: Date): string => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
export const addDays = (iso: string, n: number): string => isoDay(new Date(+day(iso) + n * 86_400_000));
/** Today in the browser's time zone, as a calendar day. */
export const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
export const daysTo = (iso: string): number => Math.round((+day(iso) - +day(today())) / 86_400_000);
export const ddmm = (iso: string): string => { const d = day(iso); return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}`; };
export const ddmmyyyy = (iso: string): string => `${ddmm(iso)}.${day(iso).getUTCFullYear()}`;
export const rangeOf = (from: string, to: string): string => `${ddmm(from)} – ${ddmm(to)}`;
export const longDay = (iso: string): string => { const d = day(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
export const weekdayOf = (iso: string): number => day(iso).getUTCDay();
export const monthOf = (iso: string): string => { const d = day(iso); return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export const inDays = (n: number): string => (n <= 0 ? 'сегодня' : n === 1 ? 'завтра' : `через ${count(n, ['день', 'дня', 'дней'])}`);

/** "5 мин назад", "вчера", "12 декабря" for a moment in time. */
export function ago(ts: string | number): string {
  const t = new Date(ts), mins = Math.round((Date.now() - +t) / 60_000);
  if (mins < 1) return 'только что';
  if (mins < 60) return `${mins} мин назад`;
  if (mins < 60 * 24 && new Date().getDate() === t.getDate()) return `${Math.round(mins / 60)} ч назад`;
  if (mins < 60 * 48) return 'вчера';
  return `${t.getDate()} ${MONTHS[t.getMonth()]}`;
}
/** "12 декабря 2026, 14:05" */
export const fullDT = (ts: string | number): string => {
  const t = new Date(ts);
  return `${t.getDate()} ${MONTHS[t.getMonth()]} ${t.getFullYear()}, ${p2(t.getHours())}:${p2(t.getMinutes())}`;
};

export const digits = (s: string): string => s.replace(/\D/g, '');
/** "1,4 МБ", "320 КБ" */
export const sizeOf = (bytes: number | null | undefined): string =>
  !bytes ? '' : bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`;

const TR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};
/** An address made from a title: "О центре" → "o-tsentre". */
export const slugify = (s: string): string =>
  s.toLowerCase().split('').map(ch => TR[ch] ?? ch).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
export const isSlug = (s: string): boolean => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);

/** Whether two JSON values are equal, whatever order their keys are in (the server stores keys sorted). */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  const A = a as Record<string, unknown>, B = b as Record<string, unknown>;
  const ka = Object.keys(A).filter(k => A[k] !== undefined), kb = Object.keys(B).filter(k => B[k] !== undefined);
  return ka.length === kb.length && ka.every(k => same(A[k], B[k]));
}
