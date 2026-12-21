'use client';
// Фильтры каталога: which filters a visitor sees, the categories of each vendor, the vendors
// themselves and the subject areas («Направления»).
import { useState } from 'react';
import { VendorLogo, hasLogo } from '@/components/Icon';
import { ApiFail, del, errorText, post, put } from '@/lib/admin/api';
import { count, isSlug, ru, same, slugify } from '@/lib/admin/fmt';
import { refresh, remember, useLoad } from '@/lib/admin/store';
import type { Category, Course, Direction, Loc, Settings, Vendor, VendorFilters } from '@/lib/admin/types';
import type { SectionProps } from '../Admin';
import { Shown, useShown } from '../Shown';
import { go, useDirty } from '../nav';
import { Empty, Field, Icon, LangSwitch, LoadState, LocField, Modal, PageHead, SaveBar, SelectField, SureButton, SwitchRow, TextField, fail, toast, useLang, type Option } from '../ui';

// ---------- helpers shared with the other settings screens ----------
/** Trimmed, with empty English dropped: the site then shows the Russian text. */
export const tidyLoc = (v: Loc): Loc => { const r = v.ru.trim(), e = (v.en ?? '').trim(); return e ? { ru: r, en: e } : { ru: r }; };

/** A text id the server accepts (latin letters, digits, hyphens, up to 40 characters) that nobody uses yet. */
function freeId(text: string, taken: Iterable<string>, fallback: string): string {
  const used = new Set(taken), base = slugify(text).slice(0, 36).replace(/-+$/, '') || fallback;
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** The switch between Russian and English inside a dialog (the one in the page head is out of reach there). */
export const LangRow = () => <div className="vrow"><span><b>Язык полей</b><small>Пустой английский текст на сайте заменяется русским.</small></span><LangSwitch /></div>;

/** `ids` with one of them moved to (or added at) the place `index`. */
export function placed(ids: string[], id: string, index: number): string[] {
  const rest = ids.filter(x => x !== id);
  rest.splice(index, 0, id);
  return rest;
}
/** Options of «Место в списке»: `others` are the names of the rest of the list, in order. */
export const placeOptions = (others: string[]): Option[] => [['0', 'Первым в списке'], ...others.map((name, i) => [String(i + 1), `После «${name}»`] as Option)];
/** Saves an order: every row whose place changed gets its new `position`. */
export async function saveOrder(res: string, order: string[], rows: { id: string; position: number }[]) {
  for (const [i, id] of order.entries()) {
    if (rows.find(r => r.id === id)?.position !== i) await put(`/r/${res}/${id}`, { position: i });
  }
}

// ---------- filters and categories ----------
type AllFilters = Omit<VendorFilters, 'cat'>;
type CatDraft = { key: string; id: string; name: Loc; hidden: boolean }; // id '' — not on the site yet
type VendorDraft = { filters: VendorFilters; cats: CatDraft[] };
/** Only what was touched: everything else is shown as it is saved. */
type Draft = { all?: AllFilters; vendors: Record<string, VendorDraft> };

const COURSES: [string, string, string] = ['курс', 'курса', 'курсов'];
const CATS: [string, string, string] = ['категория', 'категории', 'категорий'];
const KIND: Record<Vendor['kind'], string> = {
  authorized: 'Авторизованные курсы вендора', technology: 'Курсы по технологиям вендора', own: 'Собственные программы центра',
};
// [key, title, what the visitor gets]
const F_GROUPS: [keyof AllFilters, string, string][] = [
  ['dir', 'Направление', 'Сети, кибербезопасность, виртуализация и ЦОД…'],
  ['lvl', 'Уровень', 'Для начинающих, для специалистов, для экспертов'],
  ['len', 'Длительность', '1–3 дня или 4–5 дней. Курсы короткие, поэтому выключено'],
  ['ex', 'С сертификацией', 'Только курсы с экзаменом вендора'],
  ['dated', 'Есть дата старта', 'Только курсы, на которые можно записаться сейчас'],
];

// Every key present, so a set saved before a filter existed compares equal to its draft
const allOf = (f: Partial<AllFilters> | undefined): AllFilters => ({ dir: !!f?.dir, lvl: !!f?.lvl, len: !!f?.len, ex: !!f?.ex, dated: !!f?.dated });
const filtersOf = (f: Partial<VendorFilters> | undefined): VendorFilters => ({ cat: !!f?.cat, ...allOf(f) });
const flat = (d: VendorDraft) => JSON.stringify([d.filters, d.cats.map(c => [c.id, c.name.ru, c.name.en ?? '', c.hidden])]);

/** The name of a category in the language being edited, as a bare input for a row of the list. */
function LocInput({ value, onChange, label, invalid, fresh }: { value: Loc; onChange: (v: Loc) => void; label: string; invalid?: boolean; fresh?: boolean }) {
  const { lang } = useLang();
  return (
    <input
      className="input" maxLength={60} aria-label={`${label} (${lang.toUpperCase()})`} aria-invalid={invalid || undefined}
      value={(lang === 'ru' ? value.ru : value.en) ?? ''} placeholder={lang === 'en' ? (value.ru ? `Как в русской версии: ${value.ru}` : 'Если пусто — показывается русский текст') : 'Название категории'}
      // a category that was just added is ready to be renamed
      autoFocus={fresh} onFocus={e => { if (fresh) e.currentTarget.select(); }}
      onChange={e => onChange(lang === 'ru' ? { ...value, ru: e.target.value } : { ...value, en: e.target.value })}
    />
  );
}

// ---------- a vendor ----------
function VendorForm({ row, vendors, onClose }: { row: Vendor | null; vendors: Vendor[]; onClose: () => void }) {
  const ids = vendors.map(v => v.id);
  const [f, setF] = useState(() => (row
    ? { name: row.name, description: row.description, kind: row.kind, place: ids.indexOf(row.id) }
    : { name: { ru: '' } as Loc, description: { ru: '' } as Loc, kind: 'authorized' as Vendor['kind'], place: ids.length }));
  // Until the address is typed by hand it follows the name
  const [typedId, setTypedId] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ name?: string; id?: string; form?: string }>({}), [busy, setBusy] = useState(false);
  const { setLang } = useLang();
  const set = (p: Partial<typeof f>) => setF(v => ({ ...v, ...p }));
  const id = row ? row.id : (typedId ?? slugify(f.name.ru).slice(0, 40).replace(/-+$/, ''));
  const TAKEN = 'Такой адрес уже занят — укажите другой.';

  const save = async () => {
    const er: typeof errors = {};
    if (!f.name.ru.trim()) er.name = 'Введите название вендора.';
    if (!row) {
      if (!isSlug(id) || id.length > 40) er.id = 'Только латинские буквы, цифры и дефис, например juniper.';
      else if (id === 'all' || ids.includes(id)) er.id = TAKEN; // "all" is the «Все курсы» tab
    }
    setErrors(er);
    if (er.name) setLang('ru');
    if (er.name || er.id) return;
    const body = { name: tidyLoc(f.name), description: tidyLoc(f.description), kind: f.kind }, order = placed(ids, id, f.place);
    setBusy(true);
    try {
      if (row) await put(`/r/vendors/${id}`, body); else await post('/r/vendors', { id, ...body, position: order.indexOf(id) });
      await saveOrder('vendors', order, row ? vendors : [...vendors, { id, position: order.indexOf(id) }]);
      refresh('/r/vendors', '/dashboard', '/feed');
      onClose();
      if (!row) go(`/admin/filters?v=${id}`, { replace: true });
      // A new vendor is not on the site yet: it shows up with its first published course
      if (row) toast('Вендор сохранён — уже на сайте', ['Посмотреть', `/courses?v=${id}`]);
      else toast('Вендор добавлен. На сайте он появится с первым опубликованным курсом', ['Добавить курс', '/admin/course/new']);
    } catch (e) {
      setBusy(false);
      refresh('/r/vendors');
      if (e instanceof ApiFail && e.fields.name) setErrors({ name: 'Введите название вендора.' });
      else if (e instanceof ApiFail && (e.fields.id || e.reason === 'taken')) setErrors({ id: e.reason === 'taken' ? TAKEN : 'Только латинские буквы, цифры и дефис, например juniper.' });
      else setErrors({ form: errorText(e) }); // a toast would be hidden behind the dialog
    }
  };
  const remove = async () => {
    if (!row) return;
    try {
      await del(`/r/vendors/${row.id}`);
      await saveOrder('vendors', ids.filter(x => x !== row.id), vendors); // the rest close the gap
      refresh('/r/vendors', '/r/categories', '/dashboard', '/feed');
      onClose();
      go('/admin/filters', { replace: true });
      toast('Вендор удалён с сайта');
    } catch (e) {
      refresh('/r/vendors', '/r/categories');
      setErrors({ form: e instanceof ApiFail && e.reason === 'in_use' ? 'Сначала перенесите или удалите курсы этого вендора.' : errorText(e) });
    }
  };
  const others = vendors.filter(v => v.id !== row?.id).map(v => ru(v.name));
  return (
    <Modal
      title={row ? 'Изменить вендора' : 'Новый вендор'} sub={row ? 'Изменения сразу появятся на сайте.' : 'На сайте вендор появится с первым опубликованным курсом — вкладкой в каталоге и плиткой на главной.'} onClose={onClose} onSubmit={save}
      foot={<>{row ? <SureButton onConfirm={remove}><Icon name="trash" /> Удалить</SureButton> : null}<div><button type="button" className="btn btn-secondary" onClick={onClose}>Отмена</button><button className="btn btn-primary" type="submit" disabled={busy}>{row ? 'Сохранить' : 'Добавить вендора'}</button></div></>}
    >
      <LangRow />
      <LocField label="Название" value={f.name} onChange={name => set({ name })} error={errors.name} maxLength={60} placeholder="Например, Juniper" />
      {row ? null : (
        <TextField
          label="Адрес в каталоге" mono value={id} onChange={v => setTypedId(v.trim().toLowerCase())} error={errors.id} maxLength={40}
          hint={<>Латиницей: получится ссылка /courses?v={id || 'vendor'}. Потом изменить нельзя.{id ? (hasLogo(id) ? ' Логотип для этого адреса уже есть на сайте.' : ' Готового логотипа для этого адреса нет: на сайте будет знак GTC и название — логотип добавит разработчик.') : ''}</>}
        />
      )}
      <LocField label="Описание" area rows={3} value={f.description} onChange={description => set({ description })} maxLength={240} hint="Пара предложений о курсах вендора: показывается на плитке вендора на главной." />
      <SelectField label="Какие это курсы" value={f.kind} onChange={kind => set({ kind: kind as Vendor['kind'] })} options={Object.entries(KIND)} hint="От этого зависит подпись на странице курса: «Авторизованный курс Cisco», «Курс по технологиям Huawei» или «Собственная программа GTC»." />
      <SelectField label="Место в списке вендоров" value={String(f.place)} onChange={v => set({ place: Number(v) })} options={placeOptions(others)} hint="В этом порядке вендоры идут во вкладках каталога и на главной." />
      {row ? <p className="hint">Удалить вендора можно, когда у него не осталось курсов. Его категории удалятся вместе с ним.</p> : null}
      {errors.form ? <p className="err" role="alert">{errors.form}</p> : null}
    </Modal>
  );
}

