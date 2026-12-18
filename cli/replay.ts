import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import type { Flight } from '../src/shared/types';
import type { TrackRow } from '../src/shared/replay';
import { parseIgc, type ParsedFix } from './igc';
import { nearbyWaypoints, readWaypoints } from './waypoints';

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
  const waypointIds: string[] = [];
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
      const fileName = Date.parse(id) + '.json';
      assets.set('tracks/' + fileName, JSON.stringify(rows));
      const nearby = nearbyWaypoints(waypoints, rows);
      if (nearby.length) {
        assets.set('waypoints/' + fileName, JSON.stringify(nearby));
        waypointIds.push(id);
      }
      available.push(id);
    } catch (error) {
      console.warn('Skipping replay for', file, error);
    }
  }

  // Serve the prebuilt ESM module, workers and assets outside the main Vite bundle.
  const cesium = 'node_modules/cesium/Build/Cesium';
  return {
    name: 'flight-replay',
    config: () => ({ define: {
      __REPLAY_IDS__: JSON.stringify(available),
      __WAYPOINT_IDS__: JSON.stringify(waypointIds),
    } }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        const asset = assets.get(url.slice(1));
        if (asset) {
          res.setHeader('Content-Type', 'application/json');
          res.end(asset);
          return;
        }
        if (url.startsWith('/cesium/')) req.url = '/' + cesium + url.slice('/cesium'.length);
        next();
      });
    },
    generateBundle() {
      for (const [fileName, source] of assets) this.emitFile({ type: 'asset', fileName, source });
    },
    writeBundle({ dir }) {
      if (!dir) return;
      for (const name of ['index.js', 'Assets', 'Widgets', 'Workers', 'ThirdParty']) {
        fs.cpSync(path.join(cesium, name), path.join(dir, 'cesium', name), { recursive: true });
      }
    },
  };
}
