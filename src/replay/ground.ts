import type { Color, GroundPolylinePrimitive, Primitive, Scene, Cartesian3, MaterialAppearance } from 'cesium';
import { segment, type TrackPoint } from '../shared/replay';
import { clipTrail } from '../shared/trail';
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

// Move the visible interval without rebuilding the terrain geometry.
export function createCesiumGroundTrack(C: Cesium, scene: Scene, points: TrackPoint[], color: string) {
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

  function clip(primitive: Primitive | GroundPolylinePrimitive | undefined, source: PathSection,
    values: number[], start: number, end: number) {
    if (!primitive) return;
    const uniforms = (primitive.appearance as MaterialAppearance).material.uniforms;
    primitive.show = clipTrail(uniforms, source.samples, values, start, end);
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
    update(startTime: number, time: number) {
      if (!showShadow && !showCurtain) return;
      const { sectionSize } = route;
      const first = Math.floor(segment(points, startTime) / sectionSize) * sectionSize;
      // Prepare the next section ahead of the pilot for asynchronous tessellation.
      const last = Math.min(points.length - 2, segment(points, time) + 12);
      for (const section of sections.values()) {
        if (section.first < first || section.first > last) removeSection(section);
      }
      for (let i = first; i <= last; i += sectionSize) {
        const source = route.sectionAt(i);
        const previous = sections.get(i);
        // A change in path detail replaces the source object. Rebuild only
        // those sections so the curtain still meets the line after zooming.
        if (previous && previous.source !== source) removeSection(previous);
        if (!sections.has(i)) sections.set(i, buildSection(i, source));
        const section = sections.get(i)!;
        clip(section.shadow, source, section.distances, startTime, time);
        clip(section.curtain, source, section.corners, startTime, time);
      }
    },
  };
}
