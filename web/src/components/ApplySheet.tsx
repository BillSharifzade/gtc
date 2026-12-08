'use client';
// The application form: a sheet that slides in from the right (from the bottom on phones).
// Any button with a data-apply attribute opens it; the request is saved by POST /api/v1/leads.
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { goal, loadCourses } from '@/lib/client';
import { PHONE, digits, formatPhone, phoneHint } from '@/lib/format';
import { fmt, type Dict } from '@/lib/i18n';
import type { ApplyRequest } from '@/lib/ui';
import type { CourseCard, Locale } from '@/lib/types';

type Props = {
  locale: Locale;
  d: Dict['apply'];
  offices: { id: string; city: string; cc: string; tz: string }[];
  vendors: { id: string; name: string }[];
  telegram: string;
};
type Request = ApplyRequest & { session?: string };
type Errors = Partial<Record<'name' | 'phone' | 'email' | 'company' | 'consent' | 'form', string>>;

const CODES = Object.keys(PHONE);
// A visitor's time zone is a good first guess for their phone country code
const TZ_CC: [RegExp, string][] = [[/Dushanbe/, '992'], [/Bishkek/, '996'], [/Tashkent|Samarkand/, '998'], [/Almaty|Qyzylorda|Aqtau|Aqtobe|Atyrau|Oral|Qostanay|Moscow|Yekaterinburg|Novosibirsk|Omsk/, '7']];
function guessCode(fallback: string): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return TZ_CC.find(([re]) => re.test(tz))?.[1] ?? fallback;
  } catch {
    return fallback;
  }
}

