'use client';
// Подвал сайта: the line under the logo, which standard links show, extra links (social networks,
// documents, partners) by column, and the copyright line. The frame on the right shows the draft.
import { useState } from 'react';
import { put } from '@/lib/admin/api';
import { same } from '@/lib/admin/fmt';
import { remember, refresh, useLoad } from '@/lib/admin/store';
import type { FooterColumn, FooterLink, FooterSettings, FooterStandard, Loc, Office, Settings } from '@/lib/admin/types';
import { en as dictEn } from '@/dict/en';
import { ru as dictRu } from '@/dict/ru';
import { A, useDirty } from '../nav';
import { PreviewFrame } from '../Preview';
import { Field, Icon, LangSwitch, LoadState, LocField, PageHead, SaveBar, Switch, fail, toast, useLang } from '../ui';

const EMPTY: FooterSettings = { blurb: { ru: '' }, copyright: { ru: '' }, links: [], hide: [] };
const COLS: [FooterColumn, keyof typeof dictRu.footer][] = [['learn', 'learn'], ['center', 'center'], ['contact', 'contact']];
// The standard links of each column: [id, dictionary key, home-page block that also hides it]
const STANDARD: Record<FooterColumn, [FooterStandard, keyof typeof dictRu.footer, string][]> = {
  learn: [['catalog', 'catalog', ''], ['schedule', 'schedule', ''], ['exams', 'exams', 'vue'], ['corporate', 'corporate', 'corp']],
  center: [['about', 'about', 'about'], ['news', 'news', ''], ['reviews', 'reviews', 'corp'], ['offices', 'offices', 'contacts']],
  contact: [],
};
// Ready names for the usual links; the address is typed by hand
const PRESETS = ['Telegram', 'Instagram', 'Facebook', 'LinkedIn', 'WhatsApp', 'VK', 'YouTube'];

