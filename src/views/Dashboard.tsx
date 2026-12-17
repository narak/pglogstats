import { useState } from 'react';
import { ActivityCalendar } from '../components/ActivityCalendar';
import { SeasonPicker, type Season } from '../components/Season';
import { LiftWindow } from '../components/LiftWindow';
import { SivNotice } from '../components/SivNotice';
import { siteCapabilities } from '../shared/domain';
import { Card, EmptyState, Measure, Section, StatCard } from '../components/primitives';
import { fmtDate, fmtHours, fmtFeet, fmtFtPerMin, fmtInt, fmtNum } from '../lib/format';
import type { AppData } from '../lib/useData';
import { activity, bestDay, nextMilestone } from '../shared/activity';
import { lifetimeSummary, personalRecords, perSite, recentActivity, type PersonalRecords } from '../shared/stats';

export function Dashboard({ data, season }: { data: AppData; season: Season }) {
  const { rows: derived, range, year, today } = season;
  const [expanded, setExpanded] = useState(false);
  const summary = lifetimeSummary(derived);
  const stats = activity(derived);
  const lifetime = lifetimeSummary(data.derived);
  const milestone = nextMilestone(lifetime.totalHours);
  const records = personalRecords(derived);
  const overall = range ? personalRecords(data.derived) : records;
  const best = bestDay(derived);
  const bestEver = range ? bestDay(data.derived) : best;
  const { lastFlight, flightsThisMonth, flightsSameMonthLastYear } = recentActivity(derived);
  const missingSites = derived.filter((f) => !f.site).length;
  const missingGliders = derived.filter((f) => !f.gear).length;
  const sites = new Map(data.sites.map(site => [site.id, site]));
  const sitesFlown = perSite(derived).flatMap(row => {
    const site = sites.get(row.siteId);
    return site ? [{ site, flights: row.count, hours: row.hours }] : [];
  });
  const badge = (matches: boolean) => range && matches ? <span className="best-badge">All-time best</span> : null;
  const record = (key: keyof PersonalRecords, label: string, format: (n: number) => string,
    alt?: (n: number) => string, compact = false) => {
    const entry = records[key];
    if (!entry) return <div className={compact ? 'rec-row' : 'record-card'}>{label} · —</div>;
    const { value, flight } = entry;
    const number = <span className="rec-value">
      <span className="rec-num">{format(value)}</span>
      {alt && <span className="rec-alt mono">{alt(value)}</span>}
    </span>;
    return (
      <a className={compact ? 'rec-row' : 'record-card'}
        href={`#/flights?${new URLSearchParams({ ...range, flight: flight.flight.id })}`}>
        <span>
          <span className="rec-label">{label}{badge(value === overall[key]?.value)}</span>
          {!compact && number}
          <span className="rec-meta">{fmtDate(flight.day)} · {flight.site?.name || 'Unknown site'}</span>
        </span>
        {compact && number}
      </a>
    );
  };

  const ago = lastFlight && Math.max(0, (Date.parse(today) - Date.parse(lastFlight.day)) / 86400000);
  const km = (n: number) => `${fmtNum(n)} km`;
  const rate = (n: number) => `${fmtNum(n, 2)} m/s`;
  return (
    <>
      <div className="mast dashboard-mast">
        <div>
          <div className="page-kicker">Pilot logbook</div>
          <h1 className="page-title">{year ? `Season ${year}` : 'Flight overview'}</h1>
        </div>
        <SeasonPicker season={season} path="/" />
      </div>

      <div className="stat-grid">
        <StatCard value={fmtHours(summary.totalHours * 60)} label="Airtime" />
        <StatCard value={fmtInt(summary.totalFlights)} label="Flights" />
        <StatCard value={fmtInt(stats.daily.size)} label="Flying days" />
        <StatCard value={fmtInt(summary.uniqueSites)} label="Sites" />
        <StatCard value={stats.tracks ? `${fmtInt(stats.distance)} km` : '—'} label="Track distance"
          sub={stats.tracks < derived.length ? `${stats.tracks} of ${derived.length} tracks` : undefined} />
      </div>
      <div className="milestone">
        <span><strong>{fmtInt(milestone)} h</strong> lifetime milestone</span>
        <div className="track"><span style={{ width: `${100 * lifetime.totalHours / milestone}%` }} /></div>
        <span className="mono">{fmtHours(lifetime.totalHours * 60)} logged · {fmtHours((milestone - lifetime.totalHours) * 60)} left</span>
      </div>
      {lastFlight && (
        <div className="recent">
          <span>
            <span className="unit-label">Last flight{year && ' of season'}</span>{' '}
            <a className="link" href={`#/flights?${new URLSearchParams({ ...range, flight: lastFlight.flight.id })}`}>
              {lastFlight.site?.name || 'Unknown site'} ↗
            </a>
            {' · '}{fmtDate(lastFlight.day)} · {fmtHours(lastFlight.flight.durationMinutes)}
            {' · '}{ago === 0 ? 'Today' : `${ago} ${ago === 1 ? 'day' : 'days'} ago`}
          </span>
          {!range && <span className="muted">
            {flightsThisMonth} flights this month · {flightsSameMonthLastYear} same month last year
          </span>}
        </div>
      )}

      {derived.length > 0 && <ActivityCalendar stats={stats} season={season} />}
      <Section title={year ? 'Season records' : 'Personal records'} action={<SivNotice flights={derived} range={range} />}>
        {best ? <div className="record-cards">
          {record('longestFlight', 'Longest flight', fmtHours)}
          {record('highestAltitude', 'Highest altitude (AMSL)', n => `${fmtInt(n)} m`, fmtFeet)}
          {record('furthestFromTakeoff', 'Furthest from takeoff', km)}
          <a className="record-card" href={`#/flights?from=${best[0]}&to=${best[0]}&records=1`}>
            <span className="rec-label">Best flying day{badge(best[1].minutes === bestEver?.[1].minutes)}</span>
            <span className="rec-num">{fmtHours(best[1].minutes)}</span>
            <span className="rec-meta">{fmtDate(best[0])} · {[...new Set(best[1].flights.map(f => f.site?.name ?? 'Unknown site'))].join(', ')} · {best[1].flights.length} {best[1].flights.length === 1 ? 'flight' : 'flights'}</span>
          </a>
        </div> : <EmptyState message="No eligible flights yet." />}
      </Section>

      <div className="dashboard-grid">
        <aside className="records-rail">
          <Section title="Additional records">
            <LiftWindow data={data} />
            <div className="rec-grid">
              {record('bestClimbRate', `Max lift · ${data.windowSeconds} s`, rate, fmtFtPerMin, true)}
              {record('strongestSink', `Max sink · ${data.windowSeconds} s`, rate, fmtFtPerMin, true)}
              {record('maxTotalDistance', 'Longest track', km, undefined, true)}
            </div>
          </Section>
          {(missingSites > 0 || missingGliders > 0) && (
            <a className="notice" href={`#/flights?${new URLSearchParams({ ...range, metadata: 'incomplete' })}`}>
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
          <Section title={expanded ? 'Sites flown' : 'Top sites by airtime'} action={
            <a className="link" href={`#/analytics${season.search}${season.search ? '&' : '?'}view=sites`}>Explore all sites →</a>
          }>
            <Card className="sites-card">
              <div className="site-head unit-label" aria-hidden="true">
                <span>Launch</span><span>Flights</span><span>Airtime</span>
              </div>
              <div className="sites-list">
                {(expanded ? sitesFlown : sitesFlown.slice(0, 5)).map(({ site, flights, hours }) => (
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
                          <span className="site-metric-value mono">{fmtHours(hours * 60)}</span>
                        </span>
                      </span>
                    </summary>
                    <div className="site-body">
                      <a className="link" href={`#/flights?${new URLSearchParams({ ...range, site: site.id })}`}>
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
              {sitesFlown.length > 5 && <button className="site-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Show top five' : `Show all ${sitesFlown.length} sites`}
              </button>}
            </Card>
          </Section>
        )}
      </div>
    </>
  );
}
