import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppData } from '../lib/useData';
import type { DerivedFlight } from '../shared/types';
import { clock, sample, withLiftWindow, type Sample, type Track } from '../shared/replay';
import { fmtDate, fmtInt, fmtNum, fmtTime } from '../lib/format';
import { useTrack } from '../lib/useTrack';
import { Viewport } from './Viewport';
import { Profile } from './Profile';
import { defaultReplaySpeed, replayFrameRate, type CameraMode } from './sceneTypes';
import { Shortcuts } from './Shortcuts';
import './replay.css';

interface ScreenProps extends Pick<AppData, 'windowSeconds' | 'setWindowSeconds'> {
  fullscreen: boolean;
  toggleFullscreen: () => void;
  backHref: string;
}

export default function FlightReplay({ flight, ...screen }: ScreenProps & { flight?: DerivedFlight }) {
  const { track, error } = useTrack(flight?.flight.id);
  return <div className="replay">
    {flight && track ? <Player track={track} flight={flight} {...screen} /> :
      <div className="empty">
        <a className="link" href={screen.backHref}>← Flight log</a>
        {!flight || error ? <p role="alert">No replay track available for this flight.</p> : <p>Loading track…</p>}
      </div>}
  </div>;
}

const speeds = [1, 2, 4, 8, 16, 32, 64, 128];