/** What people type, made into an address the server accepts: «t.me/gtc» → https://t.me/gtc, a phone → tel:, a mail → mailto:. */
export function tidyUrl(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (/^(https:\/\/|mailto:|tel:)/i.test(s) || (s.startsWith('/') && !s.startsWith('//'))) return s;
  if (/^http:\/\//i.test(s)) return `https://${s.slice(7)}`;
  if (/^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i.test(s)) return `mailto:${s}`;
  if (/^\+?[\d\s()-]{9,}$/.test(s)) return `tel:+${s.replace(/\D/g, '')}`;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(s)) return `https://${s}`;
  return s;
}
/** The same rule as the server's (`link_ok` in api/src/admin/settings.rs). */
export const urlOk = (u: string): boolean =>
  u.length <= 300 && !/[\s<>"'`\\]/.test(u) &&
  ((/^https:\/\/\S+\.\S+/i.test(u)) || (u.startsWith('/') && !u.startsWith('//')) || /^mailto:\S+@\S+$/i.test(u) || /^tel:\+?\d{5,}$/i.test(u));

function LinkRow({ link, i, count, onChange, onMove, onRemove }: { link: FooterLink; i: number; count: number; onChange: (l: FooterLink) => void; onMove: (to: number) => void; onRemove: () => void }) {
  const { lang } = useLang();
  const label = (lang === 'ru' ? link.label.ru : link.label.en) ?? '';
  const bad = link.url !== '' && !urlOk(link.url), noName = !link.label.ru.trim();
  return (
    <div className="mod">
      <div className="mod__head">
        <span className="mod__n">{i + 1}</span>
        <input className="input" value={label} maxLength={60} aria-label={`Название ссылки ${i + 1}`}
          placeholder={lang === 'en' && link.label.ru ? `Как в русской версии: ${link.label.ru}` : 'Название, например Telegram'}
          onChange={e => onChange({ ...link, label: lang === 'ru' ? { ...link.label, ru: e.target.value } : { ...link.label, en: e.target.value } })} />
        <button type="button" className="btn btn-ghost btn-icon" aria-label={`Поднять ссылку ${i + 1}`} disabled={!i} onClick={() => onMove(i - 1)}><Icon name="chev-up" /></button>
        <button type="button" className="btn btn-ghost btn-icon" aria-label={`Опустить ссылку ${i + 1}`} disabled={i === count - 1} onClick={() => onMove(i + 1)}><Icon name="chev-down" /></button>
        <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`Убрать ссылку ${i + 1}`} onClick={onRemove}><Icon name="trash" /></button>
      </div>
      <div className="flink">
        <input className="input mono" value={link.url} maxLength={300} inputMode="url" aria-label={`Адрес ссылки ${i + 1}`} aria-invalid={bad || undefined}
          placeholder="https://t.me/… · /страница · почта · телефон"
          onChange={e => onChange({ ...link, url: e.target.value })} onBlur={() => onChange({ ...link, url: tidyUrl(link.url) })} />
        <select className="select" value={link.col} aria-label={`Колонка ссылки ${i + 1}`} onChange={e => onChange({ ...link, col: e.target.value as FooterColumn })}>
          {COLS.map(([c, k]) => <option key={c} value={c}>В колонку «{dictRu.footer[k]}»</option>)}
        </select>
      </div>
      {noName ? <p className="err">Укажите название по-русски — без него ссылку не сохранить.</p> : null}
      {bad ? <p className="err">Адрес должен начинаться с https://, с / (страница этого сайта), или это почта или телефон.</p> : null}
      {link.url === '' ? <p className="hint">Вставьте адрес — пустую ссылку на сайте не покажут.</p> : null}
    </div>
  );
}

function Editor({ settings, offices }: { settings: Settings; offices: Office[] }) {
  const saved = settings.footer ?? EMPTY;
  const [f, setF] = useState<FooterSettings>(saved);
  const [saving, setSaving] = useState(false);
  const { lang } = useLang(), std = (lang === 'ru' ? dictRu : dictEn).footer;
  const dirty = !same(f, saved);
  useDirty(dirty);
  const set = (p: Partial<FooterSettings>) => setF(v => ({ ...v, ...p }));
  const hidden = new Set(f.hide), off = new Set(settings.design.sections.filter(s => !s.on).map(s => s.id as string));
  const toggle = (id: FooterStandard, show: boolean) => set({ hide: show ? f.hide.filter(h => h !== id) : [...f.hide, id] });
  const setLink = (i: number, l: FooterLink) => set({ links: f.links.map((x, n) => (n === i ? l : x)) });
  const move = (from: number, to: number) => { const list = [...f.links], [x] = list.splice(from, 1); list.splice(to, 0, x); set({ links: list }); };
  const add = (name = '') => set({ links: [...f.links, { label: { ru: name }, url: '', col: 'contact' }] });
  // Links still being filled in are not published; broken ones stop the save
  const ready = f.links.filter(l => l.url.trim() !== '' || l.label.ru.trim() !== '');
  const broken = ready.filter(l => !l.label.ru.trim() || !urlOk(tidyUrl(l.url)));

  const save = async () => {
    if (broken.length) { toast('Проверьте ссылки, отмеченные красным: у каждой нужны название и правильный адрес'); return; }
    setSaving(true);
    try {
      const body: FooterSettings = { ...f, links: ready.map(l => ({ ...l, url: tidyUrl(l.url) })) };
      const next = await put<FooterSettings>('/settings/footer', body);
      remember('/settings', { ...settings, footer: next });
      setF(next);
      refresh('/feed', '/dashboard');
      toast('Подвал опубликован', ['Посмотреть', '/#footer']);
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };

  const loc = (v: Loc | undefined): Loc => v ?? { ru: '' };
  return (
    <div className="apage apage--wide">
      <PageHead title="Подвал сайта" sub="Нижняя часть каждой страницы: текст под логотипом, ссылки по колонкам, соцсети и строка с копирайтом. Справа — предпросмотр; посетители увидят изменения после публикации.">
        <LangSwitch />
      </PageHead>
      <div className="dlay">
        <div className="dcol">
          <section className="acard fcard">
            <h2><Icon name="type" />Текст под логотипом</h2>
            <LocField label="Текст" area rows={3} value={loc(f.blurb)} onChange={blurb => set({ blurb })} maxLength={300} placeholder={std.blurb} hint="Пусто — стандартный текст (виден серым)." />
          </section>

          <section className="acard fcard">
            <h2><Icon name="link" />Ссылки и соцсети</h2>
            <p className="hint">Добавьте соцсети, документы или страницы партнёров. Ссылки на другие сайты открываются в новой вкладке.</p>
            {f.links.length ? <div className="mods">{f.links.map((l, i) => (
              <LinkRow key={i} link={l} i={i} count={f.links.length} onChange={x => setLink(i, x)} onMove={to => move(i, to)} onRemove={() => set({ links: f.links.filter((_, n) => n !== i) })} />
            ))}</div> : <p className="hint">Дополнительных ссылок нет.</p>}
            <div className="tblocks" role="group" aria-label="Добавить ссылку">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => add()}><Icon name="plus" /> Добавить ссылку</button>
              {PRESETS.map(p => <button key={p} type="button" className="chip" onClick={() => add(p)}>+ {p}</button>)}
            </div>
          </section>

          <section className="acard fcard">
            <h2><Icon name="list" />Стандартные ссылки</h2>
            <p className="hint">Выключите то, что не нужно показывать. Названия колонок и ссылок меняются в <A className="link" href="/admin/ui?g=footer">Текстах интерфейса</A>.</p>
            {COLS.map(([c, k]) => (
              <Field key={c} label={`Колонка «${std[k]}»`}>
                <div className="chlist">
                  {STANDARD[c].map(([id, key, block]) => (
                    <label key={id} className="drow">
                      <span><b>{std[key]}</b>{block && off.has(block) ? <small>Скрыта: этот блок главной выключен во «Внешнем виде»</small> : null}</span>
                      <Switch checked={!hidden.has(id)} onChange={v => toggle(id, v)} label={std[key]} />
                    </label>
                  ))}
                  {c === 'contact' ? <>
                    <label className="drow">
                      <span><b>Почта {settings.texts.email}</b><small>Адрес меняется в <A className="link" href="/admin/texts?b=contacts">Текстах сайта → Контакты</A></small></span>
                      <Switch checked={!hidden.has('email')} onChange={v => toggle('email', v)} label="Почта" />
                    </label>
                    <label className="drow">
                      <span><b>Телефоны офисов</b><small>{offices.map(o => o.phone).filter(Boolean).join(' · ') || 'Нет телефонов'} — меняются в <A className="link" href="/admin/offices">Офисах</A></small></span>
                      <Switch checked={!hidden.has('phones')} onChange={v => toggle('phones', v)} label="Телефоны офисов" />
                    </label>
                  </> : null}
                </div>
              </Field>
            ))}
          </section>

          <section className="acard fcard">
            <h2><Icon name="hash" />Строка внизу</h2>
            <LocField label="Копирайт" value={loc(f.copyright)} onChange={copyright => set({ copyright })} maxLength={120} placeholder="© {year} Green Train Center"
              hint={<>Пусто — «© {new Date().getFullYear()} Green Train Center». <code>{'{year}'}</code> заменяется текущим годом.</>} />
          </section>
        </div>
        <PreviewFrame kind="footer" data={{ ...f, links: ready.map(l => ({ ...l, url: tidyUrl(l.url) })).filter(l => urlOk(l.url)) }} address="/" scroll="footer" />
      </div>
      <SaveBar dirty={dirty} saving={saving} onSave={save} onCancel={() => { setF(saved); toast('Изменения отменены'); }} save="Опубликовать"
        changed="Есть неопубликованные изменения — они видны только в предпросмотре" />
    </div>
  );
}

export function FooterEdit() {
  const settings = useLoad<Settings>('/settings'), offices = useLoad<Office[]>('/r/offices');
  if (!settings.data || !offices.data) return <div className="apage"><LoadState error={settings.error ?? offices.error} retry={settings.error ? settings.reload : offices.reload} /></div>;
  return <Editor settings={settings.data} offices={offices.data} />;
}
