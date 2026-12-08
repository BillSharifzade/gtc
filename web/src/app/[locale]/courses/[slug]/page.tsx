import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon, VendorLogo } from '@/components/Icon';
import { SITE_URL, getCourse, getSite } from '@/lib/api';
import { longDate, price, range, seatState } from '@/lib/format';
import { count, fmt, getDict, href, isLocale, type Dict } from '@/lib/i18n';
import { clip, pageMeta } from '@/lib/seo';
import { applyAttr, cityOf, seatLabel, whereOf } from '@/lib/ui';
import type { Course, Locale, Office } from '@/lib/types';

type Props = { params: Promise<{ locale: string; slug: string }> };

// Course pages are rendered on first visit and then served from the cache
export function generateStaticParams() {
  return [];
}

const kindLabel = (d: Dict, c: Course) => (c.vendor.kind === 'own' ? d.course.kindOwn : fmt(c.vendor.kind === 'technology' ? d.course.kindTechnology : d.course.kindAuthorized, { vendor: c.vendor.name }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isLocale(locale)) return {};
  const c = await getCourse(locale, slug), d = getDict(locale);
  if (!c) return { title: d.meta.notFoundTitle };
  return pageMeta(locale, `/courses/${c.slug}`, {
    title: c.seo.title || clip(fmt(d.meta.courseTitle, { name: `${c.code ? `${c.code}: ` : ''}${c.subtitle || c.title}` }), 70),
    description: c.seo.description || clip(c.description || c.subtitle, 160),
    index: c.seo.index !== false,
    image: c.seo.og || c.cover || undefined,
  });
}

function Cover({ c, d, locale }: { c: Course; d: Dict; locale: Locale }) {
  const facts = [count(locale, c.days, d.plural.day), fmt(d.course.hours, { n: c.hours }), c.exam ? fmt(d.course.examIs, { name: c.exam }) : d.course.certificate];
  return (
    <div className={c.cover ? 'ccover has-img' : 'ccover'}>
      {c.cover ? <img className="ccover__img" src={c.cover} alt="" fetchPriority="high" decoding="async" /> : null}
      <svg className="ccover__mark" viewBox="0 0 700 800" aria-hidden="true"><use href="#gtc-mark" /></svg>
      <div className="ccover__top">
        <span className="ccover__kind">{kindLabel(d, c)}</span>
        <span className="ccover__logo"><VendorLogo id={c.vendor.id} text={c.vendor.kind === 'own' ? 'GTC' : c.vendor.name} /></span>
      </div>
      <div className="ccover__main">
        <span className="ccover__code">{c.code || c.short_name.split(' ').pop() || 'GTC'}</span>
        <ul className="ccover__meta">{facts.map(f => <li key={f}>{f}</li>)}</ul>
      </div>
    </div>
  );
}

/** Structured data: lets search engines show the course with its dates and provider. */
function jsonLd(c: Course, locale: Locale, offices: Office[], d: Dict) {
  const url = SITE_URL + href(locale, `/courses/${c.slug}`);
  return {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name: c.title,
    alternateName: c.subtitle || undefined,
    description: c.description || c.subtitle,
    courseCode: c.code || undefined,
    url,
    inLanguage: locale,
    provider: { '@type': 'EducationalOrganization', name: 'Green Train Center', url: SITE_URL },
    offers: c.price ? { '@type': 'Offer', price: c.price, priceCurrency: c.currency, category: 'Paid', url } : undefined,
    hasCourseInstance: c.sessions.map(s => ({
      '@type': 'CourseInstance',
      courseMode: s.office_id ? (s.mode === 'hybrid' ? ['Onsite', 'Online'] : 'Onsite') : 'Online',
      startDate: s.starts_on,
      endDate: s.ends_on,
      location: s.office_id ? cityOf(d, offices, s.office_id) : undefined,
      courseWorkload: `PT${c.hours}H`,
    })),
  };
}

