// The home page, block by block. Order and visibility come from the design settings,
// texts and photos from the admin panel; see app/[locale]/page.tsx.
import Link from 'next/link';
import { Board } from './Board';
import { Icon, VendorLogo } from './Icon';
import { NewsCard, NewsColumn } from './News';
import { Threads } from './Threads';
import { count, fmt, href, nf, type Dict } from '@/lib/i18n';
import { clock, daysTo, digits, longDate } from '@/lib/format';
import { applyAttr, tidy } from '@/lib/ui';
import type { BoardSession, CourseCard, Locale, NewsCard as NewsCardT, Review, SectionId, Site } from '@/lib/types';

export type HomeData = {
  site: Site;
  d: Dict;
  locale: Locale;
  today: string;
  /** Upcoming sessions of courses shown on the home page. */
  sessions: BoardSession[];
  /** Number of dates on the schedule page. */
  scheduleTotal: number;
  courses: CourseCard[];
  reviews: Review[];
  news: NewsCardT[];
};
type P = { data: HomeData };
const MARQUEE = ['cisco', 'vmware', 'fortinet', 'huawei', 'pearson', 'comptia', 'isc2', 'citrix', 'netapp'];
const css = (vars: Record<string, string | number>) => vars as React.CSSProperties;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('');

export function Hero({ data }: P) {
  const { site, d, locale, today, sessions, news } = data, D = site.settings.design, t = site.settings.texts;
  const next = sessions[0], latest = news.slice(0, 3);
  // The badges beside the heading: texts and the number from «Тексты сайта», else the standard ones
  const B = t.badges ?? {}, trained = B.trained?.value ?? 10000, plus = B.trained?.suffix ?? '+';
  const board = <Board sessions={sessions.slice(0, D.boardRows)} offices={site.offices} vendors={site.vendors} d={d} locale={locale} today={today} total={data.scheduleTotal} flip />;
  const city = next ? site.offices.find(o => o.id === next.office_id)?.city ?? d.board.online : '';
  return (
    <section className="hero" id="top">
      <div className="hero__glow" aria-hidden="true" />
      {D.threads ? <Threads name="hero" level={D.threadsLevel} className="hero__fx" /> : null}
      <div className="wrap">
        {D.badges && (B.auth?.on !== false || B.trained?.on !== false || B.vue?.on !== false) ? (
          <div className="hero__badges" data-h style={css({ '--i': 5 })} aria-hidden="true">
            {B.auth?.on === false ? null : <div className="fbadge" style={{ top: 6, right: 84 }}><span className="fbadge__ic"><VendorLogo id="cisco" bare /></span><span><b>{B.auth?.title || d.hero.badgeAuth}</b><small>{B.auth?.sub || d.hero.badgeAuthSub}</small></span></div>}
            {B.trained?.on === false ? null : <div className="fbadge" style={{ top: 128, right: 0 }}><span className="fbadge__ic"><Icon name="users" /></span><span><b data-count={trained} data-suffix={plus}>{nf(locale, trained)}{plus}</b><small>{B.trained?.label || d.hero.badgeTrained}</small></span></div>}
            {B.vue?.on === false ? null : <div className="fbadge" style={{ top: 250, right: 112 }}><span className="fbadge__ic"><VendorLogo id="pearson" bare /></span><span><b>{B.vue?.title || d.hero.badgeVue}</b><small>{B.vue?.sub || d.hero.badgeVueSub}</small></span></div>}
          </div>
        ) : null}
        {D.announce && next ? (
          <Link className="announce" href={href(locale, `/courses/${next.course.slug}?s=${next.id}`)} data-h style={css({ '--i': 0 })}>
            <span className="announce__tag">{daysTo(next.starts_on, today) <= 14 ? d.hero.soon : d.hero.open}</span>
            <span><b>{next.course.short_name || next.course.code || next.course.title}</b> — {fmt(d.hero.starts, { date: longDate(locale, next.starts_on), city })}</span>
            <Icon name="arrow-right" />
          </Link>
        ) : null}
        <h1 className="hero__h1" data-h style={css({ '--i': 1 })}>
          {tidy(t.h1)}{t.h1b ? <> <span className="h1b">{tidy(t.h1b)}</span></> : null}
        </h1>
        <p className="hero__lead" data-h style={css({ '--i': 2 })}>{t.lead}</p>
        <div className="hero__acts" data-h style={css({ '--i': 3 })}>
          <button type="button" className="finder" data-palette><Icon name="search" /><span>{d.hero.find}</span><kbd data-kbd>Ctrl K</kbd></button>
          <button type="button" className="btn btn-primary btn-lg" data-apply={applyAttr({ mode: 'pick' })}>{d.hero.pick} <Icon name="arrow-right" /></button>
        </div>
        <p className="hero__meta" data-h style={css({ '--i': 4 })}><Icon name="pin" /><span>{t.eyebrow}</span></p>
        <div data-h style={css({ '--i': 5 })}>
          {D.newsHero && latest.length ? <div className="hboard">{board}<NewsColumn items={latest} title={t.newsK} d={d} locale={locale} /></div> : board}
        </div>
      </div>
    </section>
  );
}

