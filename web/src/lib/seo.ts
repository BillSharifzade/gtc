// Page metadata: title, description, canonical address and the link to the other language.
import type { Metadata } from 'next';
import { NOINDEX } from './api';
import { href } from './i18n';
import type { Locale } from './types';

type Input = { title: string; description?: string; index?: boolean; image?: string; type?: 'website' | 'article' };

/** `path` is the page address without a language prefix, e.g. "/courses/ccna". */
export function pageMeta(locale: Locale, path: string, { title, description, index = true, image, type = 'website' }: Input): Metadata {
  const url = href(locale, path);
  return {
    title,
    description: description || undefined,
    alternates: { canonical: url, languages: { ru: href('ru', path), en: href('en', path), 'x-default': href('ru', path) } },
    robots: NOINDEX ? { index: false, follow: false } : index ? undefined : { index: false, follow: true },
    openGraph: { title, description: description || undefined, url, type, images: image ? [image] : undefined },
  };
}

/** Shortens text to about `max` characters at a word boundary. */
export function clip(text: string, max: number): string {
  const s = (text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : s;
}
