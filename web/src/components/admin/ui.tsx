'use client';
// The admin panel's building blocks: fields, switches, dialogs, the save bar. They output the
// markup and class names of the approved concept (styles/admin.css), so screens stay consistent.
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';
import { errorText } from '@/lib/admin/api';
import type { Lang, Loc, LocList } from '@/lib/admin/types';
import { A, go } from './nav';

export { Icon };

// ---------- toasts ----------
/** A short message in the corner. `link` adds an action: [label, address]. */
export function toast(message: string, link?: [string, string]) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-check"/></svg>';
  el.append(Object.assign(document.createElement('span'), { textContent: message }));
  if (link) {
    const a = Object.assign(document.createElement('a'), { textContent: link[0], href: link[1] });
    if (link[1].startsWith('/admin')) a.addEventListener('click', e => { e.preventDefault(); go(link[1]); });
    else a.target = '_blank';
    el.append(a);
  }
  box.append(el);
  setTimeout(() => el.remove(), link ? 7000 : 4500);
}
/** Shows why something failed. */
export const fail = (e: unknown) => toast(errorText(e));

// ---------- the language being edited ----------
const LangCtx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'ru', setLang: () => {} });
export const LangProvider = LangCtx.Provider;
export const useLang = () => useContext(LangCtx);

/** RU / EN switch for screens with translatable fields. */
export function LangSwitch() {
  const { lang, setLang } = useLang();
  return (
    <div className="seg langsw" role="radiogroup" aria-label="Язык, который вы редактируете">
      {(['ru', 'en'] as const).map(l => (
        <button key={l} type="button" role="radio" aria-checked={lang === l} onClick={() => setLang(l)} title={l === 'ru' ? 'Русская версия сайта' : 'Английская версия сайта'}>
          {l === 'ru' ? 'Русский' : 'English'}
        </button>
      ))}
    </div>
  );
}
const LangTag = () => { const { lang } = useLang(); return <span className="langtag" title={lang === 'ru' ? 'Русская версия' : 'Английская версия'}>{lang.toUpperCase()}</span>; };

// ---------- fields ----------
type FieldBase = { label: ReactNode; hint?: ReactNode; error?: string };

/** A labelled group for custom content (pass `htmlFor` when it wraps one input). */
export function Field({ label, hint, error, htmlFor, children }: FieldBase & { htmlFor?: string; children: ReactNode }) {
  return (
    <div className="field">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span className="flabel">{label}</span>}
      {children}
      {hint ? <span className="hint">{hint}</span> : null}
      {error ? <p className="err">{error}</p> : null}
    </div>
  );
}

