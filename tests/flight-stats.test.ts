import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { climbRates, parseIgc, type ParsedFix } from '../cli/igc';
import { defaultDirection, sortFlights } from '../src/lib/flightSort';
import { deriveAll, fmtDuration, siteCapabilities } from '../src/shared/domain';
import { activity, bestDay, compareSeasons, durationBuckets, nextMilestone, rollingPeriod, seasonActivity, seasonRange, seasonYear } from '../src/shared/activity';
import { lifetimeSummary, monthRange, perSite, personalRecords, topBy } from '../src/shared/stats';
import type { Flight } from '../src/shared/types';

function fix(seconds: number, altGps: number | null, altBaro: number | null = null): ParsedFix {
  return { seconds, altGps, altBaro, lat: 0, lon: 0 };
}

test('rates use overlapping windows and actual elapsed seconds, preferring GPS', () => {
  const fixes = [fix(0, 100, 0), fix(4, 130), fix(12, null, 124), fix(15, 108)];
  assert.deepEqual(climbRates(fixes, 10), { climb: 2, sink: -2 });
  assert.deepEqual(climbRates(fixes, 15), { climb: 0.53, sink: 0 });
  assert.deepEqual(climbRates(fixes, 5), { climb: 2, sink: -0.75 });
  assert.equal(climbRates(fixes, 30), null);
});

test('zero rates and unavailable rates are distinct', () => {
  assert.deepEqual(climbRates([fix(0, 5), fix(10, 5)], 10), { climb: 0, sink: 0 });
  assert.deepEqual(climbRates([fix(0, 50), fix(10, 5)], 10), { climb: 0, sink: -4.5 });
  assert.equal(climbRates([fix(0, 5), fix(10, null)], 10), null);
});

test('parser computes windowed rates across midnight and skips invalid fixes', () => {
  const parsed = parseIgc([
    'HFDTE010126',
    'B2359503700000N12200000WA0000000100',
    'B2359553700000N12200000WV0000000500',
    'B0000003700000N12200000WA0000000120',
    'B0000203700000N12200000WA0000000090',
    'B0000503700000N12200000WA0000000130',
  ].join('\n'));
  assert.equal(parsed.maxClimbRate, 2);
  assert.equal(parsed.maxSinkRate, -1.5);
  assert.deepEqual(parsed.additionalRates[60], { climb: 0.5, sink: 0 });
  assert.deepEqual(parsed.additionalRates[30], { climb: 1.33, sink: -0.33 });
});

test('Mussel Rock disconnect spike is removed before all distance, altitude and rate calculations', () => {
  const lines = [
    'HFDTE130726',
    'B0057183740204N12229659WA0004000039',
    'B0057213740204N12229659WA0004000039',
    'E005728PEVVario Device disconnected',
    'E005721CGDSwitched location to Internal',
    'B0057283740172N12229580WA0018800188',
    'B0057313740205N12229658WA0005500039',
    'B0057383740205N12229659WA0005500040',
    'B0058183740205N12229659WA0005500040',
  ];
  const actual = parseIgc(lines.join('\n'));
  const clean = parseIgc(lines.filter((l) => !l.startsWith('B005728')).join('\n'));
  assert.deepEqual(actual, { ...clean, rejectedFixTimes: ['00:57:28'] });
  assert.equal(actual.fixCount, 5);
  assert.equal(actual.maxAltitudeAmsl, 40);
  assert.equal(actual.maxSinkRate, 0);
});

test('a horizontal spike with steady altitude is filtered even without a disconnect message', () => {
  const parsed = parseIgc([
    'HFDTE030726',
    'B1947503727476N12151990WA0019000174',
    'B1947573727555N12152408WA0019000174',
    'B1948123727479N12151990WA0019000174',
  ].join('\n'));
  assert.deepEqual(parsed.rejectedFixTimes, ['19:47:57']);
  assert.equal(parsed.radialDistanceKm, 0.01);
  assert.equal(parsed.totalDistanceKm, parsed.longestXcKm);
});

test('an isolated altitude dip across midnight cannot manufacture a climb', () => {
  const parsed = parseIgc([
    'HFDTE010126',
    'B2359503700000N12200000WA0020000200',
    'B2359593700000N12200000WA0020000200',
    'B0000003700000N12200000WA0020000050',
    'B0000013700000N12200000WA0020000200',
    'B0000103700000N12200000WA0020000200',
  ].join('\n'));
  assert.deepEqual(parsed.rejectedFixTimes, ['00:00:00']);
  assert.equal(parsed.maxSinkRate, 0);
  assert.equal(parsed.maxClimbRate, 0);
});

test('preserves sustained descent, ordinary turns, sparse or repeated timestamps and endpoints', () => {
  for (const [t, end, lat, alt, finalAlt] of [
    ['120001', '120002', '3700000', '00400', '00300'],
    ['120010', '120020', '3700050', '00500', '00500'],
    ['120001', '120030', '3700050', '00600', '00500'],
    ['120000', '120001', '3700050', '00600', '00500'],
    ['120001', '120002', '3700000', '00500', '00600'],
  ]) {
    const parsed = parseIgc([
      'HFDTE010126',
      'B1200003700000N12200000WA0050000500',
      'E120000PEVVario Device disconnected',
      `B${t}${lat}N12200000WA${alt}${alt}`,
      `B${end}3700000N12200000WA${finalAlt}${finalAlt}`,
    ].join('\n'));
    assert.equal(parsed.fixCount, 3);
    assert.deepEqual(parsed.rejectedFixTimes, []);
  }
});

