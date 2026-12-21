'use client';
// Расписание: the course dates visitors see on the board, in the schedule and on course pages.
import { useState } from 'react';
import { del, post, put } from '@/lib/admin/api';
import { MODES, WD, addDays, cap, count, ddmmyyyy, longDay, monthOf, rangeOf, ru, today, weekdayOf } from '@/lib/admin/fmt';
import { refresh, useLoad } from '@/lib/admin/store';
import type { Course, Mode, Office, Session, Vendor } from '@/lib/admin/types';
import { Shown, useShown } from '../Shown';
import { Empty, Field, Icon, LoadState, Modal, NumField, PageHead, Pill, Seg, SelectField, SureButton, SwitchRow, TextField, fail, toast, type Option } from '../ui';

type Row = Session & { taken: number };
const statusOf = (s: Row): [string, string] => {
  const left = s.seats - s.taken;
  return left <= 0 ? ['full', 'Мест нет'] : left <= 4 ? ['few', `Осталось ${count(left, ['место', 'места', 'мест'])}`] : ['open', 'Идёт набор'];
};
const nextMonday = (): string => { const t = today(); return addDays(t, (8 - weekdayOf(t)) % 7 || 7); };

type Draft = { id: string; course_id: string; starts_on: string; where: string; mode: Mode; seats: number | null; booked: number | null; auto_seats: boolean };

