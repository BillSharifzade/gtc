'use client';
// The course catalog: search, vendor tabs, filters (each vendor has its own categories and its own
// set of filters, configured in the admin panel), cards or a list, and a three-question course finder.
// Filters live in the address bar, so a filtered catalog can be shared as a link.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Icon, VendorLogo } from './Icon';
import { Threads } from './Threads';
import { toast } from '@/lib/client';
import { ddmm, longDate, price, seatState } from '@/lib/format';
import { count, fmt, href, word, type Dict } from '@/lib/i18n';
import { applyAttr, cityOf, codeLabel, levelGroup, seatLabel, type LevelGroup } from '@/lib/ui';
import type { CourseCard, Design, Direction, FilterGroups, Locale, Office, Vendor } from '@/lib/types';

export type CatalogState = { v: string; c: string; d: string; lvl: string; len: string; q: string; ex: boolean; dated: boolean; sort: string };
export const CATALOG_DEFAULT: CatalogState = { v: 'all', c: 'all', d: 'all', lvl: 'all', len: 'all', q: '', ex: false, dated: false, sort: 'date' };
type Key = 'v' | 'c' | 'd' | 'lvl' | 'len';

type Props = {
  locale: Locale;
  d: Pick<Dict, 'catalog' | 'finder' | 'plural' | 'board' | 'course'>;
  courses: CourseCard[];
  vendors: Vendor[];
  directions: Direction[];
  offices: Office[];
  filters: FilterGroups;
  initial: CatalogState;
  threads: Design['threadsLevel'] | null;
};

