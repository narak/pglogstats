import type { BoundingSphere, Cartesian3, Viewer } from 'cesium';
import {
  angleDelta, chaseDefaults, chaseTurnRate, course, ease, followRange, panCenter, panHalfWindow, rad, type ChaseSettings,
} from '../shared/replayCamera';
import type { TrackPoint } from '../shared/replay';
import { clamp } from '../shared/visualTrack';
import type { CameraMode, Cesium } from './sceneTypes';
import { createRoamControls } from './roam';

// Chase and Free both follow the pilot. Chase also turns with the course.
// Overview hands the camera to the map controls in roam.ts.
export function createReplayCamera(C: Cesium, viewer: Viewer, points: TrackPoint[],
  positionAt: (time: number) => Cartesian3, signal: AbortSignal,
  tap: (x: number, y: number, slop: number) => void) {
  const { camera, scene, canvas } = viewer;
  const controller = scene.screenSpaceCameraController;
  let sphere: BoundingSphere;
  let mode: CameraMode | undefined;
  let chase = chaseDefaults;
  let focus: Cartesian3 | undefined;
  // Bearing is the direction we want to face. Heading eases toward it, then
  // the user's drag offset is added. Angles here are radians, range is metres.
  let heading = -35 * rad, pitch = -25 * rad, range = 4000;
  let bearing = heading, desiredOffset = 0, desiredPitch = pitch, desiredRange = range;
  let manualZoom = false, lastFrame = 0, lastSeek = 0;
  let acquiring = false;
  let chaseOffset = 0, freeHeading: number | undefined;
  let offset = 0, turnRate = 0;
  const roam = createRoamControls(C, viewer, signal, () => fit(sphere));

  function fit(bounds: BoundingSphere) {
    sphere = bounds;
    if (mode !== 'overview') return;
    camera.viewBoundingSphere(sphere, new C.HeadingPitchRange(-35 * rad, -50 * rad, 0));
    camera.lookAtTransform(C.Matrix4.IDENTITY);
    scene.requestRender();
  }

  function zoom(factor: number) {
    if (mode === 'overview') return roam.zoom(factor);
    desiredRange = clamp(desiredRange * factor, 60, 100000);
    manualZoom = true;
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
    origin = pointers.size === 1 && !e.shiftKey && !e.ctrlKey ? point : undefined;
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
      desiredOffset += (e.clientX - last.x) * 0.005;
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

  // The marker stays at target. Aim near the average position so the pilot
  // can circle in a thermal without pulling the map around each turn.
  function chaseAim(target: Cartesian3, t: number, previous?: Cartesian3) {
    const halfWindow = panHalfWindow(points, t, chase);
    if (!halfWindow) return target;
    const center = panCenter(positionAt, t, halfWindow);
    const aim = C.Cartesian3.fromElements(center.x, center.y, center.z);
    // At close zoom, cap the allowed drift at a tenth of the viewing distance.
    const radius = Math.min(chase.panRadiusMetres, range * 0.1);
    // Absorb small movements of the thermal center. On a straight glide
    // the mean coincides with the pilot, so this tolerance vanishes.
    if (previous) {
      const tolerance = Math.min(radius, C.Cartesian3.distance(aim, target)) * 0.1;
      const drift = C.Cartesian3.distance(previous, aim);
      if (drift <= tolerance) C.Cartesian3.clone(previous, aim);
      else C.Cartesian3.lerp(aim, previous, tolerance / drift, aim);
    }
    const separation = C.Cartesian3.distance(aim, target);
    if (separation > radius) C.Cartesian3.lerp(target, aim, radius / separation, aim);
    return aim;
  }

  // t is flight time for sampling the route. dt is real time for easing the
  // camera, capped so the first frame after a pause can't cause a large turn.
  function update(target: Cartesian3, t: number, next: CameraMode, speed: number, seek: number) {
    const now = performance.now();
    const dt = clamp((now - lastFrame) / 1000, 0.001, 0.08);
    lastFrame = now;
    const jump = lastSeek !== seek;
    lastSeek = seek;
    const initial = mode === undefined;
    if (next !== mode) {
      roam.stop();
      const previous = mode;
      // Chase remembers an angle relative to the course. Free remembers an
      // absolute direction even if the pilot turns while we're in another mode.
      if (previous === 'chase') chaseOffset = desiredOffset;
      if (previous === 'free') freeHeading = bearing + desiredOffset;
      turnRate = 0;
      mode = next;
      controller.enableInputs = mode === 'overview';
      if (mode === 'overview') {
        focus = undefined;
        fit(sphere);
        return;
      }
      if (initial) {
        focus = C.Cartesian3.clone(target);
      } else if (previous === 'overview') {
        heading = camera.heading;
        pitch = camera.pitch;
        range = C.Cartesian3.distance(camera.positionWC, sphere.center);
        focus = C.Cartesian3.clone(sphere.center);
        acquiring = true;
      } else heading += offset;
      if (mode === 'free') {
        bearing = freeHeading ?? heading;
        desiredOffset = 0;
      } else {
        desiredOffset = chaseOffset;
        heading -= desiredOffset;
        bearing = heading;
      }
      offset = desiredOffset;
    }
    if (mode === 'overview') return roam.update(dt);
    if (!focus) return;

    if (mode === 'chase') bearing = course(points, t, speed, bearing, chase);
    if (!manualZoom) desiredRange = mode === 'chase' ? followRange(speed) : 4000;
    if (initial) {
      heading = bearing;
      range = desiredRange;
    }
    // Focus is where the camera looks this frame. Ease it toward the new aim,
    // but snap to the pilot after a seek or a large jump in position.
    const aim = mode === 'chase' ? chaseAim(target, t, jump || acquiring ? undefined : focus) : target;
    const distance = C.Cartesian3.distance(focus, aim);
    if (jump || (!acquiring && distance > Math.max(range * 0.6, 250))) {
      C.Cartesian3.clone(aim, focus);
      acquiring = false;
    } else {
      C.Cartesian3.lerp(focus, aim, ease(dt, acquiring ? 0.24 : 0.16), focus);
      // Bound total lag relative to the actual marker, including pan smoothing.
      const lag = C.Cartesian3.distance(focus, target);
      if (lag > range * 0.13) C.Cartesian3.lerp(target, focus, range * 0.13 / lag, focus);
      if (distance < 2) acquiring = false;
    }
    // Seek position immediately, but keep steering smoothly. Dragging
    // adjusts a separate orbit angle without speeding up automatic turns.
    if (mode === 'chase') {
      turnRate = chaseTurnRate(heading, bearing, turnRate, dt, chase);
      heading += turnRate * dt;
    } else {
      heading += angleDelta(heading, bearing) * ease(dt, 0.075);
    }
    offset += (desiredOffset - offset) * ease(dt, 0.075);
    pitch += (desiredPitch - pitch) * ease(dt, 0.09);
    range += (desiredRange - range) * ease(dt, acquiring ? 0.28 : 0.14);
    camera.lookAt(focus, new C.HeadingPitchRange(heading + offset, pitch, range));

    // Check the lens position against loaded terrain (including a ridge behind
    // the pilot). Raise the lens without changing the requested orbit angle.
    const eye = camera.positionCartographic;
    const ground = scene.globe.getHeight(eye);
    if (ground != null && eye.height < ground + 30) {
      const eyeOffset = C.Cartesian3.clone(camera.position);
      eyeOffset.z += ground + 30 - eye.height;
      camera.lookAt(focus, eyeOffset);
    }
    return distance > 0.2 || Math.abs(angleDelta(heading, bearing)) > 0.0005 ||
      Math.abs(turnRate) > 0.0005 || Math.abs(desiredOffset - offset) > 0.0005 ||
      Math.abs(pitch - desiredPitch) > 0.0005 || Math.abs(range - desiredRange) > 0.2;
  }

  function setChase(settings: ChaseSettings) {
    chase = settings;
    scene.requestRender();
  }

  return { fit, update, zoom, setChase };
}
