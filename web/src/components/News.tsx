// News cards, the compact column for the first screen, and the placeholder cover.
import Link from 'next/link';
import { Icon, VendorLogo, hasLogo } from './Icon';
import { href, type Dict } from '@/lib/i18n';
import { longDate } from '@/lib/format';
import { inDays } from '@/lib/ui';
import type { Locale, NewsCard as NewsCardT, NewsKind } from '@/lib/types';

const KIND_ICON: Record<NewsKind, string> = { event: 'calendar', report: 'image', vendor: 'award', announce: 'megaphone', article: 'book' };
const VENDOR_WORDS = ['cisco', 'vmware', 'fortinet', 'huawei', 'pearson', 'comptia'];
const vendorIn = (n: { title: string; excerpt: string }) => VENDOR_WORDS.find(v => hasLogo(v) && `${n.title} ${n.excerpt}`.toLowerCase().includes(v));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A branded cover for a publication without a photo: the vendor's logo when the text names one. */
export function NewsArt({ item }: { item: Pick<NewsCardT, 'title' | 'excerpt' | 'kind'> }) {
  const vendor = vendorIn(item);
  return (
    <span className="ncover">
      <svg viewBox="0 0 700 800" aria-hidden="true"><use href="#gtc-mark" /></svg>
      {vendor ? <VendorLogo id={vendor} /> : <Icon name={KIND_ICON[item.kind]} />}
    </span>
  );
}

export function NewsCard({ item, index = 0, d, locale, today }: { item: NewsCardT; index?: number; d: Dict; locale: Locale; today: string }) {
  const date = longDate(locale, item.date, 'auto');
  return (
    <article className="ncard" data-rv style={{ '--d': index } as React.CSSProperties}>
      <div className="ncard__img tone">
        {item.cover ? <img src={item.cover} alt="" loading="lazy" decoding="async" /> : <NewsArt item={item} />}
        {item.upcoming ? <span className="ncard__badge"><Icon name="calendar" />{date}</span> : null}
      </div>
      <div className="ncard__b">
        <span className={`nkind nk-${item.kind}`}>{d.news.kinds[item.kind]}</span>
        <h3><Link href={href(locale, `/news/${item.slug}`)}>{item.title}</Link></h3>
        {item.excerpt ? <p>{item.excerpt}</p> : null}
        <div className="ncard__foot">
          <time dateTime={item.date}>{item.upcoming ? cap(inDays(d, locale, item.date, today)) : date}</time>
          {item.has_gallery ? <span><Icon name="image" />{d.news.photos}</span> : item.registration && item.upcoming ? <span><Icon name="users" />{d.news.registration}</span> : null}
        </div>
      </div>
    </article>
  );
}

/** Three latest publications as a narrow column next to the departures board. */
export function NewsColumn({ items, title, d, locale }: { items: NewsCardT[]; title: string; d: Dict; locale: Locale }) {
  return (
    <aside className="ncol" aria-label={title}>
      <div className="ncol__head"><span>{title}</span><Link href={href(locale, '/news')}>{d.home.newsShort}</Link></div>
      {items.map(n => (
        <Link key={n.slug} className="nmini" href={href(locale, `/news/${n.slug}`)}>
          <span className="nmini__img tone">{n.cover ? <img src={n.cover} alt="" loading="lazy" decoding="async" /> : <NewsArt item={n} />}</span>
          <span><b>{n.title}</b><small>{d.news.kinds[n.kind]} · {longDate(locale, n.date, 'auto')}</small></span>
        </Link>
      ))}
    </aside>
  );
}
