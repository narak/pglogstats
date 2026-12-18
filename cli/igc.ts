// IGC parsing. Ported and adapted from the original igccli analyzer.
// Produces the per-flight metrics described in requirements §3.2.

import { DEFAULT_WINDOW, RATE_WINDOWS, type RateWindow, type VerticalRates } from '../src/shared/types';
import { haversineKm } from '../src/shared/domain';

export interface ParsedFix {
  seconds: number; // Seconds since midnight UTC on the log date. Can exceed 86400.
  lat: number;
  lon: number;
  altGps: number | null;
  altBaro: number | null;
}

export interface ParsedFlight {
  date: string | null;
  gliderHint: string | null;
  siteHint: { name: string; country?: string } | null;
  takeoffTime: string;
  landingTime: string;
  durationMinutes: number;
  takeoffLat: number;
  takeoffLon: number;
  maxAltitudeAmsl: number;
  maxClimbRate: number | null;
  maxSinkRate: number | null;
  additionalRates: Partial<Record<RateWindow, VerticalRates | null>>;
  radialDistanceKm: number;
  longestXcKm: number;
  totalDistanceKm: number;
  fixes: ParsedFix[];
  fixCount: number;
  rejectedFixTimes: string[];
}

export class IgcParseError extends Error {}

function parseHeaderValue(line: string): string | null {
  const idx = line.indexOf(':');
  if (idx === -1) return null;
  const v = line.slice(idx + 1).trim();
  return v || null;
}

function parseSite(line: string): ParsedFlight['siteHint'] {
  const value = parseHeaderValue(line);
  if (!value) return null;
  const suffix = value.match(/,\s*([a-z]{2})$/i);
  const name = value.slice(0, suffix?.index).trim();
  if (!name || /^(unknown( site)?|n\/a|none|-)$/i.test(name)) return null;
  return { name, country: suffix?.[1].toUpperCase() };
}

function parseDate(line: string): string | null {
  const m = line.match(/(\d{2})(\d{2})(\d{2})/);
  if (!m) return null;
  const [, dd, mm, yy] = m;
  const year = parseInt(yy, 10) < 70 ? 2000 + parseInt(yy, 10) : 1900 + parseInt(yy, 10);
  return `${year}-${mm}-${dd}`;
}

function parseDMM(str: string, hem: string): number {
  const isLon = str.length === 8;
  const degLen = isLon ? 3 : 2;
  const deg = parseInt(str.slice(0, degLen), 10);
  const min = parseInt(str.slice(degLen, degLen + 2), 10);
  const minFrac = parseInt(str.slice(degLen + 2), 10);
  const divisor = Math.pow(10, str.length - degLen - 2);
  let val = deg + (min + minFrac / divisor) / 60;
  if (hem === 'S' || hem === 'W') val = -val;
  return val;
}

interface RawFix {
  hh: number;
  mm: number;
  ss: number;
  lat: number;
  lon: number;
  altGps: number | null;
  altBaro: number | null;
}

