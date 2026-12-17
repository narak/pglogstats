import { useMemo, useState, type PointerEvent } from 'react';
import { clock, sample, type Sample, type Track } from '../shared/replay';
import { fmtInt, fmtNum } from '../lib/format';

function ceiling(value: number) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return unit * ([1, 2, 2.5, 5, 10].find(x => x * unit >= value) ?? 10);
}

// Keep the two full-resolution paths fixed while the cursor moves.
function profile(track: Track) {
  let low = 0, high = 0, lift = 1;
  for (const p of track.points) {
    low = Math.min(low, p.alt);
    high = Math.max(high, p.alt);
    lift = Math.max(lift, Math.abs(p.climb));
  }
  const step = ceiling((high - low) / 4);
  const min = Math.floor(low / step) * step;
  const max = Math.max(min + step, Math.ceil(high / step) * step);
  const limit = ceiling(lift);
  const altitudeY = (alt: number) => 100 * (max - alt) / (max - min);
  const liftY = (rate: number) => 50 - 50 * rate / limit;
  const path = (y: (p: Track['points'][number]) => number) => 'M' + track.points.map(p =>
    (1000 * (p.t - track.start) / track.duration).toFixed(2) + ',' + y(p).toFixed(2)).join(' ');
  const altitude = path(p => altitudeY(p.alt));
  const climb = path(p => liftY(p.climb));
  const labels = Array.from({ length: 1 + (max - min) / step }, (_, i) => min + i * step);
  return { altitudeY, liftY, plot: <>
    {labels.map(alt => <div className="profile-grid" key={alt} style={{ top: altitudeY(alt) + '%' }}>
      <span>{fmtInt(alt)}</span>
    </div>)}
    {[limit, limit / 2, 0, -limit / 2, -limit].map(rate =>
      <span key={rate} className="profile-rate" style={{ top: liftY(rate) + '%' }}>
        {rate > 0 && '+'}{rate}
      </span>)}
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="height-fill" x2="0" y2="1">
          <stop stopColor="var(--accent-primary)" stopOpacity=".32"/>
          <stop offset="1" stopColor="var(--accent-primary)" stopOpacity=".025"/>
        </linearGradient>
      </defs>
      <path d={altitude + ' L1000,100 H0 Z'} fill="url(#height-fill)"/>
      <path d={altitude} fill="none" stroke="var(--accent-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
      <path d="M0 50H1000" stroke="var(--accent-secondary)" strokeDasharray="5 5" opacity=".55" vectorEffect="non-scaling-stroke"/>
      <path d={climb} fill="none" stroke="var(--accent-secondary)" strokeWidth="1.2" vectorEffect="non-scaling-stroke"/>
    </svg>
    <div className="profile-times">{Array.from({ length: 7 }, (_, i) =>
      <span key={i}>{clock(track.duration * i / 6)}</span>)}</div>
  </> };
}

interface Props {
  track: Track;
  current: Sample;
  seek: (seconds: number) => void;
}

export function Profile({ track, current, seek }: Props) {
  const { plot, altitudeY, liftY } = useMemo(() => profile(track), [track]);
  const [hover, setHover] = useState<number | null>(null);
  const elapsed = current.t - track.start;
  const pointerTime = (e: PointerEvent) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - left) / width)) * track.duration;
  };
  const preview = hover === null ? null : sample(track, hover);
  return (
    <div className="profile-plot" role="slider" aria-label="Seek by altitude and lift" tabIndex={0}
      aria-valuemin={0} aria-valuemax={track.duration} aria-valuenow={Math.round(elapsed)}
      aria-valuetext={clock(elapsed)}
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId);
        seek(pointerTime(e));
        setHover(null);
      }}
      onPointerMove={e => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(pointerTime(e));
        else if (e.pointerType === 'mouse') setHover(pointerTime(e));
      }}
      onPointerLeave={() => setHover(null)}>
      {plot}
      <div className="profile-cursor" style={{ left: elapsed / track.duration * 100 + '%' }}>
        <i style={{ top: altitudeY(current.alt) + '%' }}/>
        <i style={{ top: liftY(current.climb) + '%' }}/>
      </div>
      {hover !== null && preview && <div className="profile-preview" style={{ left: 100 * hover / track.duration + '%' }}>
        <span style={hover > track.duration / 2 ? { right: 6 } : { left: 6 }}>
          {clock(hover)} · {fmtInt(preview.alt)} m · {fmtNum(preview.climb)} m/s
        </span>
      </div>}
    </div>
  );
}
