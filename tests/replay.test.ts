import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { parseIgc } from '../cli/igc';
import { projectPreview } from '../src/shared/preview';
import { trackRows } from '../cli/replay';
import { cesiumPathSamples } from '../src/shared/visualTrack';
import { clock, prepareTrack, sample, segment, withLiftWindow } from '../src/shared/replay';

test('replay uses screened fixes, skips duplicate times and excludes IGC headers across midnight', () => {
  const { fixes } = parseIgc([
    'HFDTE010126',
    'HFPLTPILOT:Private name',
    'B2359583700000N12200000WA0000000100',
    'B2359593700000N12200000WA0000000500',
    'B0000003700000N12200000WA0000000102',
    'B0000003700000N12200000WA0000000103',
    'B0001003700000N12200000WA00120     ',
  ].join('\n'));
  assert.deepEqual(trackRows(fixes), [[0, 37, -122, 100], [2, 37, -122, 102], [62, 37, -122, 120]]);
});

test('time interpolation, heading and motion are stable at both ends and across the date line', () => {
  const track = withLiftWindow(prepareTrack([[0, 0, 179.999, 100], [10, 0, -179.999, 115]]), 10);
  assert.equal(sample(track, -1).alt, 100);
  assert.equal(sample(track, 100).alt, 115);
  const p = sample(track, 5);
  assert.equal(p.alt, 107.5);
  assert.equal(Math.abs(p.lng), 180);
  assert.equal(p.heading, 90);
  assert.equal(p.climb, 1.5);
  assert.ok(Math.abs(p.speed - 80.06) < 0.01);
  assert.equal(clock(8120.9), '02:15:20');
});

test('lift windows average altitude over elapsed time and align the curve and cursor at midpoints', () => {
  const track = prepareTrack([[0, 0, 0, 100], [5, 0, 0, 120], [10, 0, 0, 100], [15, 0, 0, 120]]);
  const short = withLiftWindow(track, 5);
  const long = withLiftWindow(track, 10);
  assert.equal(sample(short, 2.5).climb, 4);
  assert.equal(sample(short, 5).climb, 0);
  assert.equal(sample(short, 7.5).climb, -4);
  assert.equal(sample(long, 7.5).climb, 0);
  assert.equal(sample(long, 7.5).alt, sample(short, 7.5).alt);
  assert.equal(long.points, track.points);
});

test('lift uses actual fix spacing, holds edge averages and handles flights shorter than the window', () => {
  const track = prepareTrack([[3, 0, 0, 100], [6, 0, 0, 118], [15, 0, 0, 124], [18, 0, 0, 106]]);
  const replay = withLiftWindow(track, 10);
  assert.deepEqual(replay.lift, [
    { t: 3, climb: 2 }, { t: 9, climb: 2 }, { t: 12, climb: -1 }, { t: 18, climb: -1 },
  ]);
  const whole = withLiftWindow(track, 60);
  assert.equal(whole.window, 15);
  assert.equal(sample(whole, 0).climb, 0.4);
  assert.equal(sample(whole, 15).climb, 0.4);
});

test('stationary fixes and recording gaps stay intact when smoothing the 3D track', () => {
  const { points } = prepareTrack([
    [0, 45, 1, 300], [1, 45, 1, 301], [2, 45.0001, 1, 302], [35, 45.0002, 1, 303],
  ]);
  const samples = cesiumPathSamples(points, 0, 3, 3);
  assert.ok(samples.length > points.length);
  assert.deepEqual(samples.slice(0, 2), points.slice(0, 2));
  assert.deepEqual(samples.slice(-2), points.slice(-2));
  assert.equal(segment(samples, 35), samples.length - 2);
  assert.deepEqual(cesiumPathSamples(points, 0, 3, 0), points);
});

test('bad replay data is rejected before creating a Cesium scene', () => {
  assert.throws(() => prepareTrack([]));
  assert.throws(() => prepareTrack([[0, 1, 2, 3], [0, 2, 3, 4]]));
  assert.throws(() => prepareTrack([[0, 1, 2, 3], [1, 2, 3, NaN]]));
});

test('preview fits the whole route north-up and wraps tiles at the date line', () => {
  const track = prepareTrack([[0, 45, 179.998, 100], [1, 45.001, -179.999, 101]]);
  const { start, end, tiles } = projectPreview(track, 320, 240);
  assert.ok(start.x >= 21 && end.x <= 299 && end.x > start.x);
  assert.ok(start.y <= 220 && end.y >= 20 && end.y < start.y);
  assert.ok(tiles.length > 1 && tiles.length < 20);
  assert.ok(tiles.some(tile => tile.url.endsWith('/0')));
  for (const tile of tiles) {
    const [zoom, row, column] = tile.url.split('/').slice(-3).map(Number);
    assert.ok(row >= 0 && column >= 0 && row < 2 ** zoom && column < 2 ** zoom);
  }
});

test('a stationary flight still has finite map coordinates and a bounded zoom', () => {
  const track = prepareTrack([[0, 45, 8, 100], [1, 45, 8, 110]]);
  const { start, end, size, tiles } = projectPreview(track, 300, 220);
  assert.deepEqual(start, end);
  assert.ok(Math.abs(start.x - 150) < 0.001 && Math.abs(start.y - 106) < 0.001);
  assert.equal(size, 256);
  assert.ok(tiles.length > 0 && tiles.every(tile => tile.url.includes('/tile/17/')));
});
