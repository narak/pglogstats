import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { parseIgc } from '../cli/igc';
import { isSivSite, localSite, lookupNearestParaglidingSite } from '../cli/site-lookup';
import type { Site } from '../src/shared/types';

const fix = { takeoffLat: 34.49435, takeoffLon: -119.702867, siteId: null };
const launch: Site = {
  id: 'lookup-ej', name: 'EJ Bowl', country: 'US',
  lat: 34.4944, lon: -119.703, timeWindows: [],
};

function siteHeader(header: string) {
  return parseIgc([
    'HFDTE010126', header, 'B1200003700000N12200000WA0000000100',
    'B1202003700000N12200000WA0000000120',
  ].join('\n')).siteHint;
}

test('SIV site aliases cover logger spellings and grouped launch names', () => {
  for (const name of [
    'Let Fly HQ', 'LetFlyHq', 'Lake Berryessa', 'Babadag (Oludeniz): 1200',
    'Babadağ', 'Ölüdeniz', 'Lake Garda', 'Lago di Garda', 'Malcesine',
    'Gerlitzen Alpe', 'Lago d’Idro', 'Lac d’Annecy',
  ]) {
    assert.equal(isSivSite({ ...launch, name }), true, name);
  }
  assert.equal(isSivSite({ ...launch, supportsWinch: true } as Site), false);
  assert.equal(isSivSite({ ...launch, name: 'Liagardane' }), false);
});

test('pgplanner SIV launches are distinct from similarly named sites elsewhere', () => {
  for (const [takeoffLat, takeoffLon] of [
    [45.774833, 10.8629], [45.759417, 10.86735], [45.809872, 10.57597],
    [45.814167, 6.246867], [36.53895, 29.169832], [46.69303, 13.914],
  ]) {
    const site = localSite({ takeoffLat, takeoffLon, siteId: null }, null, new Map());
    assert.ok(site && isSivSite(site), site?.name);
  }
  assert.equal(isSivSite({ name: 'Gas Monte Baldo', lat: 45.612633, lon: 10.747557 }), false);
  assert.equal(isSivSite({ ...launch, name: 'Col de la Forclaz' }), false);
});

test('SIT headers preserve names, launch variants and optional country codes', () => {
  assert.deepEqual(siteHeader('HFSITSITE:EJ Bowl,US'), { name: 'EJ Bowl', country: 'US' });
  assert.deepEqual(siteHeader('HPSITSITE:Hill, South: 1200,tr'), { name: 'Hill, South: 1200', country: 'TR' });
  assert.equal(siteHeader('HFSITSITE:Bir Billing')?.name, 'Bir Billing');
  assert.equal(siteHeader('HFSITSITE:Unknown site,IN'), null);
});

test('repeated IGC fixes keep the saved launch ID', () => {
  const first = localSite(fix, siteHeader('HFSITSITE:EJ Bowl,US'), new Map());
  assert.ok(first);
  assert.ok(first.id.startsWith('igc-'));
  const sites = new Map([[first.id, first]]);
  const later = { ...fix, takeoffLat: 34.49428 };
  assert.equal(localSite(later, { name: 'EJ Bowl' }, sites), first);
  assert.equal(localSite({ ...fix, siteId: first.id }, null, sites), first);
});

test('a conflicting header replaces a distant lookup but retains known launch variants', () => {
  const wrong = { ...launch, name: 'Lagoon Valley', lat: 38.326, lon: -122 };
  const site = localSite({ takeoffLat: 38.400283, takeoffLon: -122.106083, siteId: wrong.id },
    { name: 'Mount Vaca' }, new Map([[wrong.id, wrong]]));
  assert.equal(site?.name, 'Mount Vaca');
  assert.equal(localSite({ ...fix, siteId: wrong.id }, { name: 'Lagoon Valley: top' },
    new Map([[wrong.id, wrong]])), wrong);
});

test('pgplanner resolves unfamiliar launches offline, including the nearest of several pins', () => {
  for (const [takeoffLat, takeoffLon, id] of [
    [4.47644, -76.153715, 1834], // A separate launch grouped under Roldanillo.
    [34.49435, -119.702867, 3914], [32.0581, 76.744033, 921],
    [37.461083, -121.860617, 2421], [38.400283, -122.106083, 5119],
  ]) {
    assert.equal(localSite({ takeoffLat, takeoffLon, siteId: null }, null, new Map())?.id,
      `pgplanner-${id}`);
  }
  assert.equal(localSite({ ...fix, takeoffLat: 0, takeoffLon: 0 }, null, new Map()), null);
});

test('a repeat tow launch reuses the saved site even when its pin is far away', () => {
  const tow = { ...launch, name: 'Let Fly HQ', lat: 38.5952, lon: -122.237 };
  const takeoff = { takeoffLat: 38.5554, takeoffLon: -122.1889, siteId: null };
  const historical = { ...takeoff, siteId: tow.id };
  assert.equal(localSite(takeoff, null, new Map([[tow.id, tow]]), [historical]), tow);
});

test('ParaglidingEarth selects the nearest named launch and rejects distant results', async (t) => {
  const feature = (name: string, lat: number) => ({
    geometry: { coordinates: [1, lat] }, properties: { name, thermals: '1' },
  });
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    features: [feature('Far', 1.02), feature('', 1), feature('Close', 1.002), feature('Closest', 1.001)],
  }));
  const near = await lookupNearestParaglidingSite(1, 1);
  assert.equal(near?.name, 'Closest');
  assert.equal(near?.supportsThermals, true);
  assert.equal(await lookupNearestParaglidingSite(2, 1), null);
});

test('ParaglidingEarth maintenance is non-fatal and logged', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('Maintenance', { status: 503 }));
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(await lookupNearestParaglidingSite(3, 1), null);
  assert.match(String(warn.mock.calls[0].arguments[0]), /503/);
});

test('a repeat launch must be within 100 m and have an unambiguous history', () => {
  const start = { takeoffLat: 38.555383, takeoffLon: -122.1889, siteId: null };
  const other = { ...launch, id: 'other' };
  const sites = new Map([[launch.id, launch], [other.id, other]]);
  const past = { ...start, siteId: launch.id };
  assert.equal(localSite(start, null, sites, [past, { ...past, siteId: other.id }]), null);
  assert.equal(localSite(start, null, sites, [{ ...past, takeoffLat: 38.557 }]), null);
});