type TextProps = FieldBase & {
  value: string; onChange: (v: string) => void; placeholder?: string; type?: string; mono?: boolean; maxLength?: number;
  disabled?: boolean; autoFocus?: boolean; autoComplete?: string; inputMode?: 'text' | 'numeric' | 'tel' | 'email' | 'url'; onBlur?: () => void;
};
export function TextField({ label, hint, error, value, onChange, mono, type = 'text', ...rest }: TextProps) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <input id={id} className={mono ? 'input mono' : 'input'} type={type} value={value} onChange={e => onChange(e.target.value)} aria-invalid={error ? true : undefined} {...rest} />
    </Field>
  );
}
export function AreaField({ label, hint, error, value, onChange, rows = 4, ...rest }: Omit<TextProps, 'type' | 'mono' | 'inputMode'> & { rows?: number }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <textarea id={id} className="textarea" rows={rows} value={value} onChange={e => onChange(e.target.value)} aria-invalid={error ? true : undefined} {...rest} />
    </Field>
  );
}
/** A whole number; an empty box is `null`. */
export function NumField({ label, hint, error, value, onChange, min, max, disabled, placeholder }: FieldBase & { value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; disabled?: boolean; placeholder?: string }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <input
        id={id} className="input mono" type="number" inputMode="numeric" min={min} max={max} disabled={disabled} placeholder={placeholder}
        value={value ?? ''} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </Field>
  );
}
export type Option = [value: string, label: string];
export function SelectField({ label, hint, error, value, onChange, options, groups, disabled }: FieldBase & { value: string; onChange: (v: string) => void; options?: Option[]; groups?: [label: string, options: Option[]][]; disabled?: boolean }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <select id={id} className="select" value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
        {options?.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        {groups?.map(([g, opts]) => <optgroup key={g} label={g}>{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</optgroup>)}
      </select>
    </Field>
  );
}

/** A translatable text: shows the language chosen in <LangSwitch>. Empty English uses the Russian text on the site. */
export function LocField({ label, hint, error, value, onChange, area, rows = 3, maxLength, placeholder }: FieldBase & { value: Loc | undefined; onChange: (v: Loc) => void; area?: boolean; rows?: number; maxLength?: number; placeholder?: string }) {
  const id = useId(), { lang } = useLang();
  const v = value ?? { ru: '' }, text = (lang === 'ru' ? v.ru : v.en) ?? '';
  const set = (s: string) => onChange(lang === 'ru' ? { ...v, ru: s } : { ...v, en: s });
  const ph = lang === 'en' ? (v.ru ? `Как в русской версии: ${v.ru}` : 'Если пусто — показывается русский текст') : placeholder;
  const props = { id, value: text, placeholder: ph, maxLength, 'aria-invalid': error ? true : undefined } as const;
  return (
    <div className="field">
      <label htmlFor={id}>{label} <LangTag /></label>
      {area ? <textarea className="textarea" rows={rows} {...props} onChange={e => set(e.target.value)} /> : <input className="input" {...props} onChange={e => set(e.target.value)} />}
      {hint ? <span className="hint">{hint}</span> : null}
      {error ? <p className="err">{error}</p> : null}
    </div>
  );
}
/** A translatable list, one item per line. */
export function LocListField({ label, hint, value, onChange, rows = 4 }: FieldBase & { value: LocList | undefined; onChange: (v: LocList) => void; rows?: number }) {
  const id = useId(), { lang } = useLang();
  const v = value ?? { ru: [] }, list = (lang === 'ru' ? v.ru : v.en) ?? [];
  // Keep what is typed (blank lines included) while the box has focus; store the clean list
  const [draft, setDraft] = useState<{ lang: Lang; text: string } | null>(null);
  const clean = (s: string) => s.split('\n').map(x => x.trim()).filter(Boolean);
  // The typed text stands only while it still says what the list says: «Отменить» or a save may have changed the list
  const text = draft && draft.lang === lang && clean(draft.text).join('\n') === list.join('\n') ? draft.text : list.join('\n');
  const set = (s: string) => {
    setDraft({ lang, text: s });
    const items = clean(s);
    onChange(lang === 'ru' ? { ...v, ru: items } : { ...v, en: items });
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label} <LangTag /></label>
      <textarea id={id} className="textarea" rows={rows} value={text} placeholder={lang === 'en' && v.ru.length ? `Как в русской версии: ${v.ru[0]}…` : 'Каждый пункт с новой строки'} onChange={e => set(e.target.value)} onBlur={() => setDraft(null)} />
      {hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" className="switch" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} />;
}
/** A titled row with a switch on the right (`.vrow` in forms, `.drow` in the design controller). */
export function SwitchRow({ title, hint, checked, onChange, extra, kind = 'vrow', disabled }: { title: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; extra?: ReactNode; kind?: 'vrow' | 'drow'; disabled?: boolean }) {
  const sw = <Switch checked={checked} onChange={onChange} label={title} disabled={disabled} />;
  return (
    <div className={kind}>
      <span><b>{title}</b>{hint ? <small>{hint}</small> : null}</span>
      {extra ? <span className="drow__acts">{extra}{sw}</span> : sw}
    </div>
  );
}
export function Seg<T extends string>({ value, onChange, options, block = true, label }: { value: T; onChange: (v: T) => void; options: [T, ReactNode][]; block?: boolean; label?: string }) {
  return (
    <div className={block ? 'seg seg--block' : 'seg'} role="radiogroup" aria-label={label}>
      {options.map(([v, t]) => <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}>{t}</button>)}
    </div>
  );
}

// ---------- small pieces ----------
export const Pill = ({ tone, children }: { tone: string; children: ReactNode }) => <span className={`pill pill--${tone}`}>{children}</span>;
export function Empty({ title, children, card }: { title: string; children?: ReactNode; card?: boolean }) {
  return <div className={card ? 'acard aempty' : 'aempty'}><b>{title}</b>{children}</div>;
}
/** What a screen shows while its data is on the way, or when it did not arrive. */
export function LoadState({ error, retry }: { error?: unknown; retry?: () => void }) {
  if (!error) return <div className="aempty aload" role="status"><span className="spin" aria-hidden="true" />Загружаем…</div>;
  return (
    <div className="acard aempty">
      <b>Не удалось загрузить</b>{errorText(error)}
      {retry ? <p style={{ marginTop: 14 }}><button type="button" className="btn btn-secondary" onClick={retry}><Icon name="rotate" /> Повторить</button></p> : null}
    </div>
  );
}
export function PageHead({ title, sub, back, children }: { title: ReactNode; sub?: ReactNode; back?: [label: string, href: string]; children?: ReactNode }) {
  return (
    <>
      {back ? <A className="back" href={back[1]}><Icon name="arrow-right" /> {back[0]}</A> : null}
      <div className="ahead">
        <div><h1>{title}</h1>{sub ? <p>{sub}</p> : null}</div>
        {children ? <div className="ahead__acts">{children}</div> : null}
      </div>
    </>
  );
}
export function Tabs({ items, current, label }: { items: [key: string, title: string, href: string, n?: number][]; current: string; label: string }) {
  return (
    <nav className="tabs" aria-label={label}>
      {items.map(([k, t, href, n]) => <A key={k} href={href} aria-current={k === current ? 'page' : undefined}>{t}{n === undefined ? null : <span className="n">{n}</span>}</A>)}
    </nav>
  );
}
/** A destructive button that asks once more in place: the first press changes its label for three seconds. */
export function SureButton({ onConfirm, children, label = 'Точно удалить?', className = 'btn btn-ghost btn-danger', disabled, icon }: { onConfirm: () => void; children?: ReactNode; label?: string; className?: string; disabled?: boolean; icon?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className={className} disabled={disabled} aria-label={icon && !armed ? 'Удалить' : undefined} title={icon && !armed ? 'Удалить' : undefined}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? <><Icon name="trash" /> {label}</> : (children ?? <Icon name="trash" />)}
    </button>
  );
}

