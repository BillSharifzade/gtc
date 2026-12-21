import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from './Header';
import { href, type Dict } from '@/lib/i18n';
import { digits } from '@/lib/format';
import type { FooterColumn, Locale, Site } from '@/lib/types';

/** An extra link from the admin panel: our own pages through the router, the rest as plain links (other sites in a new tab). */
function Extra({ url, label, locale }: { url: string; label: string; locale: Locale }) {
  if (url.startsWith('/')) return <Link href={href(locale, url)}>{label}</Link>;
  const away = url.startsWith('https://');
  return <a href={url} {...(away ? { target: '_blank', rel: 'noopener' } : {})}>{label}</a>;
}

export function Footer({ d, locale, site }: { d: Dict; locale: Locale; site: Site }) {
  const f = d.footer, home = href(locale, '/'), email = site.settings.texts.email, s = site.settings.footer ?? {};
  const off = new Set(site.settings.design.sections.filter(x => !x.on).map(x => x.id));
  const hide = new Set(s.hide ?? []);
  const extra = (col: FooterColumn): ReactNode[] =>
    (s.links ?? []).filter(l => l.col === col && l.label && l.url).map((l, i) => <li key={`x${i}`}><Extra url={l.url} label={l.label} locale={locale} /></li>);
  const year = new Date().getFullYear();
  return (
    <footer className="ftr" id="footer">
      <div className="wrap">
        <div className="ftr__grid">
          <div className="ftr__about">
            <Brand d={d} locale={locale} />
            <p>{s.blurb || f.blurb}</p>
          </div>
          <div>
            <h4>{f.learn}</h4>
            <ul>
              {hide.has('catalog') ? null : <li><Link href={href(locale, '/courses')}>{f.catalog}</Link></li>}
              {hide.has('schedule') ? null : <li><Link href={href(locale, '/schedule')}>{f.schedule}</Link></li>}
              {off.has('vue') || hide.has('exams') ? null : <li><Link href={`${home}#vue`}>{f.exams}</Link></li>}
              {off.has('corp') || hide.has('corporate') ? null : <li><Link href={`${home}#corporate`}>{f.corporate}</Link></li>}
              {extra('learn')}
            </ul>
          </div>
          <div>
            <h4>{f.center}</h4>
            <ul>
              {off.has('about') || hide.has('about') ? null : <li><Link href={`${home}#about`}>{f.about}</Link></li>}
              {hide.has('news') ? null : <li><Link href={href(locale, '/news')}>{f.news}</Link></li>}
              {off.has('corp') || hide.has('reviews') ? null : <li><Link href={`${home}#corporate`}>{f.reviews}</Link></li>}
              {off.has('contacts') || hide.has('offices') ? null : <li><Link href={`${home}#contacts`}>{f.offices}</Link></li>}
              {extra('center')}
            </ul>
          </div>
          <div>
            <h4>{f.contact}</h4>
            <ul>
              {hide.has('email') || !email ? null : <li><a href={`mailto:${email}`}>{email}</a></li>}
              {hide.has('phones') ? null : site.offices.filter(o => o.phone).map(o => (
                <li key={o.id}><a className="mono" href={`tel:+${digits(o.phone)}`}>{o.phone}</a> <span className="muted">{o.city}</span></li>
              ))}
              {extra('contact')}
            </ul>
          </div>
        </div>
        <div className="ftr__giant" aria-hidden="true">Green Train Center</div>
        <div className="ftr__bottom">
          <span>{s.copyright ? s.copyright.replaceAll('{year}', String(year)) : `© ${year} Green Train Center`}</span>
          <span>{site.offices.map(o => o.city).join(' · ')}</span>
        </div>
      </div>
    </footer>
  );
}
