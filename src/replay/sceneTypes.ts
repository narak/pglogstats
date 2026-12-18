export type Cesium = typeof import('cesium');
export type CameraMode = 'free' | 'chase' | 'overview';
export const defaultReplaySpeed = 32;

export const toggles = {
  smooth: 'Reduce GPS jitter',
  floor: 'Keep track above terrain',
  adaptiveDensity: 'Adaptive path density',
  groundShadow: 'Ground shadow',
  curtain: 'Altitude curtain',
  lighting: 'Slope lighting',
  contours: '100 m contours',
  atmosphere: 'Atmosphere',
  pilotLabel: 'Pilot label',
  waypoints: 'Waypoints',
};

export const defaults = {
  surface: 'satellite',
  scale: 1,
  trailSeconds: 300,
  smooth: true,
  floor: true,
  adaptiveDensity: true,
  groundShadow: true,
  curtain: true,
  lighting: true,
  contours: false,
  atmosphere: true,
  pilotLabel: true,
  waypoints: true,
};
export type Settings = typeof defaults;

export function replayFrameRate() {
  return window.matchMedia('(pointer: coarse), (max-width: 740px)').matches ? 30 : 60;
}
