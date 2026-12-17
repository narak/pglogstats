import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { angleDelta, course, ease, followRange, rad } from '../src/shared/replayCamera';
import { prepareTrack, type TrackRow } from '../src/shared/replay';
import { aboveTerrain, cesiumPathSamples, displayFixes, MAX_VERTICES, SECTION_SIZE, smoothTrack, subdivisions } from '../src/shared/visualTrack';

const circle = prepareTrack(Array.from({ length: 41 }, (_, t): TrackRow => [
  t, 0.001 * Math.sin(t * Math.PI / 10), 0.001 * Math.cos(t * Math.PI / 10), 1000 + t,
])).points;

test('visual filtering reduces alternating GPS offsets while preserving thermal turns and raw measurements', () => {
  const noisy = prepareTrack(Array.from({ length: 15 }, (_, t): TrackRow =>
    [t, (t % 2 ? 1 : -1) * 0.00004, t * 0.0001, 1000 + t])).points;
  const original = structuredClone(noisy);
  const filtered = smoothTrack(noisy);
  assert.deepEqual(noisy, original);
  assert.ok(Math.abs(filtered[5].lat) < Math.abs(noisy[5].lat));
  assert.equal(filtered[0].lat, noisy[0].lat);
  assert.equal(filtered.at(-1)?.lat, noisy.at(-1)?.lat);
  assert.deepEqual(filtered.map(p => [p.alt, p.t]), noisy.map(p => [p.alt, p.t]));
  assert.deepEqual(smoothTrack(circle), circle);
});

test('centripetal interpolation preserves the timing and radius of a climbing circle', () => {
  for (const spacing of [6, 3, 0.75]) {
    const samples = cesiumPathSamples(circle, 0, circle.length - 1, spacing);
    let count = 1;
    for (let i = 1; i < circle.length; i++) count += subdivisions(circle[i - 1], circle[i], spacing);
    assert.equal(samples.length, count);
    for (const [i, p] of samples.entries()) {
      if (i) assert.ok(samples[i - 1].t < p.t);
      assert.ok(Math.abs(p.alt - 1000 - p.t) < 1e-9);
      assert.ok(Math.abs(0.001 - Math.hypot(p.lat, p.lng)) < 0.000015);
    }
    assert.deepEqual(samples.filter(p => Number.isInteger(p.t)), circle);
  }
});

test('the display budget includes duplicate section boundaries and preserves takeoff and landing', () => {
  const original = Array.from({ length: 95000 }, (_, t) => ({ ...circle[t % circle.length], t }));
  const points = displayFixes(original);
  assert.ok(points.length + Math.ceil((points.length - 1) / SECTION_SIZE) - 1 <= MAX_VERTICES);
  assert.equal(points[0], original[0]);
  assert.equal(points.at(-1), original.at(-1));
  assert.equal(displayFixes(circle), circle);
});

test('the terrain floor applies a gentle display-only correction and leaves clear fixes alone', () => {
  const original = circle.map(p => ({ ...p, alt: 100 }));
  const floor = [{ t: 0, height: 70 }, { t: 20, height: 110 }, { t: 40, height: 70 }];
  const corrected = aboveTerrain(original, floor);
  assert.equal(corrected[20].alt, 115);
  assert.equal(corrected[19].alt, 114);
  assert.equal(corrected[21].alt, 114);
  assert.equal(corrected[0].alt, 100);
  assert.equal(original[20].alt, 100);
  assert.equal(aboveTerrain(original, []), original);
});

test('SkyViz holds course while circling, takes the short turn across north and widens at speed', () => {
  assert.equal(course(circle, 20, 16, 1.2), 1.2);
  const glide = prepareTrack([[0, 0, 0, 0], [20, 0, 0.001, 0]]).points;
  assert.equal(course(glide, 10, 16, 0), Math.PI / 2);
  assert.ok(Math.abs(angleDelta(359 * rad, rad) - 2 * rad) < 1e-10);
  assert.ok(followRange(1) < followRange(16));
  assert.equal(followRange(128), 4000);
  const remain = (fps: number) => (1 - ease(1 / fps, 0.75)) ** fps;
  assert.ok(Math.abs(remain(30) - remain(60)) < 1e-10);
});
