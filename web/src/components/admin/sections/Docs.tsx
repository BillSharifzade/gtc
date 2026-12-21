'use client';
// Новости и Страницы: publications and custom pages. Both are documents built from the same
// blocks, edited next to a live preview, and stay drafts until they are published.
import { useId, useRef, useState, type ReactNode } from 'react';
import { ApiFail, del, fieldText, post, put } from '@/lib/admin/api';
import { ago, clip, count, daysTo, inDays, isSlug, longDay, ru, slugify, today } from '@/lib/admin/fmt';
import { refresh, remember, useLoad } from '@/lib/admin/store';
import type { BlockType, Dashboard, DocStatus, Loc, NewsDoc, NewsKind, PageDoc } from '@/lib/admin/types';
import type { SectionProps } from '../Admin';
import { ImageField } from '../Picker';
import { PreviewFrame } from '../Preview';
import { SeoCard } from '../SeoCard';
import { Shown, useShown } from '../Shown';
import { A, go, useDirty } from '../nav';
import { Empty, Field, Icon, LangSwitch, LoadState, LocField, PageHead, SaveBar, Seg, SureButton, SwitchRow, TextField, fail, toast, useLang } from '../ui';
import { BLOCKS, BlockList, badVideo, firstText, newBlock } from './Blocks';

type Kind = 'news' | 'page';
type Row = NewsDoc | PageDoc;
// What the editor holds, previews and saves: the writable columns of a document
type NewsDraft = Pick<NewsDoc, 'slug' | 'kind' | 'date' | 'title' | 'excerpt' | 'cover' | 'pinned' | 'registration' | 'status' | 'blocks' | 'seo'>;
type PageDraft = Pick<PageDoc, 'slug' | 'title' | 'status' | 'in_menu' | 'blocks' | 'seo'>;
type Draft = NewsDraft | PageDraft;
type Errors = { title?: string; slug?: string; date?: string };
const isNews = (d: Draft): d is NewsDraft => 'kind' in d;

// Per kind: API path, list screen, editor address, public address prefix, wording
const CFG = {
  news: {
    path: '/r/news', list: '/admin/news', edit: '/admin/news', pub: '/news/', icon: 'news', what: 'публикация', whatAcc: 'публикацию',
    back: 'Все публикации', missing: 'Публикация не найдена', fresh: 'Новая публикация',
    title: 'Заголовок', titleEx: 'Например, Выпуск группы CCNA в Бишкеке', slug: 'Адрес публикации', by: 'заголовку',
  },
  page: {
    path: '/r/pages', list: '/admin/pages', edit: '/admin/page', pub: '/', icon: 'file', what: 'страница', whatAcc: 'страницу',
    back: 'Все страницы', missing: 'Страница не найдена', fresh: 'Новая страница',
    title: 'Название страницы', titleEx: 'Например, Вакансии', slug: 'Адрес страницы', by: 'названию',
  },
} as const;
const AFTER_SAVE = ['/dashboard', '/feed', '/media'];

const NKIND: Record<NewsKind, string> = { event: 'Мероприятие', report: 'Фотоотчёт', vendor: 'Вендоры', announce: 'Анонс', article: 'Статья' };
const NKIND_ICON: Record<NewsKind, string> = { event: 'calendar', report: 'image', vendor: 'award', announce: 'megaphone', article: 'book' };
// A page lives at /<address>, where the site's own sections already are
const RESERVED = ['courses', 'schedule', 'news', 'admin', 'preview', 'api', 'media', 'hooks', 'fonts', 'ru', 'en', 'sitemap', 'robots'];
const TAKEN = 'Такой адрес уже занят.';
const BAD_SLUG = 'Только латинские буквы, цифры и дефисы между словами.';

function draftOf(row: Row): Draft {
  const base = { slug: row.slug, title: row.title, status: row.status, blocks: row.blocks ?? [], seo: row.seo ?? {} };
  return 'kind' in row
    ? { ...base, kind: row.kind, date: row.date, excerpt: row.excerpt ?? { ru: '' }, cover: row.cover ?? '', pinned: row.pinned, registration: row.registration }
    : { ...base, in_menu: row.in_menu };
}
/** The first address like `base`, `base-2`, `base-3` that nothing else uses. */
function freeSlug(base: string, taken: string[]): string {
  let s = base, i = 2;
  while (s && taken.includes(s)) s = `${base}-${i++}`;
  return s;
}
const takenBy = (kind: Kind, list: Row[], selfId?: string) => [...list.filter(x => x.id !== selfId).map(x => x.slug), ...(kind === 'page' ? RESERVED : [])];

