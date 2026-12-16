import type { DerivedFlight } from '../shared/types';

export const SORT_LABELS = {
  date: 'Date',
  dur: 'Duration',
  alt: 'Max altitude (AMSL)',
  track: 'Track length',
  lift: 'Max lift',
  sink: 'Max sink',
  site: 'Site',
  glider: 'Glider',
};

export type SortCol = keyof typeof SORT_LABELS;
export type Direction = 'asc' | 'desc';

const values: Record<SortCol, (f: DerivedFlight) => string | number | null | undefined> = {
  date: (f) => f.flight.takeoffTime,
  site: (f) => f.site?.name,
  dur: (f) => f.flight.durationMinutes,
  alt: (f) => f.flight.maxAltitudeAmsl,
  track: (f) => f.flight.totalDistanceKm,
  lift: (f) => f.rates?.climb,
  sink: (f) => f.rates?.sink,
  glider: (f) => f.gear?.name,
};

export function defaultDirection(col: SortCol): Direction {
  return col === 'sink' || col === 'site' || col === 'glider' ? 'asc' : 'desc';
}

export function sortFlights(flights: DerivedFlight[], col: SortCol, dir: Direction) {
  const pick = values[col];
  return [...flights].sort((a, b) => {
    const left = pick(a);
    const right = pick(b);
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    const delta = typeof left === 'number' && typeof right === 'number'
      ? left - right
      : String(left).localeCompare(String(right));
    return dir === 'asc' ? delta : -delta;
  });
}
