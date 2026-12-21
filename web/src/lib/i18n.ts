import type { DictOverrides, Locale } from './types';
import { ru, type Forms } from '@/dict/ru';
import { en } from '@/dict/en';

export const locales: Locale[] = ['ru', 'en'];
export const defaultLocale: Locale = 'ru';
export const isLocale = (v: string | undefined): v is Locale => v === 'ru' || v === 'en';

export type Dict = typeof ru;
const dicts: Record<Locale, Dict> = { ru, en };

/** The {placeholders} a text needs, e.g. "date,n". */
export const placeholders = (text: string): string => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]))].sort().join(',');

/**
 * The dictionary with the admin panel's replacements («Тексты интерфейса») laid over it. A replacement counts only
 * for a text the dictionary has (`nav.apply`, `catalog.found.0`) and only if it keeps that text's {placeholders},
 * so a stale or broken entry falls back to the standard text instead of breaking a page.
 */
export function withOverrides(base: Dict, over: Record<string, string> | undefined): Dict {
  if (!over || !Object.keys(over).length) return base;
  const out = structuredClone(base);
  for (const [path, text] of Object.entries(over)) {
    if (typeof text !== 'string' || !text.trim()) continue;
    const parts = path.split('.'), last = parts.pop() ?? '';
    let node: unknown = out;
    for (const p of parts) node = node && typeof node === 'object' && Object.hasOwn(node, p) ? (node as Record<string, unknown>)[p] : undefined;
    if (!node || typeof node !== 'object' || !Object.hasOwn(node, last)) continue;
    const current = (node as Record<string, unknown>)[last];
    if (typeof current !== 'string' || placeholders(current) !== placeholders(text)) continue;
    (node as Record<string, unknown>)[last] = text;
  }
  return out;
}

const merged = new WeakMap<object, Partial<Record<Locale, Dict>>>();
/** The interface texts in a language; with the site's settings, including the admin panel's replacements. */
export function getDict(locale: Locale, site?: { settings: { dict?: DictOverrides } } | null): Dict {
  const over = site?.settings.dict?.[locale];
  if (!site || !over || !Object.keys(over).length) return dicts[locale];
  const known = merged.get(site)?.[locale];
  if (known) return known;
  const d = withOverrides(dicts[locale], over);
  merged.set(site, { ...merged.get(site), [locale]: d });
  return d;
}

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
