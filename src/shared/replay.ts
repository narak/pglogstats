import { haversineKm } from './domain';

export type TrackRow = [seconds: number, lat: number, lon: number, altitude: number];
export type Position = { t: number; lat: number; lng: number; alt: number };
export type TrackPoint = Position & { distance: number; climb: number };
export type Track = ReturnType<typeof prepareTrack>;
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
    const lng = prev ? prev.lng + wrapLongitude(lon - prev.lng) : lon;
    const distance = prev ? prev.distance + haversineKm(prev.lat, prev.lng, lat, lng) * 1000 : 0;
    points.push({ t, lat, lng, alt, distance, climb: 0 });
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  for (const p of points) {
    const [a, b] = motion(points, p.t);
    p.climb = (b.alt - a.alt) / (b.t - a.t);
  }
  const center = { lat: (north + south) / 2, lng: (east + west) / 2 };
  const span = Math.max((east - west) * Math.cos(center.lat * Math.PI / 180), north - south) * 111195;
  const start = points[0].t;
  return { points, start, duration: points[points.length - 1].t - start, center, span };
}

export function sample(track: Track, elapsed: number) {
  const { points, start, duration } = track;
  const t = start + Math.max(0, Math.min(elapsed, duration));
  const i = segment(points, t);
  const a = points[i], b = points[i + 1];
  const mix = (key: keyof TrackPoint) => a[key] + (b[key] - a[key]) * (t - a.t) / (b.t - a.t);
  const [before, after] = motion(points, t);
  const dx = (after.lng - before.lng) * Math.cos(track.center.lat * Math.PI / 180);
  const dy = after.lat - before.lat;
  return {
    t, lat: mix('lat'), lng: wrapLongitude(mix('lng')), alt: mix('alt'), climb: mix('climb'),
    heading: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360,
    speed: (after.distance - before.distance) * 3.6 / (after.t - before.t),
  };
}

export function clock(seconds: number) {
  return [seconds / 3600, seconds / 60 % 60, seconds % 60]
    .map(n => String(Math.floor(n)).padStart(2, '0')).join(':');
}
