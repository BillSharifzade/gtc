'use client';
// Пользователи: who may sign in to the admin panel and what each of them can do.
import { useState } from 'react';
import { ApiFail, del, errorText, patch, post } from '@/lib/admin/api';
import { ago } from '@/lib/admin/fmt';
import { refresh, useLoad } from '@/lib/admin/store';
import type { Role, User, UserRow } from '@/lib/admin/types';
import type { SectionProps } from '../Admin';
import { ask } from '../nav';
import { Field, Icon, LoadState, Modal, PageHead, Pill, SelectField, SureButton, SwitchRow, TextField, toast, type Option } from '../ui';

// [name, what the role may do]
const ROLE: Record<Role, [string, string]> = {
  owner: ['Владелец', 'всё'], manager: ['Менеджер', 'заявки и расписание'], editor: ['Редактор', 'содержимое сайта и расписание'],
};
const ROLE_OPTIONS: Option[] = (Object.keys(ROLE) as Role[]).map(r => [r, `${ROLE[r][0]} — ${ROLE[r][1]}`]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** A generated password. It lives only in this screen's state while its dialog is open: never logged, never in a toast. */
type Secret = { email: string; password: string; created: boolean };
type Answer = { user: UserRow; password: string | null };

function PasswordBox({ secret, onClose }: { secret: Secret; onClose: () => void }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(secret.password); setCopied(true); } catch { setCopied(false); }
  };
  // The password cannot be shown again, so closing before it is copied asks first
  const close = async () => {
    if (copied || await ask({ title: 'Закрыть окно с паролем?', text: 'Пароль ещё не скопирован, а показать его второй раз нельзя — придётся выдавать новый.', ok: 'Закрыть' })) onClose();
  };
  return (
    <Modal title={secret.created ? 'Аккаунт создан' : 'Новый пароль готов'} sub={secret.email} onClose={close} foot={<div><button type="button" className="btn btn-primary" onClick={close}>Готово</button></div>}>
      <div className="pwbox">
        <span className="label">{secret.created ? 'Пароль для первого входа' : 'Новый пароль'}</span>
        <code>{secret.password}</code>
        <button type="button" className="btn btn-secondary btn-sm" style={{ justifySelf: 'start' }} onClick={copy}><Icon name={copied ? 'check' : 'copy'} /> {copied ? 'Скопировано' : 'Скопировать'}</button>
        {copied === false ? <span className="hint">Не получилось скопировать — выделите пароль и скопируйте его вручную.</span> : null}
      </div>
      <p className="note warn"><Icon name="lock" /><span>Пароль показан один раз: после закрытия этого окна увидеть его снова нельзя. Передайте его человеку — после входа он сменит пароль в своём аккаунте.</span></p>
    </Modal>
  );
}

function NewUser({ onClose, onSecret }: { onClose: () => void; onSecret: (s: Secret) => void }) {
  const [email, setEmail] = useState(''), [name, setName] = useState(''), [role, setRole] = useState<Role>('manager');
  const [errors, setErrors] = useState<{ email?: string; form?: string }>({}), [busy, setBusy] = useState(false);
  const save = async () => {
    const addr = email.trim().toLowerCase();
    if (!EMAIL.test(addr)) { setErrors({ email: 'Проверьте адрес — например, name@greentraincenter.com.' }); return; }
    setErrors({}); setBusy(true);
    try {
      const res = await post<Answer>('/users', { email: addr, name: name.trim(), role });
      refresh('/users');
      if (res.password) onSecret({ email: res.user.email, password: res.password, created: true }); else onClose();
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiFail && e.reason === 'taken') setErrors({ email: 'Аккаунт с такой почтой уже есть.' });
      else if (e instanceof ApiFail && e.fields.email) setErrors({ email: 'Проверьте адрес почты.' });
      else setErrors({ form: errorText(e) });
    }
  };
  return (
    <Modal
      title="Новый пользователь" sub="Пароль создадим сами и покажем один раз — передайте его человеку." onClose={onClose} onSubmit={save}
      foot={<div><button type="button" className="btn btn-secondary" onClick={onClose}>Отмена</button><button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Создаём…' : 'Создать аккаунт'}</button></div>}
    >
      <TextField label="Почта" type="email" inputMode="email" autoComplete="off" autoFocus value={email} onChange={setEmail} error={errors.email} placeholder="name@greentraincenter.com" hint="По ней человек входит в админ-панель." />
      <TextField label={<>Имя <span className="opt">необязательно</span></>} value={name} onChange={setName} maxLength={80} autoComplete="off" hint="Так человек подписан в истории заявок и изменений." />
      <SelectField label="Роль" value={role} onChange={v => setRole(v as Role)} options={ROLE_OPTIONS} hint="Роль решает, какие разделы человек видит. Её можно поменять позже." />
      {errors.form ? <p className="err" role="alert">{errors.form}</p> : null}
    </Modal>
  );
}

