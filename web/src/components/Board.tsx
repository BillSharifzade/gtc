// The departures board: upcoming course starts as a split-flap timetable (the site's signature element).
import Link from 'next/link';
import { Icon } from './Icon';
import { count, href, type Dict } from '@/lib/i18n';
import { daysTo, ddmm, weekday } from '@/lib/format';
import { codeLabel, inDays, seatLabel, whereOf } from '@/lib/ui';
import type { BoardSession, Locale, Office, Vendor } from '@/lib/types';

function Flaps({ text, small }: { text: string; small?: boolean }) {
  return (
    <span className={small ? 'flaps flaps--sm' : 'flaps'}>
      <span className="sr">{text}</span>
      {[...text].map((ch, i) =>
        /[\s.\-–]/.test(ch) ? (
          <i key={i} className="sep" aria-hidden="true">{ch}</i>
        ) : (
          <i key={i} className="fl" aria-hidden="true">{ch}</i>
        ),
      )}
    </span>
  );
}


type Props = {
  sessions: BoardSession[];
  offices: Office[];
  /** For courses without a code: the vendor's name stands in its place. */
  vendors: Vendor[];
  d: Dict;
  locale: Locale;
  today: string;
  /** Show the header row with the title and the clock. */
  head?: boolean;
  /** Total number of dates in the schedule: shows the "full schedule" link. */
  total?: number;
  /** Shuffle the flaps once when the board first appears. */
  flip?: boolean;
};

export function Board({ sessions, offices, vendors, d, locale, today, head = true, total = 0, flip = false }: Props) {
  const b = d.board;
  return (
    <div className={head ? 'board' : 'board board--flat'} data-flip={flip ? '' : undefined}>
      {head ? (
        <div className="board__head">
          <span className="live"><i />{b.title}</span>
          <span data-clock={b.today} suppressHydrationWarning />
        </div>
      ) : null}
      <div className="board__cols" aria-hidden="true">
        <span>{b.start}</span><span>{b.code}</span><span>{b.course}</span><span>{b.where}</span><span>{b.status}</span><span />
      </div>
      {sessions.length ? (
        <ol className="board__list">
          {sessions.map((s, r) => {
            const n = daysTo(s.starts_on, today), [city, mode] = whereOf(d, offices, s), [state, label] = seatLabel(d, locale, s), code = codeLabel(s.course.code, vendors.find(v => v.id === s.course.vendor_id));
            return (
              <li key={s.id} style={{ '--r': r } as React.CSSProperties}>
                <Link className="brow" href={href(locale, `/courses/${s.course.slug}?s=${s.id}`)} prefetch={false}>
                  <span className="brow__date">
                    <Flaps text={ddmm(s.starts_on)} />
                    <small className={n <= 7 ? 'soon' : undefined}>
                      {n <= 14 ? inDays(d, locale, s.starts_on, today) : `${weekday(locale, s.starts_on)} · ${b.until} ${ddmm(s.ends_on)}`}
                    </small>
                  </span>
                  <span className="brow__code"><Flaps text={code} small={code.length > 7} /></span>
                  <span className="brow__title">
                    <span className="brow__mcode" aria-hidden="true">{code}</span>
                    <b>{s.course.title}</b>
                    <small>{s.course.subtitle}</small>
                  </span>
                  <span className="brow__where">{city}<small>{mode}</small></span>
                  <span className="brow__status"><span className={`pill pill--${state}`}>{label}</span></span>
                  <Icon name="arrow-right" className="brow__go" />
                </Link>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="board__empty">{b.empty}</p>
      )}
      {total > 0 ? (
        <Link className="board__foot" href={href(locale, '/schedule')}>
          {b.all} · {count(locale, total, d.plural.date)} <Icon name="arrow-right" />
        </Link>
      ) : null}
    </div>
  );
}
