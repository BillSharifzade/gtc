'use client';
// Сводка: what needs attention today.
import { Threads } from '@/components/Threads';
import { KIND_TOPIC, ST, WDL, ago, cap, count, daysTo, ddmm, inDays, longDay, plural, rangeOf, today, weekdayOf } from '@/lib/admin/fmt';
import { useLoad } from '@/lib/admin/store';
import type { Dashboard, Settings } from '@/lib/admin/types';
import { can, type SectionProps } from '../Admin';
import { A, go } from '../nav';
import { Empty, Icon, LoadState, Pill } from '../ui';

type Todo = [tone: string, icon: string, text: string, action: string, href: string];

export function Dash({ me }: SectionProps) {
  const { data: d, error, reload } = useLoad<Dashboard>('/dashboard');
  const { data: settings } = useLoad<Settings>('/settings');
  if (!d) return <div className="apage"><LoadState error={error} retry={reload} /></div>;

  const leads = can(me.role, 'leads'), content = can(me.role, 'content');
  const now = today(), hour = new Date().getHours(), n = d.new_leads;
  const total = d.series.reduce((a, b) => a + b, 0), max = Math.max(1, ...d.series);
  const todos: Todo[] = [];
  if (leads && n) todos.push(['info', 'inbox', `${n} ${plural(n, ['новая заявка ждёт', 'новые заявки ждут', 'новых заявок ждут'])} ответа`, 'Открыть', '/admin/leads?st=new']);
  d.few.slice(0, 2).forEach(s => todos.push(['warn', 'users', `${s.name}, ${ddmm(s.starts_on)}: осталось ${count(s.left, ['место', 'места', 'мест'])}`, 'Расписание', '/admin/schedule']));
  if (content && d.no_program) todos.push(['', 'book', `У ${count(d.no_program, ['курса', 'курсов', 'курсов'])} нет программы — посетителям предлагают получить её по почте`, 'Добавить', '/admin/courses?f=noprog']);
  if (content && d.no_price) todos.push(['', 'tag', `У ${count(d.no_price, ['курса', 'курсов', 'курсов'])} не указана цена — на сайте написано «по запросу»`, 'Указать', '/admin/courses?f=noprice']);
  if (content && d.drafts) todos.push(['', 'file', `${d.drafts} ${plural(d.drafts, ['черновик ждёт', 'черновика ждут', 'черновиков ждут'])} публикации — на сайте их пока не видно`, 'Открыть', '/admin/pages']);
  if (!todos.length) todos.push(['ok', 'check', 'Всё в порядке — срочных дел нет.', '', '']);

  return (
    <div className="apage">
      <section className="welcome">
        {settings?.design.threads ? <Threads name="catalog" level="calm" className="welcome__fx" /> : null}
        <div className="welcome__in">
          <div>
            <p className="welcome__k">{cap(WDL[weekdayOf(now)])}, {longDay(now)}</p>
            <h1>{hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер'}{me.name ? `, ${me.name.split(' ')[0]}` : ''}!</h1>
            <p>Вот что происходит на сайте. {leads ? (n ? `Новых заявок: ${n}.` : 'Новых заявок нет.') : `Курсов на сайте: ${d.courses}.`}</p>
          </div>
          <a className="btn btn-white" href="/" target="_blank" rel="noopener"><Icon name="eye" /> Посмотреть сайт</a>
        </div>
      </section>

      <div className="tiles">
        {leads ? (
          <A className="acard tile" href="/admin/leads?st=new"><span className="label">Новые заявки</span><span className="tile__n">{n}</span><span className="tile__sub">{n ? 'Ждут ответа — откройте и позвоните' : 'На все заявки ответили'}</span></A>
        ) : (
          <A className="acard tile" href="/admin/courses"><span className="label">Курсы на сайте</span><span className="tile__n">{d.courses}</span><span className="tile__sub">Опубликованы и видны посетителям</span></A>
        )}
        {d.next ? (
          <A className="acard tile" href="/admin/schedule">
            <span className="label">Ближайший старт · {inDays(daysTo(d.next.starts_on))}</span>
            <span className="tile__t">{d.next.title}</span>
            <span className="tile__sub">{rangeOf(d.next.starts_on, d.next.ends_on)} · {d.next.office ?? 'Онлайн'}</span>
            <span className="progress" style={{ '--v': Math.min(1, d.next.booked / d.next.seats) } as React.CSSProperties}><i /></span>
            <span className="tile__sub">Записались {d.next.booked} из {d.next.seats}</span>
          </A>
        ) : (
          <A className="acard tile" href="/admin/schedule"><span className="label">Ближайший старт</span><span className="tile__t">Дат пока нет</span><span className="tile__sub">Добавьте дату курса — она появится на сайте</span></A>
        )}
        {leads ? (
          <div className="acard tile">
            <span className="label">Заявки за 2 недели</span><span className="tile__n">{total}</span>
            <svg className="spark" viewBox="0 0 140 44" preserveAspectRatio="none" role="img" aria-label={`Заявки по дням за две недели, всего ${total}`}>
              {d.series.map((v, i) => { const h = Math.max(3, (v / max) * 42); return <rect key={i} x={i * 10 + 1} y={44 - h} width="7" height={h} rx="1.5" fill="currentColor" />; })}
            </svg>
          </div>
        ) : (
          <A className="acard tile" href="/admin/pages"><span className="label">Черновики</span><span className="tile__n">{d.drafts}</span><span className="tile__sub">{d.drafts ? 'Страницы и новости, которых ещё нет на сайте' : 'Всё опубликовано'}</span></A>
        )}
      </div>

      <div className="agrid" style={leads ? undefined : { gridTemplateColumns: 'minmax(0,1fr)' }}>
        <section className="acard">
          <div className="acard__head"><h2>Требует внимания</h2></div>
          <ul className="todo">
            {todos.map(([tone, icon, text, action, href]) => (
              <li key={text}><span className={`todo__ic ${tone}`}><Icon name={icon} /></span><p>{text}</p>{action ? <A className="btn btn-secondary btn-sm" href={href}>{action}</A> : null}</li>
            ))}
          </ul>
        </section>
        {leads ? (
          <section className="acard">
            <div className="acard__head"><h2>Последние заявки</h2><A className="btn btn-ghost btn-sm" href="/admin/leads">Все заявки <Icon name="arrow-right" /></A></div>
            {d.recent.length ? (
              <table className="atable"><tbody>
                {d.recent.map(l => (
                  <tr key={l.id} className="click" onClick={() => go(`/admin/leads?id=${l.id}`)}>
                    <td><A className="linkbtn" href={`/admin/leads?id=${l.id}`} onClick={e => e.stopPropagation()}>{l.name}</A><small>{l.course ?? (l.topic || KIND_TOPIC[l.kind])}</small></td>
                    <td className="r"><Pill tone={l.status}>{ST[l.status]}</Pill><small>{ago(l.created_at)}</small></td>
                  </tr>
                ))}
              </tbody></table>
            ) : <Empty title="Заявок пока нет">Новые заявки с сайта появятся здесь.</Empty>}
          </section>
        ) : null}
      </div>
    </div>
  );
}
