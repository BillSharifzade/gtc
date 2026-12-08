'use client';
// Заявки: every application from the site, its status, notes and history.
import { useEffect, useState } from 'react';
import { del, patch } from '@/lib/admin/api';
import { KIND_TOPIC, ST, ago, count, digits, fullDT, rangeOf } from '@/lib/admin/fmt';
import { forget, refresh, useLoad } from '@/lib/admin/store';
import type { Lead, LeadList, LeadStatus, Settings } from '@/lib/admin/types';
import { can, type SectionProps } from '../Admin';
import { A, go } from '../nav';
import { AreaField, Drawer, Empty, Field, Icon, LoadState, PageHead, Pill, Seg, SureButton, Tabs, fail, toast } from '../ui';

const STATUSES = Object.keys(ST) as LeadStatus[];
export const topicOf = (l: Pick<Lead, 'kind' | 'course' | 'topic'>): string =>
  l.kind === 'course' ? (l.course?.title ?? 'Курс')
    : l.kind === 'program' ? `Программа курса ${l.course?.code || l.course?.title || ''}`.trim()
      : l.kind === 'pick' && l.course ? `Подбор курса · ${l.course.title}`
        : l.topic || KIND_TOPIC[l.kind];
const sessText = (l: Lead): string => (l.session ? `${rangeOf(l.session.starts_on, l.session.ends_on)} · ${l.session.office ?? 'Онлайн'}` : l.kind === 'course' ? 'Дата не выбрана — обсудить' : '');
const CH: Record<string, string> = { telegram: 'Telegram', email: 'почта' };
const FORMAT = { offline: 'Очно', online: 'Онлайн', '': '—' } as const;
const here = (st: string, id?: string | number) => `/admin/leads${[st !== 'all' ? `st=${st}` : '', id ? `id=${id}` : ''].filter(Boolean).map((p, i) => (i ? '&' : '?') + p).join('')}`;

function LeadDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const path = `/leads/${id}`;
  const { data: l, error, reload } = useLoad<Lead>(/^\d+$/.test(id) ? path : null);
  // The note box holds what was typed; until then it shows the saved note
  const [typed, setTyped] = useState<string | null>(null), [busy, setBusy] = useState(false);
  if (!l) {
    return <Drawer title="Заявка" onClose={onClose}>{error || !/^\d+$/.test(id) ? <Empty title="Заявка не найдена">Возможно, её уже удалили.</Empty> : <LoadState retry={reload} />}</Drawer>;
  }
  const note = typed ?? l.note, ph = digits(l.phone);
  const after = () => refresh('/leads', '/dashboard', '/feed', '/r/sessions');
  const setStatus = async (status: LeadStatus) => {
    if (status === l.status || busy) return;
    setBusy(true);
    try { await patch(path, { status }); after(); toast(`Статус: ${ST[status]}`); } catch (e) { fail(e); }
    setBusy(false);
  };
  const saveNote = async () => {
    setBusy(true);
    try { await patch(path, { note }); setTyped(null); after(); toast('Заметка сохранена'); } catch (e) { fail(e); }
    setBusy(false);
  };
  const remove = async () => {
    try { await del(path); forget(path); after(); onClose(); toast('Заявка удалена'); } catch (e) { fail(e); }
  };
  return (
    <Drawer
      kicker={`Заявка № ${l.id} · ${ago(l.created_at)}`} title={l.name} sub={l.company || undefined} onClose={onClose}
      foot={<><SureButton onConfirm={remove}><Icon name="trash" /> Удалить</SureButton><button type="button" className="btn btn-dark" disabled={busy || note === l.note} onClick={saveNote}>Сохранить заметку</button></>}
    >
      <Field label="Статус" hint="О смене статуса узнают коллеги — в колокольчике и там, куда настроены уведомления.">
        <Seg value={l.status} onChange={setStatus} options={STATUSES.map(s => [s, ST[s]])} label="Статус заявки" />
      </Field>
      <div className="cacts">
        <a className="btn btn-primary" href={`tel:+${ph}`}><Icon name="phone" /> Позвонить</a>
        <a className="btn btn-secondary" href={`https://wa.me/${ph}`} target="_blank" rel="noopener noreferrer"><Icon name="chat" /> WhatsApp</a>
        {l.email ? <a className="btn btn-secondary" href={`mailto:${l.email}`}><Icon name="mail" /> Письмо</a> : null}
      </div>
      <dl className="kv">
        <div><dt>Телефон</dt><dd className="mono">{l.phone}</dd></div>
        <div><dt>Почта</dt><dd>{l.email || '—'}</dd></div>
        <div><dt>Что интересует</dt><dd>{topicOf(l)}</dd></div>
        {l.kind === 'course' ? <><div><dt>Дата курса</dt><dd>{sessText(l)}</dd></div><div><dt>Формат</dt><dd>{FORMAT[l.format]}</dd></div></> : null}
        <div><dt>Слушателей</dt><dd>{l.seats}</dd></div>
        <div><dt>Комментарий</dt><dd>{l.comment || '—'}</dd></div>
        <div><dt>Пришла</dt><dd>{fullDT(l.created_at)} · {l.locale === 'en' ? 'английская версия сайта' : 'сайт'}</dd></div>
      </dl>
      <AreaField label="Заметка для коллег" value={note} onChange={setTyped} placeholder="Например: перезвонить в понедельник, нужен счёт на компанию" hint="Видна только в админ-панели." maxLength={2000} />
      <Field label={<><Icon name="history" /> История заявки</>}>
        <ol className="tl">
          {(l.events ?? []).map((e, i) => (
            <li key={i} className={e.kind === 'status' ? 'st' : undefined}>
              <b>{e.body}</b>
              <small>{fullDT(e.at)}{e.by ? ` · ${e.by}` : ''}{e.channels.length ? ` · уведомление: ${e.channels.map(c => CH[c] ?? c).join(', ')}` : ''}</small>
            </li>
          ))}
        </ol>
      </Field>
    </Drawer>
  );
}