function SessionForm({ row, courses, offices, vendors, onClose }: { row: Row | null; courses: Course[]; offices: Office[]; vendors: Vendor[]; onClose: () => void }) {
  const [f, setF] = useState<Draft>(() => row
    ? { id: row.id, course_id: row.course_id, starts_on: row.starts_on, where: row.office_id ?? 'online', mode: row.mode, seats: row.seats, booked: row.auto_seats ? row.taken : row.booked, auto_seats: row.auto_seats }
    : { id: '', course_id: (courses.find(c => c.slug === 'ccna') ?? courses[0])?.id ?? '', starts_on: nextMonday(), where: offices[0]?.id ?? 'online', mode: 'hybrid', seats: 12, booked: 0, auto_seats: true });
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const set = (p: Partial<Draft>) => setF(v => ({ ...v, ...p }));
  const course = courses.find(c => c.id === f.course_id);
  const end = course && f.starts_on ? addDays(f.starts_on, course.days - 1) : '';
  const weekend = f.starts_on ? weekdayOf(f.starts_on) % 6 === 0 : false;
  const groups: [string, Option[]][] = vendors.map(v => [ru(v.name), courses.filter(c => c.vendor_id === v.id).map(c => [c.id, (c.code ? `${c.code} — ` : '') + ru(c.title)] as Option)] as [string, Option[]]).filter(g => g[1].length);

  const after = () => refresh('/r/sessions', '/dashboard', '/feed');
  const save = async () => {
    if (!f.starts_on) { setError('Укажите первый день курса.'); return; }
    if (f.starts_on < today() && f.starts_on !== row?.starts_on) { setError('Эта дата уже прошла — выберите будущую.'); return; }
    setError('');
    const seats = Math.min(500, Math.max(1, f.seats ?? 1));
    const body = {
      course_id: f.course_id, starts_on: f.starts_on, office_id: f.where === 'online' ? null : f.where, mode: f.where === 'online' ? 'online' : f.mode,
      seats, auto_seats: f.auto_seats, booked: f.auto_seats ? (row?.booked ?? 0) : Math.min(seats, Math.max(0, f.booked ?? 0)),
    };
    setBusy(true);
    try {
      if (f.id) await put(`/r/sessions/${f.id}`, body); else await post('/r/sessions', body);
      after(); onClose();
      toast(f.id ? 'Дата сохранена — уже на сайте' : 'Дата добавлена — уже на сайте', ['Посмотреть', '/schedule']);
    } catch (e) { fail(e); setBusy(false); }
  };
  const remove = async () => {
    try { await del(`/r/sessions/${f.id}`); after(); onClose(); toast('Дата удалена с сайта'); } catch (e) { fail(e); }
  };
  return (
    <Modal
      title={f.id ? 'Изменить дату курса' : 'Новая дата курса'} sub="Изменения сразу появятся на сайте." onClose={onClose} onSubmit={save}
      foot={<>{f.id ? <SureButton onConfirm={remove}><Icon name="trash" /> Удалить</SureButton> : null}<div><button type="button" className="btn btn-secondary" onClick={onClose}>Отмена</button><button className="btn btn-primary" type="submit" disabled={busy || !f.course_id}>{f.id ? 'Сохранить' : 'Добавить на сайт'}</button></div></>}
    >
      <SelectField label="Курс" value={f.course_id} onChange={v => set({ course_id: v })} groups={groups} />
      <div className="grid2">
        <TextField label="Первый день" type="date" value={f.starts_on} onChange={v => set({ starts_on: v })} error={error} />
        <Field label="Последний день"><p className="ro">{end ? ddmmyyyy(end) : '—'}</p></Field>
      </div>
      {course && end ? <p className="hint">Курс идёт {count(course.days, ['день', 'дня', 'дней'])}: {WD[weekdayOf(f.starts_on)]} {longDay(f.starts_on)} – {WD[weekdayOf(end)]} {longDay(end)}.{weekend ? ' Обратите внимание: первый день выпадает на выходной.' : ''}</p> : null}
      <SelectField label="Где проходит" value={f.where} onChange={v => set({ where: v })} options={[...offices.map(o => [o.id, o.hidden ? `${ru(o.city)} — офис скрыт, дата не будет видна` : ru(o.city)] as Option), ['online', 'Онлайн']]} />
      {f.where !== 'online' ? <Field label="Формат"><Seg value={f.mode} onChange={mode => set({ mode })} options={(Object.keys(MODES) as Mode[]).map(m => [m, cap(MODES[m])])} label="Формат" /></Field> : null}
      <SwitchRow title="Считать места автоматически" hint="Каждая заявка на эту дату со статусом «Записан» занимает место — вручную ничего менять не нужно." checked={f.auto_seats} onChange={auto_seats => set({ auto_seats })} />
      <div className="grid2">
        <NumField label="Мест в группе" value={f.seats} onChange={seats => set({ seats })} min={1} max={500} />
        <NumField label="Уже записались" value={f.booked} onChange={booked => set({ booked })} min={0} max={500} disabled={f.auto_seats} hint={f.auto_seats ? 'Считается по заявкам' : 'Вводится вручную'} />
      </div>
    </Modal>
  );
}

