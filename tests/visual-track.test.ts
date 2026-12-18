import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { clipTrail } from '../src/shared/trail';
import {
  angleDelta, autoWindow, chaseDefaults, chaseTurnRate, course, ease, followRange, panCenter, panHalfWindow, rad,
} from '../src/shared/replayCamera';
import { prepareTrack, type TrackRow } from '../src/shared/replay';
import { aboveTerrain, cesiumPathSamples, displayFixes, MAX_VERTICES, SECTION_SIZE, smoothTrack, subdivisions } from '../src/shared/visualTrack';

const circle = prepareTrack(Array.from({ length: 41 }, (_, t): TrackRow => [
  t, 0.001 * Math.sin(t * Math.PI / 10), 0.001 * Math.cos(t * Math.PI / 10), 1000 + t,
])).points;

test('trail clipping interpolates both ends in replay time across section boundaries', () => {
  const uniforms = { trailStart: 0, trailEnd: 1 };
  const times = [10, 12, 20, 24].map(t => ({ t }));
  const corners = [0, 1, 2, 3];
  assert.equal(clipTrail(uniforms, times, corners, 11, 16), true);
  assert.deepEqual(uniforms, { trailStart: 1 / 6, trailEnd: 0.5 });
  assert.equal(clipTrail(uniforms, times, corners, 0, 10), false);
  assert.equal(clipTrail(uniforms, times, corners, 24, 30), false);
  assert.equal(clipTrail(uniforms, times, corners, 16, 16), false);
  assert.equal(clipTrail(uniforms, times, corners, 0, 30), true);
  assert.deepEqual(uniforms, { trailStart: 0, trailEnd: 1 });
});

test('trail clipping accounts for stationary fixes and distance along the shadow', () => {
  const uniforms = { trailStart: 0, trailEnd: 1 };
  const times = [0, 10, 20, 30].map(t => ({ t }));
  assert.equal(clipTrail(uniforms, times, [0, 1, 1, 2], 12, 18), false);
  assert.equal(clipTrail(uniforms, times, [0, 2, 2, 10], 15, 25), true);
  assert.deepEqual(uniforms, { trailStart: 0.2, trailEnd: 0.6 });
  assert.equal(clipTrail(uniforms, times, [0, 0, 0, 0], 0, 30), false);
});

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

test('Chase defaults use a wide pan radius, gentle turns and an automatic 45 s window at 32×', () => {
  assert.deepEqual(chaseDefaults, {
    panRadiusMetres: 150, panWindowSeconds: 60,
    thresholdDegrees: 30, degreesPerSecond: 5, easingSeconds: 0.5, fasterCatchUp: true,
    windowSeconds: 0, minimumMetres: 70, straightnessPercent: 65,
  });
  assert.equal(Math.round(autoWindow(32)), 45);
});

test('Chase centers a thermal and follows the drift and climb without following each turn', () => {
  for (const period of [20, 25, 30, 35, 40]) {
    const positionAt = (t: number) => ({
      x: 3 * t + 60 * Math.sin(2 * Math.PI * t / period),
      y: 60 * Math.cos(2 * Math.PI * t / period),
      z: 1200 + 2 * t,
    });
    for (let t = 30; t < 90; t += 0.75) {
      const center = panCenter(positionAt, t, chaseDefaults.panWindowSeconds / 2);
      assert.ok(Math.hypot(center.x - 3 * t, center.y) < 6);
      assert.ok(Math.abs(center.z - (1200 + 2 * t)) < 1e-8);
    }
  }
});

test('Chase keeps straight glides centered and trims the pan window equally near takeoff and landing', () => {
  const points = prepareTrack([[50, 0, 0, 0], [56, 0, 0.001, 0], [150, 0, 0.01, 0]]).points;
  const glide = (t: number) => ({ x: t * 9, y: 2 * t, z: 1300 - t });
  for (const [t, half] of [[50, 0], [52, 2], [100, 30], [145, 5], [150, 0]]) {
    assert.equal(panHalfWindow(points, t), half);
    const center = panCenter(glide, t, half), pilot = glide(t);
    assert.ok(Math.hypot(center.x - pilot.x, center.y - pilot.y, center.z - pilot.z) < 1e-8);
  }
  assert.equal(panHalfWindow(points, 100, { ...chaseDefaults, panWindowSeconds: 40 }), 20);
  assert.equal(panHalfWindow(points, 100, { ...chaseDefaults, panRadiusMetres: 0 }), 0);
});

test('Auto heading recognizes a thermal at slow playback while a fixed heading window stays independent', () => {
  assert.equal(course(circle, 20, 1, 1.2), 1.2);
  assert.notEqual(course(circle, 20, 1, 1.2, { ...chaseDefaults, windowSeconds: 8 }), 1.2);
  assert.notEqual(course(circle, 20, 1, 1.2, { ...chaseDefaults, panRadiusMetres: 0 }), 1.2);
});

test('Chase holds course while circling, takes the short turn across north and widens at speed', () => {
  assert.equal(course(circle, 20, 16, 1.2), 1.2);
  const glide = prepareTrack([[0, 0, 0, 0], [20, 0, 0.001, 0]]).points;
  assert.equal(course(glide, 10, 16, 0), Math.PI / 2);
  assert.ok(Math.abs(angleDelta(359 * rad, rad) - 2 * rad) < 1e-10);
  assert.ok(followRange(1) < followRange(16));
  assert.equal(followRange(128), 4000);
  const remain = (fps: number) => (1 - ease(1 / fps, 0.75)) ** fps;
  assert.ok(Math.abs(remain(30) - remain(60)) < 1e-10);
});

