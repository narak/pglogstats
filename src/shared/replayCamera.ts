import { segment, type TrackPoint } from './replay';
import { clamp } from './visualTrack';

export const rad = Math.PI / 180;
export const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const ease = (seconds: number, tau: number) => 1 - Math.exp(-seconds / tau);
export const followRange = (speed: number) => clamp(1000 * Math.sqrt(speed / 4), 800, 4000);

// Average course over a wider interval at high speed. If the glider is
// circling or nearly stationary, retain the last reliable bearing.
export function course(points: TrackPoint[], t: number, speed: number, fallback: number) {
  const horizon = clamp(speed * 0.7, 4, 35);
  const a = points[segment(points, t - horizon)];
  const b = points[segment(points, t + horizon) + 1];
  const x = (b.lng - a.lng) * Math.cos(a.lat * rad), y = b.lat - a.lat;
  const net = Math.hypot(x, y) * 111195;
  if (net < 7 || net < (b.distance - a.distance) * 0.65) return fallback;
  return Math.atan2(x, y);
}
