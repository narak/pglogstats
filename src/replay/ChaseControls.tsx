import { memo, useEffect, useState } from 'react';
import { autoWindow, catchUpDegrees, catchUpSpeed, chaseDefaults, type ChaseSettings } from '../shared/replayCamera';

const storageKey = 'pglogstats.chase';
const turning = [
  { key: 'thresholdDegrees', label: 'Heading threshold', min: 0, max: 45, step: 1, unit: '°',
    hint: 'Ignore smaller changes from the last accepted course.' },
  { key: 'degreesPerSecond', label: 'Maximum turn speed', min: 5, max: 45, step: 1, unit: '°/s',
    hint: 'Limit normal turns per second of real time.' },
  { key: 'easingSeconds', label: 'Turn smoothing', min: 0.05, max: 0.8, step: 0.01, unit: ' s',
    hint: 'Higher values ease into and out of turns more slowly.' },
] as const;
const detection = [
  { key: 'windowSeconds', label: 'Heading window', min: 0, max: 120, step: 1, unit: ' s',
    hint: 'Slide left to Auto to average over more time at higher speeds.' },
  { key: 'minimumMetres', label: 'Minimum movement', min: 0, max: 100, step: 1, unit: ' m',
    hint: 'Only turn if the pilot moves this far during the heading window.' },
  { key: 'straightnessPercent', label: 'Minimum straightness', min: 0, max: 100, step: 1, unit: '%',
    hint: 'Compare straight-line distance to distance flown. Raise to ignore more turns in thermals.' },
] as const;
const panning = [
  { key: 'panRadiusMetres', label: 'Pan radius', min: 0, max: 300, step: 5, unit: ' m',
    hint: 'Let the pilot circle this far from center. Zooming in reduces the radius.' },
  { key: 'panWindowSeconds', label: 'Pan window', min: 10, max: 120, step: 5, unit: ' s',
    hint: 'Average the pilot’s position over this much flight time. Longer windows smooth wider turns.' },
] as const;
const controls = [...panning, ...turning, ...detection];

function savedChase() {
  const settings = { ...chaseDefaults };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    if (typeof saved?.fasterCatchUp === 'boolean') settings.fasterCatchUp = saved.fasterCatchUp;
    for (const { key, min, max } of controls) {
      const value = saved?.[key];
      if (Number.isFinite(value) && value >= min && value <= max) settings[key] = value;
    }
  } catch { /* Use defaults when browser storage is unavailable or invalid. */ }
  return settings;
}

interface Props {
  speed: number;
  apply?: (settings: ChaseSettings) => void;
}

export const ChaseControls = memo(function ChaseControls({ speed, apply }: Props) {
  const [settings, setSettings] = useState(savedChase);
  useEffect(() => { apply?.(settings); }, [apply, settings]);

  function change(next: ChaseSettings) {
    setSettings(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch { /* Keep the changes for this replay. */ }
  }

  function slider({ key, label, min, max, step, unit, hint }: typeof controls[number]) {
    const value = settings[key];
    const text = key === 'windowSeconds' && !value ? `Auto · ${Math.round(autoWindow(speed))} s`
      : key === 'panRadiusMetres' && !value ? 'Off' : value + unit;
    return <div key={key}>
      <label htmlFor={key}>{label}<span aria-hidden="true">{text}</span></label>
      <input id={key} type="range" min={min} max={max} step={step} value={value}
        disabled={key === 'panWindowSeconds' && !settings.panRadiusMetres}
        aria-valuetext={text} aria-describedby={key + '-hint'}
        onChange={e => change({ ...settings, [key]: e.target.valueAsNumber })} />
      <p id={key + '-hint'} className="muted">{hint}</p>
    </div>;
  }

  return <>
    <div className="chase-controls">
      <section className="pan-controls"><h3>Panning</h3>{panning.map(slider)}</section>
      <div className="options-grid">
        <section><h3>Turning</h3>{turning.map(slider)}</section>
        <section><h3>Course detection</h3>{detection.map(slider)}</section>
      </div>
      <label className="option-switch chase-catch-up">
        <span>Faster catch-up
          <small id="catch-up-hint" className="muted">
            Allow up to {catchUpSpeed}°/s when the camera is more than {catchUpDegrees}° off course.
          </small>
        </span>
        <input type="checkbox" aria-label="Faster catch-up" aria-describedby="catch-up-hint"
          checked={settings.fasterCatchUp} disabled={settings.degreesPerSecond >= catchUpSpeed}
          onChange={e => change({ ...settings, fasterCatchUp: e.target.checked })} />
      </label>
    </div>
    <footer>
      <p className="muted">Changes apply to Chase and are saved in this browser.</p>
      <button type="button" onClick={() => change(chaseDefaults)}>Reset Chase defaults</button>
    </footer>
  </>;
});
