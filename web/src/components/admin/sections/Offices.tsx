'use client';
// Офисы и контакты: the centre's offices — city, address, phone, messengers and local time.
import { useState } from 'react';
import { ApiFail, del, errorText, post, put } from '@/lib/admin/api';
import { digits, isSlug, ru, slugify } from '@/lib/admin/fmt';
import { refresh, useLoad } from '@/lib/admin/store';
import type { Loc, Office } from '@/lib/admin/types';
import { PHONE } from '@/lib/format';
import { Empty, Icon, LangSwitch, LoadState, LocField, Modal, PageHead, Pill, SelectField, SureButton, TextField, toast, useLang, type Option } from '../ui';
import { Shown, useShown } from '../Shown';
import { LangRow, placeOptions, placed, saveOrder, tidyLoc } from './Catalog';

// The time zones of the cities the centre works in; any other is typed by its IANA name
const ZONES: [tz: string, city: string][] = [['Asia/Almaty', 'Алматы'], ['Asia/Bishkek', 'Бишкек'], ['Asia/Tashkent', 'Ташкент'], ['Asia/Dushanbe', 'Душанбе']];
// The application form on the site knows the phone format of these country codes only (PHONE in lib/format.ts)
const CC_NAMES: Record<string, string> = { '7': 'Казахстан, Россия', '992': 'Таджикистан', '996': 'Кыргызстан', '998': 'Узбекистан' };
const CODES = Object.keys(PHONE).sort((a, b) => b.length - a.length);