test('Chase ignores small course changes across north until they accumulate to the threshold', () => {
  const north = prepareTrack([[0, 0, 0, 0], [10, 0.001, 0, 0]]).points;
  assert.equal(course(north, 5, 16, 350 * rad), 350 * rad);
  assert.equal(course(north, 5, 16, 340 * rad), 340 * rad);
  assert.equal(course(north, 5, 16, 329 * rad), 0);
  assert.equal(course(north, 5, 16, 350 * rad, { ...chaseDefaults, thresholdDegrees: 0 }), 0);
  assert.equal(course(north, 5, 16, 20 * rad, { ...chaseDefaults, thresholdDegrees: 25 }), 20 * rad);
});

test('Chase allows fixed averaging, movement and straightness thresholds', () => {
  const turn = prepareTrack([[0, 0, 0, 0], [10, 0, 0.001, 0], [20, 0.001, 0.001, 0]]).points;
  assert.deepEqual([1, 16, 128].map(autoWindow), [8, 22.4, 70]);
  const short = { ...chaseDefaults, windowSeconds: 4, minimumMetres: 7 };
  assert.equal(course(turn, 6, 128, 0, { ...chaseDefaults, windowSeconds: 4 }), 0);
  assert.equal(course(turn, 6, 128, 0, short), 90 * rad);
  assert.equal(course(turn, 6, 1, 0, { ...short, minimumMetres: 50 }), 0);
  assert.equal(course(turn, 10, 16, 0, { ...short, straightnessPercent: 80 }), 0);
  assert.ok(Math.abs(course(turn, 10, 16, 0, short) - 45 * rad) < 1e-6);
  const still = prepareTrack([[0, 0, 0, 0], [10, 0, 0, 0]]).points;
  assert.equal(course(still, 5, 1, 2, { ...short, minimumMetres: 0, straightnessPercent: 0 }), 2);
});

test('Chase limits normal turns to 5°/s by default and applies speed and smoothing edits mid-turn', () => {
  const target = 40 * rad;
  assert.equal(chaseTurnRate(0, target, 30 * rad, 1 / 60), 5 * rad);
  const faster = { ...chaseDefaults, degreesPerSecond: 15 };
  assert.equal(chaseTurnRate(0, target, 30 * rad, 1 / 60, faster), 15 * rad);
  const smooth = { ...chaseDefaults, easingSeconds: 0.8 };
  assert.ok(chaseTurnRate(0, target, 0, 1 / 60, smooth) < chaseTurnRate(0, target, 0, 1 / 60));
});

test('Chase eases through a reversal, then returns to the normal limit without overshooting', () => {
  for (const fps of [15, 30, 60]) {
    for (const sign of [-1, 1]) {
      let heading = 0, rate = 0;
      const target = sign * Math.PI;
      for (let i = 0; i < 24 * fps; i++) {
        const remaining = Math.abs(angleDelta(heading, target));
        rate = chaseTurnRate(heading, target, rate, 1 / fps);
        assert.ok(rate * sign >= 0 && Math.abs(rate) <= 30 * rad);
        if (remaining <= 60 * rad) assert.ok(Math.abs(rate) <= 5 * rad);
        heading += rate / fps;
        assert.ok(Math.abs(heading) <= Math.PI);
        if (i === 0) assert.ok(Math.abs(rate) < 5 * rad);
        if (i === 4 * fps) assert.ok(Math.abs(heading) > 90 * rad);
      }
      assert.ok(Math.abs(target - heading) < 0.05 * rad);
    }
  }
});

test('Catch-up respects the shortest arc, a strict limit and faster custom speeds', () => {
  const strict = { ...chaseDefaults, fasterCatchUp: false };
  assert.equal(chaseTurnRate(0, Math.PI, 25 * rad, 1 / 60, strict), 5 * rad);
  assert.equal(chaseTurnRate(350 * rad, 30 * rad, 25 * rad, 1 / 60), 5 * rad);
  assert.equal(chaseTurnRate(0, 75 * rad, 25 * rad, 1 / 60), 17.5 * rad);
  assert.equal(chaseTurnRate(0, Math.PI, 40 * rad, 1 / 60, { ...chaseDefaults, degreesPerSecond: 40 }), 40 * rad);
});

test('Chase eases into and out of a turn without overshooting a custom 30°/s limit', () => {
  const settings = { ...chaseDefaults, degreesPerSecond: 30, easingSeconds: 0.22 };
  for (const fps of [15, 30, 60]) {
    let heading = 0, rate = 0;
    const target = 90 * rad;
    for (let frame = 0; frame < 8 * fps; frame++) {
      rate = chaseTurnRate(heading, target, rate, 1 / fps, settings);
      heading += rate / fps;
      assert.ok(rate >= 0 && rate <= 30 * rad);
      assert.ok(heading <= target);
      if (frame === 0) assert.ok(rate < 10 * rad);
      if (frame === fps) assert.ok(rate > 25 * rad);
      if (frame === 4 * fps) assert.ok(rate < 10 * rad);
    }
    assert.ok(target - heading < 0.05 * rad);
  }
});

test('Chase turns across north and decelerates before reversing direction', () => {
  const step = 1 / 60;
  assert.ok(chaseTurnRate(359 * rad, rad, 0, step) > 0);
  assert.ok(chaseTurnRate(rad, 359 * rad, 0, step) < 0);
  const rate = chaseTurnRate(0, -90 * rad, 30 * rad, step);
  assert.ok(rate > 0 && rate < 30 * rad);
});
