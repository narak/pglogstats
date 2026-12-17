import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtHours, fmtInt, fmtNum } from '../lib/format';
import { compareSeasons, durationBuckets, type seasonActivity } from '../shared/activity';
import { MONTH_NAMES } from '../shared/stats';
import type { DerivedFlight } from '../shared/types';
import { periodLabel, type Season } from './Season';
import { Section } from './primitives';

const metrics = { hours: 'Airtime', flights: 'Flights', days: 'Flying days', distance: 'Track distance' };
type Metric = keyof typeof metrics;
type Month = ReturnType<typeof seasonActivity>['months'][number];
const tick = { fill: 'var(--text-secondary)', fontSize: 11 };
const grid = 'var(--border-grid)';
const primary = 'var(--accent-primary)';
const secondary = 'var(--accent-secondary)';
const monthName = (key: string) => MONTH_NAMES[Number(key.slice(0, 2)) - 1];

function metricValue(month: Month, metric: Metric) {
  if (metric === 'hours') return fmtHours(month.hours * 60);
  if (metric === 'distance') {
    const coverage = month.tracks < month.flights ? ` · ${month.tracks}/${month.flights} tracks` : '';
    return (month.distance == null ? '—' : `${fmtNum(month.distance)} km`) + coverage;
  }
  const label = metric === 'days' ? 'flying day' : 'flight';
  return `${month[metric]} ${label}${month[metric] === 1 ? '' : 's'}`;
}

function MonthBar({ x = 0, y = 0, width = 0, height = 0, background, payload, series, metric }: {
  x?: number; y?: number; width?: number; height?: number;
  background?: { y: number; height: number };
  payload?: { current: Month; previous: Month; upcoming: boolean };
  series: 'current' | 'previous'; metric: Metric;
}) {
  if (!payload || !background) return null;
  const month = payload[series];
  const value = month[metric];
  const center = x + width / 2;
  const narrow = width <= 32;
  const label = `${month.label} ${month.key.slice(0, 4)}, ${metricValue(month, metric)}`;
  if (!month.flights && (series === 'previous' || payload.upcoming)) return null;
  const amount = (
    <text className={`chart-value ${series}`} textAnchor={narrow ? 'start' : 'middle'}
      dominantBaseline={narrow ? 'central' : undefined}
      transform={`translate(${center},${y - 6})${narrow ? ' rotate(-90)' : ''}`}
      style={{ fontSize: width < 10 ? 9 : width < 12 ? 10 : undefined }}>
      {value == null ? '—' : fmtNum(value, metric === 'hours' ? 1 : 0)}
    </text>
  );
  if (!month.flights) return amount;
  return (
    <a className="chart-link" href={`#/flights?from=${month.from}&to=${month.to}`} aria-label={`View flights for ${label}`}>
      <rect x={x} y={background.y} width={width} height={background.height} fill="transparent" />
      <rect className="month-fill" x={x} y={y} width={width} height={height}
        fill={series === 'current' ? primary : secondary} />
      {amount}
    </a>
  );
}

