import type { BoundingSphere, Cartesian3, Polyline, PolylineCollection, Scene } from 'cesium';
import { segment, type TrackPoint, type Position } from '../shared/replay';
import { cesiumPathSamples, clamp, MAX_VERTICES, SECTION_SIZE, subdivisions } from '../shared/visualTrack';
import type { Cesium } from './sceneTypes';
import { clipTrail } from '../shared/trail';

// Each timestamped sample has a matching 3D position at the same index.
// The marker, tap detection and ground trail all use this same geometry.
export type PathSection = { samples: Position[]; positions: Cartesian3[] };
type Section = {
  first: number;
  last: number;
  line: Polyline;
  corners: number[];
  fixes: Cartesian3[];
  bounds: BoundingSphere;
  spacing?: number;
  requested: number;
  distance: number;
  costs: Map<number, number>;
  current: PathSection;
};

export function createCesiumPath(C: Cesium, scene: Scene, source: TrackPoint[], color: string) {
  let points = source;
  const sections: Section[] = [];
  let visibleStart = points[0].t, visibleEnd = points[points.length - 1].t;
  let scale: number, adaptive: boolean, lastCamera: Cartesian3 | undefined;
  let collection!: PolylineCollection;
  for (let first = 0; first < points.length - 1; first += SECTION_SIZE) {
    // Bound buffer reallocations when a nearby section gains vertices.
    if (sections.length % 4 === 0) collection = scene.primitives.add(new C.PolylineCollection());
    const line = collection.add({
      width: 4,
      material: new C.Material({
        fabric: {
          type: 'ReplayPath',
          uniforms: { trailStart: 0, trailEnd: 1 },
          materials: {
            stroke: {
              type: 'PolylineOutline',
              uniforms: {
                color: C.Color.fromCssColorString(color),
                outlineColor: C.Color.fromCssColorString('#171b18'),
                outlineWidth: 1.3,
              },
            },
          },
          source: `
            czm_material czm_getMaterial(czm_materialInput materialInput) {
              float along = materialInput.st.s;
              if (along < trailStart || along > trailEnd) discard;
              return stroke;
            }`,
        },
      }),
    });
    const last = Math.min(first + SECTION_SIZE, points.length - 1);
    sections.push({ first, last, line, fixes: [], corners: [], bounds: new C.BoundingSphere(),
      requested: 0, distance: Infinity, costs: new Map(), current: { samples: [], positions: [] } });
  }

  // Return the desired spacing in metres between extra samples. Zero uses
  // just the fixes. Wider exit thresholds prevent repeated rebuilds when
  // the camera hovers near the boundary between two levels of detail.
  function detail(section: Section, camera: Cartesian3) {
    if (!adaptive) return 0;
    const close = section.requested === 0.75 ? 950 : 700;
    const medium = section.requested === 3 || section.requested === 0.75 ? 3300 : 2800;
    section.distance = C.Cartesian3.distance(camera, section.bounds.center) - section.bounds.radius;
    if (section.distance > medium) return 6;
    let nearest = Infinity;
    for (const position of section.fixes) {
      nearest = Math.min(nearest, C.Cartesian3.distanceSquared(camera, position));
    }
    section.distance = Math.sqrt(nearest);
    return section.distance < close ? 0.75 : section.distance < medium ? 3 : 6;
  }

  function position(p: Position) {
    return C.Cartesian3.fromDegrees(p.lng, p.lat, p.alt * scale);
  }

  function clip({ line, current, corners }: Section) {
    line.show = clipTrail(line.material.uniforms, current.samples, corners, visibleStart, visibleEnd);
  }

  function update(camera: Cartesian3) {
    if (scale === undefined) return false;
    // Compare squared distances to skip recalculating detail for moves under 8 m.
    if (lastCamera && C.Cartesian3.distanceSquared(lastCamera, camera) < 64) return false;
    lastCamera = C.Cartesian3.clone(camera, lastCamera);
    let remaining = MAX_VERTICES - points.length - sections.length + 1;
    let total = 0;
    for (const section of sections) {
      section.requested = detail(section, camera);
      total += section.costs.get(section.requested)!;
    }
    // Keep a budget for all original fixes before assigning extra detail.
    const priority = total > remaining ? [...sections].sort((a, b) => a.distance - b.distance) : sections;
    let changed = false;
    for (const section of priority) {
      let spacing = section.requested;
      while (spacing && section.costs.get(spacing)! > remaining) {
        spacing = spacing === 0.75 ? 3 : spacing === 3 ? 6 : 0;
      }
      remaining -= section.costs.get(spacing)!;
      if (spacing === section.spacing) continue;
      const samples = cesiumPathSamples(points, section.first, section.last, spacing);
      const positions = spacing ? samples.map(position) : section.fixes;
      section.spacing = spacing;
      section.current = { samples, positions };
      section.line.positions = positions;
      // Cesium collapses consecutive duplicate positions, but stationary
      // fixes still consume time. Map them to the same vertex on the line.
      let vertex = 0, previous = positions[0];
      section.corners = positions.map(p => {
        if (!C.Cartesian3.equalsEpsilon(previous, p, C.Math.EPSILON10)) {
          previous = p;
          vertex++;
        }
        return vertex;
      });
      clip(section);
      changed = true;
    }
    return changed;
  }

  // Test the projected segments on tap only. The nearest visible pass wins at
  // a crossing, and a tap behind a ridge cannot select an occluded path.
  function timeAtPixel(x: number, y: number, tolerance: number) {
    const ray = scene.camera.getPickRay(new C.Cartesian2(x, y));
    if (!ray) return;
    const hit = scene.globe.depthTestAgainstTerrain && scene.globe.pick(ray, scene);
    const limit = hit ? C.Cartesian3.distance(hit, ray.origin) + 10 : Infinity;
    const pixel = new C.Cartesian2();
    const delta = new C.Cartesian3();
    let best = Infinity, depth = Infinity, time: number | undefined;
    for (const { current, line } of sections) {
      if (!line.show) continue;
      let ax = 0, ay = 0, az = -1;
      for (let i = 0; i < current.positions.length; i++) {
        const p = current.positions[i];
        C.Cartesian3.subtract(p, ray.origin, delta);
        const z = C.Cartesian3.dot(delta, ray.direction);
        if (z <= 0 || !C.SceneTransforms.worldToWindowCoordinates(scene, p, pixel)) {
          az = -1;
          continue;
        }
        if (az > 0 && current.samples[i].t > visibleStart && current.samples[i - 1].t < visibleEnd) {
          const start = current.samples[i - 1].t;
          const duration = current.samples[i].t - start;
          const dx = pixel.x - ax, dy = pixel.y - ay;
          // Project the tap onto the visible part of this segment. The same
          // fraction along the segment gives the time to seek to.
          const u = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1),
            Math.max(0, (visibleStart - start) / duration), Math.min(1, (visibleEnd - start) / duration));
          const d = Math.hypot(ax + dx * u - x, ay + dy * u - y);
          const range = az + (z - az) * u;
          // A quantized screen distance keeps the depth tie-break local
          // to overlapped passes instead of drifting down a dense polyline.
          const tenths = Math.round(d * 10);
          if (range < limit && d <= tolerance && (tenths < best || (tenths === best && range < depth))) {
            best = tenths;
            depth = range;
            time = start + duration * u;
          }
        }
        ax = pixel.x;
        ay = pixel.y;
        az = z;
      }
    }
    return time;
  }

  return {
    sectionSize: SECTION_SIZE,
    sectionAt: (first: number) => sections[first / SECTION_SIZE].current,
    configure(next: TrackPoint[], heightScale: number, enabled: boolean) {
      if (points !== next || scale !== heightScale) {
        points = next;
        scale = heightScale;
        for (const section of sections) {
          section.fixes = points.slice(section.first, section.last + 1).map(position);
          section.bounds = C.BoundingSphere.fromPoints(section.fixes);
          section.spacing = undefined;
          for (const spacing of [0, 0.75, 3, 6]) {
            let cost = 0;
            for (let i = section.first; i < section.last; i++) {
              cost += subdivisions(points[i], points[i + 1], spacing) - 1;
            }
            section.costs.set(spacing, cost);
          }
        }
        lastCamera = undefined;
      }
      if (enabled !== adaptive) {
        adaptive = enabled;
        lastCamera = undefined;
      }
      update(scene.camera.positionWC);
    },
    update, timeAtPixel,
    showInterval(start: number, end: number) {
      if (start === visibleStart && end === visibleEnd) return;
      visibleStart = start;
      visibleEnd = end;
      for (const section of sections) clip(section);
    },
    positionAt(time: number) {
      // Find the section using the original fix times, then interpolate on
      // its current curve so the marker stays on the line at every zoom.
      const section = sections[Math.floor(segment(points, time) / SECTION_SIZE)].current;
      const { samples, positions } = section;
      const i = segment(samples, time);
      const u = (time - samples[i].t) / (samples[i + 1].t - samples[i].t);
      return C.Cartesian3.lerp(positions[i], positions[i + 1], u, new C.Cartesian3());
    },
  };
}
