import Link from 'next/link';
import { Brand } from './Header';
import { href, type Dict } from '@/lib/i18n';
import { digits } from '@/lib/format';
import type { Locale, Site } from '@/lib/types';

export function Footer({ d, locale, site }: { d: Dict; locale: Locale; site: Site }) {
  const f = d.footer, home = href(locale, '/'), email = site.settings.texts.email;
  const off = new Set(site.settings.design.sections.filter(s => !s.on).map(s => s.id));
  return (
    <footer className="ftr">
      <div className="wrap">
        <div className="ftr__grid">
          <div className="ftr__about">
            <Brand d={d} locale={locale} />
            <p>{f.blurb}</p>
          </div>
          <div>
            <h4>{f.learn}</h4>
            <ul>
              <li><Link href={href(locale, '/courses')}>{f.catalog}</Link></li>
              <li><Link href={href(locale, '/schedule')}>{f.schedule}</Link></li>
              {off.has('vue') ? null : <li><Link href={`${home}#vue`}>{f.exams}</Link></li>}
              {off.has('corp') ? null : <li><Link href={`${home}#corporate`}>{f.corporate}</Link></li>}
            </ul>
          </div>
          <div>
            <h4>{f.center}</h4>
            <ul>
              {off.has('about') ? null : <li><Link href={`${home}#about`}>{f.about}</Link></li>}
              <li><Link href={href(locale, '/news')}>{f.news}</Link></li>
              {off.has('corp') ? null : <li><Link href={`${home}#corporate`}>{f.reviews}</Link></li>}
              {off.has('contacts') ? null : <li><Link href={`${home}#contacts`}>{f.offices}</Link></li>}
              <li><a href="https://www.youtube.com/channel/UCKtN0cknuc-N621cFdCO4Wg" target="_blank" rel="noopener">YouTube</a></li>
            </ul>
          </div>
          <div>
            <h4>{f.contact}</h4>
            <ul>
              <li><a href={`mailto:${email}`}>{email}</a></li>
              {site.offices.map(o => (
                <li key={o.id}><a className="mono" href={`tel:+${digits(o.phone)}`}>{o.phone}</a> <span className="muted">{o.city}</span></li>
              ))}
            </ul>
          </div>
        </div>
        <div className="ftr__giant" aria-hidden="true">Green Train Center</div>
        <div className="ftr__bottom">
          <span>© {new Date().getFullYear()} Green Train Center</span>
          <span>{site.offices.map(o => o.city).join(' · ')}</span>
        </div>
      </div>
    </footer>
  );
}
