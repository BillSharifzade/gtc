'use client';
// The admin panel: sign-in, the sidebar, and the screen for the current address (/admin/...).
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Mark } from '@/components/Icon';
import { SIGNED_OUT, errorText, get, post } from '@/lib/admin/api';
import { ago } from '@/lib/admin/fmt';
import { forgetAll, load, useLoad } from '@/lib/admin/store';
import type { Dashboard, Feed, FeedKind, Lang, Role, User } from '@/lib/admin/types';
import { PickerHost } from './Picker';
import { A, bindAsk, go, type Question } from './nav';
import { CatalogFilters } from './sections/Catalog';
import { CourseEdit, Courses } from './sections/Courses';
import { Dash } from './sections/Dash';
import { FooterEdit } from './sections/FooterEdit';
import { DesignSection } from './sections/Design';
import { DocEdit, NewsList, PagesList } from './sections/Docs';
import { Leads } from './sections/Leads';
import { MediaLib } from './sections/MediaLib';
import { Notify } from './sections/Notify';
import { Offices } from './sections/Offices';
import { Reviews } from './sections/Reviews';
import { Schedule } from './sections/Schedule';
import { SeoSection } from './sections/Seo';
import { Texts } from './sections/Texts';
import { UiTexts } from './sections/UiTexts';
import { Users } from './sections/Users';
import { Drawer, Empty, Icon, LangProvider, Modal, TextField, fail, toast } from './ui';

/** What every screen receives: who is signed in and the address it was opened with. */
export type SectionProps = { me: User; parts: string[]; q: URLSearchParams };

type Area = 'any' | 'leads' | 'content' | 'owner';
export const can = (role: Role, area: Area): boolean => area === 'any' || role === 'owner' || (role === 'manager' && area === 'leads') || (role === 'editor' && area === 'content');
const ROLE: Record<Role, string> = { owner: 'Владелец', manager: 'Менеджер', editor: 'Редактор' };

// One-element rows are group headings in the sidebar
type NavRow = [group: string] | [key: string, title: string, icon: string, area: Area];
const NAV: NavRow[] = [
  ['Работа'], ['', 'Сводка', 'grid', 'any'], ['leads', 'Заявки', 'inbox', 'leads'], ['schedule', 'Расписание', 'calendar', 'any'],
  ['Содержимое'], ['courses', 'Курсы', 'book', 'content'], ['news', 'Новости', 'news', 'content'], ['pages', 'Страницы', 'file', 'content'],
  ['texts', 'Тексты сайта', 'type', 'content'], ['ui', 'Тексты интерфейса', 'text', 'content'], ['footer', 'Подвал сайта', 'layers', 'content'],
  ['media', 'Медиатека', 'image', 'content'], ['reviews', 'Отзывы', 'quote', 'content'],
  ['Настройки'], ['design', 'Внешний вид', 'palette', 'content'], ['filters', 'Фильтры каталога', 'sliders', 'content'], ['seo', 'SEO и аналитика', 'chart', 'content'],
  ['offices', 'Офисы и контакты', 'pin', 'content'], ['notify', 'Уведомления', 'bell', 'owner'], ['users', 'Пользователи', 'users', 'owner'],
];
// Editors of one item belong to their list in the sidebar
const PARENT: Record<string, string> = { course: 'courses', page: 'pages' };