export default async function CoursePage({ params }: Props) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const [site, c] = await Promise.all([getSite(locale), getCourse(locale, slug)]);
  if (!c) notFound();
  const d = getDict(locale), t = d.course, offices = site.offices;
  const open = c.sessions.filter(s => seatState(s) !== 'full'), first = open[0];
  const topics = c.program.reduce((n, m) => n + m.topics.length, 0), pr = price(locale, c.price, c.currency);
  // What the application form needs to know about this course
  const apply = applyAttr({ mode: 'course', course: { slug: c.slug, title: c.title }, sessions: open.map(s => [s.id, `${range(s.starts_on, s.ends_on)} · ${cityOf(d, offices, s.office_id)}`, offices.find(o => o.id === s.office_id)?.phone_cc ?? '']) });
  const vendorShort = c.vendor.kind === 'own' ? 'GTC' : c.vendor.name;
  return (
    <>
      <div className="wrap course">
        <article>
          <nav className="crumbs" aria-label={t.crumbs}>
            <Link href={href(locale, '/')}>{t.home}</Link><span aria-hidden="true">/</span>
            <Link href={href(locale, '/courses')}>{t.courses}</Link><span aria-hidden="true">/</span>
            <Link href={href(locale, `/courses?v=${c.vendor.id}`)}>{c.vendor.name}</Link>
          </nav>
          <Cover c={c} d={d} locale={locale} />
          <div className="course__tags">
            <span className="tag">{c.vendor.name}</span>
            {c.code ? <span className="tag">{c.code}</span> : null}
            {c.category && c.vendor.kind !== 'own'
              ? <Link className="tag" href={href(locale, `/courses?v=${c.vendor.id}&c=${c.category.id}`)}>{c.category.name}</Link>
              : c.direction ? <span className="tag">{c.direction.name}</span> : null}
          </div>
          <h1>{c.title}</h1>
          {c.subtitle ? <p className="course__ru">{c.subtitle}</p> : null}
          {c.description ? <p className="course__lead">{c.description}</p> : null}
          <div className="course__mcta">
            <button type="button" className="btn btn-primary btn-lg" data-apply={apply}>{t.enroll}</button>
            <span>{first ? fmt(t.nearest, { date: longDate(locale, first.starts_on), city: cityOf(d, offices, first.office_id) }) : t.onRequest}</span>
          </div>
          <dl className="facts">
            <div className="fact"><dt className="label">{t.duration}</dt><dd><b>{count(locale, c.days, d.plural.day)} · {fmt(t.hours, { n: c.hours })}</b></dd></div>
            <div className="fact"><dt className="label">{t.format}</dt><dd><b>{t.formatValue}</b></dd></div>
            <div className="fact"><dt className="label">{t.level}</dt><dd><b>{t.levels[c.level]}</b></dd></div>
            <div className="fact"><dt className="label">{c.exam ? t.exam : t.document}</dt><dd><b>{c.exam || t.certificate}</b></dd></div>
          </dl>
          <section className="csec" id="program">
            <div className="csec__head">
              <div>
                <h2>{t.program}</h2>
                {c.program.length ? <p className="csec__sub">{count(locale, c.program.length, d.plural.module)} · {count(locale, topics, d.plural.topic)}</p> : null}
              </div>
              {c.program.length ? (
                <div className="csec__tools">
                  <button type="button" className="btn btn-secondary btn-sm" data-prog-all><Icon name="expand" /><span>{t.expand}</span></button>
                  <button type="button" className="btn btn-secondary btn-sm" data-prog-print title={d.misc.programTip}><Icon name="printer" />{t.pdf}</button>
                </div>
              ) : null}
            </div>
            {c.program.length ? (
              <ol className="prog">
                {c.program.map((m, i) => (
                  <li key={i}>
                    <details open={i === 0}>
                      <summary>
                        <span className="prog__n">{String(i + 1).padStart(2, '0')}</span>
                        <span className="prog__t">{m.title}</span>
                        <span className="prog__c">{count(locale, m.topics.length, d.plural.topic)}</span>
                        <Icon name="chev-down" />
                      </summary>
                      <ul>{m.topics.map((x, j) => <li key={j}>{x}</li>)}</ul>
                    </details>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="note">
                <p>{fmt(t.noProgram, { vendor: c.vendor.name })}</p>
                <button type="button" className="btn btn-secondary" data-apply={applyAttr({ mode: 'program', course: { slug: c.slug, title: c.title } })}><Icon name="mail" /> {t.getProgram}</button>
              </div>
            )}
          </section>
          {c.audience.length ? (
            <section className="csec"><h2>{t.audience}</h2><ul className="bul">{c.audience.map((x, i) => <li key={i}><Icon name="check" /><span>{x}</span></li>)}</ul></section>
          ) : null}
          {c.prerequisites ? <section className="csec"><h2>{t.prerequisites}</h2><p className="csec__p">{c.prerequisites}</p></section> : null}
        </article>
        <aside className="buy">
          <div className="buy__card">
            <p className="label">{t.price}</p>
            <p className="buy__price">{pr || t.priceOnRequest}</p>
            <p className="hint">{pr ? t.perStudent : t.priceHint}</p>
            <fieldset className="sessions">
              <legend className="label">{t.dates}</legend>
              {c.sessions.length ? c.sessions.map(s => {
                const [city, mode] = whereOf(d, offices, s), [state, label] = seatLabel(d, locale, s);
                return (
                  <label key={s.id} className="sess">
                    <input type="radio" name="sess" value={s.id} defaultChecked={s.id === first?.id} disabled={state === 'full'} />
                    <span><b>{range(s.starts_on, s.ends_on)}</b><small>{city} · {mode}</small><span className={`pill pill--${state}`}>{label}</span></span>
                  </label>
                );
              }) : <p className="hint">{t.noDates}</p>}
            </fieldset>
            <button type="button" className="btn btn-primary btn-lg btn-block" data-apply={apply}>{t.enroll}</button>
            {offices[0]?.telegram ? <a className="btn btn-secondary btn-block" href={offices[0].telegram} target="_blank" rel="noopener"><Icon name="send" /> {t.askTelegram}</a> : null}
            <p className="hint">{t.managerNote}</p>
          </div>
        </aside>
      </div>
      {c.related.length ? (
        <section className="wrap related">
          <h2>{fmt(t.related, { vendor: vendorShort })}</h2>
          <div className="rgrid">
            {c.related.map(x => (
              <Link key={x.slug} className="rcard" href={href(locale, `/courses/${x.slug}`)}>
                <code>{x.code || 'GTC'}</code><b>{x.title}</b>
                <span>{x.next ? fmt(t.relatedStart, { date: longDate(locale, x.next.starts_on), city: cityOf(d, offices, x.next.office_id) }) : t.relatedOnRequest}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(c, locale, offices, d)).replace(/</g, '\\u003c') }} />
    </>
  );
}
