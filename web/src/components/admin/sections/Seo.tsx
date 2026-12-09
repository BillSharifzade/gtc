'use client';
// SEO и аналитика: how pages look in Google and Yandex, the visitor counters and their goals,
// and redirects from the addresses of the old site.
import { useEffect, useState } from 'react';
import { ApiFail, del, errorText, get, post, put } from '@/lib/admin/api';
import { clip, count, ru, same } from '@/lib/admin/fmt';
import { refresh, useLoad } from '@/lib/admin/store';
import type { Block, Course, Lang, Loc, NewsDoc, PageDoc, Redirect, Seo, SeoPage, SeoSettings, Settings, Texts, Vendor } from '@/lib/admin/types';
import { count as countWord, fmt, getDict } from '@/lib/i18n';
import type { SectionProps } from '../Admin';
import { SeoFields } from '../SeoCard';
import { A, go, useDirty } from '../nav';
import { Icon, LangSwitch, LoadState, Modal, PageHead, Pill, SaveBar, SureButton, SwitchRow, fail, toast, useLang } from '../ui';
import { LangRow, tidyLoc } from './Catalog';

const SITE = 'https://greentraincenter.com';
type PageKey = keyof SeoSettings['pages'];
type Auto = { title: Loc; description: Loc };
const MAIN: [PageKey, string, string][] = [['home', 'Главная', '/'], ['courses', 'Каталог курсов', '/courses'], ['schedule', 'Расписание', '/schedule'], ['news', 'Новости и события', '/news']];

/** A text as the site shows it in that language: empty English falls back to Russian. */
const text = (v: Loc | undefined, l: Lang): string => ((l === 'ru' ? v?.ru : v?.en || v?.ru) ?? '').trim();
// A course's Russian name is not borrowed by the English site, and a course without a description is described by what it helps with
const ownName = (c: Course, l: Lang): string => ((l === 'ru' ? c.subtitle?.ru : c.subtitle?.en) ?? '').trim();
const goalsLead = (c: Course, l: Lang): string => ((l === 'en' && c.goals?.en?.length ? c.goals.en : c.goals?.ru) ?? []).slice(0, 2).map(x => x.replace(/[.;]+$/, '')).join('. ');
const both = (fn: (l: Lang) => string): Loc => ({ ru: fn('ru'), en: fn('en') });
const firstText = (blocks: Block[], l: Lang): string => {
  for (const b of blocks) if ('text' in b && text(b.text, l)) return text(b.text, l);
  return '';
};

/** What the site puts in search results when a field of a main page is empty (the rules of the pages' generateMetadata). */
function autoMain(texts: Texts, courses: Course[], vendors: Vendor[]): Record<PageKey, Auto> {
  const name = (l: Lang) => getDict(l).meta.siteName, inCatalog = courses.filter(c => c.published && c.show_catalog).length;
  return {
    home: { title: both(name), description: both(l => clip(text(texts.lead, l), 160)) },
    courses: { title: both(l => `${getDict(l).catalog.title} — ${name(l)}`), description: both(l => `${countWord(l, inCatalog, getDict(l).plural.course)}: ${vendors.map(v => text(v.name, l)).join(', ')}.`) },
    schedule: { title: both(l => `${getDict(l).schedule.title} — ${name(l)}`), description: { ru: '' } },
    news: { title: both(l => `${getDict(l).news.title} — ${name(l)}`), description: both(l => getDict(l).news.lead) },
  };
}

type Row = { id: string; group: string; name: string; path: string; title: string; description: string; hidden: boolean; draft: boolean; main?: PageKey; href?: string };