const sample: Flight = {
  id: 'a', takeoffTime: '2026-01-15T00:00:00Z', landingTime: '2026-01-15T00:10:00Z',
  date: '2026-01-15', sourceFileName: null, takeoffLat: 0, takeoffLon: 0,
  maxAltitudeAmsl: 900, durationMinutes: 10, totalDistanceKm: 2,
  maxClimbRate: 3, maxSinkRate: -1, additionalRates: { 30: { climb: 1, sink: -1 } },
  radialDistanceKm: 1, longestXcKm: 1, gliderHint: null, gear: null, siteId: null,
  isSledder: false, metadataComplete: false,
};
const flights: Flight[] = [
  sample,
  { ...sample, id: 'b', maxAltitudeAmsl: 1000, durationMinutes: 9, totalDistanceKm: 11,
    maxClimbRate: 2, maxSinkRate: -4, additionalRates: { 30: { climb: 2, sink: -2 } } },
  { ...sample, id: 'legacy', additionalRates: undefined, totalDistanceKm: null },
];

test('sorts numerically with missing values last in both directions', () => {
  const rows = deriveAll(flights, [], 30);
  for (const key of ['alt', 'track', 'lift', 'sink', 'dur'] as const) {
    const dir = defaultDirection(key);
    const first = sortFlights(rows, key, dir)[0];
    assert.equal(first.flight.id, key === 'dur' ? 'a' : 'b');
  }
  for (const key of ['lift', 'sink', 'track'] as const) {
    for (const dir of ['asc', 'desc'] as const) {
      assert.equal(sortFlights(rows, key, dir).at(-1)?.flight.id, 'legacy');
    }
  }
  assert.equal(rows[0].flight.id, 'a');
});

test('sort and records use the same window without substituting legacy rates', () => {
  const original = deriveAll(flights, []);
  const longer = deriveAll(flights, [], 30);
  assert.equal(personalRecords(original).bestClimbRate?.value, 3);
  assert.equal(original[2].rates?.climb, 3);
  assert.equal(longer[2].rates, null);
  assert.equal(personalRecords(longer).bestClimbRate?.flight, sortFlights(longer, 'lift', 'desc')[0]);
  assert.equal(personalRecords(longer).strongestSink?.value, -2);
  assert.equal(personalRecords([longer[2]]).bestClimbRate, null);
});

test('multiple site capabilities count toward monthly airtime only once', () => {
  const site = {
    id: 'hill', name: 'Hill', lat: 0, lon: 0, timeWindows: [],
    supportsThermals: true, supportsSoaring: true,
  };
  const rows = deriveAll([{ ...sample, siteId: site.id, durationMinutes: 60 }], [site]);
  assert.deepEqual(siteCapabilities(rows[0].site), ['Thermal', 'Soaring']);
  assert.equal(seasonActivity(rows, 2026, 1, '2026-01-15').months[0].hours, 1);
});

test('SIV sites count toward airtime and retain log readings, but cannot set records or rank', () => {
  const site = { id: 'siv', name: 'Let Fly HQ', lat: 0, lon: 0, timeWindows: [], isSiv: true };
  const training = {
    ...sample, siteId: site.id, id: 'training', durationMinutes: 50, maxAltitudeAmsl: 3000,
    totalDistanceKm: 30, radialDistanceKm: 24, maxClimbRate: 10, maxSinkRate: -20,
    additionalRates: { 30: { climb: 8, sink: -15 } },
  };
  for (const seconds of [10, 30] as const) {
    const rows = deriveAll([training, sample], [site], seconds);
    assert.deepEqual(siteCapabilities(rows[0].site), ['SIV']);
    assert.equal(rows[0].rates?.sink, seconds === 10 ? -20 : -15);
    assert.equal(sortFlights(rows, 'sink', 'asc')[0], rows[0]);
    assert.deepEqual(lifetimeSummary(rows), { totalFlights: 2, totalHours: 1, uniqueSites: 1 });
    assert.equal(perSite(rows).find((s) => s.siteId === site.id)?.hours, 50 / 60);
    assert.deepEqual(topBy(rows, (f) => f.flight.maxAltitudeAmsl, 1), [rows[1]]);
    for (const record of Object.values(personalRecords(rows))) assert.equal(record?.flight, rows[1]);
    assert.ok(Object.values(personalRecords([rows[0]])).every((record) => record === null));
    assert.deepEqual(topBy([rows[0]], (f) => f.flight.durationMinutes), []);
  }
});

test('duration rounds across the hour boundary', () => {
  assert.equal(fmtDuration(59.9), '01:00');
});