export function ApplySheet({ locale, d, offices, vendors, telegram }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [req, setReq] = useState<Request | null>(null);
  const [run, setRun] = useState(0);
  const [code, setCc] = useState('992');
  // An office may be in a country whose number format the form does not know: the number is then typed in full
  const cc = Object.hasOwn(PHONE, code) ? code : '';
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [courses, setCourses] = useState<CourseCard[] | null>(null);

  useEffect(() => {
    const open = (e: Event) => {
      const r = (e as CustomEvent<Request>).detail;
      if (!r || !d.titles[r.mode]) return;
      const sessions = r.sessions ?? [];
      const picked = sessions.find(s => s[0] === r.session) ?? sessions[0];
      setReq({ ...r, session: r.mode === 'course' ? picked?.[0] ?? '' : undefined });
      setCc(picked?.[2] || guessCode(offices[0]?.cc ?? '992'));
      setErrors({});
      setSentTo('');
      setBusy(false);
      setRun(n => n + 1);
      if (r.mode === 'pick') loadCourses(locale).then(setCourses).catch(() => setCourses([]));
      const el = dialog.current;
      if (el && !el.open) el.showModal();
      requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('[name=name]')?.focus());
    };
    window.addEventListener('gtc:apply', open);
    return () => window.removeEventListener('gtc:apply', open);
  }, [d, locale, offices]);

  const mode = req?.mode ?? 'pick';
  const need = cc ? PHONE[cc].reduce((a, b) => a + b, 0) : 0;
  const clear = (k: keyof Errors) => setErrors(e => (e[k] || e.form ? { ...e, [k]: undefined, form: undefined } : e));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!req || busy) return;
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const phoneDigits = digits(v.phone || '');
    const found: Errors = {};
    if ((v.name || '').trim().length < 2) found.name = d.errName;
    if (cc ? phoneDigits.length !== need : phoneDigits.length < 9 || phoneDigits.length > 15) found.phone = fmt(d.errPhone, cc ? { cc, hint: phoneHint(cc) } : { cc: '…', hint: '' });
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) found.email = d.errEmail;
    if (mode === 'corp' && !(v.company || '').trim()) found.company = d.errCompany;
    if (!v.consent) found.consent = d.errConsent;
    setErrors(found);
    if (Object.keys(found).length) {
      const first = (['name', 'phone', 'email', 'company', 'consent'] as const).find(k => found[k]);
      e.currentTarget.querySelector<HTMLElement>(`[name=${first}]`)?.focus();
      return;
    }
    const phone = cc ? `+${cc} ${v.phone.trim()}` : v.phone.trim();
    setBusy(true);
    try {
      const res = await fetch('/api/v1/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: mode === 'pick' && v.course ? 'course' : mode,
          name: v.name, phone, email: v.email || '', company: v.company || '',
          course: req.course?.slug || v.course || undefined,
          session: v.session || undefined,
          news: req.news?.slug,
          format: v.format || '', seats: Number(v.seats) || 1, comment: v.comment || '',
          exam: v.exam || '', city: v.city || '', locale, consent: true, website: v.website || '',
        }),
      });
      if (res.status === 422) {
        const fields = ((await res.json()) as { fields?: Record<string, string> }).fields ?? {};
        const map: Errors = {};
        if (fields.name) map.name = d.errName;
        if (fields.phone) map.phone = fmt(d.errPhone, cc ? { cc, hint: phoneHint(cc) } : { cc: '…', hint: '' });
        if (fields.email) map.email = d.errEmail;
        if (fields.company) map.company = d.errCompany;
        if (fields.consent) map.consent = d.errConsent;
        setErrors(Object.keys(map).length ? map : { form: d.errSend });
      } else if (res.status === 429) setErrors({ form: d.errRate });
      else if (!res.ok) setErrors({ form: d.errSend });
      else {
        setSentTo(phone);
        goal(mode === 'event' ? 'event' : 'lead');
      }
    } catch {
      setErrors({ form: d.errSend });
    } finally {
      setBusy(false);
    }
  }

  const err = (k: keyof Errors) => (errors[k] ? <p className="err" id={`f-${k}-err`}>{errors[k]}</p> : null);
  const invalid = (k: keyof Errors) => ({ 'aria-invalid': errors[k] ? true : undefined, 'aria-describedby': errors[k] ? `f-${k}-err` : undefined });
  const opt = <span className="opt">{d.optional}</span>;
  const stepper = (label: string, start: number) => (
    <div className="field">
      <label htmlFor="f-seats">{label}</label>
      <div className="stepper">
        <button type="button" aria-label={d.less} onClick={e => { const i = e.currentTarget.parentElement!.querySelector('input')!; i.value = String(Math.max(1, (parseInt(i.value, 10) || 1) - 1)); }}>−</button>
        <input id="f-seats" name="seats" type="number" min={1} max={100} defaultValue={start} inputMode="numeric" />
        <button type="button" aria-label={d.more} onClick={e => { const i = e.currentTarget.parentElement!.querySelector('input')!; i.value = String(Math.min(100, (parseInt(i.value, 10) || 1) + 1)); }}>+</button>
      </div>
    </div>
  );
  const sub = !req ? '' : mode === 'course' ? req.course?.title ?? '' : mode === 'event' ? req.news?.title ?? '' : mode === 'program' ? fmt(d.sub.program, { course: req.course?.title ?? '' }) : d.sub[mode];
  const close = <button type="button" className="btn btn-ghost btn-icon" data-close aria-label={d.close}><Icon name="x" /></button>;

  return (
    <dialog ref={dialog} id="sheet" className="sheet" aria-labelledby="sheetTitle">
      {!req ? null : sentTo ? (
        <div className="sheet__in">
          <header className="sheet__head">
            <div><h2 id="sheetTitle">{mode === 'program' ? d.sentTitleProgram : d.sentTitle}</h2></div>
            {close}
          </header>
          <div className="sheet__body">
            <div className="done" role="status">
              <span className="done__icon"><Icon name="check" /></span>
              <h2>{mode === 'program' ? d.thanksProgram : mode === 'event' ? d.thanksEvent : d.thanks}</h2>
              <p>{fmt(d.callBack, { phone: sentTo })}</p>
            </div>
          </div>
          <footer className="sheet__foot"><button type="button" className="btn btn-dark btn-lg" data-close>{d.done}</button></footer>
        </div>
      ) : (
        <form key={run} ref={form} className="sheet__in" noValidate onSubmit={submit}>
          <header className="sheet__head">
            <div><h2 id="sheetTitle">{d.titles[mode]}</h2>{sub ? <p>{sub}</p> : null}</div>
            {close}
          </header>
          <div className="sheet__body">
            {mode === 'course' ? (
              <div className="field">
                <label htmlFor="f-sess">{d.date}</label>
                <select className="select" id="f-sess" name="session" defaultValue={req.session ?? ''} onChange={e => { const s = req.sessions?.find(x => x[0] === e.target.value); if (s?.[2]) setCc(s[2]); }}>
                  {(req.sessions ?? []).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  <option value="">{d.otherDate}</option>
                </select>
              </div>
            ) : null}
            {mode === 'pick' ? (
              <div className="field">
                <label htmlFor="f-course">{d.course} <span className="opt">{d.courseOpt}</span></label>
                <select className="select" id="f-course" name="course" defaultValue="">
                  <option value="">{d.courseNone}</option>
                  {vendors.map(v => {
                    const list = (courses ?? []).filter(c => c.vendor_id === v.id);
                    return list.length ? (
                      <optgroup key={v.id} label={v.name}>
                        {list.map(c => <option key={c.slug} value={c.slug}>{c.code ? `${c.code} — ${c.title}` : c.title}</option>)}
                      </optgroup>
                    ) : null;
                  })}
                </select>
              </div>
            ) : null}
            {mode === 'exam' ? (
              <div className="grid2">
                <div className="field"><label htmlFor="f-exam">{d.exam}</label><input className="input" id="f-exam" name="exam" placeholder={d.examPh} maxLength={120} /></div>
                <div className="field">
                  <label htmlFor="f-city">{d.where}</label>
                  <select className="select" id="f-city" name="city" onChange={e => { const o = offices.find(x => x.id === e.target.value); if (o) setCc(o.cc); }}>
                    {offices.map(o => <option key={o.id} value={o.id}>{o.city}</option>)}
                  </select>
                </div>
              </div>
            ) : null}
            <div className="field">
              <label htmlFor="f-name">{d.name}</label>
              <input className="input" id="f-name" name="name" autoComplete="name" placeholder={d.namePh} maxLength={100} required onInput={() => clear('name')} {...invalid('name')} />
              {err('name')}
            </div>
            <div className="field">
              <label htmlFor="f-phone">{d.phone}</label>
              <div className="phone">
                <select className="select" aria-label={d.cc} value={cc} onChange={e => { setCc(e.target.value); const p = form.current?.querySelector<HTMLInputElement>('[name=phone]'); if (p) p.value = e.target.value ? formatPhone(p.value, e.target.value) : p.value; clear('phone'); }}>
                  {CODES.map(k => <option key={k} value={k}>+{k}</option>)}
                  <option value="">+…</option>
                </select>
                <input className="input mono" id="f-phone" name="phone" type="tel" inputMode="tel" autoComplete={cc ? 'tel-national' : 'tel'} placeholder={cc ? phoneHint(cc) : '+00 000 000 00 00'} maxLength={24} required
                  onInput={e => { const t = e.currentTarget; if (cc && !(e.nativeEvent as InputEvent).inputType?.startsWith('delete')) t.value = formatPhone(t.value, cc); clear('phone'); }} {...invalid('phone')} />
              </div>
              {err('phone')}
            </div>
            <div className="grid2">
              <div className="field">
                <label htmlFor="f-email">{d.email} {opt}</label>
                <input className="input" id="f-email" name="email" type="email" inputMode="email" autoComplete="email" placeholder="name@company.com" maxLength={254} onInput={() => clear('email')} {...invalid('email')} />
                {err('email')}
              </div>
              {mode === 'program' ? null : (
                <div className="field">
                  <label htmlFor="f-company">{d.company} {mode === 'corp' ? null : opt}</label>
                  <input className="input" id="f-company" name="company" autoComplete="organization" maxLength={160} onInput={() => clear('company')} {...invalid('company')} />
                  {err('company')}
                </div>
              )}
            </div>
            {mode === 'course' ? (
              <div className="grid2">
                <fieldset className="field">
                  <legend className="flabel" style={{ marginBottom: 6 }}>{d.format}</legend>
                  <div className="seg seg--block">
                    <label><input type="radio" name="format" value="offline" defaultChecked /><span>{d.offline}</span></label>
                    <label><input type="radio" name="format" value="online" /><span>{d.online}</span></label>
                  </div>
                </fieldset>
                {stepper(d.students, 1)}
              </div>
            ) : null}
            {mode === 'corp' ? stepper(d.employees, 6) : null}
            {mode === 'program' ? null : (
              <div className="field">
                <label htmlFor="f-comment">{d.comment} {opt}</label>
                <textarea className="textarea" id="f-comment" name="comment" rows={3} maxLength={2000} placeholder={d.commentPh[mode as keyof typeof d.commentPh]} />
              </div>
            )}
            <div className="hp" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
            <label className="consent">
              <input type="checkbox" name="consent" value="1" onChange={() => clear('consent')} {...invalid('consent')} />
              <span>{d.consent}</span>
            </label>
            {err('consent')}
            {errors.form ? (
              <p className="form-error" role="alert">
                {errors.form}{' '}
                {telegram ? <a className="link" href={telegram} target="_blank" rel="noopener">Telegram</a> : null}
              </p>
            ) : null}
          </div>
          <footer className="sheet__foot">
            <button className="btn btn-primary btn-lg" type="submit" aria-busy={busy || undefined}>{busy ? d.sending : d.submit[mode]}</button>
          </footer>
        </form>
      )}
    </dialog>
  );
}
