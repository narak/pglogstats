import fs from 'node:fs';
import path from 'node:path';
import { haversineKm } from '../src/shared/domain';
import type { TrackRow, Waypoint } from '../src/shared/replay';

export class WaypointFormatError extends Error {}

type Landmark = Waypoint & { aliases?: string[] };
const SAME_LOCATION_M = 25;
const SAME_NAME_M = 100;

function validPosition(lat: number, lon: number) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180;
}

// Some loggers export route points without either label. Use a stable
// placeholder that doesn't depend on the file name or row number.
function positionLabel(lat: number, lon: number) {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

function isUnnamed(point: Waypoint) {
  return point.name === point.code && point.code === positionLabel(point.lat, point.lon);
}

// OziExplorer 1.1 stores a short code and a longer description on each line.
// Keep just the names and WGS 84 coordinates. Replay anchors them to terrain.
export function parseWaypoints(text: string, source = 'waypoints.wpt'): Waypoint[] {
  const lines = text.trim().split(/\r?\n/);
  if (!/^OziExplorer Waypoint File Version 1\.1$/i.test(lines[0].trim()) ||
      !/^WGS\s*84$/i.test(lines[1]?.trim() ?? '')) {
    throw new WaypointFormatError(`${source} requires OziExplorer 1.1 waypoints in WGS 84`);
  }
  const points: Waypoint[] = [];
  for (let i = 4; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    // Quoted descriptions can contain commas and escaped double quotes.
    const fields = Array.from(line.matchAll(/(?:^|,)\s*(?:"((?:[^"]|"")*)"|([^,]*))/g),
      match => (match[1]?.replaceAll('""', '"') ?? match[2]).trim());
    const lat = Number(fields[2]), lon = Number(fields[3]);
    if (!fields[2] || !fields[3] || !validPosition(lat, lon)) {
      throw new WaypointFormatError(`Invalid waypoint coordinates in ${source} at line ${i + 1}`);
    }
    const code = fields[1] || fields[10] || positionLabel(lat, lon);
    points.push({ code, name: fields[10] || code, lat, lon });
  }
  if (!points.length) throw new WaypointFormatError(`No waypoints in ${source}`);
  return points;
}

function key(text: string) {
  return text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function matchWaypoint(catalog: Landmark[], point: Waypoint) {
  const names = isUnnamed(point) ? [] : [...new Set([key(point.code), key(point.name)].filter(Boolean))];
  let best: Landmark | undefined;
  let bestScore = -1, closest = Infinity;
  for (const candidate of catalog) {
    if (Math.abs(candidate.lat - point.lat) * 110_000 > SAME_NAME_M) continue;
    const metres = haversineKm(candidate.lat, candidate.lon, point.lat, point.lon) * 1000;
    if (metres > SAME_NAME_M) continue;
    const labels = [candidate.code, candidate.name, ...(candidate.aliases ?? [])].map(key);
    const score = isUnnamed(candidate) ? 0 : names.filter(name => labels.includes(name)).length;
    if (metres > SAME_LOCATION_M && !score) continue;
    // Prefer known aliases before distance. A later pin closer to a previously
    // merged row must not acquire its name when the same file is sent again.
    if (score < bestScore || (score === bestScore && metres >= closest)) continue;
    best = candidate;
    bestScore = score;
    closest = metres;
  }
  return best;
}

// Match against fixed anchors. Averaging coordinates on each upload would
// move a landmark over time and could join a chain of separate locations.
export function mergeWaypoints(catalog: Landmark[], incoming: Waypoint[]) {
  const stats = { added: 0, merged: 0, duplicates: 0 };
  for (const point of incoming) {
    const match = matchWaypoint(catalog, point);
    if (!match) {
      catalog.push({ ...point });
      stats.added++;
      continue;
    }
    // A coordinate placeholder is never an alias. Promote the first real
    // label without moving the marker, regardless of upload order.
    if (isUnnamed(point)) {
      stats.duplicates++;
      continue;
    }
    if (isUnnamed(match)) {
      match.code = point.code;
      match.name = point.name;
      stats.merged++;
      continue;
    }
    const oldName = match.name;
    if (oldName === match.code && point.name !== point.code) match.name = point.name;
    const names = new Set([match.code, match.name, ...(match.aliases ?? [])].map(key));
    const oldSize = names.size;
    for (const value of [point.code, point.name]) {
      const normalized = key(value);
      if (!normalized || names.has(normalized)) continue;
      (match.aliases ??= []).push(value);
      names.add(normalized);
    }
    if (oldName !== match.name || names.size !== oldSize) stats.merged++;
    else stats.duplicates++;
  }
  return stats;
}

function loadCatalog(dir: string) {
  const file = path.join(dir, 'catalog.json');
  const previous = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  const entries: Landmark[] = previous === undefined ? [] : JSON.parse(previous);
  if (!Array.isArray(entries) || entries.some(p => !p || typeof p.code !== 'string' || !p.code ||
      typeof p.name !== 'string' || !p.name || !validPosition(p.lat, p.lon) ||
      (p.aliases !== undefined && (!Array.isArray(p.aliases) || p.aliases.some(a => typeof a !== 'string'))))) {
    throw new Error(`Invalid waypoint catalog at ${file}`);
  }
  if (!fs.existsSync(dir)) return { file, entries, previous };
  for (const file of fs.readdirSync(dir).sort()) {
    if (!/\.wpt$/i.test(file)) continue;
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    try {
      mergeWaypoints(entries, parseWaypoints(text, file));
    } catch (err) {
      if (!(err instanceof WaypointFormatError)) throw err;
      console.warn(`Skipping ${file}. ${err.message}`);
    }
  }
  return { file, entries, previous };
}

export function updateWaypointCatalog(dir: string, incoming: Waypoint[] = []) {
  const { file, entries, previous } = loadCatalog(dir);
  const stats = mergeWaypoints(entries, incoming);
  const next = JSON.stringify(entries, null, 2) + '\n';
  if (previous !== next) {
    fs.mkdirSync(dir, { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, next);
    fs.renameSync(temp, file);
  }
  return { ...stats, total: entries.length };
}

export function readWaypoints(dir: string): Waypoint[] {
  // Keep alternate labels in the catalog, outside the public replay files.
  return loadCatalog(dir).entries.map(({ code, name, lat, lon }) => ({ code, name, lat, lon }));
}

// Match the whole flight, including cross-country legs away from launch.
export function nearbyWaypoints(points: Waypoint[], rows: TrackRow[]) {
  const radiusKm = 10;
  let south = Infinity, north = -Infinity;
  for (const [, lat] of rows) {
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  const margin = radiusKm / 110;
  return points.filter(p => p.lat >= south - margin && p.lat <= north + margin &&
    rows.some(([, lat, lon]) => haversineKm(p.lat, p.lon, lat, lon) <= radiusKm));
}
