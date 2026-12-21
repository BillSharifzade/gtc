import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Board } from '@/components/Board';
import { getSessions, getSite } from '@/lib/api';
import { monthTitle, todayISO } from '@/lib/format';
import { getDict, href, isLocale } from '@/lib/i18n';
import { pageMeta } from '@/lib/seo';
import { applyAttr } from '@/lib/ui';
import type { BoardSession } from '@/lib/types';

// Filters come from the query string, so this page is rendered for every request (its data stays cached)
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const site = await getSite(locale), d = getDict(locale, site), seo = site.settings.seo.pages.schedule;
  return pageMeta(locale, '/schedule', { title: seo?.title || `${d.schedule.title} — ${d.meta.siteName}`, description: seo?.description, index: seo?.index !== false });
}

export default async function SchedulePage({ params, searchParams }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const [site, all, q] = await Promise.all([getSite(locale), getSessions(locale, 'schedule'), searchParams]);
  const d = getDict(locale, site), t = d.schedule, today = todayISO();
  // ?city=almaty or ?city=online
  const pick = Array.isArray(q.city) ? q.city[0] : q.city;
  const city = pick === 'online' || site.offices.some(o => o.id === pick) ? pick : undefined;
  const list = all.filter(s => !city || (city === 'online' ? !s.office_id : s.office_id === city));
  const months: [string, BoardSession[]][] = [];
  for (const s of list) {
    const key = monthTitle(locale, s.starts_on), last = months.at(-1);
    if (last && last[0] === key) last[1].push(s); else months.push([key, [s]]);
  }
  const chips: [string | undefined, string][] = [[undefined, t.allCities], ...site.offices.map(o => [o.id, o.city] as [string, string]), ['online', d.board.online]];
  return (
    <>
      <section className="phead">
        <div className="wrap">
          <nav className="crumbs" aria-label={d.course.crumbs}><Link href={href(locale, '/')}>{d.course.home}</Link><span aria-hidden="true">/</span><span>{d.nav.schedule}</span></nav>
          <h1>{t.title}</h1>
          <p>{t.lead} <button type="button" className="link" data-apply={applyAttr({ mode: 'pick' })}>{t.leadLink}</button>{t.leadEnd}</p>
          <div className="chips">
            {chips.map(([id, label]) => (
              <Link key={id ?? 'all'} className="chip" href={href(locale, id ? `/schedule?city=${id}` : '/schedule')} aria-current={id === city ? 'true' : undefined} scroll={false}>{label}</Link>
            ))}
          </div>
        </div>
      </section>
      <div className="wrap sched">
        {months.length
          ? months.map(([title, sessions]) => <section key={title}><h2>{title}</h2><Board sessions={sessions} offices={site.offices} vendors={site.vendors} d={d} locale={locale} today={today} head={false} /></section>)
          : <Board sessions={[]} offices={site.offices} vendors={site.vendors} d={d} locale={locale} today={today} head={false} />}
      </div>
    </>
  );
}