function screen(p: SectionProps): [area: Area, node: ReactNode] {
  const v = p.parts[0] ?? '';
  switch (v) {
    case '': return ['any', <Dash key="dash" {...p} />];
    case 'leads': return ['leads', <Leads key="leads" {...p} />];
    case 'schedule': return ['any', <Schedule key="schedule" />];
    case 'courses': return ['content', <Courses key="courses" {...p} />];
    case 'course': return ['content', <CourseEdit key={`course-${p.parts[1]}`} {...p} />];
    case 'news': return ['content', p.parts[1] ? <DocEdit key={`news-${p.parts[1]}`} kind="news" {...p} /> : <NewsList key="news" {...p} />];
    case 'pages': return ['content', <PagesList key="pages" {...p} />];
    case 'page': return ['content', <DocEdit key={`page-${p.parts[1]}`} kind="page" {...p} />];
    case 'texts': return ['content', <Texts key="texts" {...p} />];
    case 'ui': return ['content', <UiTexts key="ui" {...p} />];
    case 'footer': return ['content', <FooterEdit key="footer" />];
    case 'media': return ['content', <MediaLib key="media" {...p} />];
    case 'reviews': return ['content', <Reviews key="reviews" {...p} />];
    case 'design': return ['content', <DesignSection key="design" />];
    case 'filters': return ['content', <CatalogFilters key="filters" {...p} />];
    case 'seo': return ['content', <SeoSection key="seo" {...p} />];
    case 'offices': return ['content', <Offices key="offices" {...p} />];
    case 'notify': return ['owner', <Notify key="notify" {...p} />];
    case 'users': return ['owner', <Users key="users" {...p} />];
    default: return ['any', <div className="apage" key="404"><Empty card title="Раздел не найден"><A className="link" href="/admin">Вернуться на сводку</A></Empty></div>];
  }
}

// ---------- sign-in ----------
function Login({ onDone }: { onDone: (u: User) => void }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!email.trim() || !password) { setError('Введите почту и пароль.'); return; }
    setBusy(true); setError('');
    try {
      onDone((await post<{ user: User }>('/login', { email: email.trim(), password })).user);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <main className="login">
      <form className="acard login__card" noValidate onSubmit={e => { e.preventDefault(); void submit(); }}>
        <div className="login__brand"><Mark /><span><b>Green Train Center</b><small>Управление сайтом</small></span></div>
        <h1>Вход в админ-панель</h1>
        <p>Для сотрудников центра. Аккаунт выдаёт владелец сайта.</p>
        <TextField label="Почта" type="email" inputMode="email" autoComplete="username" autoFocus value={email} onChange={setEmail} />
        <TextField label="Пароль" type="password" autoComplete="current-password" value={password} onChange={setPassword} error={error} />
        <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Входим…' : 'Войти'}</button>
        <p className="login__foot">Забыли пароль? Владелец сайта выдаст новый в разделе «Пользователи».</p>
      </form>
    </main>
  );
}

// ---------- account ----------
function Account({ me, onClose, onSignOut }: { me: User; onClose: () => void; onSignOut: () => void }) {
  const [current, setCurrent] = useState(''), [next, setNext] = useState(''), [errors, setErrors] = useState<{ current?: string; next?: string }>({}), [busy, setBusy] = useState(false);
  const save = async () => {
    const er: typeof errors = {};
    if (!current) er.current = 'Введите текущий пароль.';
    if (next.length < 10) er.next = 'Не короче 10 символов.';
    setErrors(er);
    if (er.current || er.next) return;
    setBusy(true);
    try {
      await post('/me/password', { current, new: next });
      toast('Пароль изменён. На других устройствах нужно войти заново');
      onClose();
    } catch (e) {
      setBusy(false);
      if (errorText(e).includes('Поле') || (e as { fields?: Record<string, string> }).fields?.current) setErrors({ current: 'Текущий пароль не подходит.' });
      else fail(e);
    }
  };
  return (
    <Modal
      title={me.name || me.email} sub={`${me.email} · ${ROLE[me.role]}`} onClose={onClose} onSubmit={save}
      foot={<><button type="button" className="btn btn-ghost" onClick={onSignOut}><Icon name="logout" /> Выйти</button><div><button type="button" className="btn btn-secondary" onClick={onClose}>Закрыть</button><button className="btn btn-primary" type="submit" disabled={busy || (!current && !next)}>Сменить пароль</button></div></>}
    >
      <TextField label="Текущий пароль" type="password" autoComplete="current-password" value={current} onChange={setCurrent} error={errors.current} />
      <TextField label="Новый пароль" type="password" autoComplete="new-password" value={next} onChange={setNext} error={errors.next} hint="Не короче 10 символов. После смены другие устройства выйдут из аккаунта." />
    </Modal>
  );
}

