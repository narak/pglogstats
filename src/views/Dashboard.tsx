import { LiftWindow } from '../components/LiftWindow';
import { SivNotice } from '../components/SivNotice';
import { siteCapabilities } from '../shared/domain';
import { Card, Measure, Section, StatCard } from '../components/primitives';
import { fmtDate, fmtDuration, fmtFeet, fmtFtPerMin, fmtInt, fmtNum } from '../lib/format';
import type { AppData } from '../lib/useData';
import {
  lifetimeSummary,
  personalRecords,
  recentActivity,
  type RecordEntry,
} from '../shared/stats';
import type { DerivedFlight } from '../shared/types';

export function Dashboard({ data }: { data: AppData }) {
  const { derived } = data;
  const summary = lifetimeSummary(derived);
  const records = personalRecords(derived);
  const recent = recentActivity(derived);
  const missingSites = derived.filter((f) => !f.site).length;
  const missingGliders = derived.filter((f) => !f.gear).length;
  const sitesFlown = (() => {
    const map = new Map<string, { site: NonNullable<DerivedFlight['site']>; flights: number; hours: number }>();
    for (const f of derived) {
      if (!f.site) continue;
      const prev = map.get(f.site.id);
      const h = f.flight.durationMinutes / 60;
      if (!prev) map.set(f.site.id, { site: f.site, flights: 1, hours: h });
      else {
        prev.flights += 1;
        prev.hours += h;
      }
    }
    return [...map.values()].sort((a, b) => b.hours - a.hours);
  })();

  const recordRow = (
    label: string,
    entry: RecordEntry | null,
    render: (e: RecordEntry) => { value: string; alt?: string; meta: string },
  ) => {
    if (!entry) return null;
    const { value, alt, meta } = render(entry);
    return (
      <a className="rec-row" href={`#/flights?${new URLSearchParams({ flight: entry.flight.flight.id })}`}>
        <span>
          <span className="rec-label">{label}</span>
          <span className="rec-meta">{meta}</span>
        </span>
        <span className="rec-value">
          <span className="rec-num">{value}</span>
          {alt && <span className="rec-alt mono">{alt}</span>}
        </span>
      </a>
    );
  };

  return (
    <>
      <div className="mast dashboard-mast">
        <div>
          <div className="page-kicker">Pilot logbook</div>
          <h1 className="page-title">Lifetime summary</h1>
        </div>
        <div className="stat-grid">
          <StatCard value={fmtInt(summary.totalFlights)} label="Flights" />
          <StatCard value={fmtNum(summary.totalHours, 1)} label="Airtime (h)" />
          <StatCard value={fmtInt(summary.uniqueSites)} label="Sites" />
        </div>
      </div>

      {recent.lastFlight && (
        <div className="recent">
          <span>
            <span className="unit-label">Last flight</span>{' '}
            <a className="link" href={`#/flights?${new URLSearchParams({ flight: recent.lastFlight.flight.id })}`}>
              {recent.lastFlight.site?.name || 'Unknown site'} ↗
            </a>
            {' · '}{fmtDate(recent.lastFlight.flight.takeoffTime)} ·{' '}
            <span className="mono">{fmtDuration(recent.lastFlight.flight.durationMinutes)}</span>
          </span>
          <span className="muted">
            {recent.flightsThisMonth} flights this month · {recent.flightsSameMonthLastYear} same month last year
          </span>
        </div>
      )}

      <div className="dashboard-grid">
        <aside className="records-rail">
          <Section title="Personal records">
            <Card className="dashboard-records-card">
              <LiftWindow data={data} />
              <SivNotice flights={derived} />
              <div className="rec-grid">
                {recordRow('Longest flight', records.longestFlight, (e) => ({
                  value: fmtDuration(e.value),
                  meta: `${fmtDate(e.flight.flight.takeoffTime)} · ${e.flight.site?.name || 'Unknown'}`,
                }))}
                {recordRow('Highest altitude (AMSL)', records.highestAltitude, (e) => ({
                  value: `${fmtInt(e.value)} m`,
                  alt: fmtFeet(e.value),
                  meta: fmtDate(e.flight.flight.takeoffTime),
                }))}
                {recordRow(`Max lift · ${data.windowSeconds} s`, records.bestClimbRate, (e) => ({
                  value: `${fmtNum(e.value, 2)} m/s`,
                  alt: fmtFtPerMin(e.value),
                  meta: fmtDate(e.flight.flight.takeoffTime),
                }))}
                {recordRow(`Max sink · ${data.windowSeconds} s`, records.strongestSink, (e) => ({
                  value: `${fmtNum(e.value, 2)} m/s`,
                  alt: fmtFtPerMin(e.value),
                  meta: fmtDate(e.flight.flight.takeoffTime),
                }))}
                {recordRow('Furthest from takeoff', records.furthestFromTakeoff, (e) => ({
                  value: `${fmtNum(e.value, 1)} km`,
                  meta: fmtDate(e.flight.flight.takeoffTime),
                }))}
                {recordRow('Longest track', records.maxTotalDistance, (e) => ({
                  value: `${fmtNum(e.value, 1)} km`,
                  meta: fmtDate(e.flight.flight.takeoffTime),
                }))}
              </div>
            </Card>
          </Section>

          {(missingSites > 0 || missingGliders > 0) && (
            <a className="notice" href="#/flights?metadata=incomplete">
              <span>
                {[
                  missingSites > 0 && `${missingSites} flight${missingSites === 1 ? '' : 's'} missing a site`,
                  missingGliders > 0 && `${missingGliders} flight${missingGliders === 1 ? '' : 's'} missing a glider`,
                ].filter(Boolean).join(' · ')}
              </span>
              <span>Review flights →</span>
            </a>
          )}
        </aside>
        {sitesFlown.length > 0 && (
          <Section title="Sites flown">
            <Card className="sites-card">
              <div className="site-head unit-label" aria-hidden="true">
                <span>Launch</span><span>Flights</span><span>Airtime</span>
              </div>
              <div className="sites-list">
                {sitesFlown.map(({ site, flights, hours }) => (
                  <details key={site.id} className="site-details">
                    <summary className="site-summary">
                      <span className="site-summary-main">
                        <span className="site-summary-title">
                          {site.name}
                          <span className="site-country">{site.country || '—'}</span>
                          {site.isSiv && <span className="siv-label">SIV</span>}
                        </span>
                        <span className="site-summary-subtle">
                          {site.region || ''}
                        </span>
                      </span>
                      <span className="site-summary-metrics">
                        <span className="site-metric">
                          <span className="site-metric-label">Flights</span>
                          <span className="site-metric-value mono">{flights}</span>
                        </span>
                        <span className="site-metric">
                          <span className="site-metric-label">Airtime</span>
                          <span className="site-metric-value mono">{fmtNum(hours, 1)}h</span>
                        </span>
                      </span>
                    </summary>
                    <div className="site-body">
                      <a className="link" href={`#/flights?${new URLSearchParams({ site: site.id })}`}>
                        View flights at {site.name} →
                      </a>
                      <div className="detail-grid">
                        <div className="detail-item">
                          <span className="dl">Coordinates</span>
                          <span className="mono">
                            {fmtNum(site.lat, 5)}, {fmtNum(site.lon, 5)}
                          </span>
                        </div>
                        {(site.id.startsWith('igc-') || site.id.startsWith('pgplanner-')) && (
                          <div className="detail-item">
                            <span className="dl">Source</span>
                            <span>{site.notes}</span>
                          </div>
                        )}
                        <div className="detail-item">
                          <span className="dl">Site capabilities</span>
                          <span>{siteCapabilities(site).join(' · ') || 'None listed'}</span>
                        </div>
                        {site.elevationM != null && (
                          <div className="detail-item">
                            <span className="dl">Elevation</span>
                            <Measure primary={`${fmtInt(site.elevationM)} m`} alt={fmtFeet(site.elevationM)} />
                          </div>
                        )}
                        {site.region && (
                          <div className="detail-item">
                            <span className="dl">Region</span>
                            <span>{site.region}</span>
                          </div>
                        )}
                        <div className="detail-item">
                          <span className="dl">ParaglidingEarth API</span>
                          <a
                            className="link mono site-link"
                            href={`https://www.paraglidingearth.com/api/geojson/getAroundLatLngSites.php?lat=${site.lat}&lng=${site.lon}&distance=25`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open nearby sites API →
                          </a>
                        </div>
                      </div>
                      {site.apiDetails && Object.keys(site.apiDetails).length > 0 && (
                        <div className="api-details">
                          <span className="dl">ParaglidingEarth Details</span>
                          <div className="api-grid">
                            {Object.entries(site.apiDetails).map(([k, v]) => (
                              <div key={k} className="api-row">
                                <span className="subtle">{k}</span>
                                <span className="mono">{String(v)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            </Card>
          </Section>
        )}
      </div>
    </>
  );
}