const norm = (s: string) => (s || '').toLowerCase().replace(/ё/g, 'е');
// People type vendor names the way they hear them
const SYN: Record<string, string> = { 'сиско': 'cisco', 'циско': 'cisco', 'вмвар': 'vmware', 'вмвэр': 'vmware', 'вмваре': 'vmware', 'фортинет': 'fortinet', 'фортигейт': 'fortigate', 'хуавей': 'huawei', 'хуавэй': 'huawei', 'хуавеи': 'huawei', 'итил': 'itil', 'циссп': 'cissp', 'ссна': 'ccna', 'ццна': 'ccna', 'всфер': 'vsphere' };
const expand = (w: string) => { for (const [k, v] of Object.entries(SYN)) if (w.startsWith(k) || (w.length >= 3 && k.startsWith(w))) return v; return w; };
const LEVEL_BARS: Record<LevelGroup, number> = { start: 1, pro: 2, expert: 3 };
/** «Cisco, VMware и Fortinet» */
const listed = (names: string[], locale: Locale) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${locale === 'ru' ? 'и' : 'and'} ${names[names.length - 1]}`);
const catIcon = (x: string) => /secur|безопас|nse|soc/i.test(x) ? 'shield' : /data ?center|цод|vsan|хранил/i.test(x) ? 'server' : /collab|horizon|рабоч/i.test(x) ? 'chat' : /облак|cloud/i.test(x) ? 'globe' : /управл|itil|manage/i.test(x) ? 'layers' : /hcip|expert/i.test(x) ? 'award' : /network|сет|nsx|hcia|vsphere/i.test(x) ? 'network' : 'tag';
const Bars = ({ n }: { n: number }) => <span className="lvl" data-n={n} aria-hidden="true"><i /><i /><i /></span>;

// Cards or list: the visitor's choice is remembered between visits (in localStorage)
const VIEW_KEY = 'gtc-cat-view', VIEW_EVENT = 'gtc:cat-view';
const readView = (): 'cards' | 'list' => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards'; } catch { return 'cards'; } };
const watchView = (notify: () => void) => { window.addEventListener(VIEW_EVENT, notify); window.addEventListener('storage', notify); return () => { window.removeEventListener(VIEW_EVENT, notify); window.removeEventListener('storage', notify); }; };
const saveView = (v: 'cards' | 'list') => { try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode */ } window.dispatchEvent(new Event(VIEW_EVENT)); };

/** Wraps every search word found in `text` in <mark>. */
function Hl({ text, words }: { text: string; words: string[] }) {
  const low = norm(text), marks: [number, number][] = [];
  for (const w of words) { let i = low.indexOf(w); while (w && i !== -1) { marks.push([i, i + w.length]); i = low.indexOf(w, i + w.length); } }
  if (!marks.length) return <>{text}</>;
  marks.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const m of marks) { const l = merged.at(-1); if (l && m[0] <= l[1]) l[1] = Math.max(l[1], m[1]); else merged.push([...m]); }
  const out: React.ReactNode[] = [];
  let pos = 0;
  merged.forEach(([a, b], i) => { out.push(text.slice(pos, a), <mark key={i}>{text.slice(a, b)}</mark>); pos = b; });
  out.push(text.slice(pos));
  return <>{out}</>;
}

export function Catalog({ locale, d, courses, vendors, directions, offices, filters, initial, threads }: Props) {
  const t = d.catalog;
  const [s, setS] = useState<CatalogState>(initial);
  const view = useSyncExternalStore(watchView, readView, () => 'cards' as const);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const finder = useRef<HTMLDialogElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  // Keep the address in step with the filters, without adding history entries
  useEffect(() => {
    const p = new URLSearchParams();
    (['v', 'c', 'd', 'lvl', 'len'] as Key[]).forEach(k => { if (s[k] !== 'all') p.set(k, s[k]); });
    if (s.ex) p.set('ex', '1');
    if (s.dated) p.set('dated', '1');
    if (s.q.trim()) p.set('q', s.q.trim());
    if (s.sort !== 'date') p.set('sort', s.sort);
    const url = window.location.pathname + (p.size ? `?${p}` : '');
    if (url !== window.location.pathname + window.location.search) window.history.replaceState(null, '', url);
  }, [s]);

  const vendor = vendors.find(v => v.id === s.v);
  // Which filter groups the visitor sees: one set for "all courses", one per vendor
  const G: FilterGroups = vendor ? vendor.filters : { ...filters, cat: false };
  const words = useMemo(() => norm(s.q).trim().split(/\s+/).filter(Boolean).map(expand), [s.q]);
  const vendorName = (id: string) => vendors.find(v => v.id === id)?.name ?? id;
  const hay = useMemo(() => new Map(courses.map(c => [c.slug, norm([c.code, c.title, c.subtitle, vendorName(c.vendor_id), directions.find(x => x.id === c.direction_id)?.name, vendor?.categories.find(x => x.id === c.category_id)?.name, c.exam].join(' '))])), [courses, vendors, directions]); // eslint-disable-line react-hooks/exhaustive-deps

  const match = (k: Key, v: string, c: CourseCard) => v === 'all' || (k === 'v' ? c.vendor_id === v : k === 'c' ? c.category_id === v : k === 'd' ? c.direction_id === v : k === 'lvl' ? levelGroup(c.level) === v : v === 'short' ? c.days <= 3 : c.days >= 4);
  /** Courses that pass every active filter except `skip` (used for the counters next to each option). */
  const filtered = (skip?: Key, st: CatalogState = s) => {
    const g: FilterGroups = st.v === 'all' ? { ...filters, cat: false } : vendors.find(v => v.id === st.v)?.filters ?? filters;
    return courses.filter(c =>
      (skip === 'v' || match('v', st.v, c)) && (skip === 'c' || skip === 'v' || !g.cat || match('c', st.c, c)) &&
      (skip === 'd' || !g.dir || match('d', st.d, c)) && (skip === 'lvl' || !g.lvl || match('lvl', st.lvl, c)) &&
      (skip === 'len' || !g.len || match('len', st.len, c)) &&
      (!g.ex || !st.ex || !!c.exam) && (!g.dated || !st.dated || !!c.next) && words.every(w => hay.get(c.slug)?.includes(w)));
  };
  const set = (patch: Partial<CatalogState>) => setS(prev => ({ ...prev, ...patch, ...(patch.v !== undefined && patch.c === undefined ? { c: 'all' } : {}) }));
  const reset = () => setS(prev => ({ ...CATALOG_DEFAULT, sort: prev.sort }));

  const list = useMemo(() => {
    const next = (c: CourseCard) => c.next?.starts_on ?? '9999';
    const by: Record<string, (a: CourseCard, b: CourseCard) => number> = {
      name: (a, b) => a.title.localeCompare(b.title),
      days: (a, b) => a.days - b.days || a.title.localeCompare(b.title),
      price: (a, b) => (a.price || 1e12) - (b.price || 1e12) || a.title.localeCompare(b.title),
      date: (a, b) => next(a).localeCompare(next(b)) || a.title.localeCompare(b.title),
    };
    return filtered().sort(by[s.sort] ?? by.date);
  }, [s, courses, words]); // eslint-disable-line react-hooks/exhaustive-deps

  const levelName: Record<LevelGroup, string> = { start: t.levelStart, pro: t.levelPro, expert: t.levelExpert };
  const levelFor: Record<LevelGroup, string> = { start: t.forStart, pro: t.forPro, expert: t.forExpert };
  const chips: [keyof CatalogState, string][] = [];
  if (s.q.trim()) chips.push(['q', `«${s.q.trim()}»`]);
  if (vendor) chips.push(['v', vendor.name]);
  if (G.cat && s.c !== 'all') chips.push(['c', vendor?.categories.find(x => x.id === s.c)?.name ?? s.c]);
  if (G.dir && s.d !== 'all') chips.push(['d', directions.find(x => x.id === s.d)?.name ?? s.d]);
  if (G.lvl && s.lvl !== 'all') chips.push(['lvl', levelName[s.lvl as LevelGroup] ?? s.lvl]);
  if (G.len && s.len !== 'all') chips.push(['len', s.len === 'short' ? t.short : t.long]);
  if (G.ex && s.ex) chips.push(['ex', t.withExam]);
  if (G.dated && s.dated) chips.push(['dated', t.dated]);
  const activeFilters = chips.filter(([k]) => k !== 'q').length;
  const nextStart = courses.filter(c => c.next).map(c => c.next!.starts_on).sort()[0];
  const security = directions.find(x => x.id === 'security');
  const quick: [string, Partial<CatalogState>][] = [
    ...(G.lvl ? [[t.quickBeginner, { lvl: 'start' }] as [string, Partial<CatalogState>]] : []),
    ...(G.ex ? [[t.quickExam, { ex: true }] as [string, Partial<CatalogState>]] : []),
    ...(G.dated ? [[t.quickDated, { dated: true }] as [string, Partial<CatalogState>]] : []),
    ...(security ? [[security.name, { v: 'all', d: security.id }] as [string, Partial<CatalogState>]] : []),
    ['CCNA', { q: 'CCNA' }], ['vSphere', { q: 'vSphere' }],
  ];
  const quickOn = (p: Partial<CatalogState>) => Object.entries(p).every(([k, v]) => (k === 'q' ? norm(s.q) === norm(String(v)) : s[k as keyof CatalogState] === v));
  const toggleQuick = (p: Partial<CatalogState>) => {
    const on = quickOn(p), patch: Partial<CatalogState> = {};
    for (const k of Object.keys(p) as (keyof CatalogState)[]) (patch as Record<string, unknown>)[k] = on ? CATALOG_DEFAULT[k] : p[k];
    set(patch);
  };

  /* ---------- pieces ---------- */
  const option = (k: Key, v: string, label: string, icon: React.ReactNode) => {
    const n = filtered(k).filter(c => match(k, v, c)).length;
    return (
      <button key={v} type="button" className="fopt2" aria-pressed={s[k] === v} aria-disabled={n ? undefined : true} onClick={() => set({ [k]: v })}>
        <span className="fic">{icon}</span><span>{label}</span><span className="n">{n}</span>
      </button>
    );
  };
  const flag = (k: 'ex' | 'dated', title: string, hint: string) => (
    <button type="button" className="ftoggle" role="switch" aria-checked={s[k]} onClick={() => set({ [k]: !s[k] })}>
      <span><b>{title}</b><small>{hint}</small></span><span className="switch" aria-checked={s[k]} />
    </button>
  );
  // Only categories that actually have courses
  const cats = G.cat && vendor ? vendor.categories.filter(x => courses.some(c => c.vendor_id === vendor.id && c.category_id === x.id)) : [];
  const filterGroups = (
    <>
      {cats.length ? (
        <div className="fbox">
          <h3>{fmt(t.categories, { vendor: vendor!.name })}</h3>
          {option('c', 'all', t.allCategories, <Icon name="grid" />)}
          {cats.map(x => option('c', x.id, x.name, <Icon name={catIcon(x.name)} />))}
        </div>
      ) : null}
      {G.dir ? (
        <div className="fbox">
          <h3>{t.direction}</h3>
          {option('d', 'all', t.allDirections, <Icon name="grid" />)}
          {directions.map(x => option('d', x.id, x.name, <Icon name={x.icon} />))}
        </div>
      ) : null}
      {G.lvl ? (
        <div className="fbox">
          <h3>{t.level}</h3>
          {option('lvl', 'all', t.anyLevel, <Bars n={0} />)}
          {(['start', 'pro', 'expert'] as LevelGroup[]).map(k => option('lvl', k, levelName[k], <Bars n={LEVEL_BARS[k]} />))}
        </div>
      ) : null}
      {G.len ? (
        <div className="fbox">
          <h3>{t.length}</h3>
          {option('len', 'all', t.anyLength, <Icon name="clock" />)}
          {option('len', 'short', t.short, <Icon name="zap" />)}
          {option('len', 'long', t.long, <Icon name="calendar" />)}
        </div>
      ) : null}
      {G.ex || G.dated ? (
        <div className="fbox">
          {G.ex ? flag('ex', t.withExam, t.withExamHint) : null}
          {G.dated ? flag('dated', t.dated, t.datedHint) : null}
        </div>
      ) : null}
    </>
  );

  const card = (c: CourseCard, i: number) => {
    const v = vendors.find(x => x.id === c.vendor_id), lv = levelGroup(c.level), pr = price(locale, c.price, c.currency);
    const cat = v?.kind !== 'own' ? v?.categories.find(x => x.id === c.category_id)?.name : undefined;
    return (
      <article key={c.slug} className="ccard" style={{ '--d': i } as React.CSSProperties}>
        <div className="ccard__top">
          <VendorLogo id={c.vendor_id} text={v?.kind === 'own' ? 'GTC' : v?.name} />
          {c.code ? <span className="ccard__code"><Hl text={c.code} words={words} /></span> : null}
        </div>
        <h3><Link href={href(locale, `/courses/${c.slug}`)}><Hl text={c.title} words={words} /></Link></h3>
        <p className="ccard__ru"><Hl text={c.subtitle} words={words} /></p>
        <div className="ccard__meta">
          {cat ? <span className="mchip"><Icon name={catIcon(cat)} />{v && cat.startsWith(`${v.name} `) ? cat.slice(v.name.length + 1) : cat}</span> : null}
          <span className="mchip"><Icon name="clock" />{count(locale, c.days, d.plural.day)}</span>
          <span className="mchip"><Bars n={LEVEL_BARS[lv]} />{levelFor[lv]}</span>
          {c.exam ? <span className="mchip mchip--ex"><Icon name="award" />{t.exam}</span> : null}
        </div>
        <div className="ccard__foot">
          <div className="ccard__date">
            {c.next ? (
              <><b><i className={`dot dot--${seatState(c.next)}`} />{fmt(t.startOn, { date: longDate(locale, c.next.starts_on) })}</b><small>{cityOf(d, offices, c.next.office_id)} · {seatLabel(d, locale, c.next)[1].toLowerCase()}</small></>
            ) : (
              <><b>{t.datesOnRequest}</b><small>{t.groupForYou}</small></>
            )}
          </div>
          <div className={pr ? 'ccard__price' : 'ccard__price is-ask'}>{pr || t.priceOnRequest}<small>{pr ? t.perStudent : t.priceLabel}</small></div>
        </div>
        <Icon name="arrow-up-right" className="ccard__go" />
      </article>
    );
  };
  const row = (c: CourseCard) => (
    <Link key={c.slug} className="crow" href={href(locale, `/courses/${c.slug}`)}>
      <span className="crow__code"><Hl text={codeLabel(c.code, vendors.find(v => v.id === c.vendor_id))} words={words} /></span>
      <span className="crow__title"><b><Hl text={c.title} words={words} /></b><small>{vendorName(c.vendor_id)} · <Hl text={c.subtitle} words={words} /></small></span>
      <span className="crow__days">{count(locale, c.days, d.plural.day)}</span>
      <span className="crow__next">{c.next ? <><b>{ddmm(c.next.starts_on)}</b><small>{cityOf(d, offices, c.next.office_id)}</small></> : <small>{t.onRequest}</small>}</span>
      <span className="crow__price">{price(locale, c.price, c.currency) || <span className="muted">—</span>}</span>
      <Icon name="arrow-right" />
    </Link>
  );

  /* ---------- course finder: three plain questions that set the filters ---------- */
  const f = d.finder;
  const questions: { title: string; key: string; options: [string, string, string, string][] }[] = [
    { title: f.q1, key: 'lvl', options: [['start', f.q1a[0], f.q1a[1], 'zap'], ['pro', f.q1b[0], f.q1b[1], 'layers'], ['expert', f.q1c[0], f.q1c[1], 'award'], ['all', f.q1d[0], f.q1d[1], 'sparkle']] },
    { title: f.q2, key: 'd', options: [...directions.slice(0, 3).map(x => [x.id, x.name, f.q2hints[x.id] ?? '', x.icon] as [string, string, string, string]), ['all', f.q2any[0], f.q2any[1], 'sparkle']] },
    { title: f.q3, key: 'goal', options: [['exam', f.q3a[0], f.q3a[1], 'award'], ['dated', f.q3b[0], f.q3b[1], 'calendar'], ['all', f.q3c[0], f.q3c[1], 'sparkle']] },
  ];
  const pick = (value: string) => {
    const a = { ...answers, [questions[step].key]: value };
    setAnswers(a);
    if (step < questions.length - 1) { setStep(step + 1); return; }
    let st: CatalogState = { ...CATALOG_DEFAULT, sort: s.sort, d: a.d ?? 'all', lvl: a.lvl ?? 'all', ex: a.goal === 'exam', dated: a.goal === 'dated' };
    let n = filtered(undefined, st).length, relaxed = false;
    if (!n) { st = { ...st, ex: false, dated: false }; n = filtered(undefined, st).length; relaxed = true; }
    if (!n) { st = { ...st, lvl: 'all' }; n = filtered(undefined, st).length; }
    setS(st);
    finder.current?.close();
    results.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast(fmt(relaxed ? f.relaxed : f.done, { n: count(locale, n, d.plural.course) }));
  };
  const openFinder = () => { setStep(0); setAnswers({}); finder.current?.showModal(); };
  const Q = questions[step];

  return (
    <>
      <section className="chero">
        {threads ? <Threads name="catalog" level={threads} className="chero__fx" /> : null}
        <div className="wrap">
          <nav className="crumbs" aria-label={d.course.crumbs}><Link href={href(locale, '/')}>{d.course.home}</Link><span aria-hidden="true">/</span><span>{d.course.courses}</span></nav>
          <div className="chero__row">
            <div>
              <h1>{t.title}</h1>
              <p className="chero__sub">{fmt(t.lead, { vendors: listed(vendors.filter(v => v.kind !== 'own').map(v => v.name), locale) })}</p>
            </div>
            <dl className="chero__stats">
              <div><dt>{t.statCourses}</dt><dd>{courses.length}</dd></div>
              <div><dt>{t.statVendors}</dt><dd>{vendors.filter(v => v.kind !== 'own').length}</dd></div>
              <div><dt>{t.statNext}</dt><dd>{nextStart ? longDate(locale, nextStart) : '—'}</dd></div>
            </dl>
          </div>
          <div className="csearch">
            <label className="csearch__box">
              <Icon name="search" /><span className="sr">{t.searchLabel}</span>
              <input ref={search} type="search" placeholder={t.searchPh} value={s.q} data-cat-q autoComplete="off" spellCheck={false} onChange={e => set({ q: e.target.value })} />
              {s.q ? <button type="button" className="csearch__clear" aria-label={t.clear} onClick={() => { set({ q: '' }); search.current?.focus(); }}><Icon name="x" /></button> : null}
            </label>
            <button type="button" className="btn btn-white btn-lg csearch__help" onClick={openFinder}><Icon name="sparkle" /> {t.helper}</button>
          </div>
          <div className="quick">
            <span>{t.quick}</span>
            {quick.map(([label, p]) => <button key={label} type="button" className="qchip" aria-pressed={quickOn(p)} onClick={() => toggleQuick(p)}>{label}</button>)}
          </div>
        </div>
      </section>
      <div className="wrap">
        {/* More than six tiles go in two even rows instead of one full row and a leftover */}
        <div className="vtabs" role="group" aria-label={t.vendorLabel} style={{ '--cols': vendors.length + 1 <= 6 ? 6 : Math.ceil((vendors.length + 1) / 2) } as React.CSSProperties}>
          <button type="button" className="vtab" aria-pressed={s.v === 'all'} onClick={() => set({ v: 'all' })}>
            <span className="vtab__all"><Icon name="grid" /><span>{t.allCourses}</span></span>
            <span className="vtab__n">{count(locale, filtered('v').length, d.plural.course)}</span>
          </button>
          {vendors.map(v => {
            const n = filtered('v').filter(c => c.vendor_id === v.id).length;
            return (
              <button key={v.id} type="button" className="vtab" aria-pressed={s.v === v.id} aria-disabled={n ? undefined : true} onClick={() => set({ v: v.id })}>
                <VendorLogo id={v.id} text={v.name} /><span className="vtab__n">{count(locale, n, d.plural.course)}</span>
              </button>
            );
          })}
        </div>
        <div className="cat2">
          <aside className="fside" aria-label={t.filters}>
            {filterGroups}
            <div className="fhelp">
              <span className="fhelp__ic"><Icon name="sparkle" /></span><b>{t.helpTitle}</b><p>{t.helpText}</p>
              <button type="button" className="btn btn-white btn-sm" onClick={openFinder}>{t.helpBtn}</button>
            </div>
          </aside>
          <div id="results" ref={results}>
            <div className="rbar">
              <p className="rbar__count" aria-live="polite">
                {chips.length
                  ? <>{t.found[0]} <b>{list.length}</b> {word(locale, list.length, d.plural.course)} {t.found[1]}</>
                  : <>{t.total[0]} <b>{courses.length}</b> {word(locale, courses.length, d.plural.course)} {t.total[1]}</>}
              </p>
              <div className="achips">
                {chips.map(([k, label]) => (
                  <button key={k} type="button" className="achip" aria-label={fmt(t.removeFilter, { name: label })} onClick={() => set({ [k]: CATALOG_DEFAULT[k] })}>{label}<Icon name="x" /></button>
                ))}
                {chips.length > 1 ? <button type="button" className="link achips__reset" onClick={reset}>{t.resetAll}</button> : null}
              </div>
              <div className="rbar__end">
                <button type="button" className="btn btn-secondary btn-sm mfbtn" onClick={() => drawer.current?.showModal()}><Icon name="sliders" /> {t.filters}<b>{activeFilters ? ` · ${activeFilters}` : ''}</b></button>
                <select className="select select--sm" aria-label={t.sortLabel} value={s.sort} onChange={e => set({ sort: e.target.value })}>
                  <option value="date">{t.sortDate}</option><option value="name">{t.sortName}</option><option value="days">{t.sortDays}</option><option value="price">{t.sortPrice}</option>
                </select>
                <div className="seg seg--icons" role="group" aria-label={t.viewLabel}>
                  {(['cards', 'list'] as const).map(k => (
                    <button key={k} type="button" aria-pressed={view === k} aria-label={k === 'cards' ? t.viewCards : t.viewList} title={k === 'cards' ? t.viewCards : t.viewList}
                      onClick={() => saveView(k)}><Icon name={k === 'cards' ? 'grid' : 'list'} /></button>
                  ))}
                </div>
              </div>
            </div>
            {!list.length ? (
              <div className="empty">
                <span className="empty__ic"><Icon name="search" /></span>
                <b>{t.emptyTitle}{s.q.trim() ? ` ${fmt(t.emptyFor, { q: s.q.trim() })}` : ''}</b>
                <p>{t.emptyText}{' '}
                  {t.tries.map((x, i) => <span key={x}>{i === t.tries.length - 1 ? ` ${t.emptyOr} ` : i ? ', ' : ''}<button type="button" className="link" onClick={() => setS({ ...CATALOG_DEFAULT, sort: s.sort, q: x })}>{x}</button></span>)}.
                </p>
                <div>
                  <button type="button" className="btn btn-secondary" onClick={reset}>{t.resetFilters}</button>
                  <button type="button" className="btn btn-primary" data-apply={applyAttr({ mode: 'pick' })}>{t.askPick}</button>
                </div>
              </div>
            ) : view === 'cards' ? (
              <div className="cgrid">{list.map(card)}</div>
            ) : (
              <div className="clist">
                <div className="clist__head" aria-hidden="true"><span>{t.colCode}</span><span>{t.colCourse}</span><span>{t.colDays}</span><span>{t.colNext}</span><span style={{ textAlign: 'right' }}>{t.colPrice}</span><span /></div>
                {list.map(row)}
              </div>
            )}
            <div className="cend">
              <span className="cend__ic"><Icon name="chat" /></span>
              <div><b>{t.endTitle}</b><p>{t.endText}</p></div>
              <button type="button" className="btn btn-primary" data-apply={applyAttr({ mode: 'pick' })}>{t.askPick}</button>
            </div>
          </div>
        </div>
      </div>

      <dialog ref={drawer} className="sheet" aria-labelledby="mfilTitle">
        <div className="sheet__in">
          <header className="sheet__head">
            <div><h2 id="mfilTitle">{t.filters}</h2><p>{t.filtersHint}</p></div>
            <button type="button" className="btn btn-ghost btn-icon" data-close aria-label={f.close}><Icon name="x" /></button>
          </header>
          <div className="sheet__body">{filterGroups}</div>
          <footer className="sheet__foot">
            <button type="button" className="btn btn-ghost" onClick={reset}>{t.reset}</button>
            <button type="button" className="btn btn-primary btn-lg" data-close>{fmt(t.show, { n: count(locale, list.length, d.plural.course) })}</button>
          </footer>
        </div>
      </dialog>

      <dialog ref={finder} className="mdl" aria-labelledby="finderTitle">
        <div className="mdl__wrap">
          <header className="mdl__head">
            <div><p className="label">{fmt(f.step, { n: step + 1, total: questions.length })}</p><h2 id="finderTitle">{Q.title}</h2></div>
            <button type="button" className="btn btn-ghost btn-icon" data-close aria-label={f.close}><Icon name="x" /></button>
          </header>
          <div className="wprog" aria-hidden="true"><i style={{ '--v': (step + 1) / questions.length } as React.CSSProperties} /></div>
          <div className="mdl__body">
            <div className="wopts" key={step}>
              {Q.options.map(([value, title, hint, icon]) => (
                <button key={value} type="button" className="wopt" aria-pressed={answers[Q.key] === value} onClick={() => pick(value)}>
                  <span className="wopt__ic"><Icon name={icon} /></span><span><b>{title}</b><small>{hint}</small></span><Icon name="arrow-right" className="wopt__go" />
                </button>
              ))}
            </div>
          </div>
          <footer className="mdl__foot">
            {step ? <button type="button" className="btn btn-ghost" onClick={() => setStep(step - 1)}><Icon name="arrow-right" className="flip" /> {f.back}</button> : <span className="hint">{f.hint}</span>}
            <div><button type="button" className="btn btn-secondary" data-close>{f.cancel}</button></div>
          </footer>
        </div>
      </dialog>
    </>
  );
}
