// Build-time site resolution. The bundled launch index stays out of the SPA.
import { readFileSync } from 'node:fs';
import { haversineKm, matchSite, SITE_MATCH_RADIUS_M } from '../src/shared/domain';
import type { Flight, Site } from '../src/shared/types';
import type { ParsedFlight } from './igc';

interface Launch {
  id: number;
  lat: number;
  lon: number;
}

interface Destination extends Launch {
  name: string;
  countryCode: string;
  sourceSites?: Launch[];
}

function loadLaunchIndex(): Site[] {
  const destinations: Destination[] = JSON.parse(readFileSync(new URL('./destinations.json', import.meta.url), 'utf8'));
  const ids = new Set<number>();
  const rows = destinations.flatMap((destination) => {
    // Some destinations group several physically separate launches.
    return (destination.sourceSites ?? [destination]).map(({ id, lat, lon }) => {
      const { name, countryCode } = destination;
      if (!Number.isSafeInteger(id) || ids.has(id) || !name?.trim() || !countryCode ||
          !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
        throw new Error(`Invalid or duplicate pgplanner launch ${id}`);
      }
      ids.add(id);
      return {
        id: `pgplanner-${id}`, name: name.trim(), country: countryCode, lat, lon,
        timeWindows: [], notes: 'pgplanner launch catalog (XC Atlas)',
      };
    });
  });
  if (!rows.length) throw new Error('Empty pgplanner catalog');
  return rows;
}

const launchIndex = loadLaunchIndex();

// These launches host SIV courses. Match the site name regardless of whether
// it came from an IGC header, pgplanner, ParaglidingEarth or a previous import.
export function isSivSite(site: Pick<Site, 'name' | 'lat' | 'lon'>): boolean {
  const name = site.name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
  if (/\b(let ?fly(?: ?hq)?|lake berryessa|berryessa lake)\b/.test(name)) return true;
  if (/\b(olu ?deniz|baba ?dag)\b/.test(name)) return true;
  if (/\b(lake garda|lago di garda|gardasee|malcesine)\b/.test(name)) return true;
  if (/\b(lake idro|lago d idro|lago di idro|idroland)\b/.test(name)) return true;
  if (/\b(gerlitzen(?:alpe)?|ossiacher see|lake ossiach)\b/.test(name)) return true;
  if (/\b(lake annecy|lac d annecy)\b/.test(name)) return true;

  // Disambiguate names also used by launches away from the training lakes.
  return (/\bmonte baldo\b/.test(name) && haversineKm(site.lat, site.lon, 45.775, 10.863) < 3)
    || (/\bmonte alpo\b/.test(name) && haversineKm(site.lat, site.lon, 45.810, 10.576) < 3)
    || (/\bforclaz\b/.test(name) && haversineKm(site.lat, site.lon, 45.814, 6.247) < 3);
}

type Takeoff = Pick<Flight, 'takeoffLat' | 'takeoffLon' | 'siteId'>;

/** Keep historical IDs unless a distant automatic
 * match conflicts with a recorded launch. Some loggers append a launch variant
 * after a colon, e.g. "Babadag (Oludeniz): 1200". */
export function localSite(
  flight: Takeoff,
  hint: ParsedFlight['siteHint'],
  catalog: Map<string, Site>,
  history: Takeoff[] = [],
): Site | null {
  const { takeoffLat: lat, takeoffLon: lon, siteId } = flight;
  const agrees = (site: Site) => {
    const name = site.name.toLowerCase();
    const recorded = hint?.name.toLowerCase();
    return !recorded || recorded === name || recorded.startsWith(name + ':');
  };
  const prior = siteId ? catalog.get(siteId) : undefined;
  if (prior) {
    const distantLookup = prior.id.startsWith('lookup-') &&
      haversineKm(lat, lon, prior.lat, prior.lon) * 1000 > SITE_MATCH_RADIUS_M;
    if (!distantLookup || agrees(prior)) return prior;
  }

  const cached = [...catalog.values()].filter(agrees);
  if (!hint) {
    // A launch can be far from the site's reference pin (e.g. a tow site).
    // Only reuse a repeat takeoff if nearby historical fixes agree on one site.
    const repeatSites = new Set<string>();
    for (const past of history) {
      if (past.siteId && catalog.has(past.siteId) &&
          haversineKm(lat, lon, past.takeoffLat, past.takeoffLon) <= 0.1) {
        repeatSites.add(past.siteId);
      }
    }
    if (repeatSites.size === 1) return catalog.get([...repeatSites][0]) ?? null;
    // Compare the nearest saved pin with the planner index. Keep a saved ID
    // when both pins identify the same launch.
    const nearby = matchSite(lat, lon, cached);
    const planner = matchSite(lat, lon, launchIndex);
    if (!nearby) return planner;
    if (!planner || planner.name.toLowerCase() === nearby.name.toLowerCase()) return nearby;
    return matchSite(lat, lon, [nearby, planner]);
  }

  const nearby = matchSite(lat, lon, cached);
  if (nearby) return nearby;
  return {
    id: `igc-${hint.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${lat.toFixed(4)}-${lon.toFixed(4)}`,
    name: hint.name,
    country: hint.country,
    lat, lon,
    notes: 'IGC site header and first valid fix',
    timeWindows: [],
  };
}