function Logos({ data }: P) {
  const lane = MARQUEE.map(k => <VendorLogo key={k} id={k} />);
  return (
    <section className="logos" aria-label={data.d.home.logos}>
      <p className="logos__head"><span className="kicker">{data.d.home.logos}</span></p>
      <div className="marquee">
        <div className="marquee__track">
          <div className="marquee__lane">{lane}</div>
          <div className="marquee__lane" aria-hidden="true">{lane}</div>
        </div>
      </div>
    </section>
  );
}

function Directions({ data }: P) {
  const { site, d, locale, courses, sessions } = data, t = site.settings.texts;
  return (
    <section className="sec" id="directions">
      <div className="wrap">
        <div className="sec__head" data-rv>
          <div><p className="kicker">{t.dirsK}</p><h2 className="h2">{tidy(t.dirsH)}</h2></div>
          <Link className="btn btn-secondary" href={href(locale, '/courses')}>{d.home.catalogAll} · {count(locale, courses.length, d.plural.course)} <Icon name="arrow-right" /></Link>
        </div>
        <div className="dirs" data-rv>
          {site.vendors.map((v, i) => {
            const list = courses.filter(c => c.vendor_id === v.id), next = sessions.find(s => s.course.vendor_id === v.id);
            return (
              <Link key={v.id} className="dir" href={href(locale, `/courses?v=${v.id}`)} style={css({ '--d': i })}>
                <span className="dir__top">
                  <span className="dir__logo"><VendorLogo id={v.id} text={v.name} /></span>
                  <span className="label">{count(locale, list.length, d.plural.course)}</span>
                </span>
                <p>{v.description}</p>
                <span className="dir__codes">{list.filter(c => c.show_home && (c.code || c.short_name)).sort((a, b) => Number(!a.next) - Number(!b.next)).slice(0, 5).map(c => <code key={c.slug}>{c.code || c.short_name.split(' ').pop()}</code>)}</span>
                <span className="dir__foot">
                  <span>{next ? fmt(d.home.nextStart, { date: longDate(locale, next.starts_on) }) : d.home.onRequest}</span>
                  <Icon name="arrow-up-right" />
                </span>
              </Link>
            );
          })}
          {/* The last card fills what is left of its row, whatever the number of vendors */}
          <div className="dir dir--ask" style={css({ '--d': site.vendors.length, '--span3': 3 - (site.vendors.length % 3), '--span2': 2 - (site.vendors.length % 2) })}>
            <span className="dir__name">{d.home.askTitle}</span>
            <p>{d.home.askText}</p>
            <button type="button" className="btn btn-lg" data-apply={applyAttr({ mode: 'pick' })}>{d.hero.pick} <Icon name="arrow-right" /></button>
          </div>
        </div>
      </div>
    </section>
  );
}

