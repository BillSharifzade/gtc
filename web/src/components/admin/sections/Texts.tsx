'use client';
// Тексты сайта: every text of the home page, block by block, in both languages.
// The right-hand frame shows the block being edited with the unsaved draft.
import { useState, type ReactNode } from 'react';
import { put } from '@/lib/admin/api';
import { ru, same } from '@/lib/admin/fmt';
import { remember, refresh, useLoad } from '@/lib/admin/store';
import type { HeroBadges, Lang, Loc, Office, Settings, Texts as TextsT } from '@/lib/admin/types';
import { en as dictEn } from '@/dict/en';
import { ru as dictRu } from '@/dict/ru';
import type { SectionProps } from '../Admin';
import { A, useDirty } from '../nav';
import { usePicker } from '../Picker';
import { PreviewFrame } from '../Preview';
import { Field, Icon, LangSwitch, LoadState, LocField, PageHead, SaveBar, SwitchRow, TextField, Thumb, fail, toast, useLang } from '../ui';

type Set = (patch: Partial<TextsT>) => void;
type BlockProps = { t: TextsT; set: Set; offices: Office[] };
const opt = (s: string) => <span className="opt">{s}</span>;
/** A copy of the list with one item replaced. */
const at = <T,>(list: T[], i: number, item: T): T[] => list.map((x, n) => (n === i ? item : x));

/** A translatable input without its own label, for rows of a list. */
function LocInput({ value, onChange, label, area, rows = 2, maxLength, placeholder }: { value: Loc | undefined; onChange: (v: Loc) => void; label: string; area?: boolean; rows?: number; maxLength?: number; placeholder?: string }) {
  const { lang } = useLang(), v = value ?? { ru: '' };
  const props = {
    value: (lang === 'ru' ? v.ru : v.en) ?? '', maxLength, 'aria-label': label,
    placeholder: lang === 'en' && v.ru ? `Как в русской версии: ${v.ru}` : placeholder,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(lang === 'ru' ? { ...v, ru: e.target.value } : { ...v, en: e.target.value }),
  };
  return area ? <textarea className="textarea" rows={rows} {...props} /> : <input className="input" {...props} />;
}

/** Numbered «title + text» rows: the steps of training, the advantages for companies. */
function Pairs({ label, list, onChange, what, about }: { label: string; list: TextsT['steps']; onChange: (v: TextsT['steps']) => void; what: string; about: string }) {
  return (
    <Field label={label}>
      <div className="mods">
        {list.map((x, i) => (
          <div className="mod" key={i}>
            <div className="mod__head"><span className="mod__n">{i + 1}</span><LocInput value={x.title} onChange={title => onChange(at(list, i, { ...x, title }))} label={`${what} ${i + 1}`} maxLength={60} /></div>
            <LocInput area value={x.text} onChange={text => onChange(at(list, i, { ...x, text }))} label={`${about} ${i + 1}`} maxLength={240} />
          </div>
        ))}
      </div>
    </Field>
  );
}

/** Company names, comma-separated. The Russian list sets the companies; English gives each a translation. */
function Trusted({ value, onChange }: { value: Loc[]; onChange: (v: Loc[]) => void }) {
  const { lang } = useLang();
  // What is being typed, so that a comma or a space at the end is not swallowed
  const [typing, setTyping] = useState<{ lang: Lang; text: string } | null>(null);
  const saved = value.map(x => (lang === 'ru' ? x.ru : x.en ?? ''));
  const split = (text: string) => text.split(',').map(x => x.trim());
  // The typed text stands only while it still says what the list says: «Отменить» may have changed the list
  const typed = typing && typing.lang === lang && split(typing.text).filter(Boolean).join('|') === saved.filter(Boolean).join('|') ? typing.text : null;
  const shown = typed ?? saved.join(', ');
  const change = (text: string) => {
    setTyping({ lang, text });
    const names = split(text);
    if (lang === 'ru') onChange(names.filter(Boolean).map((name, i) => (value[i]?.en ? { ru: name, en: value[i].en } : { ru: name })));
    else onChange(value.map((x, i) => (names[i] ? { ru: x.ru, en: names[i] } : { ru: x.ru })));
  };
  return (
    <Field label={<>Компании в строке «У нас учились сотрудники» <span className="langtag">{lang.toUpperCase()}</span></>} hint={lang === 'ru' ? 'Через запятую. Пусто — строка не показывается.' : 'В том же порядке, что и в русской версии. Пропущенное название показывается как в русской.'}>
      <input className="input" value={shown} maxLength={240} placeholder={lang === 'en' ? value.map(x => x.ru).join(', ') : ''} onChange={e => change(e.target.value)} onBlur={() => setTyping(null)} />
    </Field>
  );
}

