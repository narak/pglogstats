import { version } from 'cesium/package.json';
import type { Cesium } from './sceneTypes';

// Match the installed TypeScript definitions. Cesium publishes e.g. 1.140.0
// under releases/1.140, while jsDelivr uses the full npm version.
const sources = [
  `https://cesium.com/downloads/cesiumjs/releases/${version.replace(/\.0$/, '')}/Build/Cesium/`,
  `https://cdn.jsdelivr.net/npm/cesium@${version}/Build/Cesium/`,
];

let loading: Promise<Cesium> | undefined;
let attempt = 0;

async function loadFromCdn(): Promise<Cesium> {
  // Browsers can cache a failed module import. A manual Retry needs a fresh URL.
  const suffix = attempt ? `?retry=${attempt}` : '';
  attempt++;
  for (const base of sources) {
    // Cesium resolves workers, textures and decoders relative to this URL.
    // Set it before the import and keep the stylesheet on the same release.
    Object.assign(window, { CESIUM_BASE_URL: base });
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = base + 'Widgets/widgets.css' + suffix;
    link.crossOrigin = 'anonymous';
    const styles = new Promise<void>((resolve, reject) => {
      link.onload = () => resolve();
      link.onerror = reject;
      document.head.append(link);
    });
    try {
      const [cesium] = await Promise.all([import(/* @vite-ignore */ base + 'index.js' + suffix), styles]);
      return cesium;
    } catch {
      link.remove();
    }
  }
  throw new Error('Unable to load CesiumJS');
}

// Share the engine and stylesheet across replays, including a flight change
// while the first download is still in progress.
export function loadCesium() {
  loading ??= loadFromCdn().catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}