/** Every page of the site with its title and description in search, in the language `l`. */
function rowsOf(l: Lang, seo: SeoSettings, auto: Record<PageKey, Auto>, pages: PageDoc[], news: NewsDoc[], courses: Course[]): Row[] {
  const d = getDict(l).meta;
  return [
    ...MAIN.map(([k, name, path]) => {
      const p = seo.pages?.[k];
      return { id: `m:${k}`, group: 'Основные страницы', name, path, main: k, title: text(p?.title, l) || text(auto[k].title, l), description: text(p?.description, l) || text(auto[k].description, l), hidden: p?.index === false, draft: false };
    }),
    ...pages.map(p => ({
      id: `p:${p.id}`, group: 'Свои страницы', name: ru(p.title), path: `/${p.slug}`, href: `/admin/page/${p.id}`, hidden: p.seo?.index === false, draft: p.status !== 'published',
      title: text(p.seo?.title, l) || fmt(d.pageTitle, { name: text(p.title, l) }), description: text(p.seo?.description, l) || clip(firstText(p.blocks, l), 160),
    })),
    ...news.map(n => ({
      id: `n:${n.id}`, group: 'Новости', name: ru(n.title), path: `/news/${n.slug}`, href: `/admin/news/${n.id}`, hidden: n.seo?.index === false, draft: n.status !== 'published',
      title: text(n.seo?.title, l) || fmt(d.newsTitle, { name: text(n.title, l) }), description: text(n.seo?.description, l) || clip(text(n.excerpt, l) || firstText(n.blocks, l), 160),
    })),
    ...courses.map(c => ({
      id: `c:${c.id}`, group: 'Курсы', name: `${c.code ? `${c.code} — ` : ''}${ru(c.title)}`, path: `/courses/${c.slug}`, href: `/admin/course/${c.id}`, hidden: c.seo?.index === false, draft: !c.published,
      title: text(c.seo?.title, l) || clip(fmt(d.courseTitle, { name: `${c.code ? `${c.code}: ` : ''}${ownName(c, l) || text(c.title, l)}` }), 70),
      description: text(c.seo?.description, l) || clip(text(c.description, l) || goalsLead(c, l) || ownName(c, l), 160),
    })),
  ];
}
const stateOf = (r: Row): [tone: string, label: string] =>
  r.hidden ? ['', 'Скрыта от поиска'] : !r.description ? ['few', 'Нет описания'] : r.title.length > 60 || r.description.length > 160 ? ['few', 'Длинновато'] : ['on', 'В порядке'];

// ---------- pages in search ----------
function PageSeoForm({ k, name, path, seo, fallback, onClose }: { k: PageKey; name: string; path: string; seo: SeoSettings; fallback: Auto; onClose: () => void }) {
  const [v, setV] = useState<Seo>(() => ({ title: seo.pages?.[k]?.title ?? { ru: '' }, description: seo.pages?.[k]?.description ?? { ru: '' }, index: seo.pages?.[k]?.index !== false }));
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const save = async () => {
    const page: SeoPage = { title: tidyLoc(v.title ?? { ru: '' }), description: tidyLoc(v.description ?? { ru: '' }), index: v.index !== false };
    setBusy(true); setError('');
    try {
      // The whole object is sent, so it is read again first: somebody else may have just changed the counters
      const now = (await get<Settings>('/settings')).seo;
      await put('/settings/seo', { ...now, pages: { ...now.pages, [k]: page } });
      refresh('/settings', '/feed');
      onClose();
      toast('Сохранено — так страница будет выглядеть в поиске', ['Открыть страницу', path]);
    } catch (e) { setBusy(false); setError(errorText(e)); }
  };
  return (
    <Modal
      title={name} sub={`greentraincenter.com${path}`} onClose={onClose} onSubmit={save}
      foot={<><span className="hint">Изменения применяются сразу</span><div><button type="button" className="btn btn-secondary" onClick={onClose}>Отмена</button><button className="btn btn-primary" type="submit" disabled={busy}>Сохранить</button></div></>}
    >
      <LangRow />
      <SeoFields value={v} onChange={setV} fallback={fallback} path={path === '/' ? '' : path} indexable />
      <p className="hint">Пустое поле сайт заполнит сам — так, как показано серым.</p>
      {error ? <p className="err" role="alert">{error}</p> : null}
    </Modal>
  );
}

