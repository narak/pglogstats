import { SeasonPicker, type Season } from '../components/Season';
import { ActivityCharts, DurationDistribution } from '../components/ActivityCharts';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState, Measure, Section } from '../components/primitives';
import { fmtDate, fmtDuration, fmtFeet, fmtFtPerMin, fmtNum } from '../lib/format';
import { LiftWindow } from '../components/LiftWindow';
import { SivNotice } from '../components/SivNotice';
import type { AppData } from '../lib/useData';
import {
  perGlider,
  perSite,
  topBy,
} from '../shared/stats';
import type { DerivedFlight } from '../shared/types';

interface Props {
  data: AppData;
  season: Season;
  showSites: boolean;
  navigate: (path: string, query?: URLSearchParams) => void;
}

const tick = { fill: 'var(--text-secondary)', fontSize: 11 };
const grid = 'var(--border-grid)';

interface BarDatum {
  label: string;
  hours: number;
  filter: Record<string, string>;
}

// Recharts supplies each shape with the original row and its scaled geometry.
// A native SVG link keeps keyboard activation and opening in a new tab available.
function FlightBar({
  x = 0, y = 0, width = 0, height = 0, payload, background,
}: {
  x?: number; y?: number; width?: number; height?: number;
  payload?: BarDatum;
  background?: { width: number };
}) {
  if (!payload || !background) return null;
  const { label, hours, filter } = payload;
  const value = `${fmtNum(hours)} h`;
  const link = `#/flights?${new URLSearchParams(filter)}`;

  return (
    <a className="chart-link" href={link} aria-label={`View flights for ${label}, ${value}`}>
      <rect x={x} y={y - 20} width={background.width} height={44} fill="transparent" />
      <text x={x} y={y - 2}>{label}</text>
      <text className="chart-value" x={x + background.width} y={y - 2} textAnchor="end">{value}</text>
      <rect x={x} y={y + 7} width={background.width} height={height} fill="var(--chart-track)" />
      <rect className="chart-fill" x={x} y={y + 7} width={width} height={height} />
    </a>
  );
}

export function Analytics({ data, navigate, season, showSites }: Props) {
  const { rows: derived, range } = season;
  const siteGrid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showSites) siteGrid.current?.scrollIntoView();
  }, [showSites]);

  const sites = perSite(derived);
  const gliders = perGlider(derived);
  const topDuration = topBy(derived, (f) => f.flight.durationMinutes);
  const topAltitude = topBy(derived, (f) => f.flight.maxAltitudeAmsl);
  const durationScatter = derived.map((f) => ({
    id: f.flight.id,
    x: Number(f.flight.durationMinutes.toFixed(1)),
    y: Number(f.flight.maxAltitudeAmsl.toFixed(0)),
    date: f.day,
    site: f.site?.name || 'Unknown',
    rates: f.rates,
    trackKm: f.flight.totalDistanceKm,
    glider: f.gear?.name || '—',
    sourceFileName: f.flight.sourceFileName || '—',
  }));

  const gotoFlight = (f: DerivedFlight) =>
    navigate('/flights', new URLSearchParams({ ...range, flight: f.flight.id }));

  return (
    <>
      <div className="mast">
        <div>
          <div className="page-kicker">{derived.length} flights analysed</div>
          <h1 className="page-title">Analytics</h1>
        </div>
        <SeasonPicker season={season} path="/analytics" />
      </div>
      <ActivityCharts rows={data.derived} season={season} />
      <div className="analytics-grid breakdown">
        <DurationDistribution season={season} />
        <div className="site-ranking" ref={siteGrid}>
          <Section title="Sites" action={<span className="unit-label">Flights · Airtime</span>}>
            <RankedBars rows={sites.map((s) => ({
              label: `${s.name} (${s.count})`,
              hours: s.hours,
              filter: { ...range, site: s.siteId },
            }))} />
          </Section>
        </div>
        <div className="analytics-secondary">
          <Section title="Gliders" action={<span className="unit-label">Airtime</span>}>
            {gliders.length === 0 ? (
              <EmptyState message="No matched gear yet." />
            ) : (
              <RankedBars rows={gliders.map((g) => ({
                label: g.name,
                hours: g.hours,
                filter: { ...range, glider: g.gearId },
              }))} />
            )}
          </Section>
          <Section title="Duration vs peak altitude">
            <p className="muted">Duration in minutes · Altitude in metres above sea level</p>
            <LiftWindow data={data} />
            {durationScatter.length === 0 ? (
              <EmptyState message="No data yet." />
            ) : (
              <div className="chart-box analytics-chart-box">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 8, right: 12, bottom: 0, left: 4 }}>
                    <CartesianGrid stroke={grid} />
                    <XAxis
                      type="number"
                      dataKey="x"
                      name="Duration (min)"
                      tick={tick}
                    />
                    <YAxis
                      type="number"
                      dataKey="y"
                      name="Max altitude (m)"
                      tick={tick}
                    />
                    <Tooltip
                      cursor={{ stroke: 'var(--border-control)', strokeDasharray: '3 3' }}
                      content={<ScatterTooltip seconds={data.windowSeconds} />}
                    />
                    <Scatter name="Flights" data={durationScatter} fill="var(--accent-secondary)" fillOpacity={0.8} isAnimationActive={false} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            )}
          </Section>
        </div>
      </div>

      <SivNotice flights={derived} range={range} />
      <div className="analytics-grid">
        <Section title="Top 10 by duration">
          <TopTable
            rows={topDuration}
            value={(f) => fmtDuration(f.flight.durationMinutes)}
            onPick={gotoFlight}
          />
        </Section>

        <Section title="Top 10 by max altitude">
          <TopTable
            rows={topAltitude}
            value={(f) => (
              <Measure
                primary={`${fmtNum(f.flight.maxAltitudeAmsl, 0)} m`}
                alt={fmtFeet(f.flight.maxAltitudeAmsl)}
              />
            )}
            onPick={gotoFlight}
          />
        </Section>
      </div>
    </>
  );
}