function Team({ t, set, offices }: BlockProps) {
  const pick = usePicker();
  const change = (i: number, patch: Partial<TextsT['team'][number]>) => set({ team: at(t.team, i, { ...t.team[i], ...patch }) });
  return (
    <Field label={<>Менеджеры офисов {opt('загрузите фото сотрудников')}</>} hint={<>Блок показывает менеджеров, если во <A className="link" href="/admin/design">Внешнем виде</A> выбран вид «Менеджеры офисов». Без имени показывается город офиса.</>}>
      {t.team.map((m, i) => (
        <div className="tmrow" key={i}>
          <div className="imgf">
            <span className="imgf__pv round"><Thumb src={m.photo} /></span>
            <div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={async () => { const path = await pick('Фото менеджера'); if (path) change(i, { photo: path }); }}><Icon name="image" /> {m.photo ? 'Заменить фото' : 'Загрузить фото'}</button>
              {m.photo ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => change(i, { photo: '' })}>Убрать</button> : null}
            </div>
          </div>
          <div className="grid2">
            <input className="input" value={m.name} placeholder="Имя менеджера" aria-label={`Имя менеджера ${i + 1}`} maxLength={40} onChange={e => change(i, { name: e.target.value })} />
            <LocInput value={m.role} onChange={role => change(i, { role })} label={`Должность ${i + 1}`} maxLength={40} placeholder="Должность" />
          </div>
          <div className="grid2">
            <select className="select" value={m.office_id} aria-label={`Офис ${i + 1}`} onChange={e => change(i, { office_id: e.target.value })}>
              {offices.some(o => o.id === m.office_id) ? null : <option value={m.office_id}>Офис не выбран</option>}
              {offices.map(o => <option key={o.id} value={o.id}>{ru(o.city)}</option>)}
            </select>
            <input className="input" value={m.telegram} placeholder="Ссылка на Telegram" aria-label={`Ссылка на Telegram ${i + 1}`} maxLength={120} inputMode="url" aria-invalid={telegramOk(m.telegram) ? undefined : true} onChange={e => change(i, { telegram: e.target.value.trim() })} />
          </div>
          {telegramOk(m.telegram) ? null : <p className="err">Ссылка должна начинаться с https://t.me/</p>}
        </div>
      ))}
    </Field>
  );
}
/** The three badges beside the first screen's heading. An empty field shows the standard text, given as the placeholder. */
function Badges({ value, onChange }: { value: HeroBadges | undefined; onChange: (v: HeroBadges) => void }) {
  const { lang } = useLang(), std = (lang === 'ru' ? dictRu : dictEn).hero, b = value ?? {};
  const part = <K extends keyof HeroBadges>(k: K, p: Partial<NonNullable<HeroBadges[K]>>) => onChange({ ...b, [k]: { ...b[k], ...p } });
  const n = b.trained?.value;
  return (
    <Field label="Плашки справа от заголовка" hint={<>Пустое поле — стандартный текст (он виден серым). Все плашки разом выключаются во <A className="link" href="/admin/design">Внешнем виде</A>.</>}>
      <div className="mods">
        <div className="mod">
          <SwitchRow kind="drow" title="Авторизованные курсы" checked={b.auth?.on !== false} onChange={on => part('auth', { on })} />
          {b.auth?.on === false ? null : <>
            <LocInput value={b.auth?.title} onChange={title => part('auth', { title })} label="Заголовок плашки об авторизации" maxLength={40} placeholder={std.badgeAuth} />
            <LocInput value={b.auth?.sub} onChange={sub => part('auth', { sub })} label="Подпись плашки об авторизации" maxLength={60} placeholder={std.badgeAuthSub} />
          </>}
        </div>
        <div className="mod">
          <SwitchRow kind="drow" title="Число обученных" checked={b.trained?.on !== false} onChange={on => part('trained', { on })} />
          {b.trained?.on === false ? null : <>
            <div className="statrow statrow--2">
              <input className="input" type="number" min={0} max={10000000} value={n ?? ''} placeholder="10000" aria-label="Число обученных"
                onChange={e => part('trained', { value: e.target.value === '' ? undefined : Math.min(10000000, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
              <input className="input" value={b.trained?.suffix ?? '+'} maxLength={3} aria-label="Знак после числа" onChange={e => part('trained', { suffix: e.target.value })} />
            </div>
            <LocInput value={b.trained?.label} onChange={label => part('trained', { label })} label="Подпись под числом" maxLength={40} placeholder={std.badgeTrained} />
          </>}
        </div>
        <div className="mod">
          <SwitchRow kind="drow" title="Pearson VUE" checked={b.vue?.on !== false} onChange={on => part('vue', { on })} />
          {b.vue?.on === false ? null : <>
            <LocInput value={b.vue?.title} onChange={title => part('vue', { title })} label="Заголовок плашки Pearson VUE" maxLength={40} placeholder={std.badgeVue} />
            <LocInput value={b.vue?.sub} onChange={sub => part('vue', { sub })} label="Подпись плашки Pearson VUE" maxLength={60} placeholder={std.badgeVueSub} />
          </>}
        </div>
      </div>
    </Field>
  );
}

const telegramOk = (s: string) => !s || /^https:\/\/t\.me\/[\w+/-]+$/i.test(s);
const emailOk = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);

// [tab name, id of the block on the home page, section id in «Внешний вид» (the first screen has none), fields]
const BLOCKS: Record<string, [string, string, string, (p: BlockProps) => ReactNode]> = {
  hero: ['Первый экран', 'top', '', ({ t, set }) => (
    <>
      <LocField label={<>Строка с городами {opt('под кнопками')}</>} value={t.eyebrow} onChange={eyebrow => set({ eyebrow })} maxLength={80} />
      <LocField label="Заголовок" value={t.h1} onChange={h1 => set({ h1 })} maxLength={60} hint="Коротко, до 4–5 слов." />
      <LocField label={<>Продолжение заголовка {opt('зелёным')}</>} value={t.h1b} onChange={h1b => set({ h1b })} maxLength={80} />
      <LocField area rows={4} label="Текст под заголовком" value={t.lead} onChange={lead => set({ lead })} maxLength={320} />
      <Badges value={t.badges} onChange={badges => set({ badges })} />
    </>
  )],
  dirs: ['Направления', 'directions', 'dirs', ({ t, set }) => (
    <>
      <LocField label="Надзаголовок" value={t.dirsK} onChange={dirsK => set({ dirsK })} maxLength={40} />
      <LocField label="Заголовок" value={t.dirsH} onChange={dirsH => set({ dirsH })} maxLength={90} />
      <p className="hint">Карточки вендоров собираются из курсов автоматически. Названия и описания вендоров — в <A className="link" href="/admin/filters">Фильтрах каталога</A>.</p>
    </>
  )],
  steps: ['Как проходит обучение', 'steps', 'steps', ({ t, set }) => (
    <>
      <LocField label="Надзаголовок" value={t.stepsK} onChange={stepsK => set({ stepsK })} maxLength={40} />
      <LocField label="Заголовок" value={t.stepsH} onChange={stepsH => set({ stepsH })} maxLength={90} />
      <Pairs label="Шаги" list={t.steps} onChange={steps => set({ steps })} what="Шаг" about="Текст шага" />
    </>
  )],
  corp: ['Компаниям', 'corporate', 'corp', ({ t, set }) => (
    <>
      <LocField label="Надзаголовок" value={t.corpK} onChange={corpK => set({ corpK })} maxLength={40} />
      <LocField label="Заголовок" value={t.corpH} onChange={corpH => set({ corpH })} maxLength={90} />
      <LocField area rows={2} label="Текст под заголовком" value={t.corpSub} onChange={corpSub => set({ corpSub })} maxLength={260} />
      <Pairs label="Преимущества" list={t.corpChecks} onChange={corpChecks => set({ corpChecks })} what="Преимущество" about="Пояснение" />
      <LocField label="Текст кнопки" value={t.corpBtn} onChange={corpBtn => set({ corpBtn })} maxLength={40} />
      <Trusted value={t.trusted} onChange={trusted => set({ trusted })} />
      <p className="hint">Отзывы и фото к ним — в разделе <A className="link" href="/admin/reviews">Отзывы</A>.</p>
    </>
  )],
  news: ['Новости', 'news', 'news', ({ t, set }) => (
    <>
      <LocField label="Надзаголовок" value={t.newsK} onChange={newsK => set({ newsK })} maxLength={40} />
      <LocField label="Заголовок" value={t.newsH} onChange={newsH => set({ newsH })} maxLength={90} />
      <p className="hint">Сами публикации — в разделе <A className="link" href="/admin/news">Новости</A>.</p>
    </>
  )],
  vue: ['Экзамены Pearson VUE', 'vue', 'vue', ({ t, set }) => (
    <>
      <LocField label="Надзаголовок" value={t.vueK} onChange={vueK => set({ vueK })} maxLength={60} />
      <LocField label="Заголовок" value={t.vueH} onChange={vueH => set({ vueH })} maxLength={90} />
      <LocField area rows={3} label="Текст" value={t.vueSub} onChange={vueSub => set({ vueSub })} maxLength={320} />
      <Field label={<>Как записаться — три шага {opt('пустой шаг не показывается')}</>}>
        {t.vueSteps.map((x, i) => <LocInput key={i} value={x} onChange={v => set({ vueSteps: at(t.vueSteps, i, v) })} label={`Шаг ${i + 1}`} maxLength={140} />)}
      </Field>
      <LocField label="Текст кнопки" value={t.vueBtn} onChange={vueBtn => set({ vueBtn })} maxLength={40} />
      <p className="hint">Картинку справа можно заменить в <A className="link" href="/admin/media">Медиатеке</A>.</p>
    </>
  )],
  about: ['О центре', 'about', 'about', ({ t, set }) => (
    <>
      <LocField label="Надзаголовок" value={t.aboutK} onChange={aboutK => set({ aboutK })} maxLength={40} />
      <LocField label="Заголовок" value={t.aboutH} onChange={aboutH => set({ aboutH })} maxLength={90} />
      <LocField area rows={4} label="Первый абзац" value={t.aboutP1} onChange={aboutP1 => set({ aboutP1 })} maxLength={420} />
      <LocField area rows={2} label="Второй абзац" value={t.aboutP2} onChange={aboutP2 => set({ aboutP2 })} maxLength={420} />
      <SwitchRow title="Показывать цифры" hint="Четыре карточки рядом с текстом" checked={t.statsOn} onChange={statsOn => set({ statsOn })} />
      {t.statsOn ? (
        <Field label={<>Цифры {opt('число, знак после него и подпись')}</>}>
          {t.stats.map((x, i) => (
            <div className="statrow" key={i}>
              <input className="input" type="number" min={0} value={Number.isFinite(x.value) ? x.value : ''} aria-label={`Число ${i + 1}`} onChange={e => set({ stats: at(t.stats, i, { ...x, value: Math.max(0, Math.round(Number(e.target.value) || 0)) }) })} />
              <input className="input" value={x.suffix} maxLength={3} aria-label={`Знак после числа ${i + 1}`} onChange={e => set({ stats: at(t.stats, i, { ...x, suffix: e.target.value }) })} />
              <LocInput value={x.label} onChange={label => set({ stats: at(t.stats, i, { ...x, label }) })} label={`Подпись ${i + 1}`} maxLength={40} />
            </div>
          ))}
        </Field>
      ) : null}
      <Field label="Подписи к фотографиям" hint={<>Сами фото — в <A className="link" href="/admin/media">Медиатеке</A>, обработка фото — во <A className="link" href="/admin/design">Внешнем виде</A>.</>}>
        {t.caps.map((x, i) => <LocInput key={i} value={x} onChange={v => set({ caps: at(t.caps, i, v) })} label={`Подпись к фото ${i + 1}`} maxLength={40} />)}
      </Field>
    </>
  )],
  cta: ['Консультация', 'cta', 'cta', p => (
    <>
      <LocField label="Надзаголовок" value={p.t.ctaK} onChange={ctaK => p.set({ ctaK })} maxLength={40} />
      <LocField label="Заголовок" value={p.t.ctaH} onChange={ctaH => p.set({ ctaH })} maxLength={80} />
      <LocField area rows={2} label="Текст" value={p.t.ctaSub} onChange={ctaSub => p.set({ ctaSub })} maxLength={260} />
      <LocField label="Подпись над менеджерами" value={p.t.ctaNote} onChange={ctaNote => p.set({ ctaNote })} maxLength={50} />
      <Team {...p} />
    </>
  )],
  contacts: ['Офисы и контакты', 'contacts', 'contacts', ({ t, set }) => (
    <>
      <LocField label="Надзаголовок" value={t.contactsK} onChange={contactsK => set({ contactsK })} maxLength={40} />
      <LocField label="Заголовок" value={t.contactsH} onChange={contactsH => set({ contactsH })} maxLength={90} />
      <TextField label="Почта для связи" value={t.email} onChange={email => set({ email: email.trim() })} maxLength={60} type="email" hint="Показывается в этом блоке и в подвале сайта." error={emailOk(t.email) ? undefined : 'Проверьте адрес почты'} />
      <p className="hint">Адреса, телефоны и мессенджеры офисов — в разделе <A className="link" href="/admin/offices">Офисы и контакты</A>.</p>
    </>
  )],
};

function Editor({ settings, offices, start }: { settings: Settings; offices: Office[]; start: string }) {
  const saved = settings.texts;
  const [t, setT] = useState<TextsT>(saved);
  const [cur, setCur] = useState(BLOCKS[start] ? start : 'hero');
  const [saving, setSaving] = useState(false);
  const dirty = !same(t, saved);
  useDirty(dirty);
  const set: Set = patch => setT(v => ({ ...v, ...patch }));
  const off = new Set(settings.design.sections.filter(s => !s.on).map(s => s.id as string));
  const [name, anchor, section, Fields] = BLOCKS[cur];
  const valid = emailOk(t.email) && t.team.every(m => telegramOk(m.telegram));

  const save = async () => {
    if (!valid) { toast('Проверьте поля, отмеченные красным: почту в «Офисах и контактах» и ссылки на Telegram в «Консультации»'); return; }
    setSaving(true);
    try {
      const next = await put<TextsT>('/settings/texts', t);
      remember('/settings', { ...settings, texts: next });
      setT(next);
      refresh('/feed', '/dashboard');
      toast('Опубликовано на главной', ['Посмотреть', '/']);
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="apage apage--wide">
      <PageHead title="Тексты сайта" sub="Все тексты главной страницы по блокам, на русском и английском. Справа — живой предпросмотр выбранного блока, посетители увидят изменения после публикации.">
        <LangSwitch />
        <A className="btn btn-secondary" href="/admin/media"><Icon name="image" /> Фото — в Медиатеке</A>
      </PageHead>
      <div className="dlay">
        <div className="dcol">
          <section className="acard fcard">
            <h2><Icon name="layers" />Блок главной страницы</h2>
            <div className="tblocks" role="group" aria-label="Блок">
              {Object.entries(BLOCKS).map(([k, [title, , id]]) => (
                <button key={k} type="button" className="chip" aria-pressed={k === cur} onClick={() => setCur(k)}>{title}{off.has(id) ? <> <small>скрыт</small></> : null}</button>
              ))}
            </div>
          </section>
          <section className="acard fcard">
            <h2>{name}{off.has(section) ? <small>Этот блок сейчас выключен во «Внешнем виде» — на сайте его не видно.</small> : null}</h2>
            <Fields t={t} set={set} offices={offices} />
          </section>
        </div>
        <PreviewFrame kind="texts" data={t} address="/" scroll={anchor} />
      </div>
      <SaveBar dirty={dirty} saving={saving} onSave={save} onCancel={() => { setT(saved); toast('Изменения отменены'); }} save="Опубликовать"
        changed="Есть неопубликованные изменения — они видны только в предпросмотре" />
    </div>
  );
}

export function Texts({ q }: SectionProps) {
  const settings = useLoad<Settings>('/settings'), offices = useLoad<Office[]>('/r/offices');
  if (!settings.data || !offices.data) return <div className="apage"><LoadState error={settings.error ?? offices.error} retry={settings.error ? settings.reload : offices.reload} /></div>;
  return <Editor settings={settings.data} offices={offices.data} start={q.get('b') ?? ''} />;
}
