import { useState } from 'react';
import { inRange, rollingPeriod, seasonRange, seasonYear } from '../shared/activity';
import { localDay } from '../shared/domain';
import { MONTH_NAMES } from '../shared/stats';
import type { DerivedFlight } from '../shared/types';

const storageKey = 'pglogstats.seasonStart';

function initialMonth() {
  try {
    const saved = Number(localStorage.getItem(storageKey));
    if (Number.isInteger(saved) && saved >= 1 && saved <= 12) return saved;
  } catch { /* Storage is optional. */ }
  return 1;
}

export function useSeason(rows: DerivedFlight[], query: URLSearchParams) {
  const [start, setStart] = useState(initialMonth);
  const today = localDay(new Date().toISOString());
  const years = [...new Set(rows.map(f => seasonYear(f.day, start)))].sort((a, b) => b - a);
  const selected = Number(query.get('year'));
  const rolling = query.get('period') === '12m';
  const year = !rolling && years.includes(selected) ? selected : null;
  const chart = rolling ? rollingPeriod(today) : { year: year ?? years[0] ?? seasonYear(today, start), start };
  const range = rolling || year ? seasonRange(chart.year, chart.start) : undefined;
  const changeMonth = (month: number) => {
    setStart(month);
    try { localStorage.setItem(storageKey, String(month)); } catch { /* In-memory preference. */ }
  };
  return { start, today, years, year, rolling, chart, range, changeMonth, rows: inRange(rows, range),
    search: rolling ? '?period=12m' : year ? `?year=${year}` : '' };
}

export type Season = ReturnType<typeof useSeason>;

export function periodLabel(year: number, start: number) {
  return `${MONTH_NAMES[start - 1]} ${start === 1 ? year : year - 1} – ${MONTH_NAMES[(start + 10) % 12]} ${year}`;
}

export function SeasonPicker({ season, path }: { season: Season; path: string }) {
  const { year, years, start, rolling, chart, changeMonth } = season;
  return (
    <div className="season-picker">
      <div className="segments" role="group" aria-label="Period">
        <a href={`#${path}`} aria-current={!season.range || undefined}>All time</a>
        <a href={`#${path}?period=12m`} aria-current={rolling || undefined}>Last 12 months</a>
        {years.map(y => (
          <a key={y} aria-current={year === y || undefined} href={`#${path}?year=${y}`}>{y}</a>
        ))}
      </div>
      {!rolling && <label>Season starts
        <select value={start} onChange={e => changeMonth(Number(e.target.value))}>
          {MONTH_NAMES.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
        </select>
      </label>}
      {(rolling || (year && start !== 1)) && <span>{periodLabel(chart.year, chart.start)}</span>}
    </div>
  );
}
