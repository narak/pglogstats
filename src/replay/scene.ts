import type { Cartesian3, Viewer, ImageryLayer, TerrainProvider, TileProviderError } from 'cesium';
import type { Sample, Track, TrackPoint, Waypoint } from '../shared/replay';
import { loadCesium } from './loadCesium';
import { createCesiumPath } from './path';
import { createCesiumGroundTrack } from './ground';
import { defaultReplaySpeed, defaults, replayFrameRate, type CameraMode, type Cesium, type Settings } from './sceneTypes';
import { aboveTerrain, displayFixes, smoothTrack, type Floor } from '../shared/visualTrack';
import { createReplayCamera } from './camera';
import { createWaypointLayer, loadFlightWaypoints } from './waypoints';

// Terrain supplies the shape of the ground. Esri and OpenStreetMap supply
// the images draped over it. Only Cesium World Terrain uses the ion token.
async function terrain(C: Cesium) {
  const options = { requestVertexNormals: true };
  let warning = '';
  C.Ion.defaultAccessToken = import.meta.env.VITE_CESIUM_ION_TOKEN?.trim() || '';
  if (C.Ion.defaultAccessToken) {
    try {
      return { provider: await C.createWorldTerrainAsync(options), name: 'World Terrain', warning };
    } catch {
      warning = 'World Terrain unavailable. Using Re:Earth.';
    }
  }
  try {
    const provider = await C.CesiumTerrainProvider.fromUrl(
      'https://terrain.reearth.land/cesium-mesh/ellipsoid/', {
        ...options, credit: new C.Credit('Re:Earth Terrain · Mapterhorn (CC BY 4.0)'),
      },
    );
    return { provider, name: 'Re:Earth terrain', warning };
  } catch {
    return { provider: new C.EllipsoidTerrainProvider(), name: 'Flat globe',
      warning: 'Elevation data unavailable. Showing a flat globe.' };
  }
}

async function sampleFloor(C: Cesium, provider: TerrainProvider, points: TrackPoint[]): Promise<Floor> {
  // Spread the sample budget across the whole route, including both endpoints.
  // aboveTerrain() uses the timestamps to fill in heights between samples.
  const count = Math.min(2000, points.length);
  const samples = Array.from({ length: count }, (_, i) => points[Math.round(i * (points.length - 1) / (count - 1))]);
  const coords = samples.map(p => C.Cartographic.fromDegrees(p.lng, p.lat));
  // A bounded tile level keeps a long cross-country flight from requesting
  // every provider's finest tiles across the full route.
  const heights = await C.sampleTerrain(provider, 13, coords);
  return heights.flatMap((p, i) => Number.isFinite(p.height) ? [{ t: samples[i].t, height: p.height }] : []);
}