function Steps({ data }: P) {
  const t = data.site.settings.texts;
  return (
    <section className="sec" id="steps">
      <div className="wrap">
        <div className="sec__head" data-rv><div><p className="kicker">{t.stepsK}</p><h2 className="h2">{tidy(t.stepsH)}</h2></div></div>
        <ol className="steps" data-rv>
          {t.steps.map((s, i) => (
            <li key={i} className="step" style={css({ '--d': i })}><span className="step__dot">{i + 1}</span><h3>{s.title}</h3><p>{s.text}</p></li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Corporate({ data }: P) {
  const { site, d, reviews } = data, t = site.settings.texts;
  return (
    <section className="sec" id="corporate">
      <div className="wrap corp">
        <div data-rv>
          <p className="kicker">{t.corpK}</p>
          <h2 className="h2">{tidy(t.corpH)}</h2>
          <p className="sub">{t.corpSub}</p>
          <ul className="checks">
            {t.corpChecks.map((c, i) => <li key={i}><Icon name="check" /><span><b>{c.title}</b><span>{c.text}</span></span></li>)}
          </ul>
          <button type="button" className="btn btn-dark btn-lg" data-apply={applyAttr({ mode: 'corp' })}>{t.corpBtn}</button>
          {t.trusted.length ? (
            <div className="trusted"><p className="label">{d.home.trusted}</p><ul>{t.trusted.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          ) : null}
        </div>
        {reviews.length ? (
          <div className="quotes">
            {reviews.map((r, i) => (
              <figure key={r.id} className="quote" data-rv style={css({ '--d': i })}>
                <blockquote>{r.body}</blockquote>
                <figcaption>
                  <span className="quote__who">
                    {r.photo ? <img src={r.photo} alt="" width={44} height={44} loading="lazy" decoding="async" /> : <span className="ava">{initials(r.name)}</span>}
                    <span><b>{r.name}</b><span>{[r.role, r.company].filter(Boolean).join(', ')}</span></span>
                  </span>
                  {r.course ? <span className="tag">{r.course}</span> : null}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function NewsBlock({ data }: P) {
  const { site, d, locale, today, news } = data, t = site.settings.texts, list = news.slice(0, 3);
  if (!list.length) return null;
  return (
    <section className="sec" id="news">
      <div className="wrap">
        <div className="sec__head" data-rv>
          <div><p className="kicker">{t.newsK}</p><h2 className="h2">{tidy(t.newsH)}</h2></div>
          <Link className="btn btn-secondary" href={href(locale, '/news')}>{d.home.newsAll} <Icon name="arrow-right" /></Link>
        </div>
        <div className="ngrid">{list.map((n, i) => <NewsCard key={n.slug} item={n} index={i} d={d} locale={locale} today={today} />)}</div>
      </div>
    </section>
  );
}

function Vue({ data }: P) {
  const { site, d } = data, t = site.settings.texts, steps = t.vueSteps.filter(Boolean);
  return (
    <section className="vue" id="vue">
      <div className="wrap vue__in">
        <div data-rv>
          <p className="kicker">{t.vueK}</p>
          <h2 className="h2">{tidy(t.vueH)}</h2>
          <p className="sub">{t.vueSub}</p>
          {steps.length ? <ol className="vue__steps">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol> : null}
          <div className="vue__logos">{['cisco', 'vmware', 'fortinet', 'comptia', 'isc2'].map(k => <VendorLogo key={k} id={k} />)}</div>
          <div className="vue__acts"><button type="button" className="btn btn-primary btn-lg" data-apply={applyAttr({ mode: 'exam' })}>{t.vueBtn} <Icon name="arrow-right" /></button></div>
        </div>
        <div className="vue__img" data-rv style={css({ '--d': 2 })}>
          <img src={site.settings.slots.vue} alt={d.home.vueAlt} width={860} height={582} loading="lazy" decoding="async" />
        </div>
      </div>
    </section>
  );
}

function About({ data }: P) {
  const { site, locale } = data, t = site.settings.texts, slots = site.settings.slots;
  return (
    <section className="sec" id="about">
      <div className="wrap">
        <div className="about">
          <div data-rv>
            <p className="kicker">{t.aboutK}</p>
            <h2 className="h2">{tidy(t.aboutH)}</h2>
            {t.aboutP1 ? <p className="sub">{t.aboutP1}</p> : null}
            {t.aboutP2 ? <p className="sub">{t.aboutP2}</p> : null}
          </div>
          {t.statsOn ? (
            <ul className="stats" data-rv style={css({ '--d': 1 })}>
              {t.stats.map((s, i) => (
                <li key={i} style={css({ '--d': i })}><b data-count={s.value} data-suffix={s.suffix}>{nf(locale, s.value)}{s.suffix}</b><span>{s.label}</span></li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="mosaic">
          {[1, 2, 3, 4].map((n, i) => (
            <figure key={n} className="tone" data-rv style={css({ '--d': i })}>
              <img src={slots[`about-${n}`]} alt={t.caps[i] || ''} loading="lazy" decoding="async" />
              {t.caps[i] ? <figcaption>{t.caps[i]}</figcaption> : null}
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

function Consultation({ data }: P) {
  const { site, d } = data, t = site.settings.texts, team = site.settings.design.ctaMode !== 'photo';
  const telegram = site.offices[0]?.telegram;
  return (
    <section className={team ? 'cta cta--team' : 'cta'} id="cta">
      {team ? null : <img className="cta__img" src={site.settings.slots.cta} alt="" width={820} height={720} loading="lazy" decoding="async" />}
      <div className="wrap cta__in">
        <div className="cta__text" data-rv>
          <p className="kicker">{t.ctaK}</p>
          <h2>{tidy(t.ctaH)}</h2>
          <p>{t.ctaSub}</p>
          <div className="cta__acts">
            <button type="button" className="btn btn-lg btn-white" data-apply={applyAttr({ mode: 'pick' })}>{d.hero.pick} <Icon name="arrow-right" /></button>
            {telegram ? <a className="btn btn-lg btn-ghost-light" href={telegram} target="_blank" rel="noopener"><Icon name="send" /> {d.home.telegram}</a> : null}
          </div>
        </div>
        {team ? (
          <div className="team" data-rv style={css({ '--d': 2 })}>
            <div className="team__head"><span className="live"><i />{d.home.managers}</span><span>{t.ctaNote}</span></div>
            {t.team.map((m, i) => {
              const city = site.offices.find(o => o.id === m.office_id)?.city ?? '', who = m.name || city;
              return (
                <div key={i} className="tm">
                  <span className="tm__ph">{m.photo ? <img src={m.photo} alt="" loading="lazy" decoding="async" /> : <Icon name="user" />}</span>
                  <span className="tm__t"><b>{who}</b><small>{m.name ? [m.role, city].filter(Boolean).join(' · ') : m.role}</small></span>
                  <a className="tm__go" href={m.telegram || telegram} target="_blank" rel="noopener" aria-label={fmt(d.home.writeTo, { name: who })}><Icon name="send" /><span>{d.home.write}</span></a>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Contacts({ data }: P) {
  const { site, d, locale } = data, t = site.settings.texts;
  return (
    <section className="sec" id="contacts">
      <div className="wrap">
        <div className="sec__head" data-rv>
          <div><p className="kicker">{t.contactsK}</p><h2 className="h2">{tidy(t.contactsH)}</h2></div>
          <a className="btn btn-secondary" href={`mailto:${t.email}`}><Icon name="mail" /> {t.email}</a>
        </div>
        <div className="offices">
          {site.offices.map((o, i) => (
            <article key={o.id} className="office" data-rv style={css({ '--d': i })}>
              <div className="office__top">
                <h3>{o.city}</h3>
                <span className="office__time" data-tz={o.tz} title={d.home.localTime}><Icon name="clock" /><span suppressHydrationWarning>{clock(o.tz, locale)}</span></span>
              </div>
              <p className="label">{o.country}</p>
              <address>{o.address}</address>
              {o.note ? <p className="office__note">{o.note}</p> : null}
              {o.phone ? <a className="office__phone" href={`tel:+${digits(o.phone)}`}>{o.phone}</a> : null}
              {o.phone2 ? <a className="office__phone" href={`tel:+${digits(o.phone2)}`}>{o.phone2}</a> : null}
              <div className="office__acts">
                {o.telegram ? <a className="btn btn-secondary btn-sm" href={o.telegram} target="_blank" rel="noopener"><Icon name="send" /> Telegram</a> : null}
                {o.whatsapp ? <a className="btn btn-secondary btn-sm" href={`https://wa.me/${o.whatsapp}`} target="_blank" rel="noopener"><Icon name="chat" /> WhatsApp</a> : null}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export const SECTIONS: Record<SectionId, (p: P) => React.ReactNode> = {
  logos: Logos, dirs: Directions, steps: Steps, corp: Corporate, news: NewsBlock, vue: Vue, about: About, cta: Consultation, contacts: Contacts,
};

/** The whole home page: the first screen, then the blocks the design settings switch on, in their order. */
export function HomeBody({ data }: P) {
  return (
    <>
      <Hero data={data} />
      {data.site.settings.design.sections.filter(s => s.on && SECTIONS[s.id]).map(s => {
        const Section = SECTIONS[s.id];
        return <Section key={s.id} data={data} />;
      })}
    </>
  );
}
