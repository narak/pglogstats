import { segment, type TrackPoint } from './replay';
import { clamp } from './visualTrack';
import { haversineKm } from './domain';

export const rad = Math.PI / 180;
// Wrap the difference so crossing north from 359° to 1° takes a 2° turn.
export const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
// Fraction of the remaining gap to close this frame. Using elapsed seconds
// gives the same easing at different frame rates.
export const ease = (seconds: number, tau: number) => 1 - Math.exp(-seconds / tau);
export const followRange = (speed: number) => clamp(1000 * Math.sqrt(speed / 4), 800, 4000);

export const chaseDefaults = {
  thresholdDegrees: 30,
  degreesPerSecond: 5,
  easingSeconds: 0.5,
  fasterCatchUp: true,
  windowSeconds: 0, // Auto scales the averaging window with playback speed.
  minimumMetres: 70,
  straightnessPercent: 65,
  panRadiusMetres: 150,
  panWindowSeconds: 60,
};
export type ChaseSettings = typeof chaseDefaults;
export const autoWindow = (speed: number) => clamp(speed * 1.4, 8, 70);
export const catchUpDegrees = 60;
export const catchUpSpeed = 30;

// Use real seconds so speeding up replay never speeds up camera turns.
export function chaseTurnRate(heading: number, bearing: number, rate: number, dt: number, settings = chaseDefaults) {
  const error = angleDelta(heading, bearing);
  // Only the accepted course can trigger catch-up. Ease the extra speed
  // back out as the camera comes around from facing the wrong way.
  const fraction = settings.fasterCatchUp
    ? clamp((Math.abs(error) / rad - catchUpDegrees) / (90 - catchUpDegrees), 0, 1) : 0;
  const boost = Math.max(0, catchUpSpeed - settings.degreesPerSecond);
  const limit = (settings.degreesPerSecond + boost * fraction ** 2 * (3 - 2 * fraction)) * rad;
  // With longer easing, start braking earlier to avoid overshooting.
  const response = Math.max(1, 4 * settings.easingSeconds);
  const desired = clamp(error / response, -limit, limit);
  return clamp(rate + (desired - rate) * ease(dt, settings.easingSeconds), -limit, limit);
}

type Point3 = { x: number; y: number; z: number };

// Sample in flight time, independent of frame rate, replay speed and GPS fix
// spacing. Symmetric weights preserve a straight glide, even near the ends.
export function panCenter(positionAt: (time: number) => Point3, t: number, halfWindow: number) {
  let x = 0, y = 0, z = 0, total = 0;
  const steps = 15;
  for (let i = 1 - steps; i < steps; i++) {
    const p = positionAt(t + i * halfWindow / steps);
    // Taper the edges so a fix entering or leaving the window has little effect.
    const weight = steps - Math.abs(i);
    x += p.x * weight;
    y += p.y * weight;
    z += p.z * weight;
    total += weight;
  }
  return { x: x / total, y: y / total, z: z / total };
}

export function panHalfWindow(points: TrackPoint[], t: number, settings = chaseDefaults) {
  if (!settings.panRadiusMetres) return 0;
  // Near takeoff or landing shrink both sides equally. An uneven window
  // would shift the center ahead of or behind a pilot on a straight glide.
  return Math.max(0, Math.min(settings.panWindowSeconds / 2, t - points[0].t, points[points.length - 1].t - t));
}

// Interpolate the window edges so the duration is independent of fix spacing.
function coursePoint(points: TrackPoint[], t: number) {
  const i = segment(points, t);
  const a = points[i], b = points[i + 1];
  const u = clamp((t - a.t) / (b.t - a.t), 0, 1);
  return {
    lat: a.lat + (b.lat - a.lat) * u,
    lng: a.lng + (b.lng - a.lng) * u,
    distance: a.distance + (b.distance - a.distance) * u,
  };
}

export function course(points: TrackPoint[], t: number, speed: number, fallback: number, settings = chaseDefaults) {
  const horizon = (settings.windowSeconds || autoWindow(speed)) / 2;
  // At low playback speeds Auto can see just a short, nearly straight arc
  // of a thermal. Check the wider context before turning with that arc.
  const context = panHalfWindow(points, t, settings) / 2;
  if (!settings.windowSeconds && context > horizon) {
    const start = coursePoint(points, t - context), end = coursePoint(points, t + context);
    const displacement = haversineKm(start.lat, start.lng, end.lat, end.lng) * 1000;
    if (displacement < (end.distance - start.distance) * settings.straightnessPercent / 100) return fallback;
  }
  const a = coursePoint(points, t - horizon);
  const b = coursePoint(points, t + horizon);
  // Compare the distance between the window's endpoints with the distance
  // flown. A full circle covers lots of ground but ends near its starting point.
  const net = haversineKm(a.lat, a.lng, b.lat, b.lng) * 1000;
  if (!net || net < settings.minimumMetres ||
      net < (b.distance - a.distance) * settings.straightnessPercent / 100) return fallback;
  // Look from the earlier fix toward the later one. Passing east first and
  // north second to atan2 gives a compass heading measured clockwise from north.
  const x = (b.lng - a.lng) * Math.cos(a.lat * rad), y = b.lat - a.lat;
  const next = Math.atan2(x, y);
  // Compare with the last accepted course, so gradual turns accumulate
  // and the camera can finish a turn even inside the threshold.
  return Math.abs(angleDelta(fallback, next)) < settings.thresholdDegrees * rad ? fallback : next;
}
