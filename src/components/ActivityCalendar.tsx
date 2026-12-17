import { useEffect, useRef, useState } from 'react';
import { fmtHours, fmtDate } from '../lib/format';
import { activity, daysIn } from '../shared/activity';
import { MONTH_NAMES, monthRange } from '../shared/stats';
import { Section } from './primitives';
import type { Season } from './Season';

const level = (m: number) => m >= 120 ? 4 : m >= 60 ? 3 : m >= 30 ? 2 : 1;
const monthLabel = (key: string) => `${MONTH_NAMES[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

export function ActivityCalendar({ season, stats }: { season: Season; stats: ReturnType<typeof activity> }) {
  const { daily, busiest } = stats;
  const { range, today } = season;
  const [detail, setDetail] = useState('');
  const scroll = useRef<HTMLDivElement>(null);
  const dates = [...daily.keys(), today].sort();
  const first = dates[0];
  const last = dates[dates.length - 1];
  const from = range?.from ?? monthRange(first.slice(0, 7)).from;
  const to = range?.to ?? monthRange(last.slice(0, 7)).to;
  const days = daysIn({ from, to });
  const offset = (new Date(from).getUTCDay() + 6) % 7;
  const weeks = Math.ceil((days.length + offset) / 7);

  useEffect(() => {
    const el = scroll.current;
    if (el) {
      const last = el.querySelector('a:last-of-type');
      el.scrollLeft = last instanceof HTMLElement ? last.offsetLeft - el.clientWidth + 60 : 0;
    }
    setDetail('');
  }, [from, to]);

  return (
    <Section title="Flying activity" action={
      <span className="muted">{daily.size} flying {daily.size === 1 ? 'day' : 'days'}
        {busiest && <> · Most airtime in {monthLabel(busiest[0])} · {fmtHours(busiest[1])}</>}
      </span>
    }>
      <div className="calendar">
        <div className="weekdays mono" aria-hidden="true"><span>Mon</span><span>Wed</span><span>Fri</span><span>Sun</span></div>
        <div className="calendar-scroll" ref={scroll}>
          <div className="calendar-grid" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(var(--cell-width, 14px), 1fr))` }}>
            {days.map((day, index) => {
              const col = 1 + Math.floor((index + offset) / 7);
              const style = { gridColumn: col, gridRow: (index + offset) % 7 + 2 };
              const item = daily.get(day);
              const label = day.endsWith('-01') && (
                <span key={day + '-month'} className="calendar-month mono" style={{ gridColumn: col, gridRow: 1 }}>
                  {MONTH_NAMES[Number(day.slice(5, 7)) - 1]}{day.endsWith('01-01') || !index ? ' ’' + day.slice(2, 4) : ''}
                </span>
              );
              if (!item) return [label, <span key={day} className={day > today ? 'future' : 'rest'} style={style} />];
              const sites = [...new Set(item.flights.map(f => f.site?.name ?? 'Unknown site'))];
              const n = item.flights.length;
              const info = `${fmtDate(day)} · ${sites.join(', ')} · ${n} ${n === 1 ? 'flight' : 'flights'} · ${fmtHours(item.minutes)}`;
              return [label, <a key={day} className={`heat heat-${level(item.minutes)}`} style={style}
                href={`#/flights?from=${day}&to=${day}`} aria-label={info}
                onMouseEnter={() => setDetail(info)} onFocus={() => setDetail(info)}
                onMouseLeave={() => setDetail('')} onBlur={() => setDetail('')} />];
            })}
          </div>
        </div>
      </div>
      <div className="heat-footer muted">
        <span>{detail || 'Select a flying day to see its flights.'}</span>
        <span className="heat-key">
          {['<30m', '30m+', '1h+', '2h+'].map((label, i) =>
            <span key={label}><i className={`heat-${i+1}`} />{label}</span>)}
        </span>
      </div>
    </Section>
  );
}