function EditUser({ row, me, rows, onClose, onSecret }: { row: UserRow; me: User; rows: UserRow[]; onClose: () => void; onSecret: (s: Secret) => void }) {
  const [name, setName] = useState(row.name), [role, setRole] = useState<Role>(row.role), [active, setActive] = useState(row.active);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  // One's own access and password are not changed here, and the role only while another owner remains:
  // a slip would leave the panel without anyone who can manage it
  const self = row.id === me.id, otherOwner = rows.some(u => u.id !== row.id && u.role === 'owner' && u.active);
  const body = { ...(name.trim() !== row.name ? { name: name.trim() } : {}), ...(role !== row.role ? { role } : {}), ...(active !== row.active ? { active } : {}) };

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await work(); } catch (e) { setBusy(false); setError(errorText(e)); }
  };
  const save = async () => {
    if (self && body.role && !await ask({ title: 'Сменить свою роль?', text: 'Вы перестанете быть владельцем: разделы «Пользователи» и «Уведомления» для вас закроются, а вернуть роль сможет только другой владелец.', ok: 'Сменить роль', danger: true })) return;
    await run(async () => {
      if (!Object.keys(body).length) { onClose(); return; }
      await patch<Answer>(`/users/${row.id}`, body);
      // the menu and the account button show one's own name and role: they are read again
      if (self) { window.location.assign(body.role ? '/admin' : '/admin/users'); return; }
      refresh('/users');
      toast(body.active === false ? 'Аккаунт заблокирован — человек вышел из админ-панели' : body.active ? 'Доступ возвращён' : body.role ? `Роль изменена: ${ROLE[body.role][0].toLowerCase()}` : 'Аккаунт сохранён');
      onClose();
    });
  };
  const reset = async () => {
    const yes = await ask({ title: 'Выдать новый пароль?', text: 'Старый пароль перестанет работать, и человек выйдет из админ-панели на всех устройствах. Новый пароль покажем один раз.', ok: 'Сбросить пароль', danger: true });
    if (!yes) return;
    await run(async () => {
      const res = await patch<Answer>(`/users/${row.id}`, { reset_password: true });
      refresh('/users');
      if (res.password) onSecret({ email: row.email, password: res.password, created: false }); else onClose();
    });
  };
  const remove = () => run(async () => { await del(`/users/${row.id}`); refresh('/users'); onClose(); toast('Аккаунт удалён'); });

  return (
    <Modal
      title={row.name || row.email} sub={self ? 'Это ваш аккаунт' : `Последний вход: ${row.last_login_at ? ago(row.last_login_at) : 'ещё не входил'}`} onClose={onClose} onSubmit={save}
      foot={<>{self ? <span className="hint">Свой аккаунт удалить нельзя</span> : <SureButton onConfirm={remove} disabled={busy}><Icon name="trash" /> Удалить</SureButton>}<div><button type="button" className="btn btn-secondary" onClick={onClose}>Отмена</button><button className="btn btn-primary" type="submit" disabled={busy}>Сохранить</button></div></>}
    >
      <TextField label="Имя" value={name} onChange={setName} maxLength={80} autoComplete="off" />
      <Field label="Почта" hint="Почту изменить нельзя: создайте новый аккаунт, а этот удалите."><p className="ro">{row.email}</p></Field>
      <SelectField label="Роль" value={role} onChange={v => setRole(v as Role)} options={ROLE_OPTIONS} disabled={self && !otherOwner} hint={!self ? undefined : otherOwner ? 'Если вы перестанете быть владельцем, вернуть роль сможет только другой владелец.' : 'Вы единственный владелец. Чтобы сменить свою роль, сначала сделайте владельцем кого-то ещё.'} />
      {self ? (
        <p className="note"><Icon name="key" /><span>Свой пароль меняют в окне аккаунта — нажмите на своё имя внизу меню (на телефоне — на значок человека вверху).</span></p>
      ) : (
        <>
          <SwitchRow title="Вход разрешён" hint="Выключите, чтобы заблокировать: человек сразу выйдет из админ-панели на всех устройствах и не сможет войти." checked={active} onChange={setActive} />
          <div className="vrow">
            <span><b>Пароль</b><small>Если человек забыл пароль, выдайте новый — старый перестанет работать.</small></span>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={reset}><Icon name="key" /> Сбросить пароль</button>
          </div>
        </>
      )}
      {error ? <p className="err" role="alert">{error}</p> : null}
    </Modal>
  );
}

