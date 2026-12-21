import Link from 'next/link';
import { locale as rootLocale } from 'next/root-params';
import { Icon } from '@/components/Icon';
import { getSite } from '@/lib/api';
import { getDict, href, isLocale } from '@/lib/i18n';

export default async function NotFound() {
  const raw = await rootLocale(), locale = isLocale(raw) ? raw : 'ru';
  // The interface texts as the admin panel set them; the standard ones if the API cannot be reached
  const d = getDict(locale, await getSite(locale).catch(() => null));
  return (
    <section className="phead">
      {/* A not-found page gets the layout's metadata; React moves this title into <head>, where it takes over */}
      <title>{d.meta.notFoundTitle}</title>
      <div className="wrap nf">
        <p className="kicker">404</p>
        <h1>{d.misc.notFound}</h1>
        <p>{d.misc.notFoundText}</p>
        <div className="hero__acts">
          <Link className="btn btn-primary btn-lg" href={href(locale, '/courses')}>{d.misc.openCatalog} <Icon name="arrow-right" /></Link>
          <Link className="btn btn-secondary btn-lg" href={href(locale, '/')}>{d.misc.toHome}</Link>
        </div>
      </div>
    </section>
  );
}