// ---------- a subject area ----------
// Icons a subject area can have: all of them are symbols in components/sprite.ts
const DIR_ICONS: [icon: string, label: string][] = [
  ['network', 'Сеть'], ['shield', 'Защита'], ['server', 'Серверы'], ['layers', 'Слои'], ['chat', 'Общение'], ['globe', 'Интернет'], ['mobile', 'Мобильные устройства'],
  ['video', 'Видео'], ['phone', 'Телефония'], ['mail', 'Почта'], ['users', 'Люди'], ['book', 'Обучение'], ['award', 'Сертификация'], ['zap', 'Энергия'],
  ['sliders', 'Настройка'], ['grid', 'Плитки'], ['sparkle', 'Новое'], ['star', 'Звезда'], ['tag', 'Метка'],
];

function DirectionForm({ row, directions, used, onClose }: { row: Direction | null; directions: Direction[]; used: number; onClose: () => void }) {
  const ids = directions.map(d => d.id);
  const [f, setF] = useState(() => (row ? { name: row.name, icon: row.icon, place: ids.indexOf(row.id) } : { name: { ru: '' } as Loc, icon: 'tag', place: ids.length }));
  const [typedId, setTypedId] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ name?: string; id?: string; form?: string }>({}), [busy, setBusy] = useState(false);
  const { setLang } = useLang();
  const set = (p: Partial<typeof f>) => setF(v => ({ ...v, ...p }));
  const id = row ? row.id : (typedId ?? slugify(f.name.ru).slice(0, 40).replace(/-+$/, ''));
  const icons = DIR_ICONS.some(([k]) => k === f.icon) ? DIR_ICONS : [[f.icon, f.icon] as [string, string], ...DIR_ICONS];
  const after = () => refresh('/r/directions', '/r/courses', '/dashboard', '/feed');

  const save = async () => {
    const er: typeof errors = {};
    if (!f.name.ru.trim()) er.name = 'Введите название направления.';
    if (!row) {
      if (!isSlug(id) || id.length > 40) er.id = 'Только латинские буквы, цифры и дефис, например cloud.';
      else if (id === 'all' || ids.includes(id)) er.id = 'Такой код уже занят — укажите другой.';
    }
    setErrors(er);
    if (er.name) setLang('ru');
    if (er.name || er.id) return;
    const body = { name: tidyLoc(f.name), icon: f.icon }, order = placed(ids, id, f.place);
    setBusy(true);
    try {
      if (row) await put(`/r/directions/${id}`, body); else await post('/r/directions', { id, ...body, position: order.indexOf(id) });
      await saveOrder('directions', order, row ? directions : [...directions, { id, position: order.indexOf(id) }]);
      after(); onClose();
      toast(row ? 'Направление сохранено — уже на сайте' : 'Направление добавлено — выберите его в карточках курсов');
    } catch (e) {
      setBusy(false);
      refresh('/r/directions');
      if (e instanceof ApiFail && e.fields.name) setErrors({ name: 'Введите название направления.' });
      else if (e instanceof ApiFail && (e.fields.id || e.reason === 'taken')) setErrors({ id: e.reason === 'taken' ? 'Такой код уже занят — укажите другой.' : 'Только латинские буквы, цифры и дефис, например cloud.' });
      else setErrors({ form: errorText(e) });
    }
  };
  const remove = async () => {
    if (!row) return;
    try {
      await del(`/r/directions/${row.id}`);
      await saveOrder('directions', ids.filter(x => x !== row.id), directions);
      after(); onClose(); toast('Направление удалено');
    } catch (e) { after(); setErrors({ form: errorText(e) }); }
  };
  return (
    <Modal
      title={row ? 'Изменить направление' : 'Новое направление'} sub="По направлениям посетитель фильтрует каталог и подбирает курс." onClose={onClose} onSubmit={save}
      foot={<>{row ? <SureButton onConfirm={remove}><Icon name="trash" /> Удалить</SureButton> : null}<div><button type="button" className="btn btn-secondary" onClick={onClose}>Отмена</button><button className="btn btn-primary" type="submit" disabled={busy}>{row ? 'Сохранить' : 'Добавить'}</button></div></>}
    >
      <LangRow />
      <LocField label="Название" value={f.name} onChange={name => set({ name })} error={errors.name} maxLength={50} placeholder="Например, Облачные технологии" />
      {row ? null : <TextField label="Код в ссылках" mono value={id} onChange={v => setTypedId(v.trim().toLowerCase())} error={errors.id} maxLength={40} hint={`Латиницей: получится ссылка /courses?d=${id || 'cloud'}. Потом изменить нельзя.`} />}
      <Field label="Значок" hint="Стоит рядом с названием в фильтре каталога и в подборе курса.">
        <div className="chips" role="group" aria-label="Значок направления">
          {icons.map(([k, label]) => <button key={k} type="button" className="chip" aria-pressed={f.icon === k} aria-label={label} title={label} onClick={() => set({ icon: k })}><Icon name={k} /></button>)}
        </div>
      </Field>
      <SelectField label="Место в списке" value={String(f.place)} onChange={v => set({ place: Number(v) })} options={placeOptions(directions.filter(d => d.id !== row?.id).map(d => ru(d.name)))} />
      {row && used ? <p className="hint">В этом направлении {count(used, COURSES)}. Если его удалить, курсы останутся на сайте, но без направления.</p> : null}
      {errors.form ? <p className="err" role="alert">{errors.form}</p> : null}
    </Modal>
  );
}

