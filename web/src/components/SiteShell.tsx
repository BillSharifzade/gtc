// The frame around every public page: <html>, fonts, the design from the admin panel, header,
// footer and the interactive layer. The preview of an unsaved draft uses the same frame.
import Script from 'next/script';
import { ApplySheet } from './ApplySheet';
import { Footer } from './Footer';
import { Header, navItems } from './Header';
import { Sprite } from './Icon';
import { Interactions } from './Interactions';
import { Palette } from './Palette';
import { PreviewBridge } from './PreviewBridge';
import { getSessions } from '@/lib/api';
import { bootScript, designCss, fontPreloads } from '@/lib/design';
import { getDict, href } from '@/lib/i18n';
import type { Locale, Site } from '@/lib/types';

/**
 * `preview` is the admin panel's draft preview: no intro, no entrance animations, no analytics and
 * no forms, so the page can be redrawn in place after every edit.
 */
export async function SiteShell({ locale, site, preview, children }: { locale: Locale; site: Site; preview?: boolean; children: React.ReactNode }) {
  const d = getDict(locale, site), D = site.settings.design, seo = site.settings.seo;
  const bar = D.bar, ga = /^G-[A-Z0-9]{6,12}$/i.test(seo.ga) ? seo.ga : '', ym = /^\d{5,10}$/.test(seo.ym) ? seo.ym : '';
  // Goals reported to the counters (see `goal` in lib/client.ts)
  const goals = Object.entries(seo.goals ?? {}).filter(([, on]) => on).map(([k]) => k).join(' ');
  // «Ближайший курс»: the page of the course that starts first (the schedule when there are no dates)
  const next = bar.on && bar.link === 'next' ? (await getSessions(locale, 'schedule'))[0] : undefined;
  const barHref = bar.link === 'next' ? href(locale, next ? `/courses/${next.course.slug}?s=${next.id}` : '/schedule') : bar.link.startsWith('/') ? href(locale, bar.link) : '';
  const sections = [
    { label: d.footer.catalog, href: href(locale, '/courses'), icon: 'book' },
    { label: d.footer.schedule, href: href(locale, '/schedule'), icon: 'calendar' },
    { label: d.footer.news, href: href(locale, '/news'), icon: 'news' },
    ...navItems(d, locale, site).filter(it => it.href.includes('#')).map(it => ({ label: it.label, href: it.href, icon: 'pin' })),
    ...site.menu_pages.map(p => ({ label: p.title, href: href(locale, `/${p.slug}`), icon: 'list' })),
  ];
  return (
    <html lang={locale} className={`no-pre${D.marquee === 'off' ? ' no-marquee' : ''}${preview ? ' loaded' : ''}`} data-theme={D.theme === 'dark' ? 'dark' : 'light'} data-photos={D.photos} suppressHydrationWarning>
      {/* This is the document of the root layouts, where a plain <head> is what the app router expects */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        {fontPreloads(D, locale).map(f => <link key={f} rel="preload" as="font" type="font/woff2" href={f} crossOrigin="anonymous" />)}
        <style dangerouslySetInnerHTML={{ __html: designCss(D) }} />
        {preview ? <meta name="robots" content="noindex, nofollow" /> : <script dangerouslySetInnerHTML={{ __html: bootScript(D) }} />}
      </head>
      <body data-goals={ga || ym ? goals : undefined} data-ym={ym || undefined}>
        {D.preloader ? (
          <div className="pre" id="pre" aria-hidden="true">
            <div className="pre__glow" />
            <div className="pre__in">
              <svg className="pre__mark" viewBox="0 0 700 800" fill="none" strokeWidth="44">
                <path className="d1" pathLength={1} d="M550 148V72Q550 20 498 20H72Q20 20 20 72V498Q20 550 72 550H415" />
                <path className="d2" pathLength={1} d="M680 400V305Q680 250 625 250H210Q155 250 155 305V725Q155 780 210 780H625Q680 780 680 725V640" />
                <path className="d3" pathLength={1} d="M215 393H597" />
                <path className="d4" pathLength={1} d="M415 425V695" />
              </svg>
              <div className="pre__word"><span><i>Green</i></span><span><i>Train</i></span><span><i>Center</i></span></div>
            </div>
            <div className="pre__foot"><span>{d.misc.preloader}</span><span className="pre__pct" id="prePct" suppressHydrationWarning>000</span></div>
            <div className="pre__bar"><i id="preBar" suppressHydrationWarning /></div>
          </div>
        ) : null}
        <div className="nprog" id="nprog" />
        <Sprite />
        <a className="skip" href="#main">{d.nav.skip}</a>
        {bar.on && bar.text ? (
          <div className="abar" role="region" aria-label={bar.text}>
            <div className="wrap abar__in">
              <svg className="i" aria-hidden="true"><use href="#i-sparkle" /></svg>
              <span>{bar.text}</span>
              {barHref && bar.cta ? <a href={barHref}>{bar.cta} <svg className="i" aria-hidden="true"><use href="#i-arrow-right" /></svg></a> : null}
              <button type="button" className="abar__x" data-abar-close={bar.text} aria-label={d.misc.hideBar}><svg className="i" aria-hidden="true"><use href="#i-x" /></svg></button>
            </div>
          </div>
        ) : null}
        <Header d={d} locale={locale} site={site} />
        <main id="main" tabIndex={-1}>{children}</main>
        <Footer d={d} locale={locale} site={site} />
        {preview ? <PreviewBridge locale={locale} /> : (
          <>
            <ApplySheet locale={locale} d={d.apply} offices={site.offices.map(o => ({ id: o.id, city: o.city, cc: o.phone_cc, tz: o.tz }))} vendors={site.vendors.map(v => ({ id: v.id, name: v.name }))} telegram={site.offices[0]?.telegram ?? ''} />
            <Palette locale={locale} d={d.palette} sections={sections} vendors={site.vendors.map(v => ({ id: v.id, name: v.name, kind: v.kind }))} />
          </>
        )}
        <div className="toasts" id="toasts" aria-live="polite" />
        <Interactions locale={locale} labels={{ expand: d.course.expand, collapse: d.course.collapse, close: d.news.close, today: d.board.today }} />
        {ga && !preview ? (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${ga}`} strategy="afterInteractive" />
            <Script id="ga" strategy="afterInteractive">{`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ga}');`}</Script>
          </>
        ) : null}
        {ym && !preview ? (
          <Script id="ym" strategy="afterInteractive">{`(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})(window,document,'script','https://mc.yandex.ru/metrika/tag.js','ym');ym(${ym},'init',{clickmap:true,trackLinks:true,accurateTrackBounce:true,webvisor:${seo.webvisor ? 'true' : 'false'}});`}</Script>
        ) : null}
      </body>
    </html>
  );
}