export function ActivityCharts({ rows, season }: { rows: DerivedFlight[]; season: Season }) {
  const [metric, setMetric] = useState<Metric>('hours');
  const [compare, setCompare] = useState(true);
  const { chart: { year, start }, today } = season;
  const { current, previous, points } = compareSeasons(rows, year, start, today);
  const both = compare && previous.count > 0;
  const months = current.months.map((month, i) => ({
    label: month.label, current: month, previous: previous.months[i], upcoming: month.from > today,
  }));
  const ticks = points.filter(p => p.key.endsWith('-01')).map(p => p.key);
  const seasonName = (y: number) => start === 1 && !season.rolling ? String(y) : periodLabel(y, start);
  const unit = metric === 'hours' ? 'Hours' : metric === 'distance' ? 'Kilometres' : metrics[metric];
  return (
    <div className="activity-charts">
      <Section title="Cumulative airtime" action={
        <div className="series-key">
          <span>{seasonName(year)} · {fmtHours(current.minutes)}</span>
          {previous.count > 0 && <label>
            <input type="checkbox" checked={compare} onChange={e => setCompare(e.target.checked)} />
            Compare {seasonName(year - 1)} · {fmtHours(previous.minutes)}
          </label>}
        </div>
      }>
        <div className="chart-box cumulative">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 8, right: 8, left: 0 }}>
              <CartesianGrid stroke={grid} vertical={false} />
              <XAxis dataKey="key" stroke={grid} tick={tick} tickLine={false} interval="equidistantPreserveStart" ticks={ticks} tickFormatter={monthName} />
              <YAxis width={42} tick={tick} axisLine={false} tickLine={false} unit=" h" />
              <Tooltip cursor={{ stroke: 'var(--border-control)' }} content={({ active, payload, label }) =>
                active && payload?.length ? <div className="scatter-tooltip">
                  <strong>{monthName(label)} {Number(label.slice(3))}</strong>
                  {payload.map(p => <div key={p.name} style={{ color: p.color }}>{p.name} · {fmtHours(Number(p.value) * 60)}</div>)}
                </div> : null} />
              {both && <Line type="stepAfter" dataKey="previous" name={seasonName(year-1)} stroke={secondary}
                strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />}
              <Line type="stepAfter" dataKey="current" name={seasonName(year)} stroke={primary}
                strokeWidth={2.5} dot={false} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Section>
      <Section title="Monthly activity" action={
        <div className="segments" role="group" aria-label="Monthly metric">
          {(Object.keys(metrics) as Metric[]).map(k =>
            <button key={k} aria-pressed={metric === k} onClick={() => setMetric(k)}>{metrics[k]}</button>)}
        </div>
      }>
        <div className="series-key">
          <small className="unit-label">{unit}</small><span>{seasonName(year)}</span>
          {both && <span className="previous">{seasonName(year - 1)}</span>}
          <small className="muted">Select a bar to see flights</small>
        </div>
        <div className="chart-box monthly-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={months} barGap={2} barCategoryGap="6%" margin={{ top: 46, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={grid} vertical={false} />
              <XAxis dataKey="label" tick={tick} tickLine={false} stroke={grid} interval={0} />
              <YAxis tick={tick} width={36} axisLine={false} tickLine={false} allowDecimals={metric === 'hours' || metric === 'distance'} />
              <Tooltip cursor={{ fill: 'var(--surface-panel)' }} content={({ active, payload }) => {
                const row = payload?.[0]?.payload;
                return active && row ? <div className="scatter-tooltip">
                  <strong>{row.label}</strong>
                  <div style={{ color: primary }}>{row.current.key.slice(0, 4)} · {row.current.from > today ? 'Upcoming' : metricValue(row.current, metric)}</div>
                  {both && <div style={{ color: secondary }}>{row.previous.key.slice(0, 4)} · {metricValue(row.previous, metric)}</div>}
                </div> : null;
              }} />
              <Bar dataKey={`current.${metric}`} maxBarSize={54} shape={<MonthBar series="current" metric={metric} />} isAnimationActive={false} />
              {both && <Bar dataKey={`previous.${metric}`} maxBarSize={54} shape={<MonthBar series="previous" metric={metric} />} isAnimationActive={false} />}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Section>
    </div>
  );
}

export function DurationDistribution({ season }: { season: Season }) {
  return (
    <Section title="Flight duration" action={<span className="unit-label">Flights · Share</span>}>
      {durationBuckets(season.rows).map(bucket => (
        <a className="duration-row" key={bucket.label}
          href={`#/flights?${new URLSearchParams({ ...season.range, ...bucket.filter })}`}>
          <span>{bucket.label}</span>
          <span className="track"><span style={{ width: `${bucket.percent}%` }} /></span>
          <span className="mono">{fmtInt(bucket.count)}</span>
          <span className="mono muted">{fmtNum(bucket.percent)}%</span>
        </a>
      ))}
    </Section>
  );
}