// ---------- the screen ----------
type Loaded = { vendors: Vendor[]; categories: Category[]; courses: Course[]; directions: Direction[]; saved: Partial<AllFilters> | undefined };

function Editor({ v, vendors, categories, courses, directions, saved, reload }: Loaded & { v: string; reload: () => Promise<unknown> }) {
  const { setLang } = useLang();
  const [draft, setDraft] = useState<Draft>({ vendors: {} });
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ key: string; text: string } | null>(null);
  // The category added last (its box takes the focus), and a counter for the keys of new rows
  const [fresh, setFresh] = useState(''), [seq, setSeq] = useState(1);
  // undefined: closed; null: a new one; a row: editing it
  const [vendorForm, setVendorForm] = useState<Vendor | null | undefined>(undefined);
  const [dirForm, setDirForm] = useState<Direction | null | undefined>(undefined);
  // Vendors and subject areas are shown or hidden at once, outside the draft: the switch saves itself
  const shown = useShown();
  const showVendor = (x: Vendor, on: boolean) => shown.run(`v:${x.id}`, on, async () => {
    const saved = await put<Vendor>(`/r/vendors/${x.id}`, { hidden: !on });
    remember('/r/vendors', vendors.map(y => (y.id === saved.id ? saved : y)));
    refresh('/r/courses', '/dashboard', '/feed');
  }, on ? `${ru(x.name)} снова на сайте` : `${ru(x.name)} скрыт с сайта вместе с курсами — их можно вернуть тем же переключателем`);
  const showDirection = (x: Direction, on: boolean) => shown.run(`d:${x.id}`, on, async () => {
    const saved = await put<Direction>(`/r/directions/${x.id}`, { hidden: !on });
    remember('/r/directions', directions.map(y => (y.id === saved.id ? saved : y)));
    refresh('/dashboard', '/feed');
  }, on ? 'Направление снова на сайте' : 'Направление скрыто: курсы остались на сайте, но без него');

  const fv = vendors.some(x => x.id === v) ? v : (vendors[0]?.id ?? ''), vendor = vendors.find(x => x.id === fv);
  const savedAll = allOf(saved);
  const savedOf = (x: Vendor): VendorDraft => ({ filters: filtersOf(x.filters), cats: categories.filter(c => c.vendor_id === x.id).map(c => ({ key: c.id, id: c.id, name: c.name, hidden: !!c.hidden })) });
  const viewOf = (x: Vendor): VendorDraft => draft.vendors[x.id] ?? savedOf(x);
  const all = draft.all ?? savedAll;
  const dirty = (!!draft.all && !same(draft.all, savedAll)) || vendors.some(x => draft.vendors[x.id] && flat(draft.vendors[x.id]) !== flat(savedOf(x)));
  useDirty(dirty);

  const edit = (x: Vendor, fn: (d: VendorDraft) => VendorDraft) => {
    setProblem(null);
    setDraft(d => ({ ...d, vendors: { ...d.vendors, [x.id]: fn(d.vendors[x.id] ?? savedOf(x)) } }));
  };
  const addCat = (x: Vendor) => {
    const key = `new-${seq}`;
    setSeq(seq + 1); setFresh(key); setLang('ru');
    edit(x, d => ({ ...d, cats: [...d.cats, { key, id: '', name: { ru: 'Новая категория' }, hidden: false }] }));
  };
  const moveCat = (x: Vendor, i: number, by: number) => edit(x, d => {
    const cats = [...d.cats], j = i + by;
    if (j < 0 || j >= cats.length) return d;
    [cats[i], cats[j]] = [cats[j], cats[i]];
    return { ...d, cats };
  });

  const publish = async () => {
    // Every category needs a Russian name, and two of one vendor cannot be called the same
    for (const x of vendors) {
      const d = draft.vendors[x.id];
      if (!d) continue;
      const names = d.cats.map(c => c.name.ru.trim().toLowerCase());
      const i = names.findIndex((n, k) => !n || names.indexOf(n) !== k);
      if (i < 0) continue;
      setProblem({ key: d.cats[i].key, text: names[i] ? `У вендора «${ru(x.name)}» две категории называются одинаково — переименуйте одну.` : 'Введите название категории или удалите её.' });
      setLang('ru');
      if (x.id !== fv) go(`/admin/filters?v=${x.id}`, { replace: true });
      return;
    }
    setSaving(true);
    // Ids of the categories created so far are written here, so trying again after a failure does not create them twice
    const work = structuredClone(draft), taken = new Set(categories.map(c => c.id));
    try {
      if (work.all && !same(work.all, savedAll)) await put('/settings/catalog', { filters: work.all });
      for (const x of vendors) {
        const d = work.vendors[x.id], was = savedOf(x);
        if (!d) continue;
        if (!same(d.filters, was.filters)) await put(`/r/vendors/${x.id}`, { filters: d.filters });
        for (const old of was.cats) if (!d.cats.some(c => c.id === old.id)) await del(`/r/categories/${old.id}`);
        for (const [i, c] of d.cats.entries()) {
          const name = tidyLoc(c.name), old = categories.find(k => k.id === c.id);
          if (!c.id) {
            const id = freeId(`${x.id}-${slugify(name.ru) || 'cat'}`, taken, `${x.id}-cat`);
            await post('/r/categories', { id, vendor_id: x.id, position: i, name, hidden: c.hidden });
            taken.add(id);
            c.id = id;
          } else if (!old || old.position !== i || !same(tidyLoc(old.name), name) || !!old.hidden !== c.hidden) {
            await put(`/r/categories/${c.id}`, { position: i, name, hidden: c.hidden });
          }
        }
      }
      await reload();
      setDraft({ vendors: {} });
      refresh('/dashboard', '/feed');
      // a vendor without a published course has no tab on the site yet
      toast('Фильтры опубликованы', ['Посмотреть', courses.some(c => c.vendor_id === fv && c.published && c.show_catalog) ? `/courses?v=${fv}` : '/courses']);
    } catch (e) {
      await reload();
      setDraft(work);
      fail(e);
    }
    setSaving(false);
  };

  const V = vendor ? viewOf(vendor) : null, name = vendor ? ru(vendor.name) : '';
  const inVendor = courses.filter(c => c.vendor_id === fv);
  // The site lists a vendor only once it has a published course shown in the catalog
  const onSite = inVendor.some(c => c.published && c.show_catalog);
  const none = V ? inVendor.filter(c => !V.cats.some(x => x.id && x.id === c.category_id)).length : 0;
  // The hint of «Направление» lists the real subject areas: «Сети, кибербезопасность, виртуализация и ЦОД…»
  const lower = (s: string, i: number) => (i && s[1] === s[1]?.toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s);
  const dirHint = directions.length ? `${directions.slice(0, 3).map((d, i) => lower(ru(d.name), i)).join(', ')}${directions.length > 3 ? '…' : ''}` : '';
  const groups = F_GROUPS.map(([k, t, h]) => [k, t, k === 'dir' && dirHint ? dirHint : h] as const);

  return (
    <div className="apage">
      <PageHead title="Фильтры каталога" sub="Какие фильтры видит посетитель и какие категории есть у каждого вендора — например, Cisco Networking и Cisco Security или NSE 4–7 у Fortinet, как на текущем сайте.">
        <LangSwitch />
        <a className="btn btn-secondary" href={onSite ? `/courses?v=${fv}` : '/courses'} target="_blank" rel="noopener"><Icon name="eye" /> Открыть каталог</a>
      </PageHead>
      <div className="fcards">
        <section className="acard fcard">
          <h2><Icon name="grid" />Вкладка «Все курсы»<small>Фильтры, когда посетитель не выбрал вендора</small></h2>
          {groups.map(([k, t, h]) => <SwitchRow key={k} title={t} hint={h} checked={all[k]} onChange={on => setDraft(d => ({ ...d, all: { ...(d.all ?? savedAll), [k]: on } }))} />)}
        </section>

        <section className="acard fcard">
          <h2><Icon name="sliders" />Вкладки вендоров<small>У каждого вендора свои категории и свой набор фильтров</small></h2>
          {vendor && V ? (
            <>
              <div className="vpick" role="group" aria-label="Вендор">
                {vendors.map(x => (
                  <button key={x.id} type="button" className={x.hidden ? 'vtab is-off' : 'vtab'} aria-pressed={x.id === fv} onClick={() => go(`/admin/filters?v=${x.id}`, { replace: true })}>
                    <VendorLogo id={x.id} text={ru(x.name)} /><span className="vtab__n">{count(viewOf(x).cats.length, CATS)}</span>
                  </button>
                ))}
              </div>
              <div className="vrow" style={{ flexWrap: 'wrap' }}>
                <span><b>{name}</b><small>{KIND[vendor.kind]} · {count(inVendor.length, COURSES)} · {vendor.hidden ? 'скрыт с сайта вместе с курсами' : onSite ? `в каталоге: /courses?v=${vendor.id}` : 'на сайте появится с первым опубликованным курсом'}</small></span>
                <span className="cacts">
                  <Shown on={shown.on(`v:${vendor.id}`, !vendor.hidden)} busy={shown.busy(`v:${vendor.id}`)} onChange={on => void showVendor(vendor, on)} label={`Показывать вендора ${name} на сайте`} off="Скрыт" note={vendor.hidden ? 'и все его курсы' : ''} />
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setVendorForm(vendor)}><Icon name="edit" /> Изменить вендора</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setVendorForm(null)}><Icon name="plus" /> Добавить вендора</button>
                </span>
              </div>
              <div className="field">
                <span className="flabel">Категории {name}</span>
                <div className="catrows">
                  {V.cats.length ? V.cats.map((c, i) => (
                    <div className={c.hidden ? 'catrow is-off' : 'catrow'} key={c.key}>
                      <LocInput label={`Категория ${i + 1}`} value={c.name} invalid={problem?.key === c.key} fresh={fresh === c.key} onChange={n => edit(vendor, d => ({ ...d, cats: d.cats.map(k => (k.key === c.key ? { ...k, name: n } : k)) }))} />
                      <span className="n">{c.hidden ? 'скрыта · ' : ''}{c.id ? count(inVendor.filter(k => k.category_id === c.id).length, COURSES) : 'новая'}</span>
                      <button
                        type="button" className="btn btn-ghost btn-icon" aria-pressed={c.hidden} title={c.hidden ? 'Скрыта — показать на сайте' : 'Скрыть с сайта'}
                        aria-label={c.hidden ? `Показать категорию ${ru(c.name)} на сайте` : `Скрыть категорию ${ru(c.name)} с сайта`}
                        onClick={() => edit(vendor, d => ({ ...d, cats: d.cats.map(k => (k.key === c.key ? { ...k, hidden: !k.hidden } : k)) }))}
                      ><Icon name={c.hidden ? 'eye-off' : 'eye'} /></button>
                      <button type="button" className="btn btn-ghost btn-icon" aria-label="Выше" disabled={!i} onClick={() => moveCat(vendor, i, -1)}><Icon name="chev-up" /></button>
                      <button type="button" className="btn btn-ghost btn-icon" aria-label="Ниже" disabled={i === V.cats.length - 1} onClick={() => moveCat(vendor, i, 1)}><Icon name="chev-down" /></button>
                      {/* A category that is on the site asks once more; one that was only just added goes at once */}
                      {c.id
                        ? <SureButton icon className="btn btn-ghost btn-sm btn-danger sure-ic" label="Удалить?" onConfirm={() => edit(vendor, d => ({ ...d, cats: d.cats.filter(k => k.key !== c.key) }))} />
                        : <button type="button" className="btn btn-ghost btn-sm btn-danger sure-ic" aria-label={`Удалить категорию ${ru(c.name)}`} title="Удалить" onClick={() => edit(vendor, d => ({ ...d, cats: d.cats.filter(k => k.key !== c.key) }))}><Icon name="trash" /></button>}
                    </div>
                  )) : <p className="hint">Категорий нет — фильтр по категориям не будет показан.</p>}
                </div>
                {problem && V.cats.some(c => c.key === problem.key) ? <p className="err" role="alert">{problem.text}</p> : null}
                <button type="button" className="btn btn-secondary btn-sm" style={{ justifySelf: 'start' }} onClick={() => addCat(vendor)}><Icon name="plus" /> Добавить категорию</button>
                <span className="hint">{none ? `Курсов без категории: ${none}. ` : ''}Категорию курса выбирают в его карточке в разделе «Курсы». Пустые категории посетитель не видит. Категория, скрытая кнопкой с глазом, пропадает с сайта вместе со своими курсами, пока её снова не покажут. Если категорию удалить, её курсы останутся на сайте без категории.</span>
              </div>
              <div className="field">
                <span className="flabel">Фильтры на вкладке {name}</span>
                <SwitchRow title="Категории вендора" hint="Список выше" checked={V.filters.cat} onChange={on => edit(vendor, d => ({ ...d, filters: { ...d.filters, cat: on } }))} />
                {groups.map(([k, t, h]) => <SwitchRow key={k} title={t} hint={h} checked={V.filters[k]} onChange={on => edit(vendor, d => ({ ...d, filters: { ...d.filters, [k]: on } }))} />)}
              </div>
            </>
          ) : (
            <Empty title="Вендоров пока нет">Добавьте первого: вкладка в каталоге появится с его первым опубликованным курсом.<p style={{ marginTop: 14 }}><button type="button" className="btn btn-primary" onClick={() => setVendorForm(null)}><Icon name="plus" /> Добавить вендора</button></p></Empty>
          )}
        </section>

        <section className="acard fcard">
          <h2><Icon name="layers" />Направления<small>Темы курсов: по ним посетитель фильтрует каталог и подбирает курс. Направление курса выбирают в его карточке.</small></h2>
          {directions.length ? (
            <div className="slots">
              {directions.map(d => (
                <div className={d.hidden ? 'chrow is-off' : 'chrow'} key={d.id}>
                  <span className="feed__ic ok"><Icon name={d.icon} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}><b>{ru(d.name)}</b><small>{count(courses.filter(c => c.direction_id === d.id).length, COURSES)}</small></span>
                  <Shown on={shown.on(`d:${d.id}`, !d.hidden)} busy={shown.busy(`d:${d.id}`)} onChange={on => void showDirection(d, on)} label={`Показывать направление ${ru(d.name)} на сайте`} />
                  <button type="button" className="btn btn-ghost btn-icon" aria-label={`Изменить направление ${ru(d.name)}`} title="Изменить" onClick={() => setDirForm(d)}><Icon name="edit" /></button>
                </div>
              ))}
            </div>
          ) : <p className="hint">Направлений пока нет — фильтр «Направление» в каталоге будет пустым.</p>}
          <button type="button" className="btn btn-secondary btn-sm" style={{ justifySelf: 'start' }} onClick={() => setDirForm(null)}><Icon name="plus" /> Добавить направление</button>
        </section>
      </div>
      <SaveBar
        dirty={dirty} saving={saving} onSave={publish} onCancel={() => { setDraft({ vendors: {} }); setProblem(null); toast('Изменения отменены'); }}
        save="Опубликовать" clean="Изменений нет · каталог выглядит так" changed="Есть неопубликованные изменения"
      />
      {vendorForm !== undefined ? <VendorForm key={vendorForm?.id ?? 'new'} row={vendorForm} vendors={vendors} onClose={() => setVendorForm(undefined)} /> : null}
      {dirForm !== undefined ? <DirectionForm key={dirForm?.id ?? 'new'} row={dirForm} directions={directions} used={dirForm ? courses.filter(c => c.direction_id === dirForm.id).length : 0} onClose={() => setDirForm(undefined)} /> : null}
    </div>
  );
}

export function CatalogFilters({ q }: SectionProps) {
  const vendors = useLoad<Vendor[]>('/r/vendors'), categories = useLoad<Category[]>('/r/categories'), courses = useLoad<Course[]>('/r/courses');
  const directions = useLoad<Direction[]>('/r/directions'), settings = useLoad<Settings>('/settings');
  if (!vendors.data || !categories.data || !courses.data || !directions.data || !settings.data) {
    const failed = [vendors, categories, courses, directions, settings].find(x => x.error);
    return <div className="apage"><LoadState error={failed?.error} retry={failed?.reload} /></div>;
  }
  // After publishing, the fresh data must be here before the draft is dropped
  const reload = () => Promise.all([vendors.reload(), categories.reload(), courses.reload(), settings.reload()]);
  return <Editor v={q.get('v') ?? ''} vendors={vendors.data} categories={categories.data} courses={courses.data} directions={directions.data} saved={settings.data.catalog?.filters} reload={reload} />;
}