function PagesTab({ rows, onOpen }: { rows: Row[]; onOpen: (k: PageKey) => void }) {
  const groups = [...new Set(rows.map(r => r.group))];
  return (
    <>
      <p className="hint">Основные страницы настраиваются здесь — нажмите на строку. У своих страниц, новостей и курсов заголовок и описание для поиска задаются в их редакторе: строка откроет его.</p>
      {groups.map(g => {
        const list = rows.filter(r => r.group === g);
        return (
          <section className="acard agroup" key={g}>
            <div className="acard__head"><h2>{g}</h2><span className="label">{list.length}</span></div>
            <table className="atable atable--fixed">
              <colgroup><col style={{ width: '34%' }} /><col className="hm" /><col style={{ width: 170 }} /></colgroup>
              <thead><tr><th>Страница</th><th className="hm">Как в поиске</th><th className="r">Состояние</th></tr></thead>
              <tbody>
                {list.map(r => {
                  const [tone, label] = stateOf(r), open = () => { if (r.main) onOpen(r.main); else if (r.href) go(r.href); };
                  return (
                    <tr key={r.id} className="click" onClick={open}>
                      <td>
                        {r.main ? <button type="button" className="linkbtn" onClick={e => { e.stopPropagation(); open(); }}>{r.name}</button> : <A className="linkbtn" href={r.href ?? '/admin'} onClick={e => e.stopPropagation()}>{r.name}</A>}
                        <small>{r.path}{r.draft ? ' · не опубликована' : ''}</small>
                      </td>
                      <td className="hm">{r.title}<small>{clip(r.description, 110) || '—'}</small></td>
                      <td className="r">{tone ? <Pill tone={tone}>{label}</Pill> : <span className="pill">{label}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
    </>
  );
}

// ---------- analytics ----------
type CounterKey = 'ga' | 'ym' | 'gsc' | 'ywm';
type Analytics = Pick<SeoSettings, CounterKey | 'webvisor' | 'goals'>;
// Every key present, so the draft and the saved values can be compared
const analyticsOf = (s: SeoSettings): Analytics => ({
  ga: s.ga ?? '', ym: s.ym ?? '', webvisor: !!s.webvisor, gsc: s.gsc ?? '', ywm: s.ywm ?? '',
  goals: { lead: s.goals?.lead !== false, phone: s.goals?.phone !== false, messenger: s.goals?.messenger !== false, event: s.goals?.event !== false },
});
// The site switches a counter on only when its id has this shape (see SiteShell.tsx)
const VALID: Record<CounterKey, (v: string) => boolean> = {
  ga: v => /^G-[A-Z0-9]{6,12}$/i.test(v), ym: v => /^\d{5,10}$/.test(v), gsc: v => /^[\w-]{10,120}$/.test(v), ywm: v => /^[\w-]{10,120}$/.test(v),
};
const TAG_HINT = ' Можно вставить тег целиком — код возьмём сами.';
const COUNTERS: { k: CounterKey; logo: string; color: string; dark?: boolean; title: string; sub: string; label: string; ph: string; hint: string; bad: string }[] = [
  { k: 'ga', logo: 'GA', color: '#e37400', title: 'Google Analytics 4', sub: 'Посещаемость, источники трафика, конверсии', label: 'Идентификатор потока данных', ph: 'G-XXXXXXXXXX', hint: 'Google Analytics → Администратор → Потоки данных.', bad: 'Идентификатор выглядит так: G-XXXXXXXXXX — буква G, дефис, 6–12 букв и цифр.' },
  { k: 'ym', logo: 'Я', color: '#fc3f1d', title: 'Яндекс Метрика', sub: 'Посещаемость, Вебвизор и карта кликов', label: 'Номер счётчика', ph: '12345678', hint: 'Метрика → Настройки счётчика → номер над названием.', bad: 'Номер счётчика — только цифры, от 5 до 10.' },
  { k: 'gsc', logo: 'G', color: '#4285f4', title: 'Google Search Console', sub: 'Позиции в Google, ошибки индексации', label: 'Код подтверждения', ph: 'Код из мета-тега google-site-verification', hint: `Search Console → Добавить ресурс → HTML-тег.${TAG_HINT}`, bad: 'Нужен только код из content="…": латинские буквы, цифры, дефис и подчёркивание, не короче 10 знаков.' },
  { k: 'ywm', logo: 'Я', color: '#ffcc00', dark: true, title: 'Яндекс Вебмастер', sub: 'Позиции в Яндексе, переобход страниц', label: 'Код подтверждения', ph: 'Код из мета-тега yandex-verification', hint: `Вебмастер → Добавить сайт → Мета-тег.${TAG_HINT}`, bad: 'Нужен только код из content="…": латинские буквы и цифры, не короче 10 знаков.' },
];
const GOALS: [keyof SeoSettings['goals'], string, string][] = [
  ['lead', 'Отправка заявки', 'На курс, экзамен, консультацию'], ['phone', 'Клик по телефону', 'Особенно важно для посетителей с телефона'],
  ['messenger', 'Клик по Telegram или WhatsApp', 'Кнопки в контактах и в блоке консультации'], ['event', 'Регистрация на мероприятие', 'Кнопка в анонсах'],
];
/** A whole <meta … content="CODE"> may be pasted: only the code is kept. */
const codeOf = (v: string): string => (/content\s*=\s*["']([^"']*)["']/i.exec(v)?.[1] ?? v).trim();

/** A file of the site as search engines get it: null while it loads, '' when it cannot be read. */
function useSiteFile(path: string): string | null {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(path, { cache: 'no-store' }).then(r => (r.ok ? r.text() : '')).catch(() => '').then(t => { if (live) setText(t.trim()); });
    return () => { live = false; };
  }, [path]);
  return text;
}
const ADDRS: [string, string, string] = ['адрес', 'адреса', 'адресов'];

/** «Карта сайта и robots.txt»: the two files as they are served right now. `estimate` (the pages the map should list) is shown until the map is read. */
function SiteFiles({ estimate }: { estimate: string[] }) {
  const xml = useSiteFile('/sitemap.xml'), robots = useSiteFile('/robots.txt');
  const locs = xml ? [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]) : estimate.map(p => SITE + p);
  // A copy that is being prepared for launch tells search engines to stay away from every page
  const closed = !!robots && /^disallow:\s*\/\s*$/im.test(robots);
  return (
    <section className="acard fcard">
      <h2><Icon name="globe" />Карта сайта и robots.txt<small>Обновляются сами при каждой публикации — для Google и Яндекса</small></h2>
      {closed ? <p className="note warn"><Icon name="lock" /><span>Сейчас сайт целиком закрыт от поисковиков: так настроена копия, которую готовят к запуску (SITE_NOINDEX на сервере). Перед запуском разработчик это выключит.</span></p> : null}
      <div className="grid2">
        <div className="field">
          <span className="flabel">sitemap.xml · {xml ? `${count(locs.length, ADDRS)}: каждая страница на двух языках` : count(locs.length, ['страница', 'страницы', 'страниц'])}</span>
          <code className="code">{['<urlset>', ...locs.slice(0, 5).map(u => `  <url><loc>${u}</loc></url>`), '  …', '</urlset>'].join('\n')}</code>
          <span className="hint"><a className="link" href="/sitemap.xml" target="_blank" rel="noopener">Открыть sitemap.xml</a> · скрытые от поиска и неопубликованные курсы, новости и страницы в карту не попадают.</span>
        </div>
        <div className="field">
          <span className="flabel">robots.txt</span>
          <code className="code">{robots === null ? 'Загружаем…' : robots || 'Не получилось прочитать файл — откройте его по ссылке ниже.'}</code>
          <span className="hint"><a className="link" href="/robots.txt" target="_blank" rel="noopener">Открыть robots.txt</a> · админ-панель и служебные адреса закрыты от поисковиков всегда.</span>
        </div>
      </div>
    </section>
  );
}

function AnalyticsTab({ a, saved, set, sitemap }: { a: Analytics; saved: Analytics; set: (p: Partial<Analytics>) => void; sitemap: string[] }) {
  return (
    <>
      <div className="icards">
        {COUNTERS.map(c => {
          const v = a[c.k], ok = VALID[c.k](v), id = `sa-${c.k}`;
          return (
            <section className="acard icard" key={c.k}>
              <div className="icard__head">
                <span className="icard__logo" style={{ background: c.color, color: c.dark ? '#000' : undefined }}>{c.logo}</span>
                <span><b>{c.title}</b><small>{c.sub}</small></span>
                {!v ? <span className="pill">Не подключено</span> : !ok ? <Pill tone="few">Проверьте формат</Pill> : v === saved[c.k] ? <Pill tone="on">Подключено</Pill> : <Pill tone="new">Ждёт сохранения</Pill>}
              </div>
              <div className="field">
                <label htmlFor={id}>{c.label}</label>
                <input className="input" id={id} value={v} placeholder={c.ph} autoComplete="off" spellCheck={false} maxLength={300} aria-invalid={v && !ok ? true : undefined} onChange={e => set({ [c.k]: c.k === 'gsc' || c.k === 'ywm' ? codeOf(e.target.value) : c.k === 'ga' ? e.target.value.trim().toUpperCase() : e.target.value.trim() })} />
                <span className="hint">{c.hint}</span>
                {v && !ok ? <p className="err">{c.bad}</p> : null}
              </div>
              {c.k === 'ym' ? <SwitchRow title="Вебвизор и карта кликов" hint="Запись того, как посетители смотрят страницы" checked={a.webvisor} onChange={webvisor => set({ webvisor })} /> : null}
            </section>
          );
        })}
      </div>
      <section className="acard fcard">
        <h2><Icon name="zap" />Цели — что считать результатом<small>Отмечаются автоматически в Google Analytics и Яндекс Метрике — настраивать вручную не нужно</small></h2>
        {GOALS.map(([k, t, h]) => <SwitchRow key={k} title={t} hint={h} checked={a.goals[k]} onChange={on => set({ goals: { ...a.goals, [k]: on } })} />)}
      </section>
      <SiteFiles estimate={sitemap} />
    </>
  );
}

// ---------- redirects ----------
// The English home page is ours; deeper /en/... addresses of the old site may be redirected
const RESERVED = /^\/(admin|api|media|hooks|preview|_next|fonts)(\/|$)|^\/en$/;
/** The old address as the site receives it: the path only, percent-encoded, without the slash at the end. A whole link may be pasted. */
function oldPath(raw: string): { path: string; error?: string } {
  const s = raw.trim();
  if (!s) return { path: '', error: 'Укажите старый адрес, например /kursy/cisco.' };
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `/${s.replace(/^\/+/, '')}`, 'https://old.invalid'); } catch { return { path: s, error: 'Не получилось разобрать адрес — проверьте его.' }; }
  const path = u.pathname.replace(/\/+$/, '');
  if (u.search || u.hash) return { path, error: 'Адрес с «?» или «#» переадресовать нельзя — оставьте только путь.' };
  if (!path) return { path, error: 'Главную страницу переадресовать нельзя.' };
  if (path.length > 300) return { path, error: 'Слишком длинный адрес.' };
  if (/\.\w+$/.test(path)) return { path, error: 'Адреса файлов (с .html, .php или .pdf на конце) сайт не переадресует.' };
  if (RESERVED.test(path)) return { path, error: 'Этот адрес принадлежит самому сайту — переадресация с него не сработает.' };
  return { path };
}
// A redirect leads only to a page of this site
const SITE_PAGE = 'Новый адрес — страница этого сайта: он начинается с «/», например /courses.';
/** Why the new address cannot be used, or ''. `sources` are the old addresses that already redirect somewhere. */
function badTarget(to: string, from: string, sources: string[]): string {
  if (!to) return 'Укажите новый адрес, например /courses.';
  if (/\s/.test(to) || to.length > 300) return 'В адресе не должно быть пробелов, и он не длиннее 300 знаков.';
  if (!to.startsWith('/') || to.startsWith('//')) return SITE_PAGE;
  const path = to.split(/[?#]/)[0].replace(/\/+$/, '');
  if (path === from) return 'Старый и новый адрес совпадают.';
  if (sources.includes(path)) return 'Этот адрес сам переадресуется — укажите конечную страницу.';
  return '';
}
/** A refusal of the server as a message for the form. */
const refusal = (e: unknown): { from?: string; to?: string } => {
  if (!(e instanceof ApiFail)) return { to: errorText(e) };
  if (e.reason === 'taken') return { from: 'Для этого адреса переадресация уже есть.' };
  if (e.fields.from_path === 'reserved') return { from: 'По этому адресу открывается раздел сайта — переадресация его закроет.' };
  if (e.fields.from_path) return { from: 'Старый адрес начинается с «/» и не длиннее 300 знаков.' };
  if (e.fields.to_path) return { to: SITE_PAGE };
  return { to: errorText(e) };
};
const keyOf = (r: Redirect) => `/r/redirects/${encodeURIComponent(r.from_path)}`;
const ERR_PAD = { padding: '0 20px 6px' };

function RedirectRow({ row, n, sources }: { row: Redirect; n: number; sources: string[] }) {
  const [to, setTo] = useState(row.to_path), [error, setError] = useState('');
  const save = async () => {
    const next = to.trim();
    setTo(next);
    if (next === row.to_path) { setError(''); return; }
    const bad = badTarget(next, row.from_path, sources);
    if (bad) { setError(bad); return; }
    try {
      await put(keyOf(row), { to_path: next });
      refresh('/r/redirects', '/feed');
      setError('');
      toast('Переадресация сохранена');
    } catch (e) { const r = refusal(e); setError(r.to ?? r.from ?? ''); }
  };
  const remove = async () => {
    try { await del(keyOf(row)); refresh('/r/redirects', '/feed'); toast('Переадресация удалена'); } catch (e) { fail(e); }
  };
  return (
    <>
      <div className="rrow">
        <input className="input" value={row.from_path} readOnly aria-label={`Старый адрес ${n}`} title="Старый адрес изменить нельзя: удалите переадресацию и добавьте новую" style={{ background: 'var(--bg-2)', color: 'var(--fg-2)' }} />
        <Icon name="arrow-right" />
        <input className="input" value={to} aria-label={`Новый адрес ${n}`} aria-invalid={error ? true : undefined} spellCheck={false} maxLength={300} onChange={e => setTo(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        <SureButton icon className="btn btn-ghost btn-sm btn-danger sure-ic" label="Удалить?" onConfirm={remove} />
      </div>
      {error ? <p className="err" role="alert" style={ERR_PAD}>{error}</p> : null}
    </>
  );
}

/** `pagePaths` are the addresses where the site's own pages live: a redirect from one of them would hide the page. */
function RedirectsTab({ rows, pagePaths }: { rows: Redirect[]; pagePaths: string[] }) {
  const [adding, setAdding] = useState(false), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [errors, setErrors] = useState<{ from?: string; to?: string }>({}), [busy, setBusy] = useState(false);
  const sources = rows.map(r => r.from_path);
  // The whole old site is in this list (hundreds of addresses): a filter finds one
  const [find, setFind] = useState('');
  const needle = find.trim().toLowerCase(), found = needle ? rows.filter(r => r.from_path.toLowerCase().includes(needle) || r.to_path.toLowerCase().includes(needle)) : rows;
  const add = async () => {
    const old = oldPath(from), target = to.trim();
    const er = {
      from: old.error ?? (sources.includes(old.path) ? 'Для этого адреса переадресация уже есть.' : pagePaths.includes(old.path) || (old.path.startsWith('/en/') && pagePaths.includes(old.path.slice(3))) ? 'По этому адресу открывается страница сайта — переадресация её закроет.' : undefined),
      to: badTarget(target, old.path, sources) || undefined,
    };
    setErrors(er);
    if (er.from || er.to) return;
    setBusy(true);
    try {
      await post('/r/redirects', { from_path: old.path, to_path: target });
      refresh('/r/redirects', '/feed');
      setAdding(false); setFrom(''); setTo('');
      toast('Переадресация добавлена — уже работает на сайте');
    } catch (e) { setErrors(refusal(e)); }
    setBusy(false);
  };
  return (
    <section className="acard">
      <div className="acard__head"><h2>Переадресации со старого сайта</h2><span className="label">301 · постоянные</span></div>
      <p className="hint" style={{ padding: '14px 20px 0' }}>Старые адреса из Google, Яндекса и закладок будут вести на новые страницы — позиции в поиске сохранятся при переезде.</p>
      {rows.length > 10 ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px 0' }}>
          <input className="input" type="search" value={find} placeholder="Найти адрес: ccna, fortinet, /en/…" aria-label="Найти переадресацию" spellCheck={false} style={{ maxWidth: 360 }} onChange={e => setFind(e.target.value)} />
          <span className="hint">{needle ? `Найдено ${found.length} из ${rows.length}` : `Всего ${rows.length}`}</span>
        </div>
      ) : null}
      {rows.length || adding ? <div className="rrow rrow--head"><span>Старый адрес</span><span /><span>Новый адрес</span><span /></div> : <p className="hint" style={{ padding: '14px 20px 0' }}>Переадресаций пока нет.</p>}
      {needle && !found.length ? <p className="hint" style={{ padding: '14px 20px 0' }}>Такого адреса в списке нет.</p> : null}
      {found.map((r, i) => <RedirectRow key={r.from_path} row={r} n={i + 1} sources={sources.filter(s => s !== r.from_path)} />)}
      <form noValidate onSubmit={e => { e.preventDefault(); if (adding) void add(); else setAdding(true); }}>
        {adding ? (
          <>
            <div className="rrow">
              <input className="input" value={from} autoFocus placeholder="/kursy/cisco" aria-label="Старый адрес" aria-invalid={errors.from ? true : undefined} spellCheck={false} onChange={e => { setFrom(e.target.value); setErrors(v => ({ ...v, from: undefined })); }} />
              <Icon name="arrow-right" />
              <input className="input" value={to} placeholder="/courses?v=cisco" aria-label="Новый адрес" aria-invalid={errors.to ? true : undefined} spellCheck={false} maxLength={300} onChange={e => { setTo(e.target.value); setErrors(v => ({ ...v, to: undefined })); }} />
              <button type="button" className="btn btn-ghost btn-icon" aria-label="Не добавлять" title="Не добавлять" onClick={() => { setAdding(false); setFrom(''); setTo(''); setErrors({}); }}><Icon name="x" /></button>
            </div>
            {errors.from || errors.to ? <p className="err" role="alert" style={ERR_PAD}>{errors.from ?? errors.to}</p> : null}
            <p className="hint" style={{ padding: '0 20px' }}>Старый адрес можно вставить целиком, как он был на старом сайте, — возьмём из него путь. Новый — страница этого сайта, например /courses/ccna.</p>
          </>
        ) : null}
        <div style={{ padding: '8px 20px 20px' }}>
          <button type="submit" className={adding ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'} disabled={busy}>{adding ? 'Сохранить переадресацию' : <><Icon name="plus" /> Добавить переадресацию</>}</button>
        </div>
      </form>
    </section>
  );
}

// ---------- the screen ----------

export function SeoSection({ q }: SectionProps) {
  const tab = ['analytics', 'redirects'].includes(q.get('tab') ?? '') ? q.get('tab')! : 'pages';
  const settings = useLoad<Settings>('/settings'), courses = useLoad<Course[]>('/r/courses'), news = useLoad<NewsDoc[]>('/r/news'), pages = useLoad<PageDoc[]>('/r/pages');
  const redirects = useLoad<Redirect[]>('/r/redirects'), vendors = useLoad<Vendor[]>('/r/vendors');
  const { lang } = useLang();
  // Counters and goals are edited as a draft and saved with the bar; null — nothing was touched
  const [draft, setDraft] = useState<Analytics | null>(null), [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<PageKey | null>(null);
  const seo = settings.data?.seo, saved = seo ? analyticsOf(seo) : null;
  const dirty = !!draft && !!saved && !same(draft, saved);
  useDirty(dirty);
  if (!settings.data || !seo || !saved || !courses.data || !news.data || !pages.data || !redirects.data || !vendors.data) {
    const failed = [settings, courses, news, pages, redirects, vendors].find(x => x.error);
    return <div className="apage"><LoadState error={failed?.error} retry={failed?.reload} /></div>;
  }
  const a = draft ?? saved;
  const auto = autoMain(settings.data.texts, courses.data, vendors.data);
  const rows = rowsOf(lang, seo, auto, pages.data, news.data, courses.data);
  const bad = rows.filter(r => !r.draft && stateOf(r)[0] === 'few').length;
  const connected = COUNTERS.filter(c => VALID[c.k](saved[c.k])).length;
  // What sitemap.xml lists: the main pages and everything published that is not hidden from search
  const sitemap = rows.filter(r => r.main || (!r.draft && !r.hidden)).map(r => r.path);
  const main = MAIN.find(m => m[0] === open);

  const save = async () => {
    const wrong = COUNTERS.filter(c => a[c.k] && !VALID[c.k](a[c.k]));
    if (wrong.length) { toast(`Проверьте формат: ${wrong.map(c => c.title).join(', ')}. С ошибкой счётчик не заработает`); if (tab !== 'analytics') go('/admin/seo?tab=analytics'); return; }
    setSaving(true);
    try {
      // On top of what is saved right now, so a page edited meanwhile keeps its snippet
      await put('/settings/seo', { ...(await get<Settings>('/settings')).seo, ...a });
      await settings.reload();
      setDraft(null);
      refresh('/feed');
      toast('Аналитика сохранена — счётчики на сайте обновятся сразу');
    } catch (e) {
      // the server checks the format as well and names the counter it refused
      const refused = e instanceof ApiFail ? COUNTERS.find(c => c.k === e.reason) : undefined;
      if (refused) toast(`Проверьте формат: ${refused.title}. С ошибкой счётчик не заработает`); else fail(e);
    }
    setSaving(false);
  };
  const tabs: [key: string, title: string, note: string | number][] = [['pages', 'Страницы в поиске', bad ? `${bad} ${bad % 10 === 1 && bad % 100 !== 11 ? 'требует' : 'требуют'} внимания` : ''], ['analytics', 'Аналитика', `${connected} из 4`], ['redirects', 'Переадресации', redirects.data.length]];
  return (
    <div className="apage">
      <PageHead title="SEO и аналитика" sub="Как страницы выглядят в Google и Яндексе, счётчики посещаемости и переадресации со старого сайта. Вставлять код не нужно — только идентификаторы.">
        {tab === 'pages' ? <LangSwitch /> : null}
      </PageHead>
      <nav className="tabs" aria-label="Раздел SEO">
        {tabs.map(([k, t, n]) => <A key={k} href={`/admin/seo${k === 'pages' ? '' : `?tab=${k}`}`} aria-current={k === tab ? 'page' : undefined}>{t}{n === '' ? null : <span className="n">{n}</span>}</A>)}
      </nav>
      <div className="fcards">
        {tab === 'pages' ? <PagesTab rows={rows} onOpen={setOpen} />
          : tab === 'analytics' ? <AnalyticsTab a={a} saved={saved} set={p => setDraft({ ...a, ...p })} sitemap={sitemap} />
            : <RedirectsTab rows={redirects.data} pagePaths={rows.filter(r => r.path !== '/').map(r => r.path)} />}
      </div>
      {tab === 'analytics' || dirty ? <SaveBar dirty={dirty} saving={saving} onSave={save} onCancel={() => setDraft(null)} changed="Есть несохранённые изменения в аналитике" /> : null}
      {main ? <PageSeoForm key={main[0]} k={main[0]} name={main[1]} path={main[2]} seo={seo} fallback={auto[main[0]]} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
