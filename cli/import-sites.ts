// Refresh the build-only launch catalog from pgplanner's processed XC Atlas data.
import { readFileSync, writeFileSync } from 'node:fs';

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

const file = process.argv[2] ?? '../pgplanner/data/processed/destinations.json';
const destinations: Destination[] = JSON.parse(readFileSync(file, 'utf8'));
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
    return [id, name.trim(), countryCode, lat, lon] as const;
  });
});
if (!rows.length) throw new Error('Empty pgplanner catalog');
rows.sort((a, b) => a[0] - b[0]);
const json = rows.map((row) => JSON.stringify(row)).join(',\n');
writeFileSync(new URL('./pgplanner-sites.json', import.meta.url), `[\n${json}\n]\n`);
console.log(`Saved ${rows.length} launches from ${destinations.length} destinations.`);
