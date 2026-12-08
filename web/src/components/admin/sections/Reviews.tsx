'use client';
// Отзывы: what graduates say about the centre, shown on the home page with the author's photo.
import { useState, type ReactNode } from 'react';
import { ApiFail, del, post, put } from '@/lib/admin/api';
import { ru } from '@/lib/admin/fmt';
import { refresh, useLoad } from '@/lib/admin/store';
import type { Loc, Review } from '@/lib/admin/types';
import type { SectionProps } from '../Admin';
import { ImageField } from '../Picker';
import { Empty, Icon, LangSwitch, LoadState, LocField, Modal, PageHead, SureButton, Switch, TextField, fail, toast, useLang } from '../ui';

type Draft = Pick<Review, 'name' | 'role' | 'company' | 'course' | 'body' | 'photo'>;
type Errors = { body?: string; name?: string };
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('');
// Trimmed, with empty English dropped: the site then shows the Russian text
const text = (v: Loc): Loc => { const r = v.ru.trim(), e = (v.en ?? '').trim(); return e ? { ru: r, en: e } : { ru: r }; };
const after = () => refresh('/r/reviews', '/dashboard', '/feed');
const ON_SITE: [string, string] = ['Посмотреть', '/#corporate'];

/** `last` is the highest position in the list: a new review goes after it. */
function ReviewForm({ row, last, onClose }: { row: Review | null; last: number; onClose: () => void }) {
  const { setLang } = useLang();
  const [f, setF] = useState<Draft>(() => (row
    ? { name: row.name, role: row.role, company: row.company, course: row.course, body: row.body, photo: row.photo }
    : { name: '', role: { ru: '' }, company: { ru: '' }, course: '', body: { ru: '' }, photo: '' }));
  const [errors, setErrors] = useState<Errors>({}), [busy, setBusy] = useState(false);
  const set = (p: Partial<Draft>) => setF(v => ({ ...v, ...p }));
  // The required text is the Russian one, so its error is shown on the Russian side
  const showErrors = (er: Errors) => { setErrors(er); if (er.body) setLang('ru'); };

  const save = async () => {
    const er: Errors = { body: f.body.ru.trim() ? undefined : 'Добавьте текст отзыва.', name: f.name.trim() ? undefined : 'Укажите имя.' };
    showErrors(er);
    if (er.body || er.name) return;
    const body = { name: f.name.trim(), role: text(f.role), company: text(f.company), course: f.course.trim(), body: text(f.body), photo: f.photo };
    setBusy(true);
    try {
      if (row) await put(`/r/reviews/${row.id}`, body); else await post('/r/reviews', { ...body, position: last + 1, visible: true });
      after(); onClose();
      toast(row ? 'Отзыв сохранён' : 'Отзыв добавлен на сайт', row && !row.visible ? undefined : ON_SITE);
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiFail && e.code === 'validation' && (e.fields.body || e.fields.name)) showErrors({ body: e.fields.body ? 'Добавьте текст отзыва.' : undefined, name: e.fields.name ? 'Укажите имя.' : undefined });
      else fail(e);
    }
  };
  const remove = async () => {
    if (!row) return;
    try { await del(`/r/reviews/${row.id}`); after(); onClose(); toast('Отзыв удалён'); } catch (e) { fail(e); }
  };
  const opt = <span className="opt">необязательно</span>;
  return (
    <Modal
      title={row ? 'Изменить отзыв' : 'Новый отзыв'} sub="Отзыв появится на главной странице." onClose={onClose} onSubmit={save}
      foot={<>{row ? <SureButton onConfirm={remove}><Icon name="trash" /> Удалить</SureButton> : null}<div><button type="button" className="btn btn-secondary" onClick={onClose}>Отмена</button><button className="btn btn-primary" type="submit" disabled={busy}>{row ? 'Сохранить' : 'Добавить на сайт'}</button></div></>}
    >
      <div className="vrow"><span><b>Язык отзыва</b><small>Пустой английский текст на сайте заменяется русским.</small></span><LangSwitch /></div>
      <LocField area rows={4} label="Текст отзыва" value={f.body} error={errors.body} onChange={body => { set({ body }); if (errors.body && body.ru.trim()) setErrors(v => ({ ...v, body: undefined })); }} />
      <div className="revphoto"><ImageField label={<>Фото автора {opt}</>} title="Фото автора отзыва" value={f.photo} onChange={photo => set({ photo })} hint="Без фото на сайте будут инициалы." /></div>
      <div className="grid2">
        <TextField label="Имя и фамилия" value={f.name} error={errors.name} maxLength={80} onChange={name => { set({ name }); if (errors.name && name.trim()) setErrors(v => ({ ...v, name: undefined })); }} />
        <TextField label={<>Курс {opt}</>} value={f.course} maxLength={80} onChange={course => set({ course })} />
      </div>
      <LocField label={<>Должность {opt}</>} value={f.role} onChange={role => set({ role })} />
      <LocField label={<>Компания {opt}</>} value={f.company} onChange={company => set({ company })} />
    </Modal>
  );
}

