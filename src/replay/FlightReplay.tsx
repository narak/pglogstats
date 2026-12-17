import { useCallback, useEffect, useRef, useState } from 'react';
import type { DerivedFlight } from '../shared/types';
import { clock, sample, type Sample, type Track } from '../shared/replay';
import { fmtDate, fmtInt, fmtNum, fmtTime } from '../lib/format';
import { useTrack } from '../lib/useTrack';
import { Viewport } from './Viewport';
import { Profile } from './Profile';
import { replayFrameRate, type CameraMode } from './sceneTypes';
import { Shortcuts } from './Shortcuts';
import './replay.css';

interface ScreenProps {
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

function Player({ track, flight, backHref, fullscreen, toggleFullscreen }: ScreenProps & { track: Track; flight: DerivedFlight }) {
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(16);
  const [showInfo, setShowInfo] = useState(true);
  const [follow, setFollow] = useState<Exclude<CameraMode, 'overview'>>('free');
  const [overview, setOverview] = useState(true);
  const [seekId, setSeekId] = useState(0);
  const cursor = useRef(0);
  const { duration } = track;
  const current = sample(track, elapsed);

  const advance = useCallback((time: number) => {
    cursor.current = Math.min(duration, Math.max(0, time));
    setElapsed(cursor.current);
  }, [duration]);
  const seek = useCallback((time: number) => {
    advance(time);
    setOverview(false);
    setSeekId(n => n + 1);
  }, [advance]);
  const skip = useCallback((delta: number) => seek(cursor.current + delta), [seek]);
  const togglePlay = useCallback(() => {
    if (cursor.current === duration) seek(0);
    if (!playing) setOverview(false);
    setPlaying(value => !value);
  }, [duration, seek, playing]);
  const toggleInfo = useCallback(() => setShowInfo(value => !value), []);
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
      <Viewport track={track} current={current} pilot={flight.gear?.model || 'Pilot'}
        mode={overview ? 'overview' : follow} toggleOverview={() => setOverview(value => !value)}
        speed={speed} seekId={seekId} seek={seek}
        fullscreen={fullscreen} toggleFullscreen={toggleFullscreen} />
      {showInfo && <Telemetry current={current} takeoff={flight.flight.takeoffTime} />}
    </section>
    <section className="profile" aria-label="Altitude and lift">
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
          {(['free', 'skyviz'] as const).map(mode => (
            <button key={mode} aria-pressed={follow === mode}
              title={mode === 'free' ? 'Orbit the pilot manually' : 'Follow the flight direction and adjust the view by dragging'}
              onClick={() => { setFollow(mode); setOverview(false); }}>
              {mode === 'free' ? 'Free' : 'SkyViz'}
            </button>
          ))}
        </div>
        <div className="profile-key"><span>Altitude (m)</span><span>Lift (m/s)</span></div>
        <button className="replay-tool" aria-label="Flight data" aria-pressed={showInfo} onClick={toggleInfo}
          title={showInfo ? 'Hide flight data (I)' : 'Show flight data (I)'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>
          </svg>
        </button>
        <Shortcuts {...{ duration, seek, skip, togglePlay, changeSpeed, toggleFullscreen, toggleInfo, backHref }} />
      </div>
      <Profile track={track} current={current} seek={seek} />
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

function Telemetry({ current: p, takeoff }: { current: Sample; takeoff: string }) {
  const utc = new Date(Date.parse(takeoff) + p.t * 1000).toISOString().slice(11, 19);
  const direction = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(p.heading / 45) % 8];
  return <dl className="replay-metrics telemetry" aria-label="Telemetry">
    <div><dt>Altitude</dt><dd>{fmtInt(p.alt)} m</dd></div>
    <div><dt>Ground speed</dt><dd>{fmtNum(p.speed)} km/h</dd></div>
    <div><dt>Vertical speed</dt><dd>{p.climb > 0 && '+'}{fmtNum(p.climb)} m/s</dd></div>
    <div><dt>Heading</dt><dd>{Math.round(p.heading) % 360}° {direction}</dd></div>
    <div><dt>Time (UTC)</dt><dd>{utc}</dd></div>
    <div><dt>Position</dt><dd>{Math.abs(p.lat).toFixed(4)}°{p.lat < 0 ? 'S' : 'N'} {Math.abs(p.lng).toFixed(4)}°{p.lng < 0 ? 'W' : 'E'}</dd></div>
  </dl>;
}