export function Leads({ me, q }: SectionProps) {
  const st = STATUSES.includes(q.get('st') as LeadStatus) ? (q.get('st') as LeadStatus) : 'all', openId = q.get('id');
  const [search, setSearch] = useState(''), [query, setQuery] = useState('');
  // Ask the server a moment after typing stops
  useEffect(() => { const t = setTimeout(() => setQuery(search.trim()), 250); return () => clearTimeout(t); }, [search]);
  const { data, error, reload } = useLoad<LeadList>(`/leads${query ? `?q=${encodeURIComponent(query)}` : ''}`);
  const { data: settings } = useLoad<Settings>(can(me.role, 'owner') ? '/settings' : null);

  const counts = data?.counts ?? {}, all = STATUSES.reduce((n, s) => n + (counts[s] ?? 0), 0);
  const list = (data?.items ?? []).filter(l => st === 'all' || l.status === st);
  const nf = settings?.notify, rule = nf?.events.new;
  const channels = [rule?.tg !== false && nf?.telegram?.some(c => c.on) ? 'Telegram' : '', rule?.email && nf?.email?.some(c => c.on) ? 'почта' : ''].filter(Boolean);
  return (
    <div className="apage">
      <PageHead
        title="Заявки"
        sub={<>Все заявки с сайта в одном месте. {nf ? <>{channels.length ? `Новые также приходят: ${channels.join(' и ')}.` : 'Уведомления в Telegram и на почту выключены.'} <A className="link" href="/admin/notify">Настроить уведомления</A></> : null}</>}
      >
        <a className="btn btn-secondary" href="/api/v1/admin/leads.csv" download onClick={() => toast('Файл скачивается — откройте его в Excel')}><Icon name="download" /> Скачать для Excel</a>
      </PageHead>
      <Tabs label="Статус заявки" current={st} items={[['all', 'Все', here('all'), all], ...STATUSES.map(s => [s, ST[s], here(s), counts[s] ?? 0] as [string, string, string, number])]} />
      <div className="acard">
        <div className="acard__tools">
          <label className="search"><Icon name="search" /><input className="input" type="search" placeholder="Имя, телефон, почта или компания" value={search} onChange={e => setSearch(e.target.value)} aria-label="Поиск заявок" /></label>
        </div>
        {!data ? <LoadState error={error} retry={reload} /> : list.length ? (
          <table className="atable">
            <thead><tr><th>Кто</th><th>Что интересует</th><th className="hm">Телефон</th><th className="hm">Пришла</th><th className="r">Статус</th></tr></thead>
            <tbody>
              {list.map(l => (
                <tr key={l.id} className="click" onClick={() => go(here(st, l.id))}>
                  <td><A className="linkbtn" href={here(st, l.id)} onClick={e => e.stopPropagation()}>{l.name}</A><small>{l.company || (l.seats > 1 ? count(l.seats, ['слушатель', 'слушателя', 'слушателей']) : 'Частное лицо')}</small></td>
                  <td>{topicOf(l)}{sessText(l) ? <small>{sessText(l)}</small> : null}</td>
                  <td className="hm num">{l.phone}</td>
                  <td className="hm">{ago(l.created_at)}</td>
                  <td className="r"><Pill tone={l.status}>{ST[l.status]}</Pill>{l.changed_at ? <small className="chg">изменён {ago(l.changed_at)}</small> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty title={query ? 'Ничего не нашлось' : 'Здесь пока пусто'}>{query ? 'Проверьте имя или номер телефона.' : 'Заявки с этим статусом появятся здесь.'}</Empty>}
      </div>
      {openId ? <LeadDrawer key={openId} id={openId} onClose={() => go(here(st))} /> : null}
    </div>
  );
}
