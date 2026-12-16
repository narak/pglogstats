import type { AppData } from '../lib/useData';
import { RATE_WINDOWS, type RateWindow } from '../shared/types';

export function LiftWindow({ data }: { data: AppData }) {
  return (
    <div className="lift-window">
      <label>
        Lift window
        <select
          aria-label="Lift window"
          value={data.windowSeconds}
          onChange={(event) => data.setWindowSeconds(Number(event.target.value) as RateWindow)}
        >
          {RATE_WINDOWS.map((seconds) => (
            <option key={seconds} value={seconds}>{seconds} s</option>
          ))}
        </select>
      </label>
      <details>
        <summary>How are lift and sink calculated?</summary>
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
      </details>
    </div>
  );
}