// ---------- dialogs ----------
function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) d.showModal();
    return () => { if (d.open) d.close(); };
  }, []);
  return {
    ref,
    onCancel: (e: React.SyntheticEvent) => { e.preventDefault(); onClose(); },
    // a press on the dimmed area outside the dialog closes it
    onMouseDown: (e: React.MouseEvent) => { if (e.target === ref.current) onClose(); },
  };
}
type DialogProps = { title: ReactNode; sub?: ReactNode; kicker?: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode };

/** A centred dialog. With `onSubmit` its content is a form and Enter submits it. */
export function Modal({ title, sub, onClose, children, foot, wide, onSubmit }: DialogProps & { wide?: boolean; onSubmit?: () => void }) {
  const d = useDialog(onClose);
  const inner = (
    <>
      <header className="mdl__head">
        <div tabIndex={-1}><h2>{title}</h2>{sub ? <p>{sub}</p> : null}</div>
        <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Закрыть"><Icon name="x" /></button>
      </header>
      <div className="mdl__body">{children}</div>
      {foot ? <footer className="mdl__foot">{foot}</footer> : null}
    </>
  );
  return (
    <dialog {...d} className={wide ? 'mdl mdl--wide' : 'mdl'}>
      {onSubmit ? <form noValidate onSubmit={e => { e.preventDefault(); onSubmit(); }}>{inner}</form> : <div className="mdl__wrap">{inner}</div>}
    </dialog>
  );
}
/** A panel that slides in from the right (from the bottom on a phone). */
export function Drawer({ title, sub, kicker, onClose, children, foot }: DialogProps) {
  const d = useDialog(onClose);
  return (
    <dialog {...d} className="sheet">
      <div className="sheet__in">
        <header className="sheet__head">
          <div tabIndex={-1}>{kicker ? <p className="label">{kicker}</p> : null}<h2>{title}</h2>{sub ? <p>{sub}</p> : null}</div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Закрыть"><Icon name="x" /></button>
        </header>
        <div className="sheet__body">{children}</div>
        {foot ? <footer className="sheet__foot">{foot}</footer> : null}
      </div>
    </dialog>
  );
}

// ---------- the save bar ----------
/** Sticks to the bottom of an editor: says whether there are unsaved changes and saves them. */
export function SaveBar({ dirty, saving, onSave, onCancel, save = 'Сохранить', cancel = 'Отменить', clean = 'Изменений нет', changed = 'Есть несохранённые изменения', extra }: {
  dirty: boolean; saving?: boolean; onSave: () => void; onCancel?: () => void; save?: string; cancel?: string; clean?: string; changed?: string; extra?: ReactNode;
}) {
  return (
    <div className={dirty ? 'savebar dirty' : 'savebar'}>
      <p><i /><span>{dirty ? changed : clean}</span></p>
      <div>
        {extra}
        {onCancel ? <button type="button" className="btn btn-ghost" disabled={!dirty || saving} onClick={onCancel}>{cancel}</button> : null}
        <button type="button" className="btn btn-primary" disabled={!dirty || saving} onClick={onSave}>{saving ? 'Сохраняем…' : save}</button>
      </div>
    </div>
  );
}

/** Small photo preview used in lists and fields; shows an icon when there is no photo. */
export const Thumb = ({ src }: { src: string | undefined | null }) => (src ? <img src={src} alt="" loading="lazy" /> : <Icon name="image" />);
