// Aggregations derived from the runtime-classified flights, consumed by the SPA views.

import { hoursFromMinutes } from './domain';
import type { DerivedFlight } from './types';

export interface LifetimeSummary {
  totalFlights: number;
  totalHours: number;
  uniqueSites: number;
}

export function lifetimeSummary(flights: DerivedFlight[]): LifetimeSummary {
  const sites = new Set<string>();
  let minutes = 0;
  for (const f of flights) {
    minutes += f.flight.durationMinutes;
    if (f.site) sites.add(f.site.id);
  }
  return {
    totalFlights: flights.length,
    totalHours: hoursFromMinutes(minutes),
    uniqueSites: sites.size,
  };
}

export interface RecordEntry {
  value: number;
  flight: DerivedFlight;
}

export interface PersonalRecords {
  longestFlight: RecordEntry | null;
  highestAltitude: RecordEntry | null;
  bestClimbRate: RecordEntry | null;
  furthestFromTakeoff: RecordEntry | null;
  strongestSink: RecordEntry | null;
  maxTotalDistance: RecordEntry | null;
}

function extremeBy(
  flights: DerivedFlight[],
  pick: (f: DerivedFlight) => number | null | undefined,
  direction: 'min' | 'max' = 'max',
): RecordEntry | null {
  let best: RecordEntry | null = null;
  for (const f of flights) {
    const value = pick(f);
    if (value == null) continue;
    if (best === null || (direction === 'max' ? value > best.value : value < best.value)) {
      best = { value, flight: f };
    }
  }
  return best;
}

export function eligibleForRecords(f: DerivedFlight): boolean {
  return !f.site?.isSiv;
}

export function personalRecords(allFlights: DerivedFlight[]): PersonalRecords {
  const flights = allFlights.filter(eligibleForRecords);
  return {
    longestFlight: extremeBy(flights, (f) => f.flight.durationMinutes),
    highestAltitude: extremeBy(flights, (f) => f.flight.maxAltitudeAmsl),
    bestClimbRate: extremeBy(flights, (f) => f.rates?.climb),
    furthestFromTakeoff: extremeBy(flights, (f) => f.flight.radialDistanceKm),
    strongestSink: extremeBy(flights, (f) => f.rates?.sink, 'min'),
    maxTotalDistance: extremeBy(flights, (f) => f.flight.totalDistanceKm),
  };
}

export interface RecentActivity {
  lastFlight: DerivedFlight | null;
  flightsThisMonth: number;
  flightsSameMonthLastYear: number;
}

export function recentActivity(
  flights: DerivedFlight[],
  now = new Date(),
): RecentActivity {
  const sorted = [...flights].sort((a, b) =>
    b.flight.id.localeCompare(a.flight.id),
  );
  const y = now.getFullYear();
  const m = now.getMonth() + 1; // 1-12
  const inMonth = (year: number) =>
    flights.filter((f) => {
      const [fy, fm] = f.day.split('-').map(Number);
      return fy === year && fm === m;
    }).length;

  return {
    lastFlight: sorted[0] ?? null,
    flightsThisMonth: inMonth(y),
    flightsSameMonthLastYear: inMonth(y - 1),
  };
}

// ── Analytics aggregations ─────────────────────────────────────────────────────

export const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function monthRange(key: string) {
  const [year, month] = key.split('-').map(Number);
  const last = new Date(year, month, 0).getDate();
  return { from: `${key}-01`, to: `${key}-${last}` };
}

export interface SiteStat {
  siteId: string;
  name: string;
  count: number;
  hours: number;
}

export function perSite(flights: DerivedFlight[]): SiteStat[] {
  const map = new Map<string, SiteStat>();
  for (const f of flights) {
    const id = f.site?.id ?? '__unmatched__';
    const name = f.site?.name?.trim() || 'Unknown site';
    let s = map.get(id);
    if (!s) {
      s = { siteId: id, name, count: 0, hours: 0 };
      map.set(id, s);
    }
    s.count += 1;
    s.hours += hoursFromMinutes(f.flight.durationMinutes);
  }
  return [...map.values()].sort((a, b) => b.hours - a.hours);
}

export interface GliderStat {
  gearId: string;
  name: string;
  hours: number;
}

export function perGlider(flights: DerivedFlight[]): GliderStat[] {
  const map = new Map<string, GliderStat>();
  for (const f of flights) {
    if (!f.gear) continue;
    let s = map.get(f.gear.id);
    if (!s) {
      s = { gearId: f.gear.id, name: f.gear.name, hours: 0 };
      map.set(f.gear.id, s);
    }
    s.hours += hoursFromMinutes(f.flight.durationMinutes);
  }
  return [...map.values()].sort((a, b) => b.hours - a.hours);
}

export function topBy(
  flights: DerivedFlight[],
  pick: (f: DerivedFlight) => number,
  limit = 10,
): DerivedFlight[] {
  return flights.filter(eligibleForRecords).sort((a, b) => pick(b) - pick(a)).slice(0, limit);
}
