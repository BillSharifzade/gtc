'use client';
// Тексты интерфейса: every text the site writes itself (menu, buttons, headings of pages, the application
// form, the footer's columns), in both languages. A changed text replaces the standard one; «Вернуть» brings it back.
import { useState } from 'react';
import { put } from '@/lib/admin/api';
import { same } from '@/lib/admin/fmt';
import { remember, refresh, useLoad } from '@/lib/admin/store';
import type { DictOverrides, Lang, Settings } from '@/lib/admin/types';
import { en as dictEn } from '@/dict/en';
import { ru as dictRu } from '@/dict/ru';
import { placeholders } from '@/lib/i18n';
import type { SectionProps } from '../Admin';
import { useDirty } from '../nav';
import { PreviewFrame } from '../Preview';
import { Empty, Icon, LangSwitch, LoadState, PageHead, SaveBar, fail, toast, useLang } from '../ui';

type Entry = { key: string; group: string; ru: string; en: string };

/** Every text of a dictionary by its path: «nav.apply», «catalog.found.0». */
function flatten(o: unknown, path: string, out: Map<string, string>): Map<string, string> {
  if (typeof o === 'string') out.set(path, o);
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) flatten(v, path ? `${path}.${k}` : k, out);
  return out;
}

// [group id, name, where it is seen, the home-page block the preview scrolls to (none: not on the home page)]
const GROUPS: [string, string, string, string][] = [
  ['nav', 'Меню и шапка', 'Верх каждой страницы и мобильное меню', 'top'],
  ['hero', 'Первый экран', 'Главная, первый экран и плашки', 'top'],
  ['board', 'Табло ближайших курсов', 'Главная, справа на первом экране', 'top'],
  ['home', 'Блоки главной', 'Подписи и кнопки в блоках главной', 'directions'],
  ['footer', 'Подвал', 'Низ каждой страницы', 'footer'],
  ['catalog', 'Каталог курсов', 'Страница «Курсы»: фильтры, поиск, карточки', ''],
  ['finder', 'Подбор курса', 'Окно «Подобрать курс» из трёх вопросов', ''],
  ['course', 'Страница курса', 'Описание, программа, даты и цены курса', ''],
  ['schedule', 'Расписание', 'Страница «Расписание»', ''],
  ['news', 'Новости', 'Список новостей и страница новости', ''],
  ['apply', 'Форма заявки', 'Окно записи на курс, экзамен, консультацию', ''],
  ['palette', 'Поиск по сайту', 'Окно поиска (Ctrl K)', ''],
  ['misc', 'Прочее', 'Страница «Не найдено», служебные кнопки', ''],
  ['meta', 'Заголовки вкладок', 'Название сайта и заголовки во вкладке браузера', ''],
  ['plural', 'Склонения', 'Формы слов после чисел: 1 курс, 2 курса, 5 курсов', ''],
];
const groupOf = (key: string): string => { const g = key.split('.')[0]; return g === 'brand' || g === 'brandHome' ? 'nav' : g; };
// What a plural form is used for
const FORMS: Record<string, string> = { one: 'после 1, 21, 31…', few: 'после 2–4, 22–24…', many: 'после 5–20, 25–30…', other: 'после дробных и прочих' };

const RU = flatten(dictRu, '', new Map()), EN = flatten(dictEn, '', new Map());
const ENTRIES: Entry[] = [...RU.keys()]
  .map(key => ({ key, group: groupOf(key), ru: RU.get(key) ?? '', en: EN.get(key) ?? '' }))
  .filter(e => e.ru.trim() || e.en.trim());
const EMPTY: DictOverrides = { v: 1, ru: {}, en: {} };

/** Why a text cannot be saved, or nothing. */
function problem(std: string, text: string): string {
  if (text === '' || placeholders(std) === placeholders(text)) return '';
  const need = placeholders(std).split(',').filter(Boolean);
  return need.length
    ? `Оставьте ${need.map(p => `{${p}}`).join(', ')} как есть — сюда сайт подставляет значение. Других слов в фигурных скобках быть не должно.`
    : 'Уберите фигурные скобки: здесь сайт ничего не подставляет.';
}

function Row({ e, lang, value, onChange, showGroup }: { e: Entry; lang: Lang; value: string | undefined; onChange: (v: string | undefined) => void; showGroup: boolean }) {
  const std = lang === 'ru' ? e.ru : e.en, text = value ?? std, changed = value !== undefined && value !== std;
  const err = problem(std, text), long = std.length > 70 || text.length > 70;
  const form = FORMS[e.key.split('.').pop() ?? ''];
  const props = {
    value: text, 'aria-label': std || e.key, 'aria-invalid': err ? true : undefined, maxLength: 1000, placeholder: std,
    onChange: (ev: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(ev.target.value === std ? undefined : ev.target.value),
  };
  return (
    <div className={`uirow${changed ? ' is-changed' : ''}`}>
      <div className="uirow__head">
        <span className="uirow__key mono">{e.key}</span>
        {showGroup ? <span className="uirow__grp">{GROUPS.find(g => g[0] === e.group)?.[1]}</span> : null}
        {e.group === 'plural' && form ? <span className="uirow__grp">{form}</span> : null}
        {changed ? <span className="pill pill--on">изменён</span> : null}
        {changed ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(undefined)}><Icon name="rotate" /> Вернуть</button> : null}
      </div>
      {long ? <textarea className="textarea" rows={2} {...props} /> : <input className="input" {...props} />}
      {changed && std ? <p className="hint">Стандартный: {std}</p> : null}
      {text === '' && std ? <p className="hint">Пусто — на сайте останется стандартный текст.</p> : null}
      {err ? <p className="err">{err}</p> : null}
    </div>
  );
}