// The shell passes SectionProps to every screen; this one needs nothing from its address
export const Reviews: (props: SectionProps) => ReactNode = () => {
  const { data, error, reload } = useLoad<Review[]>('/r/reviews');
  // undefined: closed; null: a new review; a row: editing it
  const [form, setForm] = useState<Review | null | undefined>(undefined);
  // Switches that are being saved show their new state at once
  const [flip, setFlip] = useState<Record<string, boolean>>({});
  const add = <button type="button" className="btn btn-primary" onClick={() => setForm(null)}><Icon name="plus" /> Добавить отзыв</button>;
  const head = <PageHead title="Отзывы" sub="Отзывы слушателей на главной странице, с фото автора. Выключите отзыв, чтобы скрыть его с сайта.">{add}</PageHead>;
  if (!data) return <div className="apage">{head}<LoadState error={error} retry={reload} /></div>;

  const toggle = async (r: Review, visible: boolean) => {
    setFlip(v => ({ ...v, [r.id]: visible }));
    try {
      await put(`/r/reviews/${r.id}`, { visible });
      await reload();
      refresh('/dashboard', '/feed');
      toast(visible ? 'Отзыв показан на сайте' : 'Отзыв скрыт с сайта');
    } catch (e) { fail(e); }
    setFlip(v => Object.fromEntries(Object.entries(v).filter(([id]) => id !== r.id)));
  };
  return (
    <div className="apage">
      {head}
      {data.length ? (
        <div className="revs">
          {data.map(r => {
            const on = flip[r.id] ?? r.visible;
            return (
              <article key={r.id} className={on ? 'acard rev' : 'acard rev off'}>
                <blockquote>{ru(r.body)}</blockquote>
                <footer>
                  <span className="rev__who">
                    {r.photo ? <img src={r.photo} alt="" width={44} height={44} loading="lazy" /> : <span className="ava">{initials(r.name)}</span>}
                    <span><b>{r.name}</b><small>{[ru(r.company), r.course].filter(Boolean).join(' · ')}</small></span>
                  </span>
                  <span className="rev__acts">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(r)}><Icon name="edit" /> Изменить</button>
                    <Switch checked={on} disabled={r.id in flip} onChange={v => void toggle(r, v)} label={`Показывать отзыв ${r.name} на сайте`} />
                  </span>
                </footer>
              </article>
            );
          })}
        </div>
      ) : <Empty card title="Отзывов пока нет">Добавьте первый отзыв — он появится на главной.</Empty>}
      {form !== undefined ? <ReviewForm key={form?.id ?? 'new'} row={form} last={Math.max(-1, ...data.map(r => r.position))} onClose={() => setForm(undefined)} /> : null}
    </div>
  );
};