function parseBRecord(line: string): RawFix | null {
  if (line.length < 35) return null;
  const validity = line[24];
  if (validity === 'V') return null; // GPS fix flagged invalid
  const hh = parseInt(line.slice(1, 3), 10);
  const mm = parseInt(line.slice(3, 5), 10);
  const ss = parseInt(line.slice(5, 7), 10);
  const lat = parseDMM(line.slice(7, 14), line[14]);
  const lon = parseDMM(line.slice(15, 23), line[23]);
  if (Number.isNaN(lat) || Number.isNaN(lon)) return null;
  const altBaro = parseInt(line.slice(25, 30), 10);
  const altGps = parseInt(line.slice(30, 35), 10);
  return {
    hh,
    mm,
    ss,
    lat,
    lon,
    altBaro: Number.isNaN(altBaro) ? null : altBaro,
    altGps: Number.isNaN(altGps) ? null : altGps,
  };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function isoUtcFromDateSeconds(date: string, secondsFromStart: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const utcMs = Date.UTC(year, month - 1, day, 0, 0, 0) + secondsFromStart * 1000;
  return new Date(utcMs).toISOString().slice(0, 19) + 'Z';
}

// Conservative out-and-back test. Compare original neighbours so removing a
// sample cannot cause a cascade. Never infer a spike from a high rate alone.
function isIsolatedSpike(before: ParsedFix, point: ParsedFix, after: ParsedFix): boolean {
  const dtIn = point.seconds - before.seconds;
  const dtOut = after.seconds - point.seconds;
  if (dtIn <= 0 || dtOut <= 0 || dtIn > 15 || dtOut > 15) return false;

  const isExcursion = (out: number, back: number, net: number) => {
    const shorter = Math.min(out, back);
    return shorter >= 50 && net <= Math.min(20, shorter * 0.2)
      && Math.max(out / dtIn, back / dtOut) >= 40;
  };
  const metres = (a: ParsedFix, b: ParsedFix) => haversineKm(a.lat, a.lon, b.lat, b.lon) * 1000;
  const out = metres(before, point);
  if (out >= 50 && isExcursion(out, metres(point, after), metres(before, after))) return true;

  const a = before.altGps ?? before.altBaro;
  const b = point.altGps ?? point.altBaro;
  const c = after.altGps ?? after.altBaro;
  if (a == null || b == null || c == null) return false;
  return isExcursion(Math.abs(b - a), Math.abs(c - b), Math.abs(c - a));
}

/** Each start uses the first fix at least windowSeconds later. Both indices
 * advance monotonically, so each window takes one pass even on dense tracks. */
export function climbRates(fixes: ParsedFix[], windowSeconds: RateWindow): VerticalRates | null {
  let climb = 0;
  let sink = 0;
  let found = false;
  let end = 0;
  for (const start of fixes) {
    const a0 = start.altGps ?? start.altBaro;
    if (a0 == null) continue;
    while (end < fixes.length && fixes[end].seconds - start.seconds < windowSeconds) end++;
    if (end === fixes.length) break;
    const finish = fixes[end];
    const a1 = finish.altGps ?? finish.altBaro;
    if (a1 == null) continue;
    const rate = (a1 - a0) / (finish.seconds - start.seconds);
    climb = Math.max(climb, rate);
    sink = Math.min(sink, rate);
    found = true;
  }
  return found ? { climb: Math.round(climb * 100) / 100, sink: Math.round(sink * 100) / 100 } : null;
}

export function parseIgc(content: string): ParsedFlight {
  const lines = content.split(/\r?\n/);
  let date: string | null = null;
  let siteHint: ParsedFlight['siteHint'] = null;
  let gliderType: string | null = null;
  let gliderId: string | null = null;
  const raw: RawFix[] = [];

  // H records describe the flight. Each valid B record adds one timed GPS
  // position, called a fix, to the track used by both statistics and replay.
  for (const line of lines) {
    if (!line) continue;
    const u = line.toUpperCase();
    if (line[0] === 'H') {
      if (u.startsWith('HFDTE') || u.startsWith('HPDTE')) date = parseDate(line);
      else if (u.startsWith('HFSIT') || u.startsWith('HPSIT')) siteHint = parseSite(line) ?? siteHint;
      else if (u.startsWith('HFGTY') || u.startsWith('HPGTY')) gliderType = parseHeaderValue(line);
      else if (u.startsWith('HFGID') || u.startsWith('HPGID')) gliderId = parseHeaderValue(line);
    } else if (line[0] === 'B') {
      const fix = parseBRecord(line);
      if (fix) raw.push(fix);
    }
  }

  if (raw.length < 2) {
    throw new IgcParseError('no valid B records');
  }

  // Build absolute-seconds fixes (handle midnight crossover).
  const timed: ParsedFix[] = [];
  let prevSecOfDay = raw[0].hh * 3600 + raw[0].mm * 60 + raw[0].ss;
  let dayOffset = 0;
  for (const r of raw) {
    let secOfDay = r.hh * 3600 + r.mm * 60 + r.ss;
    if (secOfDay < prevSecOfDay) dayOffset += 86400;
    prevSecOfDay = secOfDay;
    timed.push({
      seconds: secOfDay + dayOffset,
      lat: r.lat,
      lon: r.lon,
      altGps: r.altGps,
      altBaro: r.altBaro,
    });
  }

  const rejectedFixTimes: string[] = [];
  const fixes = timed.filter((point, i) => {
    if (i === 0 || i === timed.length - 1 || !isIsolatedSpike(timed[i - 1], point, timed[i + 1])) {
      return true;
    }
    const { hh, mm, ss } = raw[i];
    rejectedFixTimes.push(`${pad(hh)}:${pad(mm)}:${pad(ss)}`);
    return false;
  });
  const first = fixes[0];
  const last = fixes[fixes.length - 1];
  const durationMinutes = Math.round(((last.seconds - first.seconds) / 60) * 10) / 10;

  const alts = fixes
    .map((f) => f.altGps ?? f.altBaro)
    .filter((a): a is number => a != null && !Number.isNaN(a));
  const maxAltitudeAmsl = alts.length ? Math.max(...alts) : 0;

  // Save the extremes for each window so changing the lift setting in the
  // flight list doesn't require downloading every track. The replay computes
  // the full curve for just the selected flight in src/shared/replay.ts.
  const rates = climbRates(fixes, DEFAULT_WINDOW);
  const additionalRates: ParsedFlight['additionalRates'] = {};
  for (const seconds of RATE_WINDOWS) {
    if (seconds !== DEFAULT_WINDOW) additionalRates[seconds] = climbRates(fixes, seconds);
  }

  // A flight can return to launch after a long trip. Radial distance measures
  // the farthest point from launch. Total sums the legs. XC joins the endpoints.
  let radialDistanceKm = 0;
  let totalDistanceKm = 0;
  for (let i = 0; i < fixes.length; i++) {
    const f = fixes[i];
    const d = haversineKm(first.lat, first.lon, f.lat, f.lon);
    if (d > radialDistanceKm) radialDistanceKm = d;
    if (i > 0) totalDistanceKm += haversineKm(fixes[i - 1].lat, fixes[i - 1].lon, f.lat, f.lon);
  }
  const longestXcKm = haversineKm(first.lat, first.lon, last.lat, last.lon);

  const gliderHint = [gliderType, gliderId].filter(Boolean).join(' ').trim() || null;

  const round = (n: number, p = 2) => Math.round(n * 10 ** p) / 10 ** p;
  const takeoffTime = date
    ? isoUtcFromDateSeconds(date, first.seconds)
    : `${pad(raw[0].hh)}:${pad(raw[0].mm)}:${pad(raw[0].ss)}`;
  const landingTime = date
    ? isoUtcFromDateSeconds(date, last.seconds)
    : `${pad(raw[raw.length - 1].hh)}:${pad(raw[raw.length - 1].mm)}:${pad(raw[raw.length - 1].ss)}`;

  return {
    date,
    gliderHint,
    siteHint,
    takeoffTime,
    landingTime,
    durationMinutes,
    takeoffLat: round(first.lat, 6),
    takeoffLon: round(first.lon, 6),
    maxAltitudeAmsl,
    maxClimbRate: rates?.climb ?? null,
    maxSinkRate: rates?.sink ?? null,
    additionalRates,
    radialDistanceKm: round(radialDistanceKm, 2),
    longestXcKm: round(longestXcKm, 2),
    totalDistanceKm: round(totalDistanceKm, 2),
    fixes,
    fixCount: fixes.length,
    rejectedFixTimes,
  };
}