function ScatterTooltip({
  seconds,
  active,
  payload,
}: {
  seconds: number;
  active?: boolean;
  payload?: Array<{ payload?: {
    date?: string;
    site?: string;
    x?: number;
    y?: number;
    rates: DerivedFlight['rates'];
    trackKm: number | null;
    glider?: string;
    sourceFileName?: string;
  } }>;
}) {
  if (!active || !payload?.[0]?.payload) return null;
  const p = payload[0].payload;
  return (
    <div className="scatter-tooltip">
      <div className="mono">{fmtDate(p.date || '')}</div>
      <div>{p.site || 'Unknown site'}</div>
      <div className="muted">Duration: <span className="mono">{fmtNum(p.x ?? 0, 1)} min</span></div>
      <div className="muted">
        Max altitude: <span className="mono">{fmtNum(p.y ?? 0, 0)} m</span>{' '}
        <span className="unit-alt mono">{fmtFeet(p.y ?? 0)}</span>
      </div>
      <div className="muted">
        Max lift / sink · {seconds} s{' '}
        {p.rates ? (
          <Measure
            primary={`${fmtNum(p.rates.climb, 2)} / ${fmtNum(p.rates.sink, 2)} m/s`}
            alt={`${fmtFtPerMin(p.rates.climb)} / ${fmtFtPerMin(p.rates.sink)}`}
          />
        ) : '—'}
      </div>
      <div className="muted">Track length <span className="mono">{p.trackKm == null ? '—' : `${fmtNum(p.trackKm)} km`}</span></div>
      <div className="muted">Glider: <span className="mono">{p.glider || '—'}</span></div>
      <div className="muted">Log: <span className="mono">{p.sourceFileName || '—'}</span></div>
    </div>
  );
}

function RankedBars({ rows }: { rows: BarDatum[] }) {
  if (!rows.length) return <EmptyState message="No data yet." />;
  return (
    <div className="ranked-bars" style={{ height: rows.length * 48 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 4, bottom: 0, left: 4 }}>
          <XAxis type="number" hide domain={[0, 'dataMax']} />
          <YAxis type="category" dataKey="label" hide />
          <Bar dataKey="hours" barSize={7} shape={<FlightBar />} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function TopTable({
  rows,
  value,
  onPick,
}: {
  rows: DerivedFlight[];
  value: (f: DerivedFlight) => ReactNode;
  onPick: (f: DerivedFlight) => void;
}) {
  if (rows.length === 0) return <EmptyState message="No eligible flights yet." />;
  return (
    <div className="table-wrap analytics-top-table">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Site</th>
            <th className="col-num">Value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => (
            <tr key={f.flight.id} className="flight-row" onClick={() => onPick(f)}>
              <td><button>{fmtDate(f.day)}</button></td>
              <td>{f.site?.name || 'Unknown'}</td>
              <td className="col-num">{value(f)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