function Editor({ settings, q }: { settings: Settings; q: URLSearchParams }) {
  const saved: DictOverrides = settings.dict ?? EMPTY;
  const [d, setD] = useState<DictOverrides>(saved);
  const [group, setGroup] = useState(() => (GROUPS.some(g => g[0] === q.get('g')) ? q.get('g') ?? 'nav' : 'nav'));
  const [search, setSearch] = useState(q.get('q') ?? ''), [onlyChanged, setOnlyChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const { lang } = useLang();
  const dirty = !same(d, saved);
  useDirty(dirty);

  const over = d[lang] ?? {};
  const set = (key: string, v: string | undefined) => setD(x => {
    const m = { ...(x[lang] ?? {}) };
    if (v === undefined) delete m[key]; else m[key] = v;
    return { ...x, [lang]: m };
  });
  const isChanged = (e: Entry, l: Lang) => { const v = d[l]?.[e.key]; return v !== undefined && v !== '' && v !== (l === 'ru' ? e.ru : e.en); };
  const errors = ENTRIES.filter(e => (['ru', 'en'] as Lang[]).some(l => { const v = d[l]?.[e.key]; return v !== undefined && !!problem(l === 'ru' ? e.ru : e.en, v); }));
  const changedCount = (l: Lang, g?: string) => ENTRIES.filter(e => (!g || e.group === g) && isChanged(e, l)).length;

  const needle = search.trim().toLowerCase();
  const shown = ENTRIES.filter(e => {
    if (onlyChanged && !isChanged(e, lang)) return false;
    if (needle) return [e.key, e.ru, e.en, d.ru?.[e.key] ?? '', d.en?.[e.key] ?? ''].some(s => s.toLowerCase().includes(needle));
    return onlyChanged || e.group === group;
  });
  const [, gName, gWhere, gScroll] = GROUPS.find(g => g[0] === group) ?? GROUPS[0];
  const preview = !needle && !onlyChanged && gScroll;

  const save = async () => {
    if (errors.length) {
      const e = errors[0];
      setSearch(e.key);
      toast(`Исправьте текст «${e.key}»: фигурные скобки должны остаться как в стандартном тексте`);
      return;
    }
    setSaving(true);
    try {
      const next = await put<DictOverrides>('/settings/dict', d);
      remember('/settings', { ...settings, dict: next });
      setD(next);
      refresh('/feed', '/dashboard');
      toast('Тексты интерфейса опубликованы', ['Посмотреть', '/']);
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };

  const list = shown.length ? (
    <div className="uilist">{shown.map(e => <Row key={e.key} e={e} lang={lang} value={over[e.key]} onChange={v => set(e.key, v)} showGroup={!!needle || onlyChanged} />)}</div>
  ) : <Empty title={needle ? 'Ничего не нашлось' : 'Изменённых текстов нет'}>{needle ? 'Попробуйте другое слово — ищется и по русскому, и по английскому тексту.' : 'Здесь появятся тексты, которые вы поменяли.'}</Empty>;

  return (
    <div className="apage apage--wide">
      <PageHead title="Тексты интерфейса" sub="Надписи, которые сайт пишет сам: меню, кнопки, заголовки страниц, форма заявки, подвал. Найдите текст поиском или по разделу, поменяйте и опубликуйте. «Вернуть» возвращает стандартный текст.">
        <LangSwitch />
      </PageHead>
      <section className="acard fcard">
        <div className="uibar">
          <label className="search"><Icon name="search" /><input className="input" type="search" placeholder="Найти текст: например, «Записаться» или «Подобрать»" value={search} onChange={e => setSearch(e.target.value)} aria-label="Поиск текста" /></label>
          <button type="button" className="chip" aria-pressed={onlyChanged} onClick={() => setOnlyChanged(v => !v)}>Только изменённые <span className="mono">{changedCount(lang)}</span></button>
        </div>
        <div className="tblocks" role="group" aria-label="Раздел сайта">
          {GROUPS.map(([id, name]) => {
            const n = changedCount(lang, id);
            return <button key={id} type="button" className="chip" aria-pressed={!needle && !onlyChanged && id === group} onClick={() => { setGroup(id); setSearch(''); setOnlyChanged(false); }}>{name}{n ? <> <small>{n} изм.</small></> : null}</button>;
          })}
        </div>
        {errors.length ? <p className="err" role="alert">Есть тексты с ошибкой в фигурных скобках: {errors.map(e => e.key).join(', ')}.</p> : null}
      </section>
      {preview ? (
        <div className="dlay dlay--wide">
          <div className="dcol">
            <section className="acard fcard">
              <h2>{gName}<small>{gWhere}</small></h2>
              {list}
            </section>
          </div>
          <PreviewFrame kind="dict" data={d} address="/" scroll={gScroll} />
        </div>
      ) : (
        <section className="acard fcard">
          <h2>{needle ? `Найдено: ${shown.length}` : onlyChanged ? 'Изменённые тексты' : gName}{needle || onlyChanged ? null : <small>{gWhere}</small>}</h2>
          {list}
        </section>
      )}
      <SaveBar dirty={dirty} saving={saving} onSave={save} onCancel={() => { setD(saved); toast('Изменения отменены'); }} save="Опубликовать"
        changed={errors.length ? 'Исправьте тексты, отмеченные красным' : 'Есть неопубликованные изменения'} />
    </div>
  );
}

export function UiTexts({ q }: SectionProps) {
  const settings = useLoad<Settings>('/settings');
  if (!settings.data) return <div className="apage"><LoadState error={settings.error} retry={settings.reload} /></div>;
  return <Editor settings={settings.data} q={q} />;
}