interface SiteLookupResult {
  name: string;
  lat?: number;
  lon?: number;
  distanceKm?: number;
  countryCode?: string;
  source?: string;
  sourceUrl?: string;
  supportsThermals?: boolean;
  supportsSoaring?: boolean;
  supportsWinch?: boolean;
  apiDetails?: Record<string, unknown>;
}

interface SiteCandidate extends SiteLookupResult {
  lat: number;
  lon: number;
}

const lookupCache = new Map<string, SiteLookupResult | null>();

function key(lat: number, lon: number): string {
  return `${lat},${lon}`;
}

type GeoJsonFeature = {
  type: 'Feature';
  geometry?: { type?: string; coordinates?: unknown };
  properties?: Record<string, unknown>;
};

type GeoJsonResponse = { type?: string; features?: GeoJsonFeature[] };

function pickString(obj: Record<string, unknown> | undefined, keys: string[]): string | undefined {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}

function pickBool(obj: Record<string, unknown> | undefined, keys: string[]): boolean | undefined {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v === 1;
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      if (s === '1' || s === 'true' || s === 'yes') return true;
      if (s === '0' || s === 'false' || s === 'no') return false;
    }
  }
  return undefined;
}

function parseParaglidingEarthGeoJson(data: GeoJsonResponse): SiteCandidate[] {
  const out: SiteCandidate[] = [];
  for (const f of data.features ?? []) {
    const coords = f.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const props = f.properties;
    const name = pickString(props, ['name', 'site', 'site_name', 'takeoff_name', 'title']);
    if (!name || /^unknown( site)?$/i.test(name)) continue;
    const sourceUrl = pickString(props, ['pge_link', 'link', 'url']);
    const countryCode = pickString(props, ['countryCode', 'country', 'iso']);
    out.push({
      name,
      lat,
      lon,
      countryCode,
      source: 'ParaglidingEarth',
      sourceUrl,
      supportsThermals: pickBool(props, ['thermals']),
      supportsSoaring: pickBool(props, ['soaring']),
      supportsWinch: pickBool(props, ['winch']),
      apiDetails: props ?? {},
    });
  }
  return out;
}

/**
 * Query ParaglidingEarth GeoJSON API for nearby sites and return closest known launch.
 * Never throws; returns null on lookup failure or no result.
 */
export async function lookupNearestParaglidingSite(
  lat: number,
  lon: number,
): Promise<SiteLookupResult | null> {
  const k = key(lat, lon);
  if (lookupCache.has(k)) return lookupCache.get(k) ?? null;

  try {
    const url = new URL('https://www.paraglidingearth.com/api/geojson/getAroundLatLngSites.php');
    url.search = new URLSearchParams({
      lat: String(lat), lng: String(lon), distance: '1', limit: '10', style: 'detailled',
    }).toString();
    const res = await fetch(url, {
      headers: { 'User-Agent': 'pglogstats/0.3' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json() as GeoJsonResponse;
    if (!Array.isArray(data.features)) throw new Error('Unexpected GeoJSON response');
    const candidates = parseParaglidingEarthGeoJson(data)
      .map((site) => ({ ...site, distanceKm: haversineKm(lat, lon, site.lat, site.lon) }))
      .filter((site) => site.distanceKm * 1000 <= SITE_MATCH_RADIUS_M)
      .sort((a, b) => a.distanceKm - b.distanceKm);
    const nearest = candidates[0] ?? null;
    lookupCache.set(k, nearest);
    return nearest;
  } catch (error) {
    console.warn(`ParaglidingEarth lookup failed (${String(error)}). Will retry on the next import.`);
    lookupCache.set(k, null);
    return null;
  }
}
