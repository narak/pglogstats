import { eligibleForRecords } from '../shared/stats';
import type { DerivedFlight } from '../shared/types';

export function SivNotice({ flights, range }: { flights: DerivedFlight[]; range?: { from: string; to: string } }) {
  const count = flights.filter((f) => !eligibleForRecords(f)).length;
  if (!count) return null;
  return (
    <p className="siv-notice muted">
      Records and rankings exclude{' '}
      <a className="link" href={`#/flights?${new URLSearchParams({ lift: 'SIV', ...range })}`}>
        {count} {count === 1 ? 'flight' : 'flights'} at SIV sites
      </a>.
    </p>
  );
}