// Viewport opens one viewer per flight. This function manages its lifetime
// and map layers. createControls() below handles drawing and camera movement.
export async function openScene(host: HTMLElement, label: HTMLElement, track: Track,
  signal: AbortSignal, notify: (message: string) => void, status: (message: string) => void,
  seek: (time: number) => void, setHasWaypoints: (available: boolean) => void) {
  const C = await loadCesium();
  if (signal.aborted) return;
  // Start on a flat globe while the providers load. React owns the playback
  // clock, so a paused replay can stop drawing once the camera settles.
  const viewer = new C.Viewer(host, {
    terrainProvider: new C.EllipsoidTerrainProvider(), baseLayer: false, animation: false, timeline: false,
    geocoder: false, homeButton: false, sceneModePicker: false, baseLayerPicker: false,
    navigationHelpButton: false, fullscreenButton: false, infoBox: false,
    selectionIndicator: false, scene3DOnly: true, requestRenderMode: true,
    maximumRenderTimeChange: Infinity, showRenderLoopErrors: false,
    targetFrameRate: replayFrameRate(), msaaSamples: 4,
  });
  let retryTimer: number | undefined;
  signal.addEventListener('abort', () => {
    window.clearTimeout(retryTimer);
    viewer.destroy();
  }, { once: true });
  viewer.scene.postProcessStages.fxaa.enabled = true;
  viewer.scene.renderError.addEventListener(() => notify('3D rendering stopped. Reload to retry.'));
  const streets = viewer.imageryLayers.addImageryProvider(new C.OpenStreetMapImageryProvider({
    credit: new C.Credit('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>', true),
  }));
  streets.imageryProvider.errorEvent.addEventListener(() => notify('Some street tiles could not load.'));
  const controls = createControls(C, viewer, track, label, signal, seek);
  let imagery: ImageryLayer | undefined;
  let settings = defaults;
  let terrainName = 'Loading terrain…', terrainWarning = '', imageryWarning = '', waypointWarning = '';

  // Keep the selected surface in settings even during a fallback. The status
  // reports what's visible now, and a late response respects the latest choice.
  function showLayers() {
    streets.show = settings.surface === 'streets' || (settings.surface === 'satellite' && !imagery);
    if (imagery) imagery.show = settings.surface === 'satellite';
    const surface = streets.show ? 'Streets' : imagery?.show ? 'Satellite' : 'Relief';
    status(surface + ' · ' + terrainName);
    notify([terrainWarning, settings.surface === 'satellite' && imageryWarning, waypointWarning].filter(Boolean).join(' '));
    viewer.scene.requestRender();
  }

  // Draw the flight immediately. Late providers update only this live viewer,
  // preserving camera input, playback time and any layer selection.
  controls.configure(settings);
  showLayers();
  void loadFlightWaypoints(track, signal).then(points => {
    if (signal.aborted || !points.length) return;
    controls.setWaypoints(points);
    setHasWaypoints(true);
  }).catch(() => {
    if (signal.aborted) return;
    waypointWarning = 'Waypoints unavailable.';
    showLayers();
  });
  void terrain(C).then(ground => {
    if (signal.aborted) return;
    terrainName = ground.name;
    terrainWarning = ground.warning;
    viewer.terrainProvider = ground.provider;
    ground.provider.errorEvent.addEventListener(() => notify('Some terrain tiles could not load.'));
    showLayers();
    if (ground.provider instanceof C.EllipsoidTerrainProvider) return;
    void sampleFloor(C, ground.provider, controls.points).then(floor => {
      if (!signal.aborted) controls.setFloor(floor);
    }).catch(() => {
      if (!signal.aborted) notify('Track height correction unavailable.');
    });
  });

  // A successful ArcGIS setup only tells us how to request tiles. The tile
  // requests can still fail, leaving the gray globe visible through the layer.
  function loadSatellite(canRetry = true) {
    imageryWarning = '';
    function unavailable() {
      if (signal.aborted) return;
      // A failed tile stays failed in Cesium's layer cache. Replace just this
      // layer on retry so the pilot, camera and playback stay where they are.
      if (imagery) viewer.imageryLayers.remove(imagery);
      imagery = undefined;
      if (canRetry && settings.surface === 'satellite') {
        // Show streets during the delay. Passing false limits recovery to
        // one fresh layer per attempt even if the provider stays offline.
        imageryWarning = 'Satellite imagery unavailable. Retrying…';
        retryTimer = window.setTimeout(() => loadSatellite(false), 2500);
      } else {
        imageryWarning = 'Satellite imagery unavailable. Showing streets.';
      }
      showLayers();
    }

    // Retry individual network errors, timeouts and server errors first.
    // This lets one tile recover without reloading its neighbors.
    const resource = new C.Resource({
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer',
      retryAttempts: 1,
      retryCallback: (_, error) => !signal.aborted && settings.surface === 'satellite'
        && (!error?.statusCode || error.statusCode >= 500 || error.statusCode === 408),
    });
    void C.ArcGisMapServerImageryProvider.fromUrl(resource, {
      enablePickFeatures: false,
      credit: new C.Credit('<a href="https://goto.arcgisonline.com/maps/World_Imagery">Esri World Imagery</a>', true),
    }).then(satellite => {
      if (signal.aborted) return;
      const layer = viewer.imageryLayers.addImageryProvider(satellite);
      imagery = layer;
      layer.contrast = 1.06;
      layer.brightness = 1.08;
      satellite.errorEvent.addEventListener((error: TileProviderError) => {
        // Requests for a removed or hidden layer may finish after a switch.
        if (signal.aborted || layer !== imagery || !layer.show) return;
        // Cesium starts at zero and resets the layer's counter on any success.
        // Wait for a run of failures so an isolated gap keeps the rest visible.
        const consecutiveFailures = error.timesRetried + 1;
        if (consecutiveFailures >= 6) unavailable();
      });
      showLayers();
    }, unavailable);
  }
  loadSatellite();

  return {
    zoom: controls.zoom,
    setChase: controls.setChase,
    update: controls.update,
    configure(next: Settings) {
      if (next === settings) return;
      const surfaceChanged = settings.surface !== next.surface;
      settings = next;
      if (surfaceChanged) {
        // Leaving Satellite cancels the delayed attempt. Selecting it again
        // after a failure gives the user a fresh try without restarting replay.
        window.clearTimeout(retryTimer);
        if (settings.surface === 'satellite' && imageryWarning) loadSatellite();
      }
      controls.configure(settings);
      showLayers();
    },
  };
}

