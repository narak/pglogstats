import 'cesium/Build/Cesium/Widgets/widgets.css';
import type { Cartesian3, Viewer, ImageryLayer, TerrainProvider } from 'cesium';
import type { Sample, Track, TrackPoint, Waypoint } from '../shared/replay';
import { createCesiumPath } from './path';
import { createCesiumGroundTrack } from './ground';
import { defaultReplaySpeed, defaults, replayFrameRate, type CameraMode, type Cesium, type Settings } from './sceneTypes';
import { aboveTerrain, displayFixes, smoothTrack, type Floor } from '../shared/visualTrack';
import { createReplayCamera } from './camera';
import { createWaypointLayer } from './waypoints';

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
  const count = Math.min(2000, points.length);
  const samples = Array.from({ length: count }, (_, i) => points[Math.round(i * (points.length - 1) / (count - 1))]);
  const coords = samples.map(p => C.Cartographic.fromDegrees(p.lng, p.lat));
  // A bounded tile level keeps a long cross-country flight from requesting
  // every provider's finest tiles across the full route.
  const heights = await C.sampleTerrain(provider, 13, coords);
  return heights.flatMap((p, i) => Number.isFinite(p.height) ? [{ t: samples[i].t, height: p.height }] : []);
}

export async function openScene(host: HTMLElement, label: HTMLElement, track: Track,
  signal: AbortSignal, notify: (message: string) => void, status: (message: string) => void,
  seek: (time: number) => void, waypointUrl?: string) {
  const base = new URL(import.meta.env.BASE_URL + 'cesium/', document.baseURI).href;
  Object.assign(window, { CESIUM_BASE_URL: base });
  const C: Cesium = await import(/* @vite-ignore */ base + 'index.js');
  if (signal.aborted) return;
  const viewer = new C.Viewer(host, {
    terrainProvider: new C.EllipsoidTerrainProvider(), baseLayer: false, animation: false, timeline: false,
    geocoder: false, homeButton: false, sceneModePicker: false, baseLayerPicker: false,
    navigationHelpButton: false, fullscreenButton: false, infoBox: false,
    selectionIndicator: false, scene3DOnly: true, requestRenderMode: true,
    maximumRenderTimeChange: Infinity, showRenderLoopErrors: false,
    targetFrameRate: replayFrameRate(), msaaSamples: 4,
  });
  signal.addEventListener('abort', () => viewer.destroy(), { once: true });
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
  if (waypointUrl) {
    void fetch(waypointUrl, { signal }).then(response => {
      if (!response.ok) throw new Error('Missing waypoints');
      return response.json();
    }).then(points => {
      if (!signal.aborted) controls.setWaypoints(points);
    }).catch(() => {
      if (signal.aborted) return;
      waypointWarning = 'Waypoints unavailable.';
      showLayers();
    });
  }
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
  void C.ArcGisMapServerImageryProvider.fromUrl(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer', {
      enablePickFeatures: false,
      credit: new C.Credit('<a href="https://goto.arcgisonline.com/maps/World_Imagery">Esri World Imagery</a>', true),
    },
  ).then(satellite => {
    if (signal.aborted) return;
    imagery = viewer.imageryLayers.addImageryProvider(satellite);
    imagery.contrast = 1.06;
    imagery.brightness = 1.08;
    satellite.errorEvent.addEventListener(() => notify('Some satellite tiles could not load.'));
    showLayers();
  }).catch(() => {
    if (signal.aborted) return;
    imageryWarning = 'Satellite imagery unavailable. Showing streets.';
    showLayers();
  });
  return {
    zoom: controls.zoom,
    setChase: controls.setChase,
    update: controls.update,
    configure(next: Settings) {
      if (next === settings) return;
      settings = next;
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
  const raw = displayFixes(track.points);
  const smooth = smoothTrack(raw);
  const path = createCesiumPath(C, scene, raw, amber);
  const trail = createCesiumGroundTrack(C, scene, raw, amber);
  let waypoints: ReturnType<typeof createWaypointLayer> | undefined;
  const orbit = createReplayCamera(C, viewer, smooth, path.positionAt, signal, (x, y, slop) => {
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
  scene.preRender.addEventListener(() => {
    if (path.update(camera.positionWC) || redraw) {
      target = path.positionAt(time);
      marker.position = target;
      const start = Math.max(track.start, time - settings.trailSeconds);
      path.showInterval(trailOnly ? start : track.start, trailOnly ? time : track.start + track.duration);
      trail.update(start, time);
      redraw = false;
    }
    settling = !!orbit.update(target, time, mode, speed, seekId);
    waypoints?.update(target, settings.waypoints);
  });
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