const tzOk = (tz: string): boolean => { try { new Intl.DateTimeFormat('ru-RU', { timeZone: tz }); return true; } catch { return false; } };
/** "UTC+5" */
const offsetOf = (tz: string): string => {
  try { return new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find(p => p.type === 'timeZoneName')?.value.replace('GMT', 'UTC') ?? ''; } catch { return ''; }
};
/** "14:05": the time in that zone right now, as the site's clocks show it. */
const clockOf = (tz: string): string => {
  try { return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(new Date()); } catch { return ''; }
};
/** "@gtc" and "t.me/gtc" become a full link. */
const telegramLink = (s: string): string => {
  const t = s.trim();
  if (!t) return '';
  if (t.startsWith('@')) return `https://t.me/${t.slice(1)}`;
  if (/^(t|telegram)\.me\//i.test(t)) return `https://${t}`;
  return t.replace(/^http:\/\//i, 'https://');
};

type Draft = { city: Loc; country: Loc; address: Loc; note: Loc; phone: string; phone2: string; cc: string; zone: string; tz: string; telegram: string; whatsapp: string; place: number };
type Errors = Partial<Record<'city' | 'id' | 'phone' | 'phone2' | 'cc' | 'tz' | 'telegram' | 'whatsapp' | 'form', string>>;
const BAD_ID = 'Только латинские буквы, цифры и дефис, например astana.';

function OfficeForm({ row, offices, onClose }: { row: Office | null; offices: Office[]; onClose: () => void }) {
  const ids = offices.map(o => o.id);
  const [f, setF] = useState<Draft>(() => (row
    ? { city: row.city, country: row.country, address: row.address, note: row.note ?? { ru: '' }, phone: row.phone, phone2: row.phone2 ?? '', cc: row.phone_cc, zone: ZONES.some(z => z[0] === row.tz) ? row.tz : 'other', tz: row.tz, telegram: row.telegram, whatsapp: row.whatsapp, place: ids.indexOf(row.id) }
    : { city: { ru: '' }, country: { ru: '' }, address: { ru: '' }, note: { ru: '' }, phone: '', phone2: '', cc: '', zone: ZONES[0][0], tz: '', telegram: '', whatsapp: '', place: ids.length }));
  // Until the code is typed by hand it follows the city; the country code follows the phone until it is chosen
  const [typedId, setTypedId] = useState<string | null>(null), [ccChosen, setCcChosen] = useState(!!row);
  const [errors, setErrors] = useState<Errors>({}), [busy, setBusy] = useState(false);
  const { setLang } = useLang();
  const set = (p: Partial<Draft>) => setF(v => ({ ...v, ...p }));
  const id = row ? row.id : (typedId ?? slugify(f.city.ru).slice(0, 40).replace(/-+$/, ''));
  const tz = f.zone === 'other' ? f.tz.trim() : f.zone;
  const setPhone = (phone: string) => set(ccChosen ? { phone } : { phone, cc: CODES.find(c => digits(phone).startsWith(c)) ?? '' });

  const save = async () => {
    const er: Errors = {}, phone = f.phone.trim(), phone2 = f.phone2.trim(), telegram = telegramLink(f.telegram), whatsapp = digits(f.whatsapp);
    if (!f.city.ru.trim()) er.city = 'Укажите город.';
    if (!row) {
      if (!isSlug(id) || id.length > 40) er.id = BAD_ID;
      else if (id === 'online' || ids.includes(id)) er.id = 'Такой код уже занят — укажите другой.'; // "online" means «Онлайн» in the schedule
    }
    if (digits(phone).length < 9) er.phone = 'Укажите телефон с кодом страны, например +992 999 60 60 60.';
    if (phone2 && digits(phone2).length < 9) er.phone2 = 'Номер целиком, с кодом страны — или оставьте пустым.';
    if (f.cc && !PHONE[f.cc]) er.cc = 'Форма заявки не знает этот код — выберите из списка.';
    if (!tz || !tzOk(tz)) er.tz = 'Такого часового пояса нет. Пример: Europe/Moscow.';
    if (telegram && !/^https:\/\/(t|telegram)\.me\/\S+$/i.test(telegram)) er.telegram = 'Ссылка должна начинаться с https://t.me/';
    if (whatsapp && (whatsapp.length < 9 || whatsapp.length > 15)) er.whatsapp = 'Номер целиком, с кодом страны: 992999606060.';
    setErrors(er);
    if (er.city) setLang('ru');
    if (Object.keys(er).length) return;
    const body = { city: tidyLoc(f.city), country: tidyLoc(f.country), address: tidyLoc(f.address), note: tidyLoc(f.note), phone, phone2, phone_cc: f.cc, tz, telegram, whatsapp };
    const order = placed(ids, id, f.place);
    setBusy(true);
    try {
      if (row) await put(`/r/offices/${id}`, body); else await post('/r/offices', { id, ...body, position: order.indexOf(id) });
      await saveOrder('offices', order, row ? offices : [...offices, { id, position: order.indexOf(id) }]);
      refresh('/r/offices', '/dashboard', '/feed');
      onClose();
      toast(row ? 'Офис сохранён — уже на сайте' : 'Офис добавлен — уже на сайте', ['Посмотреть', '/#contacts']);
    } catch (e) {
      setBusy(false);
      refresh('/r/offices');
      const fields = e instanceof ApiFail ? e.fields : {};
      if (fields.city) setErrors({ city: 'Укажите город.' });
      else if (fields.telegram) setErrors({ telegram: 'Ссылка должна начинаться с https://t.me/' });
      else if (fields.whatsapp) setErrors({ whatsapp: 'Только цифры, с кодом страны: 992999606060.' });
      else if (fields.tz) setErrors({ tz: 'Такого часового пояса нет. Пример: Europe/Moscow.' });
      else if (fields.id) setErrors({ id: BAD_ID });
      else if (e instanceof ApiFail && e.reason === 'taken') setErrors({ id: 'Такой код уже занят — укажите другой.' });
      else setErrors({ form: errorText(e) }); // a toast would be hidden behind the dialog
    }
  };
  const remove = async () => {
    if (!row) return;
    try {
      await del(`/r/offices/${row.id}`);
      await saveOrder('offices', ids.filter(x => x !== row.id), offices); // the rest close the gap
      refresh('/r/offices', '/dashboard', '/feed');
      onClose();
      toast('Офис удалён с сайта');
    } catch (e) {
      refresh('/r/offices');
      setErrors({ form: e instanceof ApiFail && e.reason === 'in_use' ? 'У этого офиса есть даты в расписании — сначала перенесите их.' : errorText(e) });
    }
  };
  const ccOptions: Option[] = [
    ...Object.keys(PHONE).map(k => [k, `+${k}${CC_NAMES[k] ? ` — ${CC_NAMES[k]}` : ''}`] as Option),
    ...(f.cc && !PHONE[f.cc] ? [[f.cc, `+${f.cc} — формата нет`] as Option] : []),
    ['', 'Другая страна'],
  ];
  const now = tz && tzOk(tz) ? clockOf(tz) : '';
  return (
    <Modal
      title={row ? `Офис: ${ru(row.city)}` : 'Новый офис'} sub="Изменения сразу появятся на сайте." onClose={onClose} onSubmit={save}
      foot={<>{row ? <SureButton onConfirm={remove}><Icon name="trash" /> Удалить</SureButton> : null}<div><button type="button" className="btn btn-secondary" onClick={onClose}>Отмена</button><button className="btn btn-primary" type="submit" disabled={busy}>{row ? 'Сохранить' : 'Добавить на сайт'}</button></div></>}
    >
      <LangRow />
      <div className="grid2">
        <LocField label="Город" value={f.city} onChange={city => set({ city })} error={errors.city} maxLength={60} placeholder="Например, Астана" />
        <LocField label="Страна" value={f.country} onChange={country => set({ country })} maxLength={60} placeholder="Казахстан" />
      </div>
      {row ? null : <TextField label="Код офиса в ссылках" mono value={id} onChange={v => setTypedId(v.trim().toLowerCase())} error={errors.id} maxLength={40} hint={`Латиницей: получится ссылка /schedule?city=${id || 'astana'}. Потом изменить нельзя.`} />}
      <LocField label="Адрес" area rows={2} value={f.address} onChange={address => set({ address })} maxLength={200} placeholder="Улица, дом, бизнес-центр, этаж, офис" />
      <LocField label={<>Примечание <span className="opt">необязательно</span></>} value={f.note} onChange={note => set({ note })} maxLength={120} placeholder="Например: совместно с Human Growth Kazakhstan" hint="Короткая строка под адресом в карточке офиса." />
      <div className="grid2">
        <TextField label="Телефон" type="tel" inputMode="tel" mono value={f.phone} onChange={setPhone} error={errors.phone} maxLength={24} placeholder="+992 999 60 60 60" hint="Пишите так, как его нужно показать на сайте." />
        <TextField label={<>Второй телефон <span className="opt">необязательно</span></>} type="tel" inputMode="tel" mono value={f.phone2} onChange={phone2 => set({ phone2 })} error={errors.phone2} maxLength={24} placeholder="+998 95 025 00 54" hint="Показывается под первым в карточке офиса." />
      </div>
      <div className="grid2">
        <SelectField label="Код страны в форме заявки" value={f.cc} onChange={cc => { setCcChosen(true); set({ cc }); }} options={ccOptions} error={errors.cc} hint="Когда посетитель выбирает этот офис, форма подставляет код и подсказывает формат номера. «Другая страна» — номер вводят без подсказки." />
      </div>
      <div className="grid2">
        <SelectField label="Часовой пояс" value={f.zone} onChange={zone => set({ zone })} options={[...ZONES.map(([z, city]) => [z, `${city} · ${offsetOf(z)}`] as Option), ['other', 'Другой…']]} error={f.zone === 'other' ? undefined : errors.tz} hint={now ? `Сейчас там ${now} — это время показывают часы офиса на сайте.` : 'По нему идут часы офиса на сайте.'} />
        {f.zone === 'other' ? <TextField label="Название пояса" mono value={f.tz} onChange={v => set({ tz: v })} error={errors.tz} placeholder="Europe/Moscow" hint="Международное название (IANA): Континент/Город латиницей." /> : null}
      </div>
      <div className="grid2">
        <TextField label={<>Telegram <span className="opt">необязательно</span></>} type="url" inputMode="url" value={f.telegram} onChange={telegram => set({ telegram })} error={errors.telegram} placeholder="https://t.me/…" hint="Ссылка на чат или аккаунт. Пусто — кнопки не будет." />
        <TextField label={<>WhatsApp <span className="opt">необязательно</span></>} inputMode="numeric" mono value={f.whatsapp} onChange={whatsapp => set({ whatsapp })} error={errors.whatsapp} maxLength={24} placeholder="992999606060" hint="Номер цифрами, с кодом страны." />
      </div>
      <SelectField label="Место в списке офисов" value={String(f.place)} onChange={v => set({ place: Number(v) })} options={placeOptions(offices.filter(o => o.id !== row?.id).map(o => ru(o.city)))} hint="Первый офис — основной: его Telegram открывается с кнопки в блоке консультации и из формы заявки." />
      {errors.form ? <p className="err" role="alert">{errors.form}</p> : null}
    </Modal>
  );
}

export function Offices() {
  const { data, error, reload } = useLoad<Office[]>('/r/offices');
  // undefined: closed; null: a new office; a row: editing it
  const [form, setForm] = useState<Office | null | undefined>(undefined);
  const shown = useShown();
  if (!data) return <div className="apage"><LoadState error={error} retry={reload} /></div>;
  const add = <button type="button" className="btn btn-primary" onClick={() => setForm(null)}><Icon name="plus" /> Добавить офис</button>;
  // The first office the site shows is the main one: its Telegram is behind the consultation button
  const main = data.find(o => !o.hidden);
  const toggle = (o: Office, on: boolean) => shown.run(o.id, on, async () => { await put(`/r/offices/${o.id}`, { hidden: !on }); await reload(); refresh('/r/sessions', '/dashboard', '/feed'); }, on ? 'Офис снова на сайте' : 'Офис скрыт с сайта вместе с его датами курсов');
  return (
    <div className="apage">
      <PageHead title="Офисы и контакты" sub="Города, адреса и телефоны центра. Офисы видны на сайте в блоке «Контакты» на главной — с местным временем и кнопками мессенджеров, в подвале, в расписании (выбор города) и в форме записи на экзамен.">
        <LangSwitch />{add}
      </PageHead>
      {data.length ? (
        <section className="acard">
          <table className="atable atable--fixed">
            <colgroup><col style={{ width: '17%' }} /><col className="hm" /><col style={{ width: 180 }} /><col className="hm" style={{ width: 160 }} /><col className="hm" style={{ width: 170 }} /><col style={{ width: 190 }} /></colgroup>
            <thead><tr><th>Офис</th><th className="hm">Адрес</th><th>Телефон</th><th className="hm">Время сейчас</th><th className="hm">Мессенджеры</th><th className="r">На сайте</th></tr></thead>
            <tbody>
              {data.map(o => {
                const on = shown.on(o.id, !o.hidden);
                return (
                <tr key={o.id} className={on ? 'click' : 'click is-off'} onClick={() => setForm(o)}>
                  <td><button type="button" className="linkbtn" onClick={e => { e.stopPropagation(); setForm(o); }}>{ru(o.city)}</button><small>{ru(o.country)}{o.id === main?.id ? ' · основной' : ''}</small></td>
                  <td className="hm">{ru(o.address) || '—'}</td>
                  <td className="num">{o.phone || '—'}{o.phone2 ? <><br />{o.phone2}</> : null}<small>{o.phone_cc ? `код +${o.phone_cc}` : 'код не задан'}</small></td>
                  <td className="hm">{clockOf(o.tz) ? `${clockOf(o.tz)} · ${offsetOf(o.tz)}` : 'Пояс не найден'}<small>{o.tz}</small></td>
                  <td className="hm">{o.telegram || o.whatsapp ? <>{o.telegram ? <Pill tone="plain">Telegram</Pill> : null} {o.whatsapp ? <Pill tone="plain">WhatsApp</Pill> : null}</> : <span className="hint">нет</span>}</td>
                  <td className="r"><Shown on={on} busy={shown.busy(o.id)} onChange={v => void toggle(o, v)} label={`Показывать офис ${ru(o.city)} на сайте`} note={on ? '' : 'и его даты курсов'} /></td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : <Empty card title="Офисов пока нет">Добавьте первый — он появится в контактах на главной и в подвале сайта.<p style={{ marginTop: 14 }}>{add}</p></Empty>}
      <p className="hint" style={{ marginTop: 16 }}>Почта центра и менеджеры офисов — в разделе «Тексты сайта» → «Контакты» и «Консультация». Даты курсов по городам — в «Расписании».</p>
      {form !== undefined ? <OfficeForm key={form?.id ?? 'new'} row={form} offices={data} onClose={() => setForm(undefined)} /> : null}
    </div>
  );
}