function newDoc(kind: Kind, list: Row[]): Draft {
  if (kind === 'news') {
    return { slug: '', kind: 'report', date: today(), title: { ru: '' }, excerpt: { ru: '' }, cover: '', pinned: false, registration: false, status: 'draft', blocks: [newBlock('text')], seo: {} };
  }
  const title = CFG.page.fresh;
  return {
    slug: freeSlug(slugify(title), takenBy(kind, list)), title: { ru: title }, status: 'draft', in_menu: false, seo: {},
    blocks: [{ type: 'hero', heading: { ru: 'Заголовок страницы' }, text: { ru: 'Коротко о том, что на этой странице.' } }, newBlock('text')],
  };
}

/** Saves a copy of a document as a draft, with «(копия)» in the title and its own address. */
function copyOf(kind: Kind, src: Row, list: Row[]): Promise<Row> {
  const d = draftOf(src);
  const title: Loc = { ...d.title, ru: `${d.title.ru} (копия)` };
  if (d.title.en) title.en = `${d.title.en} (copy)`;
  const slug = freeSlug(`${src.slug.slice(0, 100).replace(/-+$/, '')}-kopiya`, takenBy(kind, list));
  return post<Row>(CFG[kind].path, { ...d, ...(isNews(d) ? { pinned: false } : { in_menu: false }), title, slug, status: 'draft' });
}

/** What the site puts into search results when the SEO fields are empty. */
function seoFallback(d: Draft): { title: Loc; description: Loc } {
  const named = (s: string | undefined) => (s?.trim() ? `${s.trim()} — Green Train Center` : '');
  const first = firstText(d.blocks), ex = isNews(d) ? d.excerpt : undefined;
  return {
    title: { ru: named(d.title.ru), en: named(d.title.en) },
    description: { ru: clip(ex?.ru || first.ru, 160), en: clip(ex?.en || ex?.ru || first.en || first.ru || '', 160) },
  };
}

function check(kind: Kind, d: Draft, taken: string[]): Errors {
  const er: Errors = {};
  if (!d.title.ru.trim()) er.title = 'Укажите название.';
  if (!d.slug) er.slug = 'Укажите адрес.';
  else if (!isSlug(d.slug)) er.slug = BAD_SLUG;
  else if (kind === 'page' && RESERVED.includes(d.slug)) er.slug = fieldText('reserved');
  else if (taken.includes(d.slug)) er.slug = TAKEN;
  if (isNews(d) && !d.date) er.date = 'Укажите дату.';
  return er;
}

// ---------- lists ----------
/** «На сайте» / «Черновик» in a list row: hiding keeps the text as a draft, showing publishes it again. */
function PublishSwitch({ kind, row, reload }: { kind: Kind; row: Row; reload: () => Promise<void> }) {
  const shown = useShown(), on = shown.on(row.id, row.status === 'published');
  const toggle = (v: boolean) => shown.run(row.id, v, async () => {
    await put(`${CFG[kind].path}/${row.id}`, { status: v ? 'published' : 'draft' });
    await reload();
    refresh(...AFTER_SAVE);
  }, v ? 'Опубликовано — уже на сайте' : 'Скрыто с сайта — сохранено черновиком');
  return <Shown on={on} busy={shown.busy(row.id)} onChange={v => void toggle(v)} label={`Показывать «${ru(row.title) || 'без названия'}» на сайте`} off="Черновик" />;
}
const newsDate = (iso: string) => `${longDay(iso)}${iso.slice(0, 4) === today().slice(0, 4) ? '' : ` ${iso.slice(0, 4)}`}`;