// ---------- the bell ----------
const FEED_IC: Record<FeedKind, [icon: string, tone: string]> = { new: ['inbox', 'info'], status: ['history', 'ok'], seats: ['users', 'warn'], full: ['users', 'warn'], site: ['globe', ''] };
const CH: Record<string, [label: string, icon: string]> = { telegram: ['Telegram', 'send'], email: ['почта', 'mail'] };

function FeedDrawer({ me, feed, onClose }: { me: User; feed: Feed | undefined; onClose: () => void }) {
  const open = (id: number) => { onClose(); go(`/admin/leads?id=${id}`); };
  return (
    <Drawer
      title="Уведомления" sub="Новые заявки, смена статусов и места в группах. Те же события уходят в Telegram и на почту." onClose={onClose}
      foot={<>{can(me.role, 'owner') ? <A className="btn btn-ghost" href="/admin/notify" onClick={onClose}><Icon name="sliders" /> Куда присылать</A> : <span />}<button type="button" className="btn btn-dark" onClick={onClose}>Готово</button></>}
    >
      {feed?.items.length ? (
        <ul className="feed">
          {feed.items.map(f => {
            const [icon, tone] = FEED_IC[f.kind] ?? ['bell', ''];
            return (
              <li key={f.id} className={f.unread ? 'unread' : undefined}>
                <span className={`feed__ic ${tone}`}><Icon name={icon} /></span>
                <span className="feed__t">
                  <b>{f.body}</b>
                  <small>{ago(f.at)}{f.by ? ` · ${f.by}` : ''}</small>
                  {f.channels.length ? <span className="feed__ch">{f.channels.map(c => <span key={c}><Icon name={CH[c]?.[1] ?? 'bell'} />{CH[c]?.[0] ?? c}</span>)}</span> : null}
                </span>
                {f.lead_id && can(me.role, 'leads') ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => open(f.lead_id!)}>Открыть</button> : null}
              </li>
            );
          })}
        </ul>
      ) : <Empty title="Уведомлений нет">Здесь появятся новые заявки и смена их статусов.</Empty>}
    </Drawer>
  );
}

// ---------- questions ("are you sure?") ----------
function AskHost() {
  const [open, setOpen] = useState<{ q: Question; resolve: (yes: boolean) => void } | null>(null);
  useEffect(() => {
    bindAsk(q => new Promise<boolean>(resolve => setOpen({ q, resolve })));
    return () => bindAsk(null);
  }, []);
  if (!open) return null;
  const answer = (yes: boolean) => { open.resolve(yes); setOpen(null); };
  return (
    <Modal title={open.q.title} sub={open.q.text} onClose={() => answer(false)} foot={<div><button type="button" className="btn btn-secondary" onClick={() => answer(false)}>{open.q.cancel ?? 'Отмена'}</button><button type="button" className={open.q.danger ? 'btn btn-primary btn-danger' : 'btn btn-primary'} autoFocus onClick={() => answer(true)}>{open.q.ok}</button></div>}>
      <span hidden data-ask />
    </Modal>
  );
}

