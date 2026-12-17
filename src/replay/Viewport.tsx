import { useEffect, useRef, useState } from 'react';
import type { Sample, Track } from '../shared/replay';
import { openScene } from './scene';
import { defaults, toggles, type CameraMode } from './sceneTypes';

type Scene = Awaited<ReturnType<typeof openScene>>;

interface Props {
  track: Track;
  current: Sample;
  pilot: string;
  mode: CameraMode;
  speed: number;
  seekId: number;
  seek: (time: number) => void;
  toggleOverview: () => void;
  fullscreen: boolean;
  toggleFullscreen: () => void;
}

export function Viewport({ track, current, pilot, fullscreen, toggleFullscreen, mode,
  speed, seekId, seek, toggleOverview }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const settings = useRef<HTMLDialogElement>(null);
  const [scene, setScene] = useState<Scene>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState('');
  const [warning, setWarning] = useState('');
  const [options, setOptions] = useState(defaults);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    openScene(host.current!, label.current!, track, signal, message => {
      if (!signal.aborted) setWarning(message);
    }, setStatus, seek).then(result => {
      if (!signal.aborted) setScene(result);
    }).catch(() => {
      if (!signal.aborted) setFailed(true);
      controller.abort();
    });
    return () => controller.abort();
  }, [track, attempt, seek]);

  useEffect(() => {
    scene?.configure(options);
  }, [scene, options]);
  useEffect(() => {
    scene?.update(current, mode, speed, seekId);
  }, [scene, current, mode, speed, seekId]);

  const screenLabel = fullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
  const viewLabel = mode === 'overview' ? 'Return to pilot' : 'Fit entire flight';
  return <>
    <div className="replay-map">
      <div className="globe" ref={host} aria-label="3D map. Click the flight path to seek." />
      <div ref={label} className="pilot-tag" hidden={!options.pilotLabel || !scene}>{pilot}</div>
      <div className="camera-tools">
        {document.fullscreenEnabled && <button aria-label={screenLabel} title={screenLabel + ' (F)'} onClick={toggleFullscreen}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d={fullscreen
              ? 'M2 7h5V2m6 0v5h5M2 13h5v5m6 0v-5h5'
              : 'M2 7V2h5m6 0h5v5M2 13v5h5m6 0h5v-5'} />
          </svg>
        </button>}
        {scene && <>
          <button aria-label="Zoom in" onClick={() => scene.zoom(0.7)}>+</button>
          <button aria-label="Zoom out" onClick={() => scene.zoom(1 / 0.7)}>−</button>
          <button aria-label={viewLabel} title={viewLabel} aria-pressed={mode === 'overview'}
            onClick={toggleOverview}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7V3h4m6 0h4v4m0 6v4h-4m-6 0H3v-4"/><circle cx="10" cy="10" r="2"/></svg>
          </button>
        </>}
        <button aria-label="Display options" title="Display options" onClick={() => settings.current?.showModal()}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10" />
            <circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/>
          </svg>
        </button>
      </div>
      {!scene && <div className="map-placeholder" role="status">
        {failed ? <>
          <p>3D view unavailable. Check WebGL and your connection.</p>
          <button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry</button>
        </> : 'Loading 3D view…'}
      </div>}
    </div>
    <dialog className="replay-dialog map-options" aria-label="Display options" ref={settings}>
      <header><h2>Display options</h2>
        <button onClick={() => settings.current?.close()} aria-label="Close display options">×</button>
      </header>
      <p className="muted">{status || (failed ? 'Unavailable' : 'Loading Cesium…')}</p>
      {warning && <p className="map-warning" role="status">{warning}</p>}
      <div>
        <label>Surface
          <select value={options.surface} onChange={e => setOptions({ ...options, surface: e.target.value })}>
            <option value="satellite">Satellite imagery</option>
            <option value="streets">Streets</option>
            <option value="plain">Relief only</option>
          </select>
        </label>
        <label>Height
          <select value={options.scale} onChange={e => setOptions({ ...options, scale: +e.target.value })}>
            <option value="1">True scale</option>
            <option value="1.5">1.5×</option>
            <option value="2">2×</option>
          </select>
        </label>
        {(Object.keys(toggles) as (keyof typeof toggles)[]).map(key => (
          <label key={key}>
            <input type="checkbox" checked={options[key]}
              onChange={e => setOptions({ ...options, [key]: e.target.checked })} />
            {toggles[key]}
          </label>
        ))}
      </div>
    </dialog>
  </>;
}
