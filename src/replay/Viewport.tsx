import { useEffect, useRef, useState, type RefObject } from 'react';
import type { AppData } from '../lib/useData';
import type { Sample, Track } from '../shared/replay';
import { openScene } from './scene';
import { defaults, type CameraMode } from './sceneTypes';
import { DisplayOptions } from './DisplayOptions';

type Scene = Awaited<ReturnType<typeof openScene>>;

interface Props extends Pick<AppData, 'windowSeconds' | 'setWindowSeconds'> {
  settings: RefObject<HTMLDialogElement>;
  track: Track;
  current: Sample;
  pilot: string;
  mode: CameraMode;
  speed: number;
  seekId: number;
  seek: (time: number) => void;
  toggleOverview: () => void;
  showInfo: boolean;
  toggleInfo: () => void;
  trailOnly: boolean;
  fullscreen: boolean;
  toggleFullscreen: () => void;
}

export function Viewport({ settings, track, current, pilot, fullscreen, toggleFullscreen, mode,
  speed, seekId, seek, toggleOverview, windowSeconds, setWindowSeconds, showInfo, toggleInfo, trailOnly }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const [options, setOptions] = useState(defaults);
  const [scene, setScene] = useState<Scene>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState('');
  const [warning, setWarning] = useState('');
  const [hasWaypoints, setHasWaypoints] = useState(false);

  // Opening Cesium is asynchronous. Leaving the flight aborts this attempt
  // so a late download can't attach layers to a viewer we've already closed.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setHasWaypoints(false);
    openScene(host.current!, label.current!, track, signal, message => {
      if (!signal.aborted) setWarning(message);
    }, setStatus, seek, setHasWaypoints).then(result => {
      if (!signal.aborted) setScene(result);
    }).catch(() => {
      if (!signal.aborted) setFailed(true);
      controller.abort();
    });
    return () => controller.abort();
  }, [track, attempt, seek]);

  // Keep the viewer alive across playback ticks. Settings can rebuild the
  // path, while a new sample usually just moves the marker and trail limits.
  useEffect(() => {
    scene?.configure(options);
  }, [scene, options]);
  useEffect(() => {
    scene?.update(current, mode, speed, seekId, trailOnly);
  }, [scene, current, mode, speed, seekId, trailOnly]);

  const screenLabel = fullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
  const following = mode !== 'overview';
  const viewLabel = following ? 'Following pilot · Fit entire flight' : 'Return to pilot';
  return <>
    <div className="replay-map">
      <div className="globe" ref={host} data-roaming={mode === 'overview'}
        aria-label="3D map. Click the flight path to seek. Press ? for camera controls." />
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
          <button aria-label="Follow pilot" title={viewLabel} aria-pressed={following}
            onClick={toggleOverview}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="8"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3"/>
              <circle cx="12" cy="12" r="3" fill={following ? 'currentColor' : 'none'}/>
            </svg>
          </button>
        </>}
        <button aria-label="Display options" title="Display options (O)" onClick={() => settings.current?.showModal()}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10" />
            <circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/>
          </svg>
        </button>
        <button aria-label="Flight data" aria-pressed={showInfo} onClick={toggleInfo}
          title={showInfo ? 'Hide flight data (I)' : 'Show flight data (I)'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>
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
    <DisplayOptions dialog={settings} options={options} setOptions={setOptions}
      hasWaypoints={hasWaypoints}
      windowSeconds={windowSeconds} setWindowSeconds={setWindowSeconds} speed={speed} setChase={scene?.setChase}
      status={status || (failed ? 'Unavailable' : 'Loading Cesium…')} warning={warning} />
  </>;
}
