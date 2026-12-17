import { useEffect, useMemo, useRef, useState } from 'react';
import { useTrack } from '../lib/useTrack';
import { projectPreview } from '../shared/preview';

interface Props {
  id: string;
  href: string;
  enterFullscreen: () => void;
}

export function FlightPreview({ id, href, enterFullscreen }: Props) {
  const { track, error } = useTrack(id);
  const map = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setBounds({ width, height });
    });
    observer.observe(map.current!);
    return () => observer.disconnect();
  }, []);
  const preview = useMemo(() => track && bounds.width > 50 && bounds.height > 60
    ? projectPreview(track, bounds.width, bounds.height) : null, [track, bounds]);

  return <div className="flight-preview">
    <div className="preview-map" ref={map}>
      {preview ? <>
        <svg role="img" aria-label="Overhead flight track from takeoff to landing">
          {preview.tiles.map(tile => <image key={tile.url} x={tile.x} y={tile.y} href={tile.url}
            width={preview.size + 0.5} height={preview.size + 0.5} opacity=".8" />)}
          <path d={preview.path} fill="none" stroke="var(--surface-ink)" strokeWidth="4" strokeLinejoin="round"/>
          <path d={preview.path} fill="none" stroke="var(--accent-primary)" strokeWidth="2" strokeLinejoin="round"/>
          <circle cx={preview.start.x} cy={preview.start.y} r="5" fill="var(--status-success)" stroke="var(--surface-ink)" strokeWidth="2">
            <title>Takeoff</title>
          </circle>
          <circle cx={preview.end.x} cy={preview.end.y} r="4" fill="var(--accent-secondary)" stroke="var(--surface-ink)" strokeWidth="2">
            <title>Landing</title>
          </circle>
        </svg>
        <a href="https://goto.arcgisonline.com/maps/World_Imagery" target="_blank" rel="noreferrer">Esri World Imagery</a>
      </> : <span className="muted">{error ? 'Track unavailable' : 'Loading track…'}</span>}
    </div>
    <a className="replay-link" href={href} onClick={event => {
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) enterFullscreen();
    }}>
      <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M2 7V2h5m6 0h5v5M2 13v5h5m6 0h5v-5" />
        <path d="M8 6.5l5 3.5-5 3.5z" fill="currentColor" />
      </svg>
      View 3D replay
    </a>
  </div>;
}
