import type { Cartesian3, Viewer } from 'cesium';
import { rad } from '../shared/replayCamera';
import { clamp } from '../shared/visualTrack';
import type { Cesium } from './sceneTypes';

export const roamHelp = [
  ['Drag', 'Pan the map'],
  ['Right or middle drag', 'Orbit and tilt'],
  ['Shift + drag', 'Look around in place'],
  ['Wheel / pinch', 'Zoom at the pointer'],
  ['W A S D', 'Pan forward, left, back, right'],
  ['Q / E', 'Orbit left or right'],
  ['R / V', 'Tilt up or down'],
  ['+ / −', 'Zoom in or out'],
  ['Shift', 'Move faster with the keyboard'],
  ['H', 'Refit the flight'],
];

export function createRoamControls(C: Cesium, viewer: Viewer, signal: AbortSignal,
  refit: () => void) {
  const { camera, canvas, scene } = viewer;
  const controller = scene.screenSpaceCameraController;
  const { LEFT_DRAG, WHEEL, PINCH } = C.CameraEventType;
  controller.zoomEventTypes = [WHEEL, PINCH];
  controller.tiltEventTypes = [PINCH, { eventType: LEFT_DRAG, modifier: C.KeyboardEventModifier.CTRL }];
  controller.inertiaSpin = 0.65;
  controller.inertiaZoom = 0.65;
  controller.zoomFactor = 3;
  controller.minimumZoomDistance = 10;

  const held = new Set<string>();
  // Keep quick taps until the next requested frame, even when paused.
  const pending = new Set<string>();
  let fast = false;
  let drag: { id: number; x: number; y: number; center?: Cartesian3 } | undefined;
  function stop() {
    drag = undefined;
    held.clear();
    pending.clear();
    fast = false;
  }

  window.addEventListener('blur', stop, { signal });
  document.addEventListener('visibilitychange', stop, { signal });
  document.addEventListener('focusin', e => {
    if (e.target instanceof Element && e.target.closest('dialog, input, select, textarea')) stop();
  }, { signal });
  function keyName(e: KeyboardEvent) {
    if (e.code === 'Equal' || e.key === '+') return '=';
    if (e.code === 'Minus') return '-';
    return e.key.toLowerCase();
  }
  window.addEventListener('keydown', e => {
    if (!controller.enableInputs || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input, select, textarea'))) return;
    if (document.querySelector('.replay dialog[open]')) return;
    fast = e.shiftKey;
    const key = keyName(e);
    if (!/^[wasdqervh=-]$/.test(key)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (key === 'h') {
      stop();
      refit();
      return;
    }
    held.add(key);
    pending.add(key);
    scene.requestRender();
  }, { signal });
  window.addEventListener('keyup', e => {
    fast = e.shiftKey;
    held.delete(keyName(e));
  }, { signal });

  function pivot() {
    const pixel = new C.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
    const ray = camera.getPickRay(pixel);
    return (ray && scene.globe.pick(ray, scene)) ?? camera.pickEllipsoid(pixel);
  }

  function distance(center?: Cartesian3) {
    const eye = camera.positionCartographic;
    return center ? C.Cartesian3.distance(center, camera.positionWC)
      : Math.max(30, eye.height - (scene.globe.getHeight(eye) ?? 0));
  }

  function zoom(factor: number, range = distance(pivot())) {
    camera.moveForward(range - Math.max(controller.minimumZoomDistance, range * factor));
    scene.requestRender();
  }

  // Keep the terrain under the center fixed for the entire gesture. Use
  // screen pixels so a drag feels the same at every altitude.
  canvas.addEventListener('pointerdown', e => {
    if (!controller.enableInputs || (e.button !== 1 && e.button !== 2)) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, center: pivot() };
  }, { signal });
  canvas.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    rotate(drag.center, (e.clientX - drag.x) * 0.24 * rad, (drag.y - e.clientY) * 0.2 * rad);
    drag.x = e.clientX;
    drag.y = e.clientY;
    scene.requestRender();
  }, { signal });
  canvas.addEventListener('lostpointercapture', e => {
    if (drag?.id === e.pointerId) drag = undefined;
  }, { signal });
  canvas.addEventListener('contextmenu', e => {
    if (controller.enableInputs) e.preventDefault();
  }, { signal });

  function rotate(center: Cartesian3 | undefined, yaw: number, tilt: number) {
    if (!center) {
      // The center ray can miss the globe when looking toward the sky.
      camera.setView({ orientation: {
        heading: camera.heading + yaw, pitch: clamp(camera.pitch + tilt, -89 * rad, 89 * rad), roll: 0,
      } });
      return;
    }
    // Measure angles in the terrain point's local frame to keep it centered.
    const frame = C.Transforms.eastNorthUpToFixedFrame(center);
    camera.lookAtTransform(frame);
    const { x, y, z } = camera.direction;
    const heading = Math.atan2(x, y) + yaw;
    const pitch = clamp(Math.atan2(z, Math.hypot(x, y)) + tilt, -89 * rad, -3 * rad);
    camera.lookAtTransform(frame, new C.HeadingPitchRange(heading, pitch, C.Cartesian3.magnitude(camera.position)));
    camera.lookAtTransform(C.Matrix4.IDENTITY);
  }

  const down = (key: string) => Number(held.has(key) || pending.has(key));
  function update(dt: number) {
    if (!held.size && !pending.size) return false;
    const x = down('d') - down('a'), y = down('w') - down('s');
    const yaw = down('e') - down('q'), tilt = down('r') - down('v');
    const zoomIn = down('=') - down('-');
    pending.clear();
    const step = dt * (fast ? 2 : 1);
    const center = pivot();
    const range = distance(center);
    if (yaw || tilt) rotate(center, yaw * step * 50 * rad, tilt * step * 35 * rad);
    if (zoomIn) zoom(Math.exp(-zoomIn * step), range);
    if (x || y) {
      // Move parallel to the ground, even when looking straight down.
      const up = scene.globe.ellipsoid.geodeticSurfaceNormal(camera.positionWC);
      const forward = C.Cartesian3.cross(up, camera.rightWC, new C.Cartesian3());
      C.Cartesian3.normalize(forward, forward);
      const right = C.Cartesian3.cross(forward, up, new C.Cartesian3());
      const metres = range * 0.55 * step / Math.hypot(x, y);
      camera.move(forward, y * metres);
      camera.move(right, x * metres);
    }
    return true;
  }
  return { stop, update, zoom };
}
