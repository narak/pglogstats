import { memo, useState, type RefObject } from 'react';
import type { AppData } from '../lib/useData';
import { RATE_WINDOWS } from '../shared/types';
import type { ChaseSettings } from '../shared/replayCamera';
import { ChaseControls } from './ChaseControls';
import { toggles, type Settings } from './sceneTypes';

interface Props extends Pick<AppData, 'windowSeconds' | 'setWindowSeconds'> {
  dialog: RefObject<HTMLDialogElement>;
  options: Settings;
  hasWaypoints: boolean;
  setOptions: (options: Settings) => void;
  speed: number;
  setChase?: (value: ChaseSettings) => void;
  status: string;
  warning: string;
}

const tabs = ['Map & trail', 'Chase camera'];

export const DisplayOptions = memo(function DisplayOptions({
  dialog, options, setOptions, hasWaypoints, windowSeconds, setWindowSeconds, speed, setChase, status, warning,
}: Props) {
  const [tab, setTab] = useState(0);

  function switches(...keys: (keyof typeof toggles)[]) {
    return keys.map(key => (
      <label key={key} className="option-switch">
        {toggles[key]}
        <input type="checkbox" checked={options[key]}
          onChange={e => setOptions({ ...options, [key]: e.target.checked })} />
      </label>
    ));
  }

  return <dialog className="replay-dialog map-options" aria-labelledby="options-heading" ref={dialog}>
    <header>
      <h2 id="options-heading">Display options</h2>
      <button onClick={() => dialog.current?.close()} aria-label="Close display options">×</button>
    </header>
    <div className="options-tabs" role="tablist" aria-label="Display settings">
      {tabs.map((name, i) => (
        <button key={name} id={`options-tab-${i}`} role="tab" aria-selected={tab === i}
          aria-controls={`options-panel-${i}`} tabIndex={tab === i ? 0 : -1} onClick={() => setTab(i)}
          onKeyDown={e => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
            e.preventDefault();
            const next = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : 1 - i;
            setTab(next);
            document.getElementById(`options-tab-${next}`)?.focus();
          }}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {i === 0 ? <path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zm6-3v15m6-12v15"/>
              : <path d="M2 6h13v12H2zm13 4 7-4v12l-7-4z"/>}
          </svg>
          {name}
        </button>
      ))}
    </div>
    <div role="tabpanel" id="options-panel-0" aria-labelledby="options-tab-0" hidden={tab !== 0}>
      <div className="options-grid">
        <section>
          <h3>Flight path</h3>
          <label>Trail length
            <select value={options.trailSeconds} onChange={e => setOptions({ ...options, trailSeconds: +e.target.value })}>
              {[10, 30, 60, 120, 300].map(seconds =>
                <option key={seconds} value={seconds}>{seconds < 60 ? seconds + ' s' : seconds / 60 + ' min'}</option>)}
              <option value={Infinity}>Full</option>
            </select>
          </label>
          <label>Lift window
            <select value={windowSeconds} onChange={e => setWindowSeconds(RATE_WINDOWS[e.target.selectedIndex])}>
              {RATE_WINDOWS.map(seconds => <option key={seconds} value={seconds}>{seconds} s</option>)}
            </select>
          </label>
          {switches('groundShadow', 'curtain', 'pilotLabel')}
        </section>
        <section>
          <h3>Terrain</h3>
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
          {switches('lighting', 'contours', 'atmosphere')}
          {hasWaypoints && switches('waypoints')}
        </section>
      </div>
      <section className="path-options">
        <h3>Track rendering</h3>
        {switches('smooth', 'floor', 'adaptiveDensity')}
      </section>
      <p className="options-status">{status}</p>
      {warning && <p className="map-warning">{warning}</p>}
    </div>
    <div role="tabpanel" id="options-panel-1" aria-labelledby="options-tab-1" hidden={tab !== 1}>
      <ChaseControls speed={speed} apply={setChase} />
    </div>
  </dialog>;
});