/** «Копия» and «Удалить» at the end of a row. */
function RowActs({ kind, row, list }: { kind: Kind; row: Row; list: Row[] }) {
  const c = CFG[kind], name = ru(row.title);
  const [busy, setBusy] = useState(false);
  const copy = async () => {
    setBusy(true);
    try {
      const made = await copyOf(kind, row, list);
      refresh(c.path, ...AFTER_SAVE);
      toast('Копия сохранена черновиком', ['Открыть', `${c.edit}/${made.id}`]);
    } catch (e) { fail(e); }
    setBusy(false);
  };
  const remove = async () => {
    try { await del(`${c.path}/${row.id}`); refresh(c.path, ...AFTER_SAVE); toast('Удалено'); } catch (e) { fail(e); }
  };
  return (
    // The row itself opens the editor: presses on its buttons must not
    <span className="rowacts" onClick={e => e.stopPropagation()}>
      <button type="button" className="btn btn-ghost btn-icon" disabled={busy} aria-label={`Копия: «${name}»`} title="Сделать копию" onClick={copy}><Icon name="copy" /></button>
      <SureButton icon label="Удалить?" className="btn btn-ghost btn-sm btn-danger rowdel" onConfirm={remove} />
    </span>
  );
}

export const NewsList: (props: SectionProps) => ReactNode = () => {
  const { data, error, reload } = useLoad<NewsDoc[]>('/r/news');
  const now = today();
  return (
    <div className="apage">
      <PageHead title="Новости и события" sub="Фотоотчёты, новости вендоров и сертификаций, анонсы мероприятий с регистрацией. Публикуются на странице «Новости» и в блоке на главной.">
        <A className="btn btn-primary" href="/admin/news/new"><Icon name="plus" /> Добавить публикацию</A>
      </PageHead>
      <div className="acard">
        {!data ? <LoadState error={error} retry={reload} /> : data.length ? (
          <table className="atable doclist">
            <thead><tr><th>Публикация</th><th className="hm">Раздел</th><th className="hm">Дата</th><th className="r">На сайте</th></tr></thead>
            <tbody>
              {data.map(n => {
                const href = `/admin/news/${n.id}`;
                const notes = [n.pinned ? 'Закреплена' : '', n.registration ? 'С регистрацией' : '', clip(ru(n.excerpt), 90)].filter(Boolean).join(' · ');
                return (
                  <tr key={n.id} className={n.status === 'published' ? 'click' : 'click is-off'} onClick={() => go(href)}>
                    <td>
                      <span className="rowmain">
                        <span className="rowimg">{n.cover ? <img src={n.cover} alt="" loading="lazy" /> : <Icon name={NKIND_ICON[n.kind]} />}</span>
                        <span><A className="linkbtn" href={href} onClick={e => e.stopPropagation()}>{ru(n.title) || 'Без заголовка'}</A>{notes ? <small>{notes}</small> : null}</span>
                      </span>
                    </td>
                    <td className="hm"><span className={`nkind nk-${n.kind}`}>{NKIND[n.kind]}</span></td>
                    <td className="hm nw">{newsDate(n.date)}{n.date >= now ? <small>{inDays(daysTo(n.date))}</small> : null}</td>
                    <td className="r nw"><PublishSwitch kind="news" row={n} reload={reload} /><RowActs kind="news" row={n} list={data} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty title="Публикаций пока нет">Добавьте первую новость или анонс мероприятия.</Empty>}
      </div>
    </div>
  );
};

export const PagesList: (props: SectionProps) => ReactNode = () => {
  const { data, error, reload } = useLoad<PageDoc[]>('/r/pages');
  const courses = useLoad<Dashboard>('/dashboard').data?.courses, news = useLoad<NewsDoc[]>('/r/news').data?.length;
  // The site's built-in pages: [title, public address, where it is edited, links to those sections]
  const system: [string, string, string, [string, string][]][] = [
    ['Главная', '/', 'Порядок блоков — во «Внешнем виде», тексты — в «Текстах сайта», фото — в «Медиатеке»', [['Блоки', '/admin/design'], ['Тексты', '/admin/texts'], ['Фото', '/admin/media']]],
    ['Каталог курсов', '/courses', 'Карточки собираются из курсов, категории и фильтры — в «Фильтрах каталога»', [['Курсы', '/admin/courses'], ['Фильтры', '/admin/filters']]],
    ['Страницы курсов', '/courses', `${courses === undefined ? 'Курсы' : count(courses, ['курс', 'курса', 'курсов'])} — у каждого своя страница с программой`, [['Курсы', '/admin/courses']]],
    ['Расписание', '/schedule', 'Даты из раздела «Расписание»', [['Расписание', '/admin/schedule']]],
    ['Новости и события', '/news', news === undefined ? 'Публикации из раздела «Новости»' : count(news, ['публикация', 'публикации', 'публикаций']), [['Новости', '/admin/news']]],
  ];
  return (
    <div className="apage">
      <PageHead title="Страницы" sub="Свои страницы из готовых блоков: текст, фото, галерея, видео, кнопка заявки. Страницу можно создать, скопировать, сохранить черновиком и опубликовать позже.">
        <A className="btn btn-primary" href="/admin/page/new"><Icon name="plus" /> Новая страница</A>
      </PageHead>
      <section className="acard agroup">
        <div className="acard__head"><h2>Свои страницы</h2>{data ? <span className="label">{data.length}</span> : null}</div>
        {!data ? <LoadState error={error} retry={reload} /> : data.length ? (
          <table className="atable">
            <thead><tr><th>Страница</th><th className="hm">Адрес</th><th className="hm">Изменена</th><th className="r">На сайте</th></tr></thead>
            <tbody>
              {data.map(p => {
                const href = `/admin/page/${p.id}`;
                return (
                  <tr key={p.id} className={p.status === 'published' ? 'click' : 'click is-off'} onClick={() => go(href)}>
                    <td>
                      <A className="linkbtn" href={href} onClick={e => e.stopPropagation()}>{ru(p.title) || 'Без названия'}</A>
                      <small>{count(p.blocks.length, ['блок', 'блока', 'блоков'])}{p.in_menu ? ' · в меню сайта' : ''}</small>
                    </td>
                    <td className="hm num">/{p.slug}</td>
                    <td className="hm nw">{ago(p.updated_at)}</td>
                    <td className="r nw"><PublishSwitch kind="page" row={p} reload={reload} /><RowActs kind="page" row={p} list={data} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty title="Своих страниц пока нет">Создайте первую — например, «Вакансии» или «Корпоративное обучение».</Empty>}
      </section>
      <section className="acard agroup">
        <div className="acard__head"><h2>Основные страницы сайта</h2></div>
        <table className="atable syslist">
          <tbody>
            {system.map(([title, address, where, links]) => (
              <tr key={title}>
                <td><a className="linkbtn" href={address} target="_blank" rel="noopener">{title}</a><small>{where}</small></td>
                <td className="r"><span className="rowacts">{links.map(([t, href]) => <A key={href} className="btn btn-secondary btn-sm" href={href}>{t}</A>)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};

// ---------- the editor ----------
function Editor({ kind, row, list }: { kind: Kind; row: Row | null; list: Row[] }) {
  const c = CFG[kind], { lang, setLang } = useLang(), slugId = useId();
  // A new document starts from a template; a saved one from its row. `edits` is null until something is changed
  const [fresh] = useState(() => newDoc(kind, list));
  const base = row ? draftOf(row) : fresh;
  const [edits, setEdits] = useState<Draft | null>(null);
  // The address of a new document follows its title until the person types their own
  const [autoSlug, setAutoSlug] = useState(!row);
  const [errors, setErrors] = useState<Errors>({});
  // After a failed attempt to save, problems inside blocks are shown as errors too
  const [strict, setStrict] = useState(false);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLDivElement>(null);

  const doc = edits ?? base;
  const dirty = edits !== null && JSON.stringify(edits) !== JSON.stringify(base);
  useDirty(dirty);
  const live = row?.status === 'published', taken = takenBy(kind, list, row?.id);
  const set = (patch: Partial<NewsDraft> | Partial<PageDraft>) => setEdits(cur => ({ ...(cur ?? base), ...patch }) as Draft);
  const clear = (k: keyof Errors) => setErrors(e => (e[k] ? { ...e, [k]: undefined } : e));

  const setTitle = (title: Loc) => {
    clear('title');
    if (autoSlug && title.ru !== doc.title.ru) { clear('slug'); set({ title, slug: freeSlug(slugify(title.ru), taken) }); } else set({ title });
  };
  const setSlug = (text: string) => {
    setAutoSlug(false);
    clear('slug');
    set({ slug: text.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-') });
  };

  const save = async (status: DocStatus) => {
    const er = check(kind, doc, taken), bad = doc.blocks.some(badVideo);
    setErrors(er);
    if (Object.keys(er).length || bad) {
      setStrict(true);
      // The required title is the Russian one: show it if English is being edited
      if (er.title) setLang('ru');
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const title: Loc = { ...doc.title, ru: doc.title.ru.trim() };
    if (title.en !== undefined) title.en = title.en.trim();
    setBusy(true);
    try {
      const body = { ...doc, title, status };
      const saved = row ? await put<Row>(`${c.path}/${row.id}`, body) : await post<Row>(c.path, body);
      // The saved row goes into the list at once, so the form is clean without waiting for a reload
      remember(c.path, row ? list.map(x => (x.id === saved.id ? saved : x)) : [saved, ...list]);
      refresh(c.path, ...AFTER_SAVE);
      if (status === 'published') toast(live ? 'Сохранено — уже на сайте' : 'Опубликовано — уже на сайте', ['Посмотреть', c.pub + saved.slug]);
      else toast(live ? 'Снято с сайта — сохранено черновиком' : 'Черновик сохранён — на сайте его не видно');
      if (row) { setEdits(null); setStrict(false); } else go(`${c.edit}/${saved.id}`, { force: true, replace: true });
    } catch (e) {
      const slug = !(e instanceof ApiFail) ? '' : e.code === 'conflict' && e.reason === 'taken' ? TAKEN : e.fields.slug === 'reserved' ? fieldText('reserved') : e.fields.slug ? BAD_SLUG : '';
      const title = e instanceof ApiFail && e.fields.title ? 'Укажите название.' : '';
      if (slug || title) {
        setErrors({ slug: slug || undefined, title: title || undefined });
        requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      } else fail(e);
    }
    setBusy(false);
  };
  const clone = async () => {
    if (!row) return;
    setBusy(true);
    try {
      const copy = await copyOf(kind, row, list), address = `${c.edit}/${copy.id}`;
      remember(c.path, list.flatMap(x => (x.id === row.id ? [x, copy] : [x])));
      refresh(c.path, ...AFTER_SAVE);
      // With unsaved changes here the person stays and decides; otherwise the copy opens
      if (dirty) toast('Копия сохранена черновиком', ['Открыть', address]);
      else { toast('Это копия — она сохранена черновиком'); go(address); }
    } catch (e) { fail(e); }
    setBusy(false);
  };
  const remove = async () => {
    if (!row) return;
    try { await del(`${c.path}/${row.id}`); go(c.list, { force: true }); refresh(c.path, ...AFTER_SAVE); toast('Удалено'); } catch (e) { fail(e); }
  };
  const openDraft = async () => {
    // A draft has no public address: show it at the preview address, as the frame on the right does.
    // The tab is opened at once, because a window opened after waiting would be blocked as a pop-up.
    const tab = window.open('', '_blank');
    try {
      const { key } = await put<{ key: string }>('/preview', { kind, data: doc });
      if (tab) tab.location.href = `/preview/${lang}/${key}`;
    } catch (e) { tab?.close(); fail(e); }
  };

  const types = (Object.keys(BLOCKS) as BlockType[]).filter(t => kind === 'page' || t !== 'hero');
  const state = `${live ? 'Опубликовано' : 'Черновик — на сайте не виден'} · ${dirty || !row ? 'есть несохранённые изменения' : 'всё сохранено'}`;
  return (
    <div className="apage apage--wide">
      <PageHead title={ru(doc.title) || (row ? 'Без названия' : c.fresh)} sub={`Соберите ${c.whatAcc} из блоков — справа видно, как это будет выглядеть на сайте.`} back={[c.back, c.list]}>
        <LangSwitch />
        {row ? (
          <>
            {live
              ? <a className="btn btn-secondary" href={c.pub + row.slug} target="_blank" rel="noopener"><Icon name="eye" /> Открыть на сайте</a>
              : <button type="button" className="btn btn-secondary" onClick={openDraft}><Icon name="eye" /> Открыть черновик</button>}
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={clone}><Icon name="copy" /> Копия</button>
            <SureButton onConfirm={remove}><Icon name="trash" /> Удалить</SureButton>
          </>
        ) : null}
      </PageHead>
      <div className="dlay">
        <div className="dcol" ref={form}>
          <section className="acard fcard">
            <h2><Icon name={c.icon} />Основное</h2>
            <LocField label={c.title} value={doc.title} onChange={setTitle} maxLength={120} placeholder={c.titleEx} error={errors.title} />
            <Field
              label={c.slug} htmlFor={slugId} error={errors.slug}
              hint={row ? `Латиницей, через дефис.${live ? ' Если поменять адрес, старые ссылки перестанут открываться.' : ''}` : `Латиницей, через дефис. Заполняется сам по ${c.by}.`}
            >
              <div className="prefix">
                <span>greentraincenter.com{c.pub}</span>
                <input id={slugId} className="input" value={doc.slug} maxLength={80} spellCheck={false} autoCapitalize="none" autoComplete="off" aria-invalid={errors.slug ? true : undefined} onChange={e => setSlug(e.target.value)} />
              </div>
            </Field>
            {isNews(doc) ? (
              <>
                <Field label="Раздел"><Seg value={doc.kind} onChange={k => set({ kind: k })} options={(Object.keys(NKIND) as NewsKind[]).map(k => [k, NKIND[k]])} label="Раздел" /></Field>
                <TextField
                  label={doc.kind === 'announce' || doc.kind === 'event' ? 'Дата мероприятия' : 'Дата публикации'} type="date" value={doc.date} error={errors.date}
                  onChange={date => { clear('date'); set({ date }); }} hint="Мероприятия с будущей датой показываются первыми, с плашкой даты."
                />
                <ImageField label="Обложка" title="Обложка публикации" value={doc.cover} onChange={cover => set({ cover })} hint="Без фото — фирменная заставка." />
                <LocField area rows={2} maxLength={240} label={<>Коротко <span className="opt">в карточке и под заголовком</span></>} value={doc.excerpt} onChange={excerpt => set({ excerpt })} />
                <SwitchRow title="Кнопка регистрации" hint="Для мероприятий и анонсов: посетитель оставит заявку, она придёт в «Заявки»" checked={doc.registration} onChange={registration => set({ registration })} />
                <SwitchRow title="Закрепить первой" hint="На главной и в списке новостей" checked={doc.pinned} onChange={pinned => set({ pinned })} />
              </>
            ) : (
              <SwitchRow title="Показывать в меню сайта" hint="Ссылка появится в верхнем меню, когда страница опубликована" checked={doc.in_menu} onChange={in_menu => set({ in_menu })} />
            )}
          </section>
          <section className="acard fcard">
            <h2><Icon name="layers" />Содержимое<small>Блоки идут на странице в этом порядке. Двигайте их стрелками.</small></h2>
            <BlockList blocks={doc.blocks} onChange={blocks => set({ blocks })} types={types} strict={strict} />
          </section>
          <SeoCard value={doc.seo} onChange={seo => set({ seo })} fallback={seoFallback(doc)} path={c.pub + doc.slug} what={c.what} indexable />
        </div>
        <PreviewFrame kind={kind} data={doc} address={c.pub + doc.slug} />
      </div>
      <SaveBar
        // A draft can always be published, so its main button stays active
        dirty={dirty || !live} saving={busy} clean={state} changed={state}
        save={live ? 'Сохранить' : 'Опубликовать'} onSave={() => save('published')}
        extra={<button type="button" className="btn btn-ghost" disabled={busy || (!live && !dirty && !!row)} onClick={() => save('draft')}>{live ? 'Снять с сайта' : 'Сохранить черновик'}</button>}
      />
    </div>
  );
}

export function DocEdit({ kind, parts }: SectionProps & { kind: Kind }) {
  const c = CFG[kind], id = parts[1] ?? 'new';
  // The whole list, not one row: it is already loaded after the list screen, and it tells which addresses are taken
  const { data, error, reload } = useLoad<Row[]>(c.path);
  if (!data) return <div className="apage"><LoadState error={error} retry={reload} /></div>;
  const row = id === 'new' ? null : data.find(x => x.id === id);
  if (row === undefined) return <div className="apage"><Empty card title={c.missing}><A className="link" href={c.list}>К списку</A></Empty></div>;
  return <Editor kind={kind} row={row} list={data} />;
}
