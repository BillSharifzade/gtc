'use client';
// Курсы: the course list and the course editor (texts, price, programme, where the course is shown).
import { useRef, useState } from 'react';
import { VendorLogo } from '@/components/Icon';
import { ApiFail, del, post, put } from '@/lib/admin/api';
import { clip, count, isSlug, longDay, ru, slugify, today } from '@/lib/admin/fmt';
import { refresh, remember, useLoad } from '@/lib/admin/store';
import type { Category, Course, Direction, Lang, Level, Loc, LocList, Module, Office, Seo, Session, Vendor } from '@/lib/admin/types';
import type { SectionProps } from '../Admin';
import { ImageField } from '../Picker';
import { SeoCard } from '../SeoCard';
import { Shown, useShown } from '../Shown';
import { A, ask, go, useDirty } from '../nav';
import {
  Empty, Icon, LangSwitch, LoadState, LocField, LocListField, NumField, PageHead, SaveBar, SelectField, SureButton, SwitchRow, Tabs, TextField,
  fail, toast, useLang, type Option,
} from '../ui';

const CUR: Record<string, string> = { USD: '$', KZT: '₸', KGS: 'сом', UZS: 'сум', TJS: 'сомони' };
const LEVELS: [Level, string][] = [['entry', 'Начальный'], ['entry_mid', 'Начальный, средний'], ['basic', 'Базовый'], ['pro', 'Профессиональный'], ['expert', 'Экспертный']];
const DAYS: [string, string, string] = ['день', 'дня', 'дней'];
type Place = 'show_catalog' | 'show_home' | 'show_schedule';
const PLACES: [key: Place, title: string, hint: string, short: string][] = [
  ['show_catalog', 'Каталог и поиск', 'Карточка курса в каталоге и в поиске по сайту', 'каталог'],
  ['show_home', 'Главная страница', 'Табло ближайших стартов и коды в блоке «Направления»', 'главная'],
  ['show_schedule', 'Страница «Расписание»', 'Даты курса в общем расписании', 'расписание'],
];
type Shown = Pick<Course, 'published' | Place>;
/** "Нет: главная" for a published course that is switched off in some places. */
const placeText = (c: Shown): string => {
  const off = c.published ? PLACES.filter(([k]) => !c[k]) : [];
  return off.length ? `Нет: ${off.map(p => p[3]).join(', ')}` : '';
};
const priceOf = (c: { price: number | null; currency: string }): string => (c.price ? `${Number(c.price).toLocaleString('ru-RU')} ${CUR[c.currency] ?? '$'}` : '');
const after = () => refresh('/r/courses', '/dashboard', '/feed');

// ---------- the list ----------
// `off` says why a published course is still not on the site: its vendor or category is hidden
const FILTERS = {
  all: ['Все', () => true],
  noprice: ['Без цены', c => !c.price],
  noprog: ['Без программы', c => !c.program.length],
  hidden: ['Скрытые', (c, off) => !c.published || !!off],
} satisfies Record<string, [title: string, test: (c: Course, off: string) => boolean]>;
type FilterKey = keyof typeof FILTERS;
const FILTER_KEYS = Object.keys(FILTERS) as FilterKey[];
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');
const listHref = (f: FilterKey, v: string) => {
  const p = new URLSearchParams();
  if (f !== 'all') p.set('f', f);
  if (v) p.set('v', v);
  return `/admin/courses${p.size ? `?${p}` : ''}`;
};