export function Schedule() {
  const sessions = useLoad<Row[]>('/r/sessions'), courses = useLoad<Course[]>('/r/courses'), offices = useLoad<Office[]>('/r/offices'), vendors = useLoad<Vendor[]>('/r/vendors');
  // undefined: closed; null: a new date; a row: editing it
  const [form, setForm] = useState<Row | null | undefined>(undefined);
  const shown = useShown();
  if (!sessions.data || !courses.data || !offices.data || !vendors.data) {
    const failed = [sessions, courses, offices, vendors].find(x => x.error);
    return <div className="apage"><LoadState error={failed?.error} retry={failed?.reload} /></div>;
  }
  const now = today(), byId = new Map(courses.data.map(c => [c.id, c]));
  const upcoming = sessions.data.filter(s => s.starts_on >= now && byId.has(s.course_id));
  const past = sessions.data.length - upcoming.length;
  const groups: [string, Row[]][] = [];
  for (const s of upcoming) {
    const m = monthOf(s.starts_on), last = groups.at(-1);
    if (last?.[0] === m) last[1].push(s); else groups.push([m, [s]]);
  }
  const add = <button type="button" className="btn btn-primary" onClick={() => setForm(null)} disabled={!courses.data.length}><Icon name="plus" /> Добавить дату</button>;
  const toggle = (s: Row, on: boolean) => shown.run(s.id, on, async () => { await put(`/r/sessions/${s.id}`, { hidden: !on }); await sessions.reload(); refresh('/dashboard', '/feed'); }, on ? 'Дата снова на сайте' : 'Дата скрыта с сайта — заявки на неё больше не принимаются');
  return (
    <div className="apage">
      <PageHead title="Расписание" sub="Эти даты посетители видят на сайте — в табло на главной, в расписании и на страницах курсов. Места можно считать вручную или автоматически по заявкам.">{add}</PageHead>
      {groups.length ? groups.map(([month, list]) => (
        <section className="acard agroup" key={month}>
          <div className="acard__head"><h2>{month}</h2><span className="label">{count(list.length, ['курс', 'курса', 'курсов'])}</span></div>
          <table className="atable atable--fixed">
            <colgroup><col style={{ width: 150 }} /><col /><col className="hm" style={{ width: 170 }} /><col className="hm" style={{ width: 230 }} /><col style={{ width: 170 }} /></colgroup>
            <thead><tr><th>Даты</th><th>Курс</th><th className="hm">Где</th><th className="hm">Места</th><th className="r">На сайте</th></tr></thead>
            <tbody>
              {list.map(s => {
                const c = byId.get(s.course_id)!, end = addDays(s.starts_on, c.days - 1), office = offices.data!.find(o => o.id === s.office_id);
                const hidden = !c.published ? 'курс скрыт с сайта' : !c.show_schedule ? 'не показан в расписании' : '';
                const [tone, label] = statusOf(s), on = shown.on(s.id, !s.hidden);
                // Shown but still not seen: the course or the office is hidden
                const why = !c.published ? 'курс скрыт' : office?.hidden ? 'офис скрыт' : '';
                return (
                  <tr key={s.id} className={on && !why ? 'click' : 'click is-off'} onClick={() => setForm(s)}>
                    <td className="num">{rangeOf(s.starts_on, end)}<small>{WD[weekdayOf(s.starts_on)]} – {WD[weekdayOf(end)]}</small></td>
                    <td><button type="button" className="linkbtn" onClick={e => { e.stopPropagation(); setForm(s); }}>{ru(c.title)}</button><small>{c.code || ru(vendors.data!.find(v => v.id === c.vendor_id)?.name)}{hidden ? ` · ${hidden}` : ''}</small></td>
                    <td className="hm">{office ? ru(office.city) : 'Онлайн'}<small>{office ? MODES[s.mode] : 'с тренером в прямом эфире'}</small></td>
                    <td className="hm"><div className="seats"><span>{s.taken} из {s.seats}{s.auto_seats ? ' · авто' : ''} · <Pill tone={tone}>{label}</Pill></span><span className="progress" style={{ '--v': Math.min(1, s.taken / s.seats) } as React.CSSProperties}><i /></span></div></td>
                    <td className="r"><Shown on={on} busy={shown.busy(s.id)} onChange={v => void toggle(s, v)} label={`Показывать дату ${rangeOf(s.starts_on, end)} курса ${ru(c.title)} на сайте`} off="Скрыта" note={on && why ? `но ${why}` : ''} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )) : <Empty card title="Дат пока нет">Добавьте первую дату — она сразу появится в табло на главной.<p style={{ marginTop: 14 }}>{add}</p></Empty>}
      {past ? <p className="hint" style={{ marginTop: 16 }}>Прошедшие даты ({past}) скрыты: на сайте их уже не видно.</p> : null}
      {form !== undefined ? <SessionForm key={form?.id ?? 'new'} row={form} courses={courses.data} offices={offices.data} vendors={vendors.data} onClose={() => setForm(undefined)} /> : null}
    </div>
  );
}
