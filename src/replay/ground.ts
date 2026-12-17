import type { Color, GroundPolylinePrimitive, Primitive, Scene, Cartesian3, MaterialAppearance } from 'cesium';
import { segment, type Track, type Position } from '../shared/replay';
import type { Cesium } from './sceneTypes';
import type { createCesiumPath, PathSection } from './path';

type Section = {
  first: number;
  source: PathSection;
  distances: number[];
  corners: number[];
  shadow?: GroundPolylinePrimitive;
  curtain?: Primitive;
};

// Cesium builds each section once. The two material uniforms move the visible
// 30-second window, including fractional fixes during playback and scrubbing.
export function createCesiumGroundTrack(C: Cesium, scene: Scene, flight: Track, color: string) {
  const { points } = flight;
  const sections = new Map<number, Section>();
  let route: ReturnType<typeof createCesiumPath>, showShadow: boolean, showCurtain: boolean;

  function trailMaterial(color: Color) {
    return new C.Material({
      fabric: {
        type: 'RidgelineTrail',
        uniforms: { tint: color, trailStart: 0, trailEnd: 0 },
        source: `
          czm_material czm_getMaterial(czm_materialInput materialInput) {
            float along = materialInput.st.s;
            if (along < trailStart || along > trailEnd) discard;
            czm_material material = czm_getDefaultMaterial(materialInput);
            material.diffuse = tint.rgb;
            material.alpha = tint.a;
            return material;
          }`,
      },
      translucent: true,
    });
  }

  function buildSection(first: number, source: PathSection) {
    const positions: Cartesian3[] = [];
    const distances: number[] = [];
    const corners: number[] = [];
    let length = 0, previous: Cartesian3 | undefined;
    for (let i = 0; i < source.samples.length; i++) {
      const p = source.samples[i];
      const ground = C.Cartesian3.fromDegrees(p.lng, p.lat);
      const step = previous ? C.Cartesian3.distance(previous, ground) : 0;
      // A stationary fix advances the clock without adding a degenerate panel.
      if (!previous || step > 0.001) {
        length += step;
        positions.push(source.positions[i]);
        previous = ground;
      }
      // Cesium maps the shadow by distance and the wall by segment count.
      distances.push(length);
      corners.push(positions.length - 1);
    }
    const section: Section = { first, source, distances, corners };
    if (positions.length < 2) return section;
    if (showShadow) {
      const geometry = new C.GroundPolylineGeometry({ positions, width: 5, granularity: 0 });
      section.shadow = scene.groundPrimitives.add(
        new C.GroundPolylinePrimitive({
          geometryInstances: new C.GeometryInstance({ geometry }),
          appearance: new C.PolylineMaterialAppearance({
            material: trailMaterial(C.Color.BLACK.withAlpha(0.62)),
          }),
          classificationType: C.ClassificationType.TERRAIN,
          allowPicking: false,
        })
      );
    }
    if (showCurtain) {
      // Extend beneath the surface so the terrain depth buffer trims the wall
      // to the currently loaded ridges, including exaggerated terrain.
      const geometry = new C.WallGeometry({
        positions,
        minimumHeights: positions.map(() => -1100),
        granularity: Math.PI,
        vertexFormat: C.VertexFormat.POSITION_NORMAL_AND_ST,
      });
      section.curtain = scene.primitives.add(
        new C.Primitive({
          geometryInstances: new C.GeometryInstance({ geometry }),
          appearance: new C.MaterialAppearance({
            material: trailMaterial(C.Color.fromCssColorString(color).withAlpha(0.3)),
            flat: true,
          }),
          allowPicking: false,
        })
      );
    }
    return section;
  }

  function removeSection(section: Section) {
    if (section.shadow) scene.groundPrimitives.remove(section.shadow);
    if (section.curtain) scene.primitives.remove(section.curtain);
    sections.delete(section.first);
  }

  function cursor(samples: Position[], time: number) {
    const index = segment(samples, time);
    const fraction = (time - samples[index].t) / (samples[index + 1].t - samples[index].t);
    return index + fraction;
  }

  function fractionAlong(values: number[], offset: number) {
    if (offset <= 0) return 0;
    if (offset >= values.length - 1) return 1;
    const i = Math.floor(offset);
    return (values[i] + (values[i + 1] - values[i]) * (offset - i)) / values[values.length - 1];
  }

  function clip(primitive: Primitive | GroundPolylinePrimitive | undefined, values: number[], start: number, end: number) {
    if (!primitive) return;
    const uniforms = (primitive.appearance as MaterialAppearance).material.uniforms;
    uniforms.trailStart = fractionAlong(values, start);
    uniforms.trailEnd = fractionAlong(values, end);
    primitive.show = uniforms.trailEnd > uniforms.trailStart;
  }

  return {
    configure(path: typeof route, shadow: boolean, curtain: boolean) {
      if (path === route && shadow === showShadow && curtain === showCurtain) return;
      for (const section of sections.values()) removeSection(section);
      route = path;
      showShadow = shadow;
      showCurtain = curtain;
      scene.globe.depthTestAgainstTerrain = true;
    },
    update(time: number) {
      if (!showShadow && !showCurtain) return;
      const { sectionSize } = route;
      const startTime = Math.max(flight.start, time - 30);
      const first = Math.floor(segment(points, startTime) / sectionSize) * sectionSize;
      // Prepare the next section ahead of the pilot for asynchronous tessellation.
      const last = Math.min(points.length - 2, segment(points, time) + 12);
      for (const section of sections.values()) {
        if (section.first < first || section.first > last) removeSection(section);
      }
      for (let i = first; i <= last; i += sectionSize) {
        const source = route.sectionAt(i);
        const previous = sections.get(i);
        if (previous && previous.source !== source) removeSection(previous);
        if (!sections.has(i)) sections.set(i, buildSection(i, source));
        const section = sections.get(i)!;
        const start = cursor(source.samples, startTime);
        const end = cursor(source.samples, time);
        clip(section.shadow, section.distances, start, end);
        clip(section.curtain, section.corners, start, end);
      }
    },
  };
}
