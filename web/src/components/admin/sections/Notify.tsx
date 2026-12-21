'use client';
// Уведомления: where new applications, status changes and seat warnings are sent — Telegram chats,
// e-mail addresses, the bell — and which event goes to which of them. Every change is saved at once.
import { useEffect, useRef, useState } from 'react';
import { ApiFail, get, post, put } from '@/lib/admin/api';
import { addDays, count, ddmmyyyy, today } from '@/lib/admin/fmt';
import { load, refresh, remember, useLoad } from '@/lib/admin/store';
import type { FeedKind, Lead, LeadList, NotifyRule, NotifySettings, Settings } from '@/lib/admin/types';
import { Icon, LoadState, Modal, PageHead, SureButton, Switch, fail, toast } from '../ui';
import { topicOf } from './Leads';

type Chat = { chat_id: number; name: string; on: boolean };
type Mail = { addr: string; on: boolean };
/** The settings with every part present. */
type Clean = { events: Record<FeedKind, NotifyRule>; telegram: Chat[]; email: Mail[] };
type Status = { telegram: boolean; bot: string | null; email: boolean };
type Link = { bot: string; private: string; group: string };

// [title, when it happens]
const EVENTS: Record<FeedKind, [string, string]> = {
  new: ['Новая заявка', 'С сайта: на курс, экзамен, мероприятие или консультацию'],
  status: ['Смена статуса заявки', '«В работе», «Записан», «Отказ» — кто и когда изменил'],
  seats: ['Осталось мало мест', 'В группе осталось 4 места или меньше'],
  full: ['Группа заполнена', 'Места на дату закончились'],
  site: ['Изменения на сайте', 'Опубликованы тексты, страницы, новости или курсы'],
};
const KINDS = Object.keys(EVENTS) as FeedKind[];
const CHANNELS: [keyof NotifyRule, string, string][] = [['admin', 'В админке', 'админка'], ['tg', 'Telegram', 'Telegram'], ['email', 'Почта', 'почта']];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CHATS: [string, string, string] = ['чат', 'чата', 'чатов'], ADDRS: [string, string, string] = ['адрес', 'адреса', 'адресов'];