// Player owns one clock for the graph, instruments and 3D scene. All three
// read the same sample whether time advances by playback, a shortcut or a tap.
function Player({ track, flight, backHref, fullscreen, toggleFullscreen, windowSeconds, setWindowSeconds }:
  ScreenProps & { track: Track; flight: DerivedFlight }) {
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(defaultReplaySpeed);
  const [showInfo, setShowInfo] = useState(true);
  const [trailOnly, setTrailOnly] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  // Exploring the whole flight temporarily suspends the chosen follow mode.
  // Return to pilot can then restore either Chase or Free.
  const [follow, setFollow] = useState<Exclude<CameraMode, 'overview'>>('chase');
  const [roaming, setRoaming] = useState(false);
  const [seekId, setSeekId] = useState(0);
  const settings = useRef<HTMLDialogElement>(null);
  const cursor = useRef(0);
  const { duration } = track;
  const replay = useMemo(() => withLiftWindow(track, windowSeconds), [track, windowSeconds]);
  const current = sample(replay, elapsed);

  // Keyboard events and animation frames can arrive before React renders.
  // The ref tracks the latest time immediately, and state drives the next render.
  const advance = useCallback((time: number) => {
    cursor.current = Math.min(duration, Math.max(0, time));
    setElapsed(cursor.current);
  }, [duration]);
  // An explicit seek tells the camera to jump to the pilot's new position.
  // Ordinary playback keeps the same seekId so the camera can ease along.
  const seek = useCallback((time: number) => {
    advance(time);
    setSeekId(n => n + 1);
  }, [advance]);
  const skip = useCallback((delta: number) => seek(cursor.current + delta), [seek]);
  const togglePlay = useCallback(() => {
    if (cursor.current === duration) seek(0);
    setPlaying(value => !value);
  }, [duration, seek]);
  const toggleInfo = useCallback(() => setShowInfo(value => !value), []);
  const toggleTrail = useCallback(() => setTrailOnly(value => !value), []);
  const changeSpeed = useCallback((direction: number) => {
    setSpeed(value => speeds[speeds.indexOf(value) + direction] ?? value);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const interval = 1000 / replayFrameRate();
    let previous = performance.now();
    let next = previous + interval;
    let frame: number;
    function tick(now: number) {
      // Limit catch-up after a stalled frame or a background tab. Convert real
      // milliseconds to flight seconds only when we advance the playhead.
      const delta = Math.min(250, now - previous);
      if (now >= next - 0.5) {
        next = now + interval - Math.max(0, now - next) % interval;
        previous = now;
        advance(cursor.current + delta * speed / 1000);
      }
      if (cursor.current >= duration) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [duration, playing, speed, advance]);

  return <>
    <section className="viewer-panel" aria-label="3D flight replay">
      <div className="flight-bar">
        <a className="back-log" href={backHref} aria-label="Back to flight log" title="Back to flight log">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12H3m8-8-8 8 8 8"/></svg>
        </a>
        {showInfo && <Summary flight={flight} fixes={track.points.length} />}
      </div>
      <Viewport settings={settings} track={track} current={current} pilot={flight.gear?.model || 'Pilot'}
        showInfo={showInfo} toggleInfo={toggleInfo} trailOnly={trailOnly}
        mode={roaming ? 'overview' : follow}
        toggleOverview={() => setRoaming(value => !value)}
        speed={speed} seekId={seekId} seek={seek}
        windowSeconds={windowSeconds} setWindowSeconds={setWindowSeconds}
        fullscreen={fullscreen} toggleFullscreen={toggleFullscreen} />
      {showInfo && <Telemetry current={current} takeoff={flight.flight.takeoffTime} seconds={replay.window} />}
    </section>
    <section className={collapsed ? 'profile collapsed' : 'profile'} aria-label="Altitude and lift">
      <div className="playback">
        <button className="play-toggle" aria-label={playing ? 'Pause' : 'Play'}
          title={playing ? 'Pause (Space)' : 'Play (Space)'} onClick={togglePlay}>
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="currentColor">
            <path d={playing ? 'M4 3h4v14H4zm8 0h4v14h-4z' : 'M4 2L18 10L4 18z'}/>
          </svg>
        </button>
        <div className="play-time"><strong>{clock(elapsed)}</strong><span>{clock(duration)}</span></div>
        <select value={speed} aria-label="Playback speed" onChange={e => setSpeed(+e.target.value)}>
          {speeds.map(n => <option key={n} value={n}>{n}×</option>)}
        </select>
        <div className="camera-switch" role="group" aria-label="Camera mode">
          {(['chase', 'free'] as const).map(mode => (
            <button key={mode} aria-pressed={!roaming && follow === mode}
              title={mode === 'free' ? 'Orbit the pilot manually' : 'Follow the flight direction and adjust the view by dragging'}
              onClick={() => { setFollow(mode); setRoaming(false); }}>
              {mode === 'free' ? 'Free' : 'Chase'}
            </button>
          ))}
        </div>
        <button className="replay-tool" aria-label="Trail only" aria-pressed={trailOnly}
          title={trailOnly ? 'Show full flight path (T)' : 'Show only the trail behind the pilot (T)'}
          onClick={toggleTrail}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 19h1m3 0h2m3 0h4a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h5"/>
            <circle cx="18" cy="5" r="2.5" fill="currentColor"/>
          </svg>
        </button>
        <Shortcuts {...{ duration, seek, skip, togglePlay, changeSpeed, toggleFullscreen, toggleInfo, toggleTrail, settings, backHref }} />
        <button className="replay-tool timeline-toggle" aria-controls="replay-timeline" aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand timeline' : 'Collapse timeline'} onClick={() => setCollapsed(value => !value)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={collapsed ? 'M5 16l7-7 7 7' : 'M5 8l7 7 7-7'}/>
          </svg>
        </button>
      </div>
      <Profile track={replay} current={current} seek={seek} />
    </section>
  </>;
}

function Summary({ flight: f, fixes }: { flight: DerivedFlight; fixes: number }) {
  const fl = f.flight;
  const minutes = Math.round(fl.durationMinutes);
  return <section className="replay-summary" aria-label="Flight summary">
    <div className="flight-identity">
      <h1>{f.site?.name || 'Flight replay'}</h1>
      <p>{fmtDate(f.day)} · {fmtTime(fl.takeoffTime, f.site?.timeZone)}{f.gear && ' · ' + f.gear.name}</p>
    </div>
    <dl className="replay-metrics">
      <div><dt>Track</dt><dd>{fl.totalDistanceKm == null ? '—' : fmtNum(fl.totalDistanceKm) + ' km'}</dd></div>
      <div><dt>Max alt</dt><dd>{fmtInt(fl.maxAltitudeAmsl)} m</dd></div>
      <div><dt>Duration</dt><dd>{minutes >= 60 && Math.floor(minutes / 60) + 'h '}{minutes % 60}m</dd></div>
      <div><dt>GPS fixes</dt><dd>{fmtInt(fixes)}</dd></div>
    </dl>
  </section>;
}

function formatClimb(rate: number) {
  return (rate > 0 ? '+' : '') + fmtNum(rate) + ' m/s';
}

function Telemetry({ current: p, takeoff, seconds }: { current: Sample; takeoff: string; seconds: number }) {
  const utc = new Date(Date.parse(takeoff) + p.t * 1000).toISOString().slice(11, 19);
  const direction = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(p.heading / 45) % 8];
  return <dl className="replay-metrics telemetry" aria-label="Telemetry">
    <div><dt>Altitude</dt><dd>{fmtInt(p.alt)} m</dd></div>
    <div><dt>Ground speed</dt><dd>{fmtNum(p.speed)} km/h</dd></div>
    <div><dt>Lift · {seconds} s</dt><dd>{formatClimb(p.climb)}</dd></div>
    <div><dt>Heading</dt><dd>{Math.round(p.heading) % 360}° {direction}</dd></div>
    <div><dt>Time (UTC)</dt><dd>{utc}</dd></div>
    <div><dt>Position</dt><dd>{Math.abs(p.lat).toFixed(4)}°{p.lat < 0 ? 'S' : 'N'} {Math.abs(p.lng).toFixed(4)}°{p.lng < 0 ? 'W' : 'E'}</dd></div>
  </dl>;
}