function createControls(C: Cesium, viewer: Viewer, track: Track, label: HTMLElement, signal: AbortSignal,
  seek: (time: number) => void) {
  const { scene, camera } = viewer;
  const { globe } = scene;
  const theme = getComputedStyle(label);
  const amber = theme.getPropertyValue('--accent-primary').trim();
  // These points are for drawing. The graph and instruments still use the
  // recorded fixes, even when the drawn path is smoothed or raised over hills.
  const raw = displayFixes(track.points);
  const smooth = smoothTrack(raw);
  const path = createCesiumPath(C, scene, raw, amber);
  const trail = createCesiumGroundTrack(C, scene, raw, amber);
  let waypoints: ReturnType<typeof createWaypointLayer> | undefined;
  const orbit = createReplayCamera(C, viewer, smooth, path.positionAt, signal, (x, y, slop) => {
    // The tapped segment gives a track timestamp. Player seeks in seconds
    // since the first usable fix, which can start after the log begins.
    const time = path.timeAtPixel(x, y, slop);
    if (time !== undefined) seek(time - track.start);
  });
  globe.baseColor = C.Color.fromCssColorString('#899490');
  globe.maximumScreenSpaceError = 1.25;
  globe.vertexShadowDarkness = 0.52;
  const frame = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(track.center.lng, track.center.lat));
  const ray = C.Matrix4.multiplyByPointAsVector(frame, new C.Cartesian3(0.64, -0.55, -0.54), new C.Cartesian3());
  scene.light = new C.DirectionalLight({ direction: C.Cartesian3.normalize(ray, ray) });
  const contours = C.Material.fromType('ElevationContour', {
    width: 1, spacing: 100, color: C.Color.fromCssColorString('rgba(241,239,230,0.5)'),
  });
  const marker = scene.primitives.add(new C.PointPrimitiveCollection()).add({
    pixelSize: 12, outlineWidth: 2, outlineColor: C.Color.BLACK,
    color: C.Color.fromCssColorString(theme.getPropertyValue('--accent-secondary').trim()),
    disableDepthTestDistance: Infinity,
  });
  let time = track.start, speed = defaultReplaySpeed, seekId = 0;
  let trailOnly = true;
  let mode: CameraMode = 'chase';
  let target: Cartesian3;
  let settings = defaults;
  let floor: Floor = [];
  let redraw = true;
  let framed = false;
  let corrected: TrackPoint[] | undefined;

  // Reuse the height correction until the ground samples or smoothing change.
  // Refit the overview only at startup or when the vertical scale changes.
  // That way a late terrain response won't reset a view the user just panned.
  function updateGeometry() {
    let visual = settings.smooth ? smooth : raw;
    if (settings.floor) {
      corrected ??= aboveTerrain(visual, floor);
      visual = corrected;
    }
    if (!framed || scene.verticalExaggeration !== settings.scale) {
      scene.verticalExaggeration = settings.scale;
      contours.uniforms.spacing = 100 * settings.scale;
      const positions = visual.map(p => C.Cartesian3.fromDegrees(p.lng, p.lat, p.alt * settings.scale));
      const sphere = C.BoundingSphere.fromPoints(positions);
      sphere.radius = Math.max(200, sphere.radius * 1.08);
      orbit.fit(sphere);
      framed = true;
    }
    path.configure(visual, settings.scale, settings.adaptiveDensity);
    trail.configure(path, settings.groundShadow, settings.curtain);
    redraw = true;
    scene.requestRender();
  }

  let settling = false;
  // A camera move can change the detail of the line even while paused.
  // Place the marker on that version of the line before aiming the camera.
  scene.preRender.addEventListener(() => {
    if (path.update(camera.positionWC) || redraw) {
      target = path.positionAt(time);
      marker.position = target;
      const start = Math.max(track.start, time - settings.trailSeconds);
      // Full path reveals the route ahead. The shadow and curtain always
      // cover just the part of the trail the pilot has already flown.
      path.showInterval(trailOnly ? start : track.start, trailOnly ? time : track.start + track.duration);
      trail.update(start, time);
      redraw = false;
    }
    settling = !!orbit.update(target, time, mode, speed, seekId);
    waypoints?.update(target, settings.waypoints);
  });
  // Project the HTML label with the final camera pose for this frame.
  // While easing, request another frame even if playback is paused.
  scene.postRender.addEventListener(() => {
    const xy = C.SceneTransforms.worldToWindowCoordinates(scene, target);
    label.style.visibility = xy ? 'visible' : 'hidden';
    if (xy) label.style.transform = `translate(${xy.x}px,${xy.y}px) translate(-50%, -100%)`;
    if (settling) scene.requestRender();
  });

  return {
    points: smooth,
    zoom: orbit.zoom,
    setChase: orbit.setChase,
    setWaypoints(points: Waypoint[]) {
      waypoints = createWaypointLayer(C, scene, points, theme);
      scene.requestRender();
    },
    setFloor(next: Floor) {
      floor = next;
      corrected = undefined;
      if (settings.floor) updateGeometry();
    },
    configure(options: Settings) {
      if (settings.smooth !== options.smooth) corrected = undefined;
      settings = options;
      updateGeometry();
      globe.enableLighting = options.lighting;
      globe.material = options.contours ? contours : undefined;
      if (scene.skyAtmosphere) scene.skyAtmosphere.show = options.atmosphere;
      globe.showGroundAtmosphere = options.atmosphere;
    },
    update(p: Sample, nextMode: CameraMode, playbackSpeed: number, seekVersion: number, onlyTrail: boolean) {
      trailOnly = onlyTrail;
      time = p.t;
      mode = nextMode;
      speed = playbackSpeed;
      seekId = seekVersion;
      redraw = true;
      scene.requestRender();
    },
  };
}
