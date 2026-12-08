import type { Locale } from './types';
import { ru, type Forms } from '@/dict/ru';
import { en } from '@/dict/en';

export const locales: Locale[] = ['ru', 'en'];
export const defaultLocale: Locale = 'ru';
export const isLocale = (v: string | undefined): v is Locale => v === 'ru' || v === 'en';

export type Dict = typeof ru;
const dicts: Record<Locale, Dict> = { ru, en };
export const getDict = (locale: Locale): Dict => dicts[locale];

/** Russian pages have no prefix, English ones live under /en. `path` starts with "/". */
export function href(locale: Locale, path: string): string {
  if (locale === defaultLocale) return path;
  return path === '/' ? '/en' : `/en${path}`;
}

/** Fills {placeholders} in a dictionary string. */
export function fmt(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
}

export type { Forms };
const rules: Record<Locale, Intl.PluralRules> = { ru: new Intl.PluralRules('ru'), en: new Intl.PluralRules('en') };
/** "5 курсов", "2 курса", "1 course": the word that goes with a number. */
export function word(locale: Locale, n: number, forms: Forms): string {
  const k = rules[locale].select(n) as keyof Forms;
  return forms[k] ?? forms.other;
}
export const count = (locale: Locale, n: number, forms: Forms): string => `${nf(locale, n)} ${word(locale, n, forms)}`;
export const nf = (locale: Locale, n: number): string => new Intl.NumberFormat(locale === 'ru' ? 'ru-RU' : 'en-US').format(n);