export function Courses({ q }: SectionProps) {
  const courses = useLoad<Course[]>('/r/courses'), vendors = useLoad<Vendor[]>('/r/vendors'), categories = useLoad<Category[]>('/r/categories');
  const [search, setSearch] = useState('');
  const shown = useShown();
  const head = (
    <PageHead title="Курсы" sub="Названия, цены, описания, программы и где показывать курс. После сохранения изменения сразу видны на сайте.">
      <A className="btn btn-primary" href="/admin/course/new"><Icon name="plus" /> Новый курс</A>
    </PageHead>
  );
  if (!courses.data || !vendors.data || !categories.data) {
    const failed = [courses, vendors, categories].find(x => x.error);
    return <div className="apage">{head}<LoadState error={failed?.error} retry={failed?.reload} /></div>;
  }
  const all = courses.data, vendorName = new Map(vendors.data.map(v => [v.id, ru(v.name)])), catName = new Map(categories.data.map(c => [c.id, ru(c.name)]));
  const hiddenVendors = new Set(vendors.data.filter(x => x.hidden).map(x => x.id)), hiddenCats = new Set(categories.data.filter(x => x.hidden).map(x => x.id));
  const offOf = (c: Course) => (hiddenVendors.has(c.vendor_id) ? 'скрыт вендор' : c.category_id && hiddenCats.has(c.category_id) ? 'скрыта категория' : '');
  const test = (k: FilterKey) => (c: Course) => FILTERS[k][1](c, offOf(c));
  const toggle = (c: Course, on: boolean) => shown.run(c.id, on, async () => { await put(`/r/courses/${c.id}`, { published: on }); await courses.reload(); refresh('/dashboard', '/feed'); }, on ? 'Курс снова на сайте' : 'Курс скрыт с сайта — его можно вернуть тем же переключателем');
  const f = FILTER_KEYS.find(k => k === q.get('f')) ?? 'all';
  const v = vendorName.has(q.get('v') ?? '') ? q.get('v')! : '';
  const ofVendor = v ? all.filter(c => c.vendor_id === v) : all;
  const needle = norm(search).trim();
  const list = ofVendor.filter(c => test(f)(c) && (!needle || norm([c.code, c.short_name, ru(c.title), c.title.en, ru(c.subtitle), c.slug].join(' ')).includes(needle)));
  const tabs = vendors.data.map(x => [x.id, ru(x.name), listHref(f, x.id), all.filter(c => c.vendor_id === x.id).length] as [string, string, string, number]).filter(t => t[3] || t[0] === v);
  return (
    <div className="apage">
      {head}
      <Tabs label="Вендор" current={v || 'all'} items={[['all', 'Все вендоры', listHref(f, ''), all.length], ...tabs]} />
      <div className="acard">
        <div className="acard__tools">
          <label className="search"><Icon name="search" /><input className="input" type="search" placeholder="Название или код курса" value={search} onChange={e => setSearch(e.target.value)} aria-label="Поиск курсов" /></label>
          <div className="chips">
            {FILTER_KEYS.map(k => (
              <button key={k} type="button" className="chip" aria-pressed={f === k} onClick={() => go(listHref(k, v))}>{FILTERS[k][0]} <span className="mono">{ofVendor.filter(test(k)).length}</span></button>
            ))}
          </div>
        </div>
        {list.length ? (
          <table className="atable">
            <thead><tr><th>Курс</th><th className="hm">Вендор и категория</th><th className="hm">Длительность</th><th className="hm">Цена</th><th className="r">На сайте</th></tr></thead>
            <tbody>
              {list.map(c => {
                const to = `/admin/course/${c.id}`, on = shown.on(c.id, c.published), off = offOf(c), partly = placeText({ ...c, published: on });
                return (
                  <tr key={c.id} className={on && !off ? 'click' : 'click is-off'} onClick={() => go(to)}>
                    <td><A className="linkbtn" href={to} onClick={e => e.stopPropagation()}>{ru(c.title)}</A><small>{c.code ? `${c.code} · ` : ''}{ru(c.subtitle)}</small></td>
                    <td className="hm">{vendorName.get(c.vendor_id) ?? c.vendor_id}<small>{(c.category_id && catName.get(c.category_id)) || 'без категории'}</small></td>
                    <td className="hm">{count(c.days, DAYS)}</td>
                    <td className="hm num">{priceOf(c) || <span className="pill pill--few pill--plain">Не указана</span>}</td>
                    <td className="r"><Shown on={on} busy={shown.busy(c.id)} onChange={v => void toggle(c, v)} label={`Показывать курс ${ru(c.title)} на сайте`} off="Скрыт" note={on ? (off ? `но ${off}` : partly) : ''} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty title="Ничего не нашлось">{needle ? 'Проверьте название или выберите «Все».' : 'Курсов с такими условиями нет — выберите «Все».'}</Empty>}
      </div>
    </div>
  );
}

// ---------- the editor ----------
// A module of the draft carries a key so React keeps its inputs when modules are moved or removed
type Mod = Module & { key: number };
type Draft = Omit<Course, 'id' | 'created_at' | 'updated_at' | 'program' | 'days' | 'hours'> & { program: Mod[]; days: number | null; hours: number | null };
type Errors = { title?: string; slug?: string };

const toDraft = (c: Course): Draft => ({
  slug: c.slug, code: c.code, short_name: c.short_name, vendor_id: c.vendor_id, category_id: c.category_id, direction_id: c.direction_id,
  title: c.title, subtitle: c.subtitle, description: c.description, goals: c.goals ?? { ru: [] }, outcomes: c.outcomes ?? { ru: [] }, audience: c.audience, prerequisites: c.prerequisites,
  program: (c.program ?? []).map((m, key) => ({ ...m, key })),
  exam: c.exam, level: c.level, days: c.days, hours: c.hours, price: c.price, currency: c.currency, cover: c.cover,
  published: c.published, show_catalog: c.show_catalog, show_home: c.show_home, show_schedule: c.show_schedule, seo: c.seo ?? {},
});
const blank = (vendors: Vendor[], directions: Direction[]): Draft => ({
  slug: '', code: '', short_name: '',
  vendor_id: (vendors.find(v => v.kind === 'own') ?? vendors[0])?.id ?? '', category_id: null, direction_id: (directions.find(x => x.id === 'security') ?? directions[0])?.id ?? null,
  title: { ru: '' }, subtitle: { ru: '' }, description: { ru: '' }, goals: { ru: [] }, outcomes: { ru: [] }, audience: { ru: [] }, prerequisites: { ru: '' },
  program: [{ key: 0, title: { ru: '' }, topics: { ru: [] } }],
  exam: '', level: 'entry', days: 5, hours: 40, price: null, currency: 'USD', cover: '',
  published: true, show_catalog: true, show_home: true, show_schedule: true, seo: {},
});

// What is sent to the server: trimmed, empty English dropped (the site then shows the Russian text)
const text = (v: Loc | undefined): Loc => { const r = (v?.ru ?? '').trim(), e = (v?.en ?? '').trim(); return e ? { ru: r, en: e } : { ru: r }; };
const lines = (v: LocList | undefined): LocList => {
  const tidy = (a: string[] | undefined) => (a ?? []).map(s => s.trim()).filter(Boolean), r = tidy(v?.ru), e = tidy(v?.en);
  return e.length ? { ru: r, en: e } : { ru: r };
};
const clamp = (n: number | null, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n ?? lo)));
function toBody(d: Draft, slug: string) {
  const { title: st, description: sd, ...seoRest } = d.seo, seoTitle = text(st), seoDesc = text(sd);
  const seo: Seo = { ...seoRest, ...(seoTitle.ru || seoTitle.en ? { title: seoTitle } : {}), ...(seoDesc.ru || seoDesc.en ? { description: seoDesc } : {}) };
  // Modules left empty are dropped; a module with Russian topics but no name is called «Модуль», as in the concept
  const program: Module[] = d.program
    .map(m => ({ title: text(m.title), topics: lines(m.topics) }))
    .filter(m => m.title.ru || m.title.en || m.topics.ru.length || m.topics.en?.length)
    // an item written only in English stays English-only: the Russian programme may be shorter
    .map(m => (m.title.ru || !m.topics.ru.length ? m : { ...m, title: { ...m.title, ru: 'Модуль' } }));
  return {
    slug, code: d.code.trim(), short_name: d.short_name.trim(), vendor_id: d.vendor_id, category_id: d.category_id, direction_id: d.direction_id,
    title: text(d.title), subtitle: text(d.subtitle), description: text(d.description), goals: lines(d.goals), outcomes: lines(d.outcomes), audience: lines(d.audience), prerequisites: text(d.prerequisites),
    program, exam: d.exam.trim(), level: d.level, days: clamp(d.days, 1, 60), hours: clamp(d.hours, 1, 600),
    price: d.price && d.price > 0 ? Math.round(d.price) : null, currency: d.currency, cover: d.cover,
    published: d.published, show_catalog: d.show_catalog, show_home: d.show_home, show_schedule: d.show_schedule, seo,
  };
}
/** `base`, or `base-2`, `base-3`… when the address is already used by another course. */
const freeSlug = (base: string, taken: Set<string>): string => {
  if (!base || !taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
};
const SLUG_RULE = 'Только строчные латинские буквы, цифры и дефис — например, ccna-200-301.';
/** A text as the site shows it in a language: empty English falls back to Russian. */
const shown = (v: Loc | undefined, lang: Lang): string => ((lang === 'en' ? v?.en?.trim() || v?.ru : v?.ru) ?? '').trim();
/** What search engines get when the SEO fields are empty — the same rule as the course page on the site. */
function seoFallback(d: Draft): { title: Loc; description: Loc } {
  const one = (l: Lang) => {
    // As on the site: the Russian name is not borrowed by the English page, and without a description the first goals stand in
    const own = ((l === 'ru' ? d.subtitle.ru : d.subtitle.en) ?? '').trim(), name = own || shown(d.title, l);
    const goals = ((l === 'en' && d.goals.en?.length ? d.goals.en : d.goals.ru) ?? []).map(x => x.trim()).filter(Boolean).slice(0, 2).map(x => x.replace(/[.;]+$/, '')).join('. ');
    return { title: name ? clip(`${d.code.trim() ? `${d.code.trim()}: ` : ''}${name} — GTC`, 70) : '', description: clip(shown(d.description, l) || goals || own, 160) };
  };
  const r = one('ru'), e = one('en');
  return { title: { ru: r.title, en: e.title }, description: { ru: r.description, en: e.description } };
}

/** Topics of a module, one per line, in the language being edited. Keeps blank lines while typing. */
function Topics({ value, onChange, n }: { value: LocList; onChange: (v: LocList) => void; n: number }) {
  const { lang } = useLang(), list = (lang === 'ru' ? value.ru : value.en) ?? [];
  const [typed, setTyped] = useState<{ lang: Lang; text: string } | null>(null);
  const clean = (s: string) => s.split('\n').map(x => x.trim()).filter(Boolean);
  // The typed text stands only while it still says what the list says: «Отменить» may have changed the list
  const shownText = typed && typed.lang === lang && clean(typed.text).join('\n') === list.join('\n') ? typed.text : list.join('\n');
  const set = (s: string) => {
    setTyped({ lang, text: s });
    const items = clean(s);
    onChange(lang === 'ru' ? { ...value, ru: items } : { ...value, en: items });
  };
  return (
    <textarea
      className="textarea" rows={Math.min(12, Math.max(3, shownText.split('\n').length))} value={shownText} aria-label={`Модуль ${n}: темы`}
      placeholder={lang === 'en' && value.ru.length ? `Как в русской версии: ${value.ru[0]}…` : 'Темы модуля — каждая с новой строки'}
      onChange={e => set(e.target.value)} onBlur={() => setTyped(null)}
    />
  );
}

/** The programme: modules with a name and topics; add, remove, move up and down. */
function Modules({ value, onChange }: { value: Mod[]; onChange: (v: Mod[]) => void }) {
  const { lang } = useLang();
  // The module added last gets the cursor
  const [fresh, setFresh] = useState<number | null>(null);
  const patch = (i: number, p: Partial<Module>) => onChange(value.map((m, j) => (j === i ? { ...m, ...p } : m)));
  const move = (i: number, by: number) => {
    const j = i + by, next = [...value];
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const add = () => {
    const key = Math.max(-1, ...value.map(m => m.key)) + 1;
    setFresh(key);
    onChange([...value, { key, title: { ru: '' }, topics: { ru: [] } }]);
  };
  return (
    <>
      <div className="mods">
        {value.length ? value.map((m, i) => (
          <div className="mod" key={m.key}>
            <div className="mod__head">
              <span className="mod__n">{i + 1}</span>
              <input
                className="input" value={(lang === 'ru' ? m.title.ru : m.title.en) ?? ''} aria-label={`Модуль ${i + 1}: название`} autoFocus={m.key === fresh}
                placeholder={lang === 'en' && m.title.ru ? `Как в русской версии: ${m.title.ru}` : 'Название модуля'}
                onChange={e => patch(i, { title: lang === 'ru' ? { ...m.title, ru: e.target.value } : { ...m.title, en: e.target.value } })}
              />
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Поднять модуль ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="chev-up" /></button>
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Опустить модуль ${i + 1}`} disabled={i === value.length - 1} onClick={() => move(i, 1)}><Icon name="chev-down" /></button>
              <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`Удалить модуль ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}><Icon name="trash" /></button>
            </div>
            <Topics value={m.topics} onChange={topics => patch(i, { topics })} n={i + 1} />
          </div>
        )) : <p className="hint">Программы пока нет — на сайте посетителю предложат получить её по почте.</p>}
      </div>
      <button type="button" className="btn btn-secondary" style={{ justifySelf: 'start' }} onClick={add}><Icon name="plus" /> Добавить модуль</button>
    </>
  );
}

type NextStart = { starts_on: string; city: string } | null;

/** The right-hand column: the catalog card and the top of the course page, drawn from the draft. */
function PreviewCol({ d, vendor, category, next }: { d: Draft; vendor: Vendor | undefined; category: string; next: NextStart }) {
  const { lang } = useLang();
  const title = shown(d.title, lang) || 'Название курса', sub = shown(d.subtitle, lang), price = priceOf(d) || 'По запросу', partly = placeText(d);
  const own = vendor?.kind === 'own', vname = ru(vendor?.name), days = count(d.days || 1, DAYS);
  const kind = own ? 'Собственная программа GTC' : `${vendor?.kind === 'technology' ? 'Курс по технологиям' : 'Авторизованный курс'} ${vname}`;
  const facts = [days, `${d.hours || 1} ак. ч`, d.exam.trim() ? `Экзамен ${d.exam.trim()}` : 'Сертификат GTC'];
  return (
    <aside className="preview" aria-label="Предпросмотр">
      <div className="pv">
        <p className="label">Так курс выглядит в каталоге</p>
        <div className="pv-card">
          <code>{d.code.trim() || (own ? 'GTC' : vname)}</code><b>{title}</b><small>{sub || (lang === 'en' ? 'Коротко по-английски' : 'Коротко по-русски')}</small>
          <div className="pv-meta"><span>{days}</span><span>{price}</span></div>
        </div>
      </div>
      <div className="pv">
        <p className="label">Шапка страницы курса</p>
        <div className="pv-course">
          <div className={d.cover ? 'ccover has-img' : 'ccover'}>
            {d.cover ? <img className="ccover__img" src={d.cover} alt="" /> : null}
            <svg className="ccover__mark" viewBox="0 0 700 800" aria-hidden="true"><use href="#gtc-mark" /></svg>
            <div className="ccover__top"><span className="ccover__kind">{kind}</span><span className="ccover__logo"><VendorLogo id={vendor?.id ?? ''} text={own ? 'GTC' : vname} /></span></div>
            <div className="ccover__main">
              <span className="ccover__code">{d.code.trim() || d.short_name.trim().split(' ').pop() || 'GTC'}</span>
              <ul className="ccover__meta">{facts.map(f => <li key={f}>{f}</li>)}</ul>
            </div>
          </div>
          <div className="course__tags" style={{ margin: 0 }}><span className="tag">{vname}</span>{category ? <span className="tag">{category}</span> : null}</div>
          <h3>{title}</h3>
          <p>{sub}</p>
          <p className="pv-price">{price}</p>
          <p>{next ? `Ближайший старт — ${longDay(next.starts_on)}, ${next.city}` : 'Дат пока нет — их добавляют в «Расписании»'}</p>
          {d.published ? (partly ? <p><span className="pill pill--few">{partly}</span></p> : null) : <p><span className="pill">Курс скрыт с сайта</span></p>}
        </div>
      </div>
    </aside>
  );
}

type FormProps = {
  row: Course | null; all: Course[]; vendors: Vendor[]; categories: Category[]; directions: Direction[];
  next: NextStart; dates: number; onGone: () => void;
};

function CourseForm({ row, all, vendors, categories, directions, next, dates, onGone }: FormProps) {
  const { lang, setLang } = useLang();
  // `live` is the course as saved on the server (null until a new one is created); `base` is the draft it gives
  const [live, setLive] = useState(row);
  const [base, setBase] = useState<Draft>(() => (row ? toDraft(row) : blank(vendors, directions)));
  const [d, setD] = useState(base);
  // A new course gets its address from the code or the name until the person types their own
  const [autoSlug, setAutoSlug] = useState(!row);
  const [errors, setErrors] = useState<Errors>({}), [busy, setBusy] = useState(false);
  const main = useRef<HTMLElement>(null);

  const set = (p: Partial<Draft>) => setD(v => ({ ...v, ...p }));
  const others = new Set(all.filter(c => c.id !== live?.id).map(c => c.slug));
  const slug = autoSlug ? freeSlug(slugify(d.code || d.title.ru), others) : d.slug;
  // While the address is still automatic it does not count as a change
  const dirty = JSON.stringify(toBody(d, autoSlug ? base.slug : d.slug)) !== JSON.stringify(toBody(base, base.slug));
  useDirty(dirty);

  const vendor = vendors.find(v => v.id === d.vendor_id);
  const cats = categories.filter(c => c.vendor_id === d.vendor_id);
  const site = (s: string) => `${lang === 'en' ? '/en' : ''}/courses/${s}`;
  // Brings the first refused field into view once the error is on screen
  const showErrors = (er: Errors) => {
    setErrors(er);
    if (er.title) setLang('ru');
    requestAnimationFrame(() => main.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };
  const refused = (e: unknown) => {
    if (e instanceof ApiFail && e.code === 'conflict' && e.reason === 'taken') return showErrors({ slug: 'Такой адрес уже занят' });
    if (e instanceof ApiFail && e.code === 'validation' && (e.fields.title || e.fields.slug)) {
      return showErrors({ title: e.fields.title ? 'Укажите название курса.' : undefined, slug: e.fields.slug ? SLUG_RULE : undefined });
    }
    fail(e);
  };

  const save = async () => {
    const er: Errors = {};
    if (!d.title.ru.trim()) er.title = 'Укажите название курса.';
    if (!slug) er.slug = 'Укажите адрес страницы курса.';
    else if (!isSlug(slug)) er.slug = SLUG_RULE;
    else if (others.has(slug)) er.slug = 'Такой адрес уже занят';
    if (er.title || er.slug) return showErrors(er);
    setErrors({});
    setBusy(true);
    try {
      const body = toBody(d, slug);
      if (live) {
        const saved = await put<Course>(`/r/courses/${live.id}`, body), fresh = toDraft(saved);
        setLive(saved); setBase(fresh); setD(fresh);
        after();
        toast('Сохранено — изменения уже на сайте', saved.published ? ['Посмотреть', site(saved.slug)] : undefined);
      } else {
        const saved = await post<Course>('/r/courses', body);
        // The list gets the new course at once, so its editor opens without waiting for a reload
        remember('/r/courses', [...all, saved]);
        after();
        toast(saved.published ? 'Курс добавлен на сайт' : 'Курс добавлен — пока скрыт с сайта', saved.published ? ['Посмотреть', site(saved.slug)] : undefined);
        go(`/admin/course/${saved.id}`, { force: true });
        return;
      }
    } catch (e) { refused(e); }
    setBusy(false);
  };
  const cancel = () => { setD(base); setAutoSlug(!live); setErrors({}); toast('Изменения отменены'); };
  const duplicate = async () => {
    if (!live) return;
    if (dirty && !(await ask({ title: 'Дублировать сохранённую версию?', text: 'Копия делается из сохранённого курса. Изменения, которые вы ещё не сохранили, в неё не попадут и пропадут.', ok: 'Дублировать' }))) return;
    setBusy(true);
    try {
      const src = toBody(toDraft(live), live.slug);
      const title: Loc = src.title.en ? { ru: `${src.title.ru} (копия)`, en: `${src.title.en} (copy)` } : { ru: `${src.title.ru} (копия)` };
      const copy = await post<Course>('/r/courses', { ...src, title, slug: freeSlug(`${live.slug}-copy`, new Set(all.map(c => c.slug))), published: false });
      remember('/r/courses', [...all, copy]);
      after();
      toast('Это копия — она скрыта с сайта, пока вы её не опубликуете');
      go(`/admin/course/${copy.id}`, { force: true });
    } catch (e) { fail(e); setBusy(false); }
  };
  const remove = async () => {
    if (!live) return;
    setBusy(true);
    try {
      await del(`/r/courses/${live.id}`);
      onGone();
      remember('/r/courses', all.filter(c => c.id !== live.id));
      refresh('/r/courses', '/r/sessions', '/leads', '/dashboard', '/feed');
      toast(dates ? 'Курс и его даты удалены с сайта' : 'Курс удалён с сайта');
      go('/admin/courses', { force: true });
    } catch (e) { fail(e); setBusy(false); }
  };

  const opt = <span className="opt">необязательно</span>;
  return (
    <div className="apage">
      <PageHead title={live ? ru(live.title) : 'Новый курс'} sub="Заполните поля — справа видно, как курс будет выглядеть на сайте." back={['Все курсы', '/admin/courses']}>
        <LangSwitch />
        {live?.published ? <a className="btn btn-secondary" href={site(live.slug)} target="_blank" rel="noopener"><Icon name="eye" /> Открыть на сайте</a> : null}
        {live ? <button type="button" className="btn btn-secondary" disabled={busy} onClick={duplicate} title="Создать такой же курс: копия будет скрыта с сайта"><Icon name="copy" /> Дублировать</button> : null}
        {live ? (
          <span title={dates ? `Вместе с курсом удалятся его даты в расписании: ${dates}` : 'Удалить курс с сайта'}>
            <SureButton onConfirm={remove} disabled={busy} label={dates ? `Удалить вместе с ${count(dates, ['датой', 'датами', 'датами'])}?` : 'Точно удалить?'}><Icon name="trash" /> Удалить</SureButton>
          </span>
        ) : null}
      </PageHead>
      <div className="editor">
        <div className="fcards">
          <section className="acard fcard" ref={main}>
            <h2>Основное</h2>
            <LocField
              label="Название курса" value={d.title} error={errors.title} placeholder="Например, Implementing and Administering Cisco Solutions"
              onChange={title => { set({ title }); if (errors.title && title.ru.trim()) setErrors(v => ({ ...v, title: undefined })); }}
            />
            <LocField label={lang === 'en' ? 'Коротко по-английски' : 'Коротко по-русски'} value={d.subtitle} onChange={subtitle => set({ subtitle })} placeholder="Например, Внедрение и администрирование сетей Cisco" hint="Показывается под названием — в каталоге и в табло на главной." />
            <div className="grid2">
              <TextField label={<>Код курса {opt}</>} mono value={d.code} onChange={code => set({ code })} placeholder="CCNA" maxLength={40} />
              <SelectField label="Вендор" value={d.vendor_id} onChange={vendor_id => set({ vendor_id, category_id: null })} options={vendors.map(v => [v.id, ru(v.name)] as Option)} />
            </div>
            <div className="grid2">
              <SelectField
                label="Категория вендора" value={d.category_id ?? ''} onChange={v => set({ category_id: v || null })}
                options={[['', '— Без категории —'], ...cats.map(c => [c.id, ru(c.name)] as Option)]}
                hint={<>Список категорий — в <A className="link" href={`/admin/filters?v=${d.vendor_id}`}>Фильтрах каталога</A>.</>}
              />
              <SelectField
                label="Направление" value={d.direction_id ?? ''} onChange={v => set({ direction_id: v || null })}
                options={[...(d.direction_id ? [] : [['', '— Без направления —'] as Option]), ...directions.map(x => [x.id, ru(x.name)] as Option)]}
              />
            </div>
            <div className="grid2">
              <SelectField label="Уровень" value={d.level} onChange={v => set({ level: v as Level })} options={LEVELS} />
              <TextField label={<>Короткое название {opt}</>} value={d.short_name} onChange={short_name => set({ short_name })} placeholder="Cybersecurity BootCamp" maxLength={60} hint="Для курса без кода: заменяет код на главной и на обложке." />
            </div>
            <TextField
              label="Адрес страницы курса" mono value={slug} error={errors.slug} placeholder="ccna" maxLength={120} autoComplete="off"
              onChange={v => { setAutoSlug(false); set({ slug: v.toLowerCase().replace(/\s+/g, '-') }); if (errors.slug) setErrors(e => ({ ...e, slug: undefined })); }}
              hint={<>Курс открывается по адресу <span className="mono">greentraincenter.com/courses/{slug || '…'}</span>. {live ? 'Если поменять адрес, старые ссылки на курс перестанут работать.' : 'Адрес подбирается из кода или названия — его можно поправить.'}</>}
            />
          </section>
          <section className="acard fcard">
            <h2>Где показывать курс<small>Например, курс можно оставить в расписании, но убрать с главной.</small></h2>
            <SwitchRow title="Курс опубликован" hint="Выключите, чтобы скрыть курс со всего сайта. Курс не удаляется: включите снова — и он вернётся." checked={d.published} onChange={published => set({ published })} />
            {/* A published course is still off the site while its vendor or category is hidden */}
            {(() => {
              const v = vendors.find(x => x.id === d.vendor_id), k = categories.find(x => x.id === d.category_id);
              const why = v?.hidden ? `вендор «${ru(v.name)}» скрыт — это меняется в «Фильтрах каталога»` : k?.hidden ? `категория «${ru(k.name)}» скрыта — это меняется в «Фильтрах каталога»` : '';
              return d.published && why ? <p className="hint">Сейчас курса на сайте нет: {why}.</p> : null;
            })()}
            <div className="fcards" style={{ gap: 12, opacity: d.published ? undefined : 0.5 }}>
              {PLACES.map(([k, title, hint]) => <SwitchRow key={k} title={title} hint={hint} checked={d.published && d[k]} disabled={!d.published} onChange={on => set({ [k]: on } as Partial<Draft>)} />)}
            </div>
            <p className="hint">Даты и количество мест настраиваются в <A className="link" href="/admin/schedule">Расписании</A>. Там же можно включить автоматический подсчёт мест по заявкам со статусом «Записан».</p>
          </section>
          <section className="acard fcard">
            <h2>Длительность и цена</h2>
            <div className="grid2">
              {/* Hours follow the days while they are still the usual eight a day */}
              <NumField label="Сколько дней" value={d.days} min={1} max={60} onChange={days => set(days && d.days && d.hours === d.days * 8 ? { days, hours: days * 8 } : { days })} />
              <NumField label="Академических часов" value={d.hours} min={1} max={600} onChange={hours => set({ hours })} />
            </div>
            <div className="grid2">
              <NumField label="Цена за слушателя" value={d.price} min={0} placeholder="Не указана" onChange={price => set({ price })} />
              <SelectField label="Валюта" value={d.currency} onChange={currency => set({ currency })} options={Object.keys(CUR).map(k => [k, `${k} · ${CUR[k]}`] as Option)} />
            </div>
            <p className="hint">Оставьте цену пустой — на сайте будет написано «По запросу».</p>
          </section>
          <section className="acard fcard">
            <h2>Описание</h2>
            <LocField area label="О курсе" value={d.description} onChange={description => set({ description })} hint="Один-два предложения под названием курса. Можно оставить пустым." />
            <LocListField label="Этот курс поможет" rows={3} value={d.goals} onChange={goals => set({ goals })} hint="Каждый пункт — с новой строки." />
            <LocListField label="Вы научитесь" rows={5} value={d.outcomes} onChange={outcomes => set({ outcomes })} hint="Каждый пункт — с новой строки. На странице курса идёт после программы." />
            <LocListField label="Кому подойдёт" rows={3} value={d.audience} onChange={audience => set({ audience })} hint="Каждый пункт — с новой строки." />
            <LocField area rows={2} label="Что нужно знать заранее" value={d.prerequisites} onChange={prerequisites => set({ prerequisites })} hint="Несколько требований — каждое с новой строки." />
            <TextField label="Экзамен или документ" value={d.exam} onChange={exam => set({ exam })} placeholder="Например, 200-301 CCNA. Пусто — «Сертификат GTC»" maxLength={120} />
          </section>
          <section className="acard fcard">
            <h2>Обложка страницы курса<small>Фото в шапке страницы курса. Без фото — фирменный зелёный фон с логотипом вендора.</small></h2>
            <ImageField label={<>Фото {opt}</>} title="Обложка курса" value={d.cover} onChange={cover => set({ cover })} />
          </section>
          <section className="acard fcard">
            <h2>Программа <span className="langtag">{lang.toUpperCase()}</span><small>Модули и темы. На сайте посетитель раскрывает модуль или скачивает всю программу в PDF.</small></h2>
            <Modules value={d.program} onChange={program => set({ program })} />
          </section>
          <SeoCard what="курс" value={d.seo} onChange={seo => set({ seo })} path={`/courses/${slug || '…'}`} fallback={seoFallback(d)} />
        </div>
        <PreviewCol d={d} vendor={vendor} category={ru(cats.find(c => c.id === d.category_id)?.name)} next={next} />
      </div>
      <SaveBar dirty={dirty} saving={busy} onSave={save} onCancel={cancel} save={live ? 'Сохранить' : 'Добавить на сайт'} />
    </div>
  );
}

export function CourseEdit({ parts }: SectionProps) {
  const id = parts[1] ?? 'new';
  const courses = useLoad<Course[]>('/r/courses'), vendors = useLoad<Vendor[]>('/r/vendors'), categories = useLoad<Category[]>('/r/categories'), directions = useLoad<Direction[]>('/r/directions');
  const sessions = useLoad<Session[]>('/r/sessions'), offices = useLoad<Office[]>('/r/offices');
  // Set when this course has just been deleted: the screen waits for the list instead of saying «не найден»
  const [gone, setGone] = useState(false);
  if (gone || !courses.data || !vendors.data || !categories.data || !directions.data || !sessions.data || !offices.data) {
    const failed = gone ? undefined : [courses, vendors, categories, directions, sessions, offices].find(x => x.error);
    return <div className="apage"><LoadState error={failed?.error} retry={failed?.reload} /></div>;
  }
  const row = id === 'new' ? null : courses.data.find(c => c.id === id);
  if (row === undefined) {
    return <div className="apage">{courses.loading ? <LoadState /> : <Empty card title="Курс не найден"><A className="link" href="/admin/courses">К списку курсов</A></Empty>}</div>;
  }
  if (!vendors.data.length) {
    return <div className="apage"><Empty card title="Сначала добавьте вендора">Курс относится к вендору. Добавьте его в <A className="link" href="/admin/filters">Фильтрах каталога</A>.</Empty></div>;
  }
  // The nearest date of this course, for the preview; all its coming dates go away with the course
  const now = today(), dates = row ? sessions.data.filter(s => s.course_id === row.id && s.starts_on >= now) : [], first = dates[0];
  const next = first ? { starts_on: first.starts_on, city: first.office_id ? ru(offices.data.find(o => o.id === first.office_id)?.city) || 'офис' : 'Онлайн' } : null;
  return <CourseForm row={row} all={courses.data} vendors={vendors.data} categories={categories.data} directions={directions.data} next={next} dates={dates.length} onGone={() => setGone(true)} />;
}