// ---------- the shell ----------
function Shell({ me, onSignOut }: { me: User; onSignOut: () => void }) {
  const pathname = usePathname(), sp = useSearchParams();
  const parts = pathname.replace(/^\/admin\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const cur = PARENT[parts[0] ?? ''] ?? parts[0] ?? '';
  const [lang, setLang] = useState<Lang>('ru');
  const [panel, setPanel] = useState<'' | 'feed' | 'account'>('');
  const { data: dash } = useLoad<Dashboard>('/dashboard');
  const { data: feed } = useLoad<Feed>('/feed');

  // Fresh numbers while the panel is open: every 45 seconds and when the tab gets focus again
  useEffect(() => {
    const tick = () => { if (!document.hidden) { void load('/feed'); void load('/dashboard'); } };
    const t = setInterval(tick, 45_000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(t); window.removeEventListener('focus', tick); };
  }, []);

  // Sections this role may open; a group heading stays only if something is left under it
  const allowed = NAV.filter(r => r.length === 1 || can(me.role, r[3]));
  const rows = allowed.filter((r, i) => r.length > 1 || (allowed[i + 1]?.length ?? 1) > 1);
  const title = NAV.find((r): r is [string, string, string, Area] => r.length > 1 && r[0] === cur)?.[1];
  useEffect(() => { document.title = `${title ?? 'Админ-панель'} — управление сайтом GTC`; }, [title]);

  const [area, node] = screen({ me, parts, q: new URLSearchParams(sp.toString()) });
  const openFeed = () => { setPanel('feed'); void post('/feed/seen').catch(() => {}); };
  const closeFeed = () => { setPanel(''); void load('/feed'); };
  const initials = (me.name || me.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('');

  return (
    <LangProvider value={{ lang, setLang }}>
      <PickerHost>
        <div className="admin">
          <aside className="aside">
            <div className="aside__top">
              <A className="aside__brand" href="/admin"><Mark /><span><b>Green Train Center</b><small>Управление сайтом</small></span></A>
              <span className="aside__btns">
                <button type="button" className="btn btn-ghost btn-icon bell" onClick={openFeed} aria-label="Уведомления" title="Уведомления">
                  <Icon name="bell" />{feed?.unread ? <span className="badge">{feed.unread > 9 ? '9+' : feed.unread}</span> : null}
                </button>
                <button type="button" className="btn btn-ghost btn-icon aside__acct" onClick={() => setPanel('account')} aria-label="Аккаунт" title="Аккаунт"><Icon name="user" /></button>
              </span>
            </div>
            <nav className="anav" aria-label="Разделы админ-панели">
              {rows.map(r => r.length === 1 ? <p className="anav__grp" key={r[0]}>{r[0]}</p> : (
                <A key={r[0]} href={`/admin${r[0] ? `/${r[0]}` : ''}`} aria-current={r[0] === cur ? 'page' : undefined}>
                  <Icon name={r[2]} /><span>{r[1]}</span>
                  {r[0] === 'leads' && dash?.new_leads ? <span className="badge" title={`Новых заявок: ${dash.new_leads}`}>{dash.new_leads}</span> : null}
                  {r[0] === 'pages' && dash?.drafts ? <span className="badge" style={{ background: 'var(--bg-3)', color: 'var(--fg-2)' }} title={`Черновиков: ${dash.drafts}`}>{dash.drafts}</span> : null}
                </A>
              ))}
            </nav>
            <div className="aside__foot">
              <a className="sitecard" href="/" target="_blank" rel="noopener"><span className="dot" /><span><b>Сайт работает</b><small>Открыть сайт</small></span><Icon name="arrow-up-right" /></a>
              <button type="button" className="me" onClick={() => setPanel('account')}><span className="ava">{initials || 'GT'}</span><span><b>{me.name || ROLE[me.role]}</b><small>{me.email}</small></span></button>
            </div>
          </aside>
          <main className="amain" id="amain" tabIndex={-1}>
            {can(me.role, area) ? node : <div className="apage"><Empty card title="Нет доступа">Этот раздел открыт для другой роли. Ваша роль: {ROLE[me.role].toLowerCase()}.</Empty></div>}
          </main>
        </div>
        {panel === 'feed' ? <FeedDrawer me={me} feed={feed} onClose={closeFeed} /> : null}
        {panel === 'account' ? <Account me={me} onClose={() => setPanel('')} onSignOut={onSignOut} /> : null}
        <AskHost />
        <div className="toasts" id="toasts" aria-live="polite" />
      </PickerHost>
    </LangProvider>
  );
}

export default function Admin() {
  // undefined: still checking the session; null: signed out
  const [me, setMe] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    get<{ user: User }>('/me').then(r => setMe(r.user), () => setMe(null));
    const out = () => { forgetAll(); setMe(null); };
    window.addEventListener(SIGNED_OUT, out);
    return () => window.removeEventListener(SIGNED_OUT, out);
  }, []);
  const signOut = useCallback(async () => {
    await post('/logout').catch(() => {});
    forgetAll();
    setMe(null);
  }, []);
  if (me === undefined) return <div className="splash" role="status"><span className="spin" aria-label="Загрузка" /></div>;
  if (!me) return <Login onDone={setMe} />;
  return <Shell me={me} onSignOut={signOut} />;
}
