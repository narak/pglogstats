import { haversineKm } from './domain';
import type { RateWindow } from './types';

// cli/replay.ts writes seconds from the first logged fix, coordinates in
// degrees and altitude in metres. prepareTrack adds cumulative distance in metres.
export type TrackRow = [seconds: number, lat: number, lon: number, altitude: number];
export type Waypoint = { code: string; name: string; lat: number; lon: number };
export type Position = { t: number; lat: number; lng: number; alt: number };
export type TrackPoint = Position & { distance: number };
export type Track = ReturnType<typeof prepareTrack>;
export type ReplayTrack = ReturnType<typeof withLiftWindow>;
export type Sample = ReturnType<typeof sample>;
export const wrapLongitude = (deg: number) => ((deg + 540) % 360) - 180;

// Always return the left endpoint of a usable segment, even at landing.
export function segment(points: { t: number }[], t: number) {
  let lo = 0, hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].t <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

// Use the same short motion window as igcviewer to steady the instruments.
function motion(points: TrackPoint[], t: number) {
  return [points[segment(points, t - 3)], points[segment(points, t + 3) + 1]];
}

export function prepareTrack(rows: TrackRow[]) {
  if (!Array.isArray(rows) || rows.length < 2) throw new Error('Track unavailable');
  const points: TrackPoint[] = [];
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const [t, lat, lon, alt] of rows) {
    const prev = points[points.length - 1];
    if (![t, lat, lon, alt].every(Number.isFinite) || (prev && t <= prev.t)) throw new Error('Invalid fix');
    // Keep longitude continuous across the date line. A move from 179° to
    // -179° becomes 179° to 181° so interpolation takes the short route.
    const lng = prev ? prev.lng + wrapLongitude(lon - prev.lng) : lon;
    const distance = prev ? prev.distance + haversineKm(prev.lat, prev.lng, lat, lng) * 1000 : 0;
    points.push({ t, lat, lng, alt, distance });
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  const center = { lat: (north + south) / 2, lng: (east + west) / 2 };
  const span = Math.max((east - west) * Math.cos(center.lat * Math.PI / 180), north - south) * 111195;
  const start = points[0].t;
  return { points, start, duration: points[points.length - 1].t - start, center, span };
}

// Match the flight log's first fix at least one window later. Plot each
// average at the midpoint of the actual interval to align it with altitude.
export function withLiftWindow(track: Track, seconds: RateWindow) {
  const { points, start, duration } = track;
  const window = Math.min(seconds, duration);
  const lift: { t: number; climb: number }[] = [];
  // As the start moves forward, the earliest valid end can only move forward
  // too. This visits the track once even for long averaging windows.
  let end = 1;
  for (const a of points) {
    while (end < points.length && points[end].t - a.t < window) end++;
    if (end === points.length) break;
    const b = points[end];
    lift.push({ t: (a.t + b.t) / 2, climb: (b.alt - a.alt) / (b.t - a.t) });
  }
  // Hold the nearest full average at the edges instead of amplifying noise.
  lift.unshift({ t: start, climb: lift[0].climb });
  lift.push({ t: start + duration, climb: lift[lift.length - 1].climb });
  return { ...track, lift, window };
}

export function sample(track: ReplayTrack, elapsed: number) {
  const { points, start, duration } = track;
  const t = start + Math.max(0, Math.min(elapsed, duration));
  const i = segment(points, t);
  const a = points[i], b = points[i + 1];
  // Lift samples sit at window midpoints, so they have their own timestamps.
  // Find the pair around t separately for each series to keep them aligned.
  const j = segment(track.lift, t);
  const from = track.lift[j], to = track.lift[j + 1];
  const climb = from.climb + (to.climb - from.climb) * (t - from.t) / (to.t - from.t);
  const mix = (key: keyof TrackPoint) => a[key] + (b[key] - a[key]) * (t - a.t) / (b.t - a.t);
  const [before, after] = motion(points, t);
  const dx = (after.lng - before.lng) * Math.cos(track.center.lat * Math.PI / 180);
  const dy = after.lat - before.lat;
  return {
    t, lat: mix('lat'), lng: wrapLongitude(mix('lng')), alt: mix('alt'), climb,
    heading: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360,
    speed: (after.distance - before.distance) * 3.6 / (after.t - before.t),
  };
}

export function clock(seconds: number) {
  return [seconds / 3600, seconds / 60 % 60, seconds % 60]
    .map(n => String(Math.floor(n)).padStart(2, '0')).join(':');
}
