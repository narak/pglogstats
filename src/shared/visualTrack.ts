import { haversineKm } from './domain';
import { segment, type TrackPoint, type Position } from './replay';

export const MAX_VERTICES = 40000;
export const SECTION_SIZE = 120;
export const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

// Reserve a shared endpoint for each pair of adjacent sections.
export function displayFixes(points: TrackPoint[]) {
  const limit = Math.floor((MAX_VERTICES - 1) * SECTION_SIZE / (SECTION_SIZE + 1));
  if (points.length <= limit) return points;
  return Array.from({ length: limit }, (_, i) => points[Math.round(i * (points.length - 1) / (limit - 1))]);
}

// Alternating small turns on a short leg are typical of GPS noise. Leave
// sustained turns, gaps, stops, timestamps and recorded altitudes alone.
export function smoothTrack(points: TrackPoint[]) {
  const turns = points.map((b, i) => {
    const a = points[i - 1], c = points[i + 1];
    if (!a || !c) return 0;
    const k = Math.cos(b.lat * Math.PI / 180);
    const x = (b.lng - a.lng) * k, y = b.lat - a.lat;
    const u = (c.lng - b.lng) * k, v = c.lat - b.lat;
    return Math.atan2(x * v - y * u, x * u + y * v);
  });
  let distance = 0;
  const result: TrackPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    let { lat, lng } = b;
    if (a && c && b.t - a.t <= 10 && c.t - b.t <= 10 &&
        b.distance - a.distance > 1 && c.distance - b.distance > 1 &&
        c.distance - a.distance < 65 && Math.abs(turns[i]) < Math.PI * 0.65 &&
        (turns[i] * turns[i - 1] < 0 || turns[i] * turns[i + 1] < 0)) {
      const u = (b.t - a.t) / (c.t - a.t);
      const midLat = a.lat + (c.lat - a.lat) * u;
      const midLng = a.lng + (c.lng - a.lng) * u;
      const offset = haversineKm(lat, lng, midLat, midLng) * 1000;
      if (offset > 1.2 && offset < 25) {
        const weight = Math.min(0.85, (offset - 1.2) / 12, 12 / offset);
        lat += (midLat - lat) * weight;
        lng += (midLng - lng) * weight;
      }
    }
    const prev = result[i - 1];
    if (prev) distance += haversineKm(prev.lat, prev.lng, lat, lng) * 1000;
    result.push({ ...b, lat, lng, distance });
  }
  return result;
}

export function subdivisions(a: TrackPoint, b: TrackPoint, spacing: number) {
  const length = b.distance - a.distance;
  return spacing && b.t - a.t <= 10 && length > spacing && length <= 100
    ? Math.min(24, Math.ceil(length / spacing)) : 1;
}

// Centripetal Catmull-Rom written in Hermite form, with the time parameter
// kept linear and a 5 m limit on deviation from the recorded chord.
export function cesiumPathSamples(points: TrackPoint[], first: number, last: number, spacing: number) {
  if (!spacing) return points.slice(first, last + 1);
  function tangent(i: number, key: 'lat' | 'lng', interval: number) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    if (!a) return c[key] - b[key];
    if (!c) return b[key] - a[key];
    const l = Math.sqrt(b.distance - a.distance), r = Math.sqrt(c.distance - b.distance);
    if (l < 0.1 || r < 0.1 || l > 10 || r > 10 || b.t - a.t > 10 || c.t - b.t > 10) return 0;
    return interval * ((b[key] - a[key]) / l - (c[key] - a[key]) / (l + r) + (c[key] - b[key]) / r);
  }

  const samples: Position[] = [points[first]];
  for (let i = first; i < last; i++) {
    const a = points[i], b = points[i + 1];
    const steps = subdivisions(a, b, spacing);
    if (steps > 1) {
      const interval = Math.sqrt(b.distance - a.distance);
      const lat0 = tangent(i, 'lat', interval), lat1 = tangent(i + 1, 'lat', interval);
      const lng0 = tangent(i, 'lng', interval), lng1 = tangent(i + 1, 'lng', interval);
      const cos = Math.cos(a.lat * Math.PI / 180);
      for (let j = 1; j < steps; j++) {
        const u = j / steps, blend = u * u * (3 - 2 * u) - u;
        const start = u * (1 - u) ** 2, end = -u * u * (1 - u);
        const dy = blend * (b.lat - a.lat) + start * lat0 + end * lat1;
        const dx = blend * (b.lng - a.lng) + start * lng0 + end * lng1;
        const length = Math.hypot(dx * cos, dy) * 111195;
        const weight = length > 5 ? 5 / length : 1;
        samples.push({
          t: a.t + u * (b.t - a.t), alt: a.alt + u * (b.alt - a.alt),
          lat: a.lat + u * (b.lat - a.lat) + dy * weight,
          lng: a.lng + u * (b.lng - a.lng) + dx * weight,
        });
      }
    }
    samples.push(b);
  }
  return samples;
}

export type Floor = { t: number; height: number }[];

// Raise only the drawing. Ease both sides of each correction at 1 m/s
// so a single terrain sample cannot introduce a vertical step.
export function aboveTerrain(points: TrackPoint[], floor: Floor) {
  if (floor.length < 2) return points;
  const lift = points.map(p => {
    const i = segment(floor, p.t);
    const a = floor[i], b = floor[i + 1];
    if (p.t < a.t || p.t > b.t) return 0;
    const height = a.height + (b.height - a.height) * (p.t - a.t) / (b.t - a.t);
    return Math.max(0, height + 5 - p.alt);
  });
  // Here lift is the extra height in metres needed to clear the terrain.
  // The forward pass eases back down after a ridge. The backward pass starts
  // the rise before the ridge so the line stays continuous on both sides.
  for (let i = 1; i < points.length; i++) {
    lift[i] = Math.max(lift[i], lift[i - 1] - (points[i].t - points[i - 1].t));
  }
  for (let i = points.length - 2; i >= 0; i--) {
    lift[i] = Math.max(lift[i], lift[i + 1] - (points[i + 1].t - points[i].t));
  }
  return points.map((p, i) => lift[i] ? { ...p, alt: p.alt + lift[i] } : p);
}