// The server's defaults for a missing switch: the bell and Telegram are on, e-mail is off
const clean = (n: NotifySettings | undefined): Clean => ({
  events: Object.fromEntries(KINDS.map(k => { const r = n?.events?.[k]; return [k, { admin: r?.admin !== false, tg: r?.tg !== false, email: r?.email === true }]; })) as Record<FeedKind, NotifyRule>,
  telegram: n?.telegram ?? [], email: n?.email ?? [],
});
const hhmm = (): string => { const t = new Date(); return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`; };

type Sample = Pick<Lead, 'id' | 'kind' | 'course' | 'topic' | 'session' | 'name' | 'phone' | 'email' | 'company' | 'format' | 'seats' | 'comment' | 'locale'>;
// Shown while the site has no applications yet
const demo = (): Sample => ({
  id: 128, kind: 'course', topic: '', course: { id: '', slug: '', code: '', title: 'Cybersecurity BootCamp (from Zero to Hero)' },
  session: { id: '', starts_on: addDays(today(), 14), ends_on: '', office: 'Душанбе' },
  name: 'Фируза Рахимова', phone: '+992 90 123 45 67', email: '', company: '', format: 'offline', seats: 1, comment: 'Можно ли оплатить частями?', locale: 'ru',
});
/** The Telegram message about a new application, line by line as the server writes it (api/src/leads.rs). */
function TgMessage({ l }: { l: Sample }) {
  const facts = [
    `Телефон: ${l.phone}`, l.email ? `Почта: ${l.email}` : '', l.company ? `Компания: ${l.company}` : '',
    l.kind === 'course' || l.kind === 'corp' ? `${l.format === 'offline' ? 'Очно · ' : l.format === 'online' ? 'Онлайн · ' : ''}слушателей: ${l.seats}` : '',
  ].filter(Boolean);
  return (
    <div className="tgmsg">
      <b>{l.kind === 'program' ? 'Запрос программы курса' : 'Новая заявка'} № {l.id}</b><br />
      {topicOf(l)}
      {l.session ? <><br />Старт {ddmmyyyy(l.session.starts_on)} · {l.session.office ?? 'Онлайн'}</> : null}
      <br /><br />
      <b>{l.name}</b>
      {facts.map(f => <span key={f}><br />{f}</span>)}
      {l.comment ? <><br /><br />«{l.comment}»</> : null}
      <br /><br />
      <span style={{ color: '#2a7fd4', textDecoration: 'underline' }}>Открыть заявку</span> · язык сайта: {l.locale}
      <small>{hhmm()}</small>
    </div>
  );
}

/** The dialog with the bot's links. While it is open the settings are re-read, so the new chat shows up by itself. */
function ConnectChat({ link, known, chats, onClose }: { link: Link; known: number[]; chats: Chat[]; onClose: () => void }) {
  useEffect(() => {
    const t = setInterval(() => void load('/settings'), 3000);
    return () => clearInterval(t);
  }, []);
  const added = chats.filter(c => !known.includes(c.chat_id));
  const step = { color: 'var(--fg-2)' };
  return (
    <Modal
      title="Подключить чат Telegram" sub="Личный чат или рабочая группа менеджеров" onClose={onClose}
      foot={<><span className="hint">{added.length ? 'Чат в списке — окно можно закрыть' : 'Ждём команду от бота — список обновится сам'}</span><div><button type="button" className={added.length ? 'btn btn-primary' : 'btn btn-secondary'} onClick={onClose}>{added.length ? 'Готово' : 'Закрыть'}</button></div></>}
    >
      {added.length ? <p className="note" role="status"><Icon name="check" /><span>Подключён чат «{added.map(c => c.name).join('», «')}» — уведомления уже приходят туда.</span></p> : null}
      <ol className="vue__steps" style={{ margin: 0 }}>
        <li style={step}>Чтобы получать уведомления лично, нажмите «Открыть бота» и в Telegram нажмите «Запустить» (Start).</li>
        <li style={step}>Чтобы уведомления приходили в рабочую группу, нажмите «Добавить в группу» и выберите группу — бот войдёт в неё сам.</li>
        <li style={step}>Чат появится в списке — уведомления начнут приходить сразу.</li>
      </ol>
      <div className="cacts">
        <a className="btn btn-primary" href={link.private} target="_blank" rel="noopener noreferrer"><Icon name="send" /> Открыть бота @{link.bot}</a>
        <a className="btn btn-secondary" href={link.group} target="_blank" rel="noopener noreferrer"><Icon name="users" /> Добавить в группу</a>
      </div>
      <p className="hint">Ссылки одноразовые и работают сутки. Чтобы подключить ещё один чат, откройте это окно заново.</p>
    </Modal>
  );
}

function Screen({ settings, status, sample }: { settings: Settings; status: Status | undefined; sample: Lead | undefined }) {
  const n = clean(settings.notify);
  const [link, setLink] = useState<(Link & { known: number[] }) | null>(null);
  const [addr, setAddr] = useState(''), [mailError, setMailError] = useState('');
  const [busy, setBusy] = useState(false);
  // Saves go one after another, each on top of what the server has at that moment
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  /** Shows the change at once, then applies it to the server's current settings (the bot may have just added a chat) and saves. */
  const change = (fn: (c: Clean) => Clean, done?: string) => {
    remember('/settings', { ...settings, notify: fn(n) });
    queue.current = queue.current.then(async () => {
      try {
        const fresh = await get<Settings>('/settings');
        const saved = await put<NotifySettings>('/settings/notify', fn(clean(fresh.notify)));
        remember('/settings', { ...fresh, notify: saved });
        if (done) toast(done);
      } catch (e) {
        fail(e);
        await load('/settings');
      }
    });
  };
  const setRule = (kind: FeedKind, ch: keyof NotifyRule, on: boolean) => change(c => ({ ...c, events: { ...c.events, [kind]: { ...c.events[kind], [ch]: on } } }));

  const connect = async () => {
    setBusy(true);
    try {
      const res = await post<Link>('/notify/telegram-link');
      setLink({ ...res, known: n.telegram.map(c => c.chat_id) });
    } catch (e) {
      fail(e);
      if (e instanceof ApiFail && e.reason === 'no_bot') void load('/notify/status');
    }
    setBusy(false);
  };
  const addMail = () => {
    const a = addr.trim().toLowerCase();
    if (!EMAIL.test(a)) { setMailError('Проверьте адрес — например, name@greentraincenter.com.'); return; }
    if (n.email.some(m => m.addr.toLowerCase() === a)) { setMailError('Этот адрес уже есть в списке.'); return; }
    setMailError(''); setAddr('');
    change(c => (c.email.some(m => m.addr.toLowerCase() === a) ? c : { ...c, email: [...c.email, { addr: a, on: true }] }), 'Адрес добавлен — письма будут приходить сюда');
  };
  const test = async () => {
    setBusy(true);
    try {
      const { channels } = await post<{ channels: string[] }>('/notify/test');
      refresh('/feed');
      const tg = n.telegram.filter(c => c.on).length, em = n.email.filter(m => m.on).length, bell = n.events.new.admin;
      const sent = [channels.includes('telegram') ? `Telegram${tg ? ` (${count(tg, CHATS)})` : ''}` : '', channels.includes('email') ? `почта${em ? ` (${count(em, ADDRS)})` : ''}` : ''].filter(Boolean);
      const nowhere = 'Некуда отправлять: Telegram и почта для новых заявок не настроены или выключены.';
      toast(sent.length ? `Отправлено: ${sent.join(', ')}${bell ? ' и колокольчик' : ''}` : `${nowhere} ${bell ? 'Уведомление появилось только в колокольчике' : 'Колокольчик тоже выключен'}`);
    } catch (e) { fail(e); }
    setBusy(false);
  };

  const noBot = status && (!status.telegram || !status.bot);
  return (
    <div className="apage">
      <PageHead title="Уведомления" sub="Куда приходят новые заявки, смена их статусов и сообщения о местах в группах. Можно получать в Telegram, на почту и в колокольчик админ-панели.">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={test} title="Отправить тестовое уведомление"><Icon name="send" /> Отправить тестовое</button>
      </PageHead>
      <div className="agrid">
        <section className="acard fcard">
          <h2><Icon name="send" />Telegram<small>Сообщение приходит сразу, со ссылкой «Открыть заявку»</small></h2>
          <div className="chlist">
            {n.telegram.length ? n.telegram.map(c => (
              <div className="chrow" key={c.chat_id}>
                <span className={c.on ? 'feed__ic ok' : 'feed__ic'}><Icon name="send" /></span>
                <span><b>{c.name}</b><small>{c.chat_id < 0 ? 'Группа в Telegram' : 'Личные сообщения'}</small></span>
                <Switch checked={c.on} label={`Присылать: ${c.name}`} onChange={on => change(x => ({ ...x, telegram: x.telegram.map(k => (k.chat_id === c.chat_id ? { ...k, on } : k)) }))} />
                <SureButton icon className="btn btn-ghost btn-sm btn-danger sure-ic" label="Удалить?" onConfirm={() => change(x => ({ ...x, telegram: x.telegram.filter(k => k.chat_id !== c.chat_id) }), 'Чат отключён от уведомлений')} />
              </div>
            )) : <p className="hint">Чатов пока нет.</p>}
          </div>
          {noBot ? (
            <p className="note warn"><Icon name="lock" /><span>{status.telegram
              ? 'Токен бота на сервере задан (TELEGRAM_BOT_TOKEN), но Telegram его пока не подтвердил — подключить чат нельзя. Если через минуту ничего не изменится, проверьте токен.'
              : 'Telegram-бот не настроен на сервере, поэтому сообщения в Telegram не уходят. Администратору сервера нужно задать токен бота в переменной TELEGRAM_BOT_TOKEN и перезапустить сервер — тогда здесь появится кнопка «Подключить чат».'}</span></p>
          ) : status ? (
            <button type="button" className="btn btn-secondary btn-sm" style={{ justifySelf: 'start' }} disabled={busy} onClick={connect}><Icon name="plus" /> Подключить чат</button>
          ) : null}
        </section>
        <section className="acard fcard">
          <h2><Icon name="mail" />Почта<small>Письмо с данными заявки — удобно для отчётности</small></h2>
          <div className="chlist">
            {n.email.length ? n.email.map(m => (
              <div className="chrow" key={m.addr}>
                <span className={m.on ? 'feed__ic ok' : 'feed__ic'}><Icon name="mail" /></span>
                <span><b>{m.addr}</b><small>Письма с данными заявки</small></span>
                <Switch checked={m.on} label={`Присылать: ${m.addr}`} onChange={on => change(x => ({ ...x, email: x.email.map(k => (k.addr === m.addr ? { ...k, on } : k)) }))} />
                <SureButton icon className="btn btn-ghost btn-sm btn-danger sure-ic" label="Удалить?" onConfirm={() => change(x => ({ ...x, email: x.email.filter(k => k.addr !== m.addr) }), 'Адрес удалён')} />
              </div>
            )) : <p className="hint">Адресов пока нет.</p>}
          </div>
          <form className="catrow" noValidate onSubmit={e => { e.preventDefault(); addMail(); }}>
            <input className="input" type="email" inputMode="email" autoComplete="off" placeholder="name@greentraincenter.com" aria-label="Новый адрес почты" aria-invalid={mailError ? true : undefined} value={addr} onChange={e => { setAddr(e.target.value); setMailError(''); }} />
            <button className="btn btn-secondary" type="submit">Добавить</button>
          </form>
          {mailError ? <p className="err" role="alert">{mailError}</p> : null}
          {status && !status.email ? <p className="note warn"><Icon name="lock" /><span>Отправка почты не настроена на сервере (Microsoft 365 или почтовый сервер), поэтому письма пока не уходят. Адреса можно добавить заранее — письма пойдут, как только сервер настроят.</span></p> : null}
        </section>
      </div>

      <section className="acard agroup" style={{ marginTop: 16 }}>
        <div className="acard__head"><h2>О чём сообщать</h2></div>
        <div className="mtx">
          <div className="mrow mrow--head"><span>Событие</span>{CHANNELS.map(([k, t]) => <span key={k}>{t}</span>)}</div>
          {KINDS.map(kind => (
            <div className="mrow" key={kind}>
              <span><b>{EVENTS[kind][0]}</b><small>{EVENTS[kind][1]}</small></span>
              {CHANNELS.map(([ch, , name]) => <span key={ch}><Switch checked={n.events[kind][ch]} label={`${EVENTS[kind][0]}: ${name}`} onChange={on => setRule(kind, ch, on)} /></span>)}
            </div>
          ))}
        </div>
      </section>

      <section className="acard fcard" style={{ marginTop: 16 }}>
        <h2><Icon name="eye" />Так выглядит сообщение в Telegram</h2>
        <div className="tgchat">
          <TgMessage l={sample ?? demo()} />
        </div>
        <p className="hint">{sample ? 'Пример собран из последней заявки.' : 'Это пример: заявок на сайте пока нет.'} Нажмите «Отправить тестовое», чтобы проверить, что сообщения доходят.</p>
      </section>
      {link ? <ConnectChat link={link} known={link.known} chats={n.telegram} onClose={() => setLink(null)} /> : null}
    </div>
  );
}

export function Notify() {
  const settings = useLoad<Settings>('/settings'), status = useLoad<Status>('/notify/status'), leads = useLoad<LeadList>('/leads');
  if (!settings.data) return <div className="apage"><LoadState error={settings.error} retry={settings.reload} /></div>;
  return <Screen settings={settings.data} status={status.data} sample={leads.data?.items[0]} />;
}
