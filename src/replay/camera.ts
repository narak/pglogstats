import type { BoundingSphere, Cartesian3, Viewer } from 'cesium';
import { angleDelta, course, ease, followRange, rad } from '../shared/replayCamera';
import type { TrackPoint } from '../shared/replay';
import { clamp } from '../shared/visualTrack';
import type { CameraMode, Cesium } from './sceneTypes';

export function createReplayCamera(C: Cesium, viewer: Viewer, points: TrackPoint[], signal: AbortSignal,
  tap: (x: number, y: number, slop: number) => void) {
  const { camera, scene, canvas } = viewer;
  const controller = scene.screenSpaceCameraController;
  let sphere: BoundingSphere;
  let mode: CameraMode = 'overview';
  let focus: Cartesian3 | undefined;
  let heading = -35 * rad, pitch = -25 * rad, range = 4000;
  let bearing = heading, headingOffset = 0, desiredPitch = pitch, desiredRange = range;
  let manualZoom = false, lastFrame = 0, lastSeek = 0;
  let acquiring = false;
  let skyOffset = 0, freeHeading: number | undefined;

  function fit(bounds: BoundingSphere) {
    sphere = bounds;
    if (mode !== 'overview') return;
    camera.viewBoundingSphere(sphere, new C.HeadingPitchRange(-35 * rad, -50 * rad, 0));
    camera.lookAtTransform(C.Matrix4.IDENTITY);
    scene.requestRender();
  }

  function zoom(factor: number) {
    if (mode === 'overview') {
      camera.moveForward(C.Cartesian3.distance(camera.positionWC, sphere.center) * (1 - factor));
    } else {
      desiredRange = clamp(desiredRange * factor, 60, 100000);
      manualZoom = true;
    }
    scene.requestRender();
  }

  // Native Cesium controls own the overview. Pilot-relative gestures adjust
  // the desired pose, leaving one camera writer in preRender.
  const pointers = new Map<number, { x: number; y: number }>();
  let origin: { x: number; y: number } | undefined;
  const pinch = () => {
    const [a, b] = pointers.values();
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const point = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, point);
    origin = pointers.size === 1 ? point : undefined;
    canvas.setPointerCapture(e.pointerId);
  }, { signal });
  canvas.addEventListener('pointermove', e => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const before = pinch();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (origin && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 6) origin = undefined;
    if (mode === 'overview') return;
    if (pointers.size === 1) {
      headingOffset += (e.clientX - last.x) * 0.005;
      desiredPitch = clamp(desiredPitch - (e.clientY - last.y) * 0.2 * rad, -89 * rad, -2 * rad);
      scene.requestRender();
    } else if (before && pinch()) zoom((before / pinch()) ** 0.6);
  }, { signal });
  canvas.addEventListener('pointerup', e => {
    if (!pointers.delete(e.pointerId)) return;
    if (origin && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) <= 6) {
      const rect = canvas.getBoundingClientRect();
      tap(e.clientX - rect.left, e.clientY - rect.top, e.pointerType === 'touch' ? 16 : 9);
    }
    origin = undefined;
  }, { signal });
  function cancel(e: PointerEvent) {
    if (pointers.delete(e.pointerId)) origin = undefined;
  }
  canvas.addEventListener('pointercancel', cancel, { signal });
  canvas.addEventListener('lostpointercapture', cancel, { signal });
  canvas.addEventListener('wheel', e => {
    if (mode === 'overview') return;
    e.preventDefault();
    const pixels = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? canvas.clientHeight : 1);
    zoom(Math.exp(clamp(pixels * (e.ctrlKey ? 0.01 : 0.0018), -1, 1)));
  }, { passive: false, signal });

  function update(target: Cartesian3, t: number, next: CameraMode, speed: number, seek: number) {
    const now = performance.now();
    const dt = clamp((now - lastFrame) / 1000, 0.001, 0.08);
    lastFrame = now;
    const jump = lastSeek !== seek;
    lastSeek = seek;
    if (next !== mode) {
      const previous = mode;
      if (previous === 'skyviz') skyOffset = headingOffset;
      if (previous === 'free') freeHeading = bearing + headingOffset;
      mode = next;
      controller.enableInputs = mode === 'overview';
      if (mode === 'overview') {
        focus = undefined;
        fit(sphere);
        return;
      }
      if (previous === 'overview') {
        heading = camera.heading;
        pitch = camera.pitch;
        range = C.Cartesian3.distance(camera.positionWC, sphere.center);
        focus = C.Cartesian3.clone(sphere.center);
        acquiring = true;
      }
      if (mode === 'free') {
        bearing = freeHeading ?? heading;
        headingOffset = 0;
      } else {
        bearing = course(points, t, speed, heading - skyOffset);
        headingOffset = skyOffset;
      }
    }
    if (mode === 'overview' || !focus) return;

    if (mode === 'skyviz') bearing = course(points, t, speed, bearing);
    if (!manualZoom) desiredRange = mode === 'skyviz' ? followRange(speed) : 4000;
    const delta = angleDelta(heading, bearing + headingOffset);
    const distance = C.Cartesian3.distance(focus, target);
    if (jump || (!acquiring && distance > Math.max(range * 0.6, 250))) {
      C.Cartesian3.clone(target, focus);
      if (jump && mode === 'skyviz') heading = bearing + headingOffset;
      acquiring = false;
    } else {
      // Bound lag in screen space when time is compressed or the user zooms in.
      const alpha = Math.max(ease(dt, acquiring ? 0.24 : 0.16), 1 - range * 0.13 / Math.max(distance, 1));
      C.Cartesian3.lerp(focus, target, alpha, focus);
      if (distance < 2) acquiring = false;
    }
    if (!(jump && mode === 'skyviz')) {
      heading += delta * ease(dt, pointers.size || mode === 'free' ? 0.075 : 0.75);
    }
    pitch += (desiredPitch - pitch) * ease(dt, 0.09);
    range += (desiredRange - range) * ease(dt, acquiring ? 0.28 : 0.14);
    camera.lookAt(focus, new C.HeadingPitchRange(heading, pitch, range));

    // Check the lens position against loaded terrain (including a ridge behind
    // the pilot). Raise the lens without changing the requested orbit angle.
    const eye = camera.positionCartographic;
    const ground = scene.globe.getHeight(eye);
    if (ground != null && eye.height < ground + 30) {
      const offset = C.Cartesian3.clone(camera.position);
      offset.z += ground + 30 - eye.height;
      camera.lookAt(focus, offset);
    }
    return distance > 0.2 || Math.abs(delta) > 0.0005 ||
      Math.abs(pitch - desiredPitch) > 0.0005 || Math.abs(range - desiredRange) > 0.2;
  }

  return { fit, update, zoom };
}