test('monthly links cover the complete local month, including leap years', () => {
  assert.deepEqual(monthRange('2024-02'), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(monthRange('2026-12'), { from: '2026-12-01', to: '2026-12-31' });
  const takeoffTime = new Date(2026, 1, 28, 23, 59).toISOString();
  const rows = deriveAll([{ ...sample, takeoffTime, date: takeoffTime.slice(0, 10) }], []);
  const [, feb, mar] = seasonActivity(rows, 2026, 1, '2026-03-15').months;
  assert.equal(feb.hours, sample.durationMinutes / 60);
  assert.equal(mar.hours, 0);
});

test('last 12 months ends in the current month and compares the preceding twelve', () => {
  const period = (day: string) => {
    const { year, start } = rollingPeriod(day);
    return seasonRange(year, start);
  };
  assert.deepEqual(period('2026-12-16'), { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(period('2027-01-01'), { from: '2026-02-01', to: '2027-01-31' });
  assert.deepEqual(period('2024-02-06'), { from: '2023-03-01', to: '2024-02-29' });
  const today = '2025-02-15';
  const { year, start } = rollingPeriod(today);
  const { current, previous } = compareSeasons([], year, start, today);
  assert.equal(previous.months[11].to, '2024-02-29');
  assert.equal(current.months[0].from, '2024-03-01');
  assert.equal(current.months[11].to, '2025-02-28');
});

test('seasons follow the selected starting month and use the ending year', () => {
  assert.deepEqual(seasonRange(2026, 10), { from: '2025-10-01', to: '2026-09-30' });
  assert.equal(seasonYear('2025-09-30', 10), 2025);
  assert.equal(seasonYear('2025-10-01', 10), 2026);
  assert.equal(seasonYear('2026-12-31', 1), 2026);
});

test('daily activity uses the launch date, accounts for missing tracks and excludes SIV from best day', () => {
  const site = { id: 'bir', name: 'Bir', lat: 32, lon: 77, timeWindows: [], timeZone: 'Asia/Kolkata' };
  const training = { ...site, id: 'siv', isSiv: true };
  const rows = deriveAll([
    { ...sample, siteId: site.id, takeoffTime: '2026-10-23T18:29:00Z' },
    { ...sample, id: 'b', siteId: site.id, takeoffTime: '2026-10-23T18:30:00Z' },
    { ...sample, id: 'c', siteId: site.id, takeoffTime: '2026-10-24T06:30:00Z', totalDistanceKm: null },
    { ...sample, id: 'd', siteId: training.id, takeoffTime: '2026-10-23T07:00:00Z', durationMinutes: 90 },
  ], [site, training]);
  const summary = activity(rows);
  assert.equal(summary.daily.size, 2);
  assert.equal(summary.daily.get('2026-10-23')?.minutes, 100);
  assert.deepEqual(summary.busiest, ['2026-10', 120]);
  assert.equal(summary.tracks, 3);
  assert.equal(summary.distance, 6);
  assert.equal(bestDay(rows)?.[0], '2026-10-24');
  assert.equal(bestDay(rows)?.[1].minutes, 20);
  assert.equal(bestDay(rows.filter(f => f.site?.isSiv)), null);
  const october = seasonActivity(rows, 2027, 10, '2026-10-25').months[0];
  assert.equal(october.days, 2);
  assert.equal(october.hours, 2);
  assert.equal(october.flights, 4);
});

test('comparison retains leap day, aligns March and stops the active line at today', () => {
  const rows = deriveAll([
    { ...sample, takeoffTime: '2024-02-29T12:00:00Z', durationMinutes: 60 },
    { ...sample, id: 'b', takeoffTime: '2025-03-01T12:00:00Z', durationMinutes: 30, totalDistanceKm: null },
  ], []).map(f => ({ ...f, day: f.flight.takeoffTime.slice(0, 10) }));
  const { current, points } = compareSeasons(rows, 2025, 1, '2025-03-01');
  assert.deepEqual(points.find(p => p.key === '02-29'), { key: '02-29', current: undefined, previous: 1 });
  assert.deepEqual(points.find(p => p.key === '03-01'), { key: '03-01', current: 0.5, previous: 1 });
  assert.equal(points.find(p => p.key === '03-02')?.current, null);
  assert.equal(current.months[2].distance, null);
});

test('duration ranges assign exact boundaries to the longer bucket and match their log filters', () => {
  const rows = deriveAll([0, 29.9, 30, 59.9, 60, 119.9, 120, 125].map((durationMinutes, i) =>
    ({ ...sample, id: String(i), durationMinutes })), []);
  const buckets = durationBuckets(rows);
  assert.deepEqual(buckets.map(b => b.filter), [
    { under: '30' }, { durMin: '30', under: '60' }, { durMin: '60', under: '120' }, { durMin: '120' },
  ]);
  for (const bucket of buckets) {
    assert.equal(bucket.count, 2);
    assert.equal(bucket.percent, 25);
  }
  assert.ok(durationBuckets([]).every(b => b.percent === 0));
});

test('lifetime milestones advance at each threshold', () => {
  assert.deepEqual([89, 100, 250, 500, 1000, 2020].map(nextMilestone), [100, 250, 500, 1000, 2000, 3000]);
});
