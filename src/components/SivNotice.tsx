import { eligibleForRecords } from '../shared/stats';
import type { DerivedFlight } from '../shared/types';

export function SivNotice({ flights }: { flights: DerivedFlight[] }) {
  const count = flights.filter((f) => !eligibleForRecords(f)).length;
  if (!count) return null;
  return (
    <p className="siv-notice muted">
      Records and rankings exclude{' '}
      <a className="link" href="#/flights?lift=SIV">
        {count} {count === 1 ? 'flight' : 'flights'} at SIV sites
      </a>.
    </p>
  );
}