export function Users({ me }: SectionProps) {
  const { data, error, reload } = useLoad<UserRow[]>('/users');
  // undefined: closed; null: a new account; a row: editing it
  const [form, setForm] = useState<UserRow | null | undefined>(undefined);
  const [secret, setSecret] = useState<Secret | null>(null);
  if (!data) return <div className="apage"><LoadState error={error} retry={reload} /></div>;
  const show = (s: Secret) => { setForm(undefined); setSecret(s); };
  return (
    <div className="apage">
      <PageHead title="Пользователи" sub="Кто может входить в админ-панель и что ему доступно. Пароль выдаётся при создании аккаунта, потом человек меняет его сам.">
        <button type="button" className="btn btn-primary" onClick={() => setForm(null)}><Icon name="plus" /> Добавить пользователя</button>
      </PageHead>
      <section className="acard">
        <table className="atable atable--fixed">
          <colgroup><col /><col style={{ width: 260 }} /><col className="hm" style={{ width: 170 }} /><col style={{ width: 160 }} /></colgroup>
          <thead><tr><th>Пользователь</th><th>Роль</th><th className="hm">Последний вход</th><th className="r">Состояние</th></tr></thead>
          <tbody>
            {data.map(u => (
              <tr key={u.id} className="click" onClick={() => setForm(u)}>
                <td><button type="button" className="linkbtn" onClick={e => { e.stopPropagation(); setForm(u); }}>{u.name || u.email}</button>{u.id === me.id ? <span className="langtag">вы</span> : null}<small>{u.email}</small></td>
                <td>{ROLE[u.role][0]}<small>{ROLE[u.role][1]}</small></td>
                <td className="hm">{u.last_login_at ? ago(u.last_login_at) : 'ещё не входил'}</td>
                <td className="r"><Pill tone={u.active ? 'on' : 'full'}>{u.active ? 'Активен' : 'Заблокирован'}</Pill></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="hint" style={{ marginTop: 16 }}>Владелец — всё, включая уведомления и пользователей. Менеджер — заявки и расписание. Редактор — содержимое сайта и расписание, без заявок.</p>
      {secret ? <PasswordBox secret={secret} onClose={() => setSecret(null)} />
        : form === null ? <NewUser onClose={() => setForm(undefined)} onSecret={show} />
          : form ? <EditUser key={form.id} row={form} me={me} rows={data} onClose={() => setForm(undefined)} onSecret={show} /> : null}
    </div>
  );
}
