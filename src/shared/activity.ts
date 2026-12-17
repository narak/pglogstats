import { eligibleForRecords, MONTH_NAMES, monthRange } from './stats';
import type { DerivedFlight } from './types';

export type Range = { from: string; to: string };

// The current calendar month and the eleven preceding it.
export function rollingPeriod(today: string) {
  return { year: Number(today.slice(0, 4)), start: Number(today.slice(5, 7)) % 12 + 1 };
}

// A season is named for the year it ends in.
export function seasonYear(day: string, start: number) {
  return Number(day.slice(0, 4)) + Number(start !== 1 && Number(day.slice(5, 7)) >= start);
}

export function seasonMonths(year: number, start: number) {
  return Array.from({ length: 12 }, (_, i) => {
    const month = (start - 1 + i) % 12;
    const y = month + 1 >= start && start !== 1 ? year - 1 : year;
    const key = `${y}-${String(month + 1).padStart(2, '0')}`;
    return { key, label: MONTH_NAMES[month], ...monthRange(key) };
  });
}

export function seasonRange(year: number, start: number): Range {
  const months = seasonMonths(year, start);
  return { from: months[0].from, to: months[11].to };
}

export function inRange(rows: DerivedFlight[], range?: Range) {
  return range ? rows.filter(f => f.day >= range.from && f.day <= range.to) : rows;
}

export function daysIn({ from, to }: Range) {
  const days: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

export function activity(rows: DerivedFlight[]) {
  const daily = new Map<string, { minutes: number; flights: DerivedFlight[] }>();
  const monthly = new Map<string, number>();
  let distance = 0;
  let tracks = 0;
  for (const row of rows) {
    const day = daily.get(row.day) ?? { minutes: 0, flights: [] };
    day.minutes += row.flight.durationMinutes;
    day.flights.push(row);
    daily.set(row.day, day);
    const month = row.day.slice(0, 7);
    monthly.set(month, (monthly.get(month) ?? 0) + row.flight.durationMinutes);
    if (row.flight.totalDistanceKm != null) {
      tracks++;
      distance += row.flight.totalDistanceKm;
    }
  }
  const busiest = [...monthly].sort((a, b) => b[1] - a[1])[0];
  return { daily, busiest, distance, tracks };
}

export function bestDay(rows: DerivedFlight[]) {
  const { daily } = activity(rows.filter(eligibleForRecords));
  return [...daily.entries()].sort((a, b) => b[1].minutes - a[1].minutes)[0] ?? null;
}

export function nextMilestone(hours: number) {
  return [100, 250, 500, 1000].find(mark => mark > hours)
    ?? (Math.floor(hours / 1000) + 1) * 1000;
}

export function durationBuckets(rows: DerivedFlight[]) {
  return [
    { label: 'Under 30 min', min: 0, max: 30 },
    { label: '30–60 min', min: 30, max: 60 },
    { label: '1–2 hours', min: 60, max: 120 },
    { label: '2+ hours', min: 120, max: Infinity },
  ].map(({ label, min, max }) => {
    const count = rows.filter(({ flight }) => flight.durationMinutes >= min && flight.durationMinutes < max).length;
    const filter: Record<string, string> = {};
    if (min) filter.durMin = String(min);
    if (isFinite(max)) filter.under = String(max);
    return { label, count, percent: rows.length ? count * 100 / rows.length : 0, filter };
  });
}

export function seasonActivity(rows: DerivedFlight[], year: number, start: number, today: string) {
  const range = seasonRange(year, start);
  const flights = inRange(rows, range);
  const { daily } = activity(flights);
  let minutes = 0;
  const cumulative = daysIn(range).map(day => {
    minutes += daily.get(day)?.minutes ?? 0;
    return { day, hours: day <= today ? minutes / 60 : null };
  });
  const months = seasonMonths(year, start).map(month => {
    const group = inRange(flights, month);
    const { daily, distance, tracks } = activity(group);
    return {
      ...month,
      hours: group.reduce((sum, f) => sum + f.flight.durationMinutes, 0) / 60,
      flights: group.length,
      days: daily.size,
      distance: group.length && !tracks ? null : distance,
      tracks,
    };
  });
  return { cumulative, months, minutes, count: flights.length };
}

// Align on month and day, keeping leap day in either series without shifting March.
export function compareSeasons(rows: DerivedFlight[], year: number, start: number, today: string) {
  const current = seasonActivity(rows, year, start, today);
  const previous = seasonActivity(rows, year - 1, start, today);
  const longer = current.cumulative.length >= previous.cumulative.length ? current : previous;
  const byDate = (series: typeof current) => new Map(series.cumulative.map(d => [d.day.slice(5), d.hours]));
  const now = byDate(current);
  const prior = byDate(previous);
  const points = longer.cumulative.map(({ day }) => {
    const key = day.slice(5);
    return { key, current: now.get(key), previous: prior.get(key) };
  });
  return { current, previous, points };
}
