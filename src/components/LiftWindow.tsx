import { useId, useState } from 'react';
import type { AppData } from '../lib/useData';
import { RATE_WINDOWS } from '../shared/types';

export function LiftWindow({ data }: { data: AppData }) {
  const id = useId();
  const [showHelp, setShowHelp] = useState(false);

  return (
    <div className="lift-window" onKeyDown={(event) => {
      if (event.key === 'Escape') setShowHelp(false);
    }}>
      <div className="window-label">
        Lift window
        <button
          type="button"
          className="window-info"
          aria-label="How are lift and sink calculated?"
          aria-expanded={showHelp}
          aria-controls={id}
          onClick={() => setShowHelp(!showHelp)}
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="10" cy="10" r="8" />
            <path d="M10 9v5M10 6v.3" strokeLinecap="round" strokeWidth="2" />
          </svg>
        </button>
      </div>
      <div className="segments window-menu" role="radiogroup" aria-label="Lift window">
        {RATE_WINDOWS.map((seconds) => (
          <label key={seconds}>
            <input
              type="radio"
              name={id}
              aria-label={`${seconds} seconds`}
              checked={data.windowSeconds === seconds}
              onChange={() => data.setWindowSeconds(seconds)}
            />
            <span>{seconds} s</span>
          </label>
        ))}
      </div>
      <div id={id} className="window-help" hidden={!showHelp}>
        <p>
          For each track point, we find the first point at least {data.windowSeconds} seconds later.
          We divide the altitude change in metres by the actual elapsed seconds.
          For example, gaining {2 * data.windowSeconds} m in {data.windowSeconds} s gives +2 m/s.
        </p>
        <p>
          Max lift is the fastest climb. Max sink is the fastest descent,
          shown as a negative rate. Zero means no climb or no descent over this window.
          A dash means the data is unavailable.
        </p>
        <p>
          These rates measure the glider’s vertical speed. We use GPS altitude, with barometric
          altitude as a fallback. The importer skips isolated jumps that immediately return
          near the previous position or altitude. Other GPS errors can still exaggerate peaks.
          Longer windows highlight sustained climbs and descents.
        </p>
      </div>
    </div>
  );
}
