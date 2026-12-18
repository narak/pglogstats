import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import type { Flight } from '../src/shared/types';
import type { TrackRow, Waypoint } from '../src/shared/replay';
import { nearbyWaypoints } from '../src/shared/waypoints';
import { parseIgc, type ParsedFix } from './igc';
import { readWaypoints } from './waypoints';

// Convert the logger's UTC clock to seconds from the first fix. Keep the
// actual time gaps when skipping a fix so playback stays aligned with the log.
export function trackRows(fixes: ParsedFix[]): TrackRow[] {
  const rows: TrackRow[] = [];
  for (const fix of fixes) {
    const alt = fix.altGps ?? fix.altBaro;
    const t = fix.seconds - fixes[0].seconds;
    if (alt == null || !Number.isFinite(t) || Math.abs(fix.lat) > 90 || Math.abs(fix.lon) > 180) continue;
    if (rows.length && t <= rows[rows.length - 1][0]) continue;
    rows.push([t, +fix.lat.toFixed(6), +fix.lon.toFixed(6), alt]);
  }
  return rows;
}

// Only expose tracks that match a published summary, never IGC headers or raw files.
export function replayAssets(): Plugin {
  const assets = new Map<string, string>();
  const available: string[] = [];
  const waypoints = readWaypoints('waypoints');
  const published = new Set<Waypoint>();
  const dir = process.env.IGC_DIR || 'igc';
  const flights: Flight[] = JSON.parse(fs.readFileSync('public/data/flights.json', 'utf8'));
  const sources = new Map(flights.map(f => [f.id, f.sourceFileName]));
  const files = fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }) : [];
  for (const file of files) {
    if (!/\.igc$/i.test(file)) continue;
    try {
      const parsed = parseIgc(fs.readFileSync(path.join(dir, file), 'utf8'));
      const id = parsed.takeoffTime;
      if (sources.get(id) !== path.basename(file)) continue;
      const rows = trackRows(parsed.fixes);
      if (rows.length < 2) continue;
      // useTrack converts the flight ID (UTC takeoff time) to this filename.
      const fileName = Date.parse(id) + '.json';
      assets.set('tracks/' + fileName, JSON.stringify(rows));
      // Once a landmark matches any published flight, later flights can skip it.
      const remaining = waypoints.filter(point => !published.has(point));
      const fixes = rows.map(([, lat, lng]) => ({ lat, lng }));
      for (const point of nearbyWaypoints(remaining, fixes)) published.add(point);
      available.push(id);
    } catch (error) {
      console.warn('Skipping replay for', file, error);
    }
  }
  // Preserve catalog order across builds regardless of how files were listed.
  assets.set('waypoints.json', JSON.stringify(waypoints.filter(p => published.has(p))));

  return {
    name: 'flight-replay',
    // FlightLog uses these IDs to offer replay only when a track exists.
    config: () => ({ define: {
      __REPLAY_IDS__: JSON.stringify(available),
    } }),
    // Serve the same URLs in both environments. During development the files
    // live in memory. generateBundle writes them to disk for Pages.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        const asset = assets.get(url.slice(1));
        if (asset) {
          res.setHeader('Content-Type', 'application/json');
          res.end(asset);
          return;
        }
        next();
      });
    },
    generateBundle() {
      for (const [fileName, source] of assets) this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
