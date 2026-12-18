import { haversineKm } from './domain';
import type { Position, Waypoint } from './replay';

// The build uses this test to decide which landmarks can be published.
// The browser uses it on the selected flight, including legs far from launch.
export function nearbyWaypoints(points: Waypoint[], fixes: Pick<Position, 'lat' | 'lng'>[]) {
  const radiusKm = 10;
  let south = Infinity, north = -Infinity;
  for (const { lat } of fixes) {
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  // A degree of latitude spans at least 110 km. Skip distant landmarks
  // cheaply, then check the actual distance to each recorded fix.
  const margin = radiusKm / 110;
  return points.filter(p => p.lat >= south - margin && p.lat <= north + margin &&
    fixes.some(fix => Math.abs(p.lat - fix.lat) <= margin &&
      haversineKm(p.lat, p.lon, fix.lat, fix.lng) <= radiusKm));
}
