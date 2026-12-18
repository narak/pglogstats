import type { Cartesian3, Scene } from 'cesium';
import type { Track, Waypoint } from '../shared/replay';
import { nearbyWaypoints } from '../shared/waypoints';
import type { Cesium } from './sceneTypes';

// Fetch once when a 3D replay opens. Cache only a successful download so a
// canceled or failed request can be retried when the next flight opens.
let catalog: Waypoint[] | undefined;
export async function loadFlightWaypoints(track: Track, signal: AbortSignal) {
  if (!catalog) {
    const response = await fetch(`${import.meta.env.BASE_URL}waypoints.json`, { signal });
    if (!response.ok) throw new Error('Missing waypoint catalog');
    const points: Waypoint[] = await response.json();
    if (!Array.isArray(points)) throw new Error('Invalid waypoint catalog');
    catalog = points;
  }
  // Match the recorded fixes once per flight, before any display smoothing.
  return nearbyWaypoints(catalog, track.points);
}

export function createWaypointLayer(C: Cesium, scene: Scene, points: Waypoint[], theme: CSSStyleDeclaration) {
  const layer = new C.LabelCollection({ scene });
  scene.primitives.add(layer);
  const panel = scene.canvas.closest('.viewer-panel');
  const color = (key: string) => C.Color.fromCssColorString(theme.getPropertyValue(key).trim());
  const ink = color('--surface-ink'), mint = color('--status-success'), text = color('--text-primary');
  const font = `600 14px ${theme.getPropertyValue('--font-ui').trim()}`;
  const above = new C.Cartesian2(0, -11), below = new C.Cartesian2(0, 11);
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = font;
  const entries = points.map(({ name, code, lat, lon }) => {
    const position = C.Cartesian3.fromDegrees(lon, lat);
    const anchor = {
      position, heightReference: C.HeightReference.CLAMP_TO_GROUND,
      horizontalOrigin: C.HorizontalOrigin.CENTER,
      // Keep individual letters from being clipped by the slope at the pin.
      disableDepthTestDistance: Infinity,
    };
    const marker = layer.add({
      ...anchor, text: '◆', font: '22px sans-serif', verticalOrigin: C.VerticalOrigin.CENTER,
      style: C.LabelStyle.FILL_AND_OUTLINE, fillColor: mint, outlineColor: ink, outlineWidth: 2,
      distanceDisplayCondition: new C.DistanceDisplayCondition(0, 45000),
      scaleByDistance: new C.NearFarScalar(2500, 1, 20000, 0.7),
    });
    const label = layer.add({
      ...anchor, text: name, font, fillColor: text, verticalOrigin: C.VerticalOrigin.BOTTOM,
      pixelOffset: above, showBackground: true,
      backgroundColor: ink.withAlpha(0.84), backgroundPadding: new C.Cartesian2(5, 3),
    });
    return {
      marker, label, name, code, position, distance: 0,
      nameWidth: measure.measureText(name).width, codeWidth: measure.measureText(code).width,
    };
  });

  // Give nearby landmarks first choice of space and keep the pilot visible.
  function update(pilot: Cartesian3, visible: boolean) {
    layer.show = visible;
    if (!visible) return;
    const { left, top, width, height } = scene.canvas.getBoundingClientRect();
    const occupied: { left: number; top: number; right: number; bottom: number }[] = [];
    panel?.querySelectorAll('.flight-bar, .camera-tools, .telemetry').forEach(el => {
      const rect = el.getBoundingClientRect();
      occupied.push({ left: rect.left - left, top: rect.top - top, right: rect.right - left, bottom: rect.bottom - top });
    });
    const limit = occupied.length + (width < 650 ? 6 : 12);
    const dot = C.SceneTransforms.worldToWindowCoordinates(scene, pilot);
    for (const entry of entries) entry.distance = C.Cartesian3.distance(scene.camera.positionWC, entry.position);
    entries.sort((a, b) => a.distance - b.distance);
    for (const { marker, label, name, code, nameWidth, codeWidth, distance } of entries) {
      const pt = marker.computeScreenSpacePosition(scene);
      // A launch or landing can lie directly under the pilot at map scale.
      marker.show = !pt || !dot || Math.hypot(pt.x - dot.x, pt.y - dot.y) > 13;
      if (!pt || distance >= 36000 || occupied.length >= limit) {
        label.show = false;
        continue;
      }
      const near = distance < 7500 && Math.min(pt.x, width - pt.x) > nameWidth / 2 + 9;
      const halfWidth = (near ? nameWidth : codeWidth) / 2 + 9;
      // Put a launch name below the pilot when both share the same position.
      const underPilot = dot && Math.abs(dot.x - pt.x) < halfWidth + 16 && Math.abs(dot.y - pt.y) < 45;
      const y = pt.y + (underPilot ? 23 : -23);
      const show = pt.x > halfWidth && pt.x < width - halfWidth && y > 14 && y < height - 14 &&
        !(dot && Math.abs(dot.x - pt.x) < halfWidth + 14 && y > dot.y - 125 && y < dot.y + 22) &&
        !occupied.some(r => pt.x + halfWidth > r.left && pt.x - halfWidth < r.right &&
          y + 19 > r.top && y - 19 < r.bottom);
      label.show = show;
      if (show) {
        label.text = near ? name : code;
        label.verticalOrigin = underPilot ? C.VerticalOrigin.TOP : C.VerticalOrigin.BOTTOM;
        label.pixelOffset = underPilot ? below : above;
        occupied.push({ left: pt.x - halfWidth, top: y - 19, right: pt.x + halfWidth, bottom: y + 19 });
      }
    }
  }
  return { update };
}
