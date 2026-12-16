import { useMemo, useState, type ReactNode } from 'react';
import { EmptyState, Measure } from '../components/primitives';
import { fmtDate, fmtDuration, fmtFeet, fmtFtPerMin, fmtHours, fmtNum, fmtTime } from '../lib/format';
import { LiftWindow } from '../components/LiftWindow';
import { SORT_LABELS, defaultDirection, sortFlights, type SortCol } from '../lib/flightSort';
import { localDay, siteCapabilities } from '../shared/domain';
import type { AppData } from '../lib/useData';
import type { HashRoute } from '../lib/useHashRoute';
import type { DerivedFlight } from '../shared/types';

interface Props {
  data: AppData;
  route: HashRoute;
  navigate: (path: string, query?: URLSearchParams) => void;
}

type MultiOption = { value: string; label: string };

const sortCols = Object.keys(SORT_LABELS) as SortCol[];
const capabilityOptions = [
  { value: 'Thermal', label: 'Thermal' },
  { value: 'Soaring', label: 'Soaring' },
  { value: 'Towing', label: 'Winch' },
  { value: 'SIV', label: 'SIV' },
  { value: 'Unknown', label: 'None listed' },
];

export function FlightLog({ data, route, navigate }: Props) {
  const { derived } = data;
  const q = route.query;
  const selectedLifts = q.getAll('lift');
  const selectedSites = q.getAll('site');
  const selectedGliders = q.getAll('glider');
  const knownSites = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of derived) {
      if (f.site?.id && f.site.name) map.set(f.site.id, f.site.name);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [derived]);
  const knownGear = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of derived) {
      if (f.gear?.id && f.gear.name) map.set(f.gear.id, f.gear.name);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [derived]);

  const col = sortCols.find((key) => key === q.get('sort')) ?? 'date';
  const order = q.get('dir');
  const dir = order === 'asc' || order === 'desc' ? order : defaultDirection(col);
  const mobileMetric = col === 'alt' || col === 'track' || col === 'sink' ? col : 'lift';
  const metricClass = (key: SortCol) => key === mobileMetric ? 'col-num' : 'col-num hide-mobile';
  const [expanded, setExpanded] = useState<string | null>(q.get('flight'));

  const setFilter = (key: string, value: string | null) => {
    const next = new URLSearchParams(q);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('flight');
    navigate('/flights', next);
  };

  const setMultiFilter = (key: string, values: string[]) => {
    const next = new URLSearchParams(q);
    next.delete(key);
    for (const v of values) next.append(key, v);
    next.delete('flight');
    navigate('/flights', next);
  };

  const filtered = useMemo(() => {
    const lifts = q.getAll('lift');
    const sites = q.getAll('site');
    const gliders = q.getAll('glider');
    const from = q.get('from');
    const to = q.get('to');
    const durMin = q.get('durMin');
    const durMax = q.get('durMax');
    const metadata = q.get('metadata');

    return derived.filter((f) => {
      if (lifts.length > 0) {
        const capabilities = siteCapabilities(f.site);
        if (!lifts.some((value) => {
          if (value === 'Sledder') return f.flight.isSledder; // Legacy links
          if (value === 'Unknown') return capabilities.length === 0;
          return capabilities.includes(value === 'Towing' ? 'Winch' : value);
        })) return false;
      }
      if (sites.length > 0) {
        const id = f.site?.id ?? '__unmatched__';
        if (!sites.includes(id)) return false;
      }
      if (gliders.length > 0 && !gliders.includes(f.gear?.id ?? '__none__')) return false;
      if (from || to) {
        const day = localDay(f.flight.takeoffTime);
        if ((from && day < from) || (to && day > to)) return false;
      }
      if (durMin && f.flight.durationMinutes < Number(durMin)) return false;
      if (durMax && f.flight.durationMinutes > Number(durMax)) return false;
      if (metadata === 'complete' && f.missing.length > 0) return false;
      if (metadata === 'incomplete' && f.missing.length === 0) return false;
      return true;
    });
  }, [derived, q]);

  const sorted = useMemo(() => sortFlights(filtered, col, dir), [filtered, col, dir]);
  const changeSort = (key: SortCol) => {
    const next = new URLSearchParams(q);
    next.set('sort', key);
    next.set('dir', col === key ? (dir === 'asc' ? 'desc' : 'asc') : defaultDirection(key));
    navigate('/flights', next);
  };

  const activeChips: { key: string; value: string; label: string }[] = [];
  for (const [key, value] of q.entries()) {
    if (key === 'flight' || key === 'sort' || key === 'dir') continue;
    let label = `${key}: ${value}`;
    if (key === 'site') {
      const s = knownSites.find(([id]) => id === value)?.[1];
      label = `Site: ${s || (value === '__unmatched__' ? 'Unknown' : value)}`;
    } else if (key === 'glider') {
      const g = knownGear.find(([id]) => id === value)?.[1];
      label = `Glider: ${g || value}`;
    } else if (key === 'lift') {
      const capability = capabilityOptions.find((option) => option.value === value);
      label = value === 'Sledder' ? 'Under 8 min' : `Site capability · ${capability?.label ?? value}`;
    } else if (key === 'metadata') label = value === 'incomplete' ? 'Missing site or glider' : 'Site and glider known';
    else if (key === 'from') label = `From ${value}`;
    else if (key === 'to') label = `To ${value}`;
    else if (key === 'durMin') label = `≥ ${value} min`;
    else if (key === 'durMax') label = `≤ ${value} min`;
    activeChips.push({ key, value, label });
  }

  const removeChip = (key: string, value: string) => {
    if (key === 'site' || key === 'glider' || key === 'lift') {
      const remaining = q.getAll(key).filter((v) => v !== value);
      setMultiFilter(key, remaining);
      return;
    }
    setFilter(key, null);
  };

  const sortHead = (key: SortCol, label: string, className = '') => (
    <th
      scope="col"
      className={className}
      aria-sort={col === key ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      <button onClick={() => changeSort(key)}>
        {label}{col === key && (dir === 'asc' ? ' ↑' : ' ↓')}
      </button>
    </th>
  );

  return (
    <>
      <div className="mast">
        <div>
          <div className="page-kicker">{sorted.length} of {derived.length} flights</div>
          <h1 className="page-title">Flight log</h1>
        </div>
        {sorted.length > 0 && <FilterStats flights={sorted} />}
      </div>

      <details className="log-filters">
        <summary>Filters{activeChips.length > 0 && ` (${activeChips.length})`}</summary>
        <div className="filter-bar">
          <MultiSelectFilter
            label="Site capabilities"
            selected={selectedLifts}
            onChange={(values) => setMultiFilter('lift', values)}
            options={capabilityOptions}
          />
          <MultiSelectFilter
            label="Site"
            selected={selectedSites}
            onChange={(values) => setMultiFilter('site', values)}
            options={[
              ...knownSites.map(([id, name]) => ({ value: id, label: name })),
              ...(derived.some((f) => !f.site) ? [{ value: '__unmatched__', label: 'Unknown site' }] : []),
            ]}
          />

          <MultiSelectFilter
            label="Glider"
            selected={selectedGliders}
            onChange={(values) => setMultiFilter('glider', values)}
            options={knownGear.map(([id, name]) => ({ value: id, label: name }))}
          />

          <label>Details
            <select
              value={q.get('metadata') ?? ''}
              onChange={(e) => setFilter('metadata', e.target.value || null)}
              aria-label="Site and glider details"
            >
              <option value="">All flights</option>
              <option value="complete">Site and glider known</option>
              <option value="incomplete">Missing site or glider</option>
            </select>
          </label>

          <label>From
            <input
              type="date"
              value={q.get('from') ?? ''}
              onChange={(e) => setFilter('from', e.target.value || null)}
              aria-label="From date"
            />
          </label>
          <label>To
            <input
              type="date"
              value={q.get('to') ?? ''}
              onChange={(e) => setFilter('to', e.target.value || null)}
              aria-label="To date"
            />
          </label>
          <label>Minimum (min)
            <input
              type="number"
              min="0"
              value={q.get('durMin') ?? ''}
              onChange={(e) => setFilter('durMin', e.target.value || null)}
              aria-label="Minimum duration minutes"
            />
          </label>
          <label>Maximum (min)
            <input
              type="number"
              min="0"
              value={q.get('durMax') ?? ''}
              onChange={(e) => setFilter('durMax', e.target.value || null)}
              aria-label="Maximum duration minutes"
            />
          </label>
        </div>
      </details>

      {activeChips.length > 0 && (
        <div className="chips">
          {activeChips.map((c) => (
            <button
              key={`${c.key}:${c.value}`}
              className="chip"
              onClick={() => removeChip(c.key, c.value)}
            >
              {c.label} ✕
            </button>
          ))}
        </div>
      )}

      <div className="log-tools card">
        <div className="sort-controls">
          <label>
            Sort by
            <select aria-label="Sort by" value={col} onChange={(e) => changeSort(e.target.value as SortCol)}>
              {sortCols.map((key) => <option key={key} value={key}>{SORT_LABELS[key]}</option>)}
            </select>
          </label>
          <button onClick={() => changeSort(col)} aria-label="Reverse sort order">
            {dir === 'asc' ? '↑' : '↓'}
            <span>{dir === 'asc' ? ' Ascending' : ' Descending'}</span>
          </button>
        </div>
        <LiftWindow data={data} />
      </div>

      {sorted.length === 0 ? (
        <EmptyState message="No flights match these filters." />
      ) : (
        <div className="table-wrap">
          <table className="flight-table">
            <thead>
              <tr>
                {sortHead('date', 'Date')}
                {col === 'glider' ? sortHead('glider', 'Glider', 'hide-mobile') : sortHead('site', 'Site', 'hide-mobile')}
                {sortHead('dur', 'Duration', 'col-num')}
                {sortHead('alt', 'Max alt', metricClass('alt'))}
                {sortHead('track', 'Track', metricClass('track'))}
                {sortHead('lift', 'Max lift', metricClass('lift'))}
                {sortHead('sink', 'Max sink', metricClass('sink'))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((f) => {
                const open = expanded === f.flight.id;
                return (
                  <FlightRow
                    key={f.flight.id}
                    f={f}
                    open={open}
                    seconds={data.windowSeconds}
                    metricClass={metricClass}
                    showGlider={col === 'glider'}
                    onToggle={() => setExpanded(open ? null : f.flight.id)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function FlightRow({
  f,
  open,
  seconds,
  metricClass,
  showGlider,
  onToggle,
}: {
  f: DerivedFlight;
  open: boolean;
  seconds: number;
  metricClass: (key: SortCol) => string;
  showGlider: boolean;
  onToggle: () => void;
}) {
  const fl = f.flight;
  const site = (
    <>
      {f.site?.name || 'Unknown site'}
      {f.site?.isSiv && <span className="siv-label">SIV</span>}
    </>
  );
  const glider = f.gear?.name || 'Unknown glider';
  const track = fl.totalDistanceKm == null ? '—' : `${fmtNum(fl.totalDistanceKm, 2)} km`;
  return (
    <>
      <tr className="flight-row" aria-expanded={open} onClick={onToggle}>
        <td>
          <button aria-expanded={open} className="flight-date">
            {fmtDate(fl.takeoffTime)}
            {f.missing.length > 0 && (
              <span className="warn-flag" title={`Missing ${f.missing.join(', ')}`}> ⚠</span>
            )}
          </button>
          <span className="muted mobile-site">{showGlider ? glider : site}</span>
          <span className="muted flight-times">{fmtTime(fl.takeoffTime)} – {fmtTime(fl.landingTime)}</span>
        </td>
        <td className="hide-mobile">
          {showGlider ? glider : site}
          <div className="muted">{showGlider ? site : glider}</div>
        </td>
        <td className="col-num">{fmtDuration(fl.durationMinutes)}</td>
        <td className={metricClass('alt')}>
          <Measure primary={`${fmtNum(fl.maxAltitudeAmsl, 0)} m`} alt={fmtFeet(fl.maxAltitudeAmsl)} />
        </td>
        <td className={metricClass('track')}>{track}</td>
        <td className={metricClass('lift')}><Rate value={f.rates?.climb} /></td>
        <td className={metricClass('sink')}><Rate value={f.rates?.sink} /></td>
      </tr>
      {open && (
        <tr className="detail-row">
          <td colSpan={7}>
            <div className="detail-grid">
              <Detail label="Takeoff Time" value={fmtTime(fl.takeoffTime)} />
              <Detail label="Landing Time" value={fmtTime(fl.landingTime)} />
              <Detail label="Duration" value={fmtDuration(fl.durationMinutes)} />
              <Detail
                label="Max altitude (AMSL)"
                value={<Measure primary={`${fmtNum(fl.maxAltitudeAmsl, 0)} m`} alt={fmtFeet(fl.maxAltitudeAmsl)} />}
              />
              <Detail label={`Max lift · ${seconds} s`} value={<Rate value={f.rates?.climb} />} />
              <Detail label={`Max sink · ${seconds} s`} value={<Rate value={f.rates?.sink} />} />
              <Detail label="Farthest from takeoff" value={`${fmtNum(fl.radialDistanceKm, 1)} km`} />
              <Detail label="Takeoff to landing (straight line)" value={`${fmtNum(fl.longestXcKm, 1)} km`} />
              <Detail label="Track length" value={track} />
            </div>
            <div className="detail-meta">
              {f.site?.isSiv && <span>Flights at this SIV site count toward airtime but are excluded from records and rankings.</span>}
              {!f.rates && (
                <span>
                  No rates available for this window.
                  {!fl.additionalRates && fl.maxClimbRate != null && ' This flight only has 10-second rates.'}
                </span>
              )}
              <span className="muted">Site: {f.site?.name || 'Unmatched'}</span>
              <span className="muted">Gear: {f.gear?.name || 'Not matched'}</span>
              <span className="muted">
                Raw glider hint: <span className="mono">{fl.gliderHint || '—'}</span>
              </span>
              <span className="muted">
                Source log file: <span className="mono">{fl.sourceFileName || '—'}</span>
              </span>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function Rate({ value }: { value?: number }) {
  return value == null ? <>—</> : (
    <Measure primary={`${fmtNum(value, 2)} m/s`} alt={fmtFtPerMin(value)} />
  );
}

function FilterStats({ flights }: { flights: DerivedFlight[] }) {
  const totalMinutes = flights.reduce((a, f) => a + f.flight.durationMinutes, 0);
  return (
    <div className="log-summary">
      <span>Airtime <strong className="mono">{fmtHours(totalMinutes)}</strong></span>
      <span>Average flight <strong className="mono">{fmtHours(totalMinutes / flights.length)}</strong></span>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="detail-item">
      <span className="dl">{label}</span>
      <span className="mono">{value}</span>
    </div>
  );
}

function MultiSelectFilter({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: MultiOption[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const selectedSet = new Set(selected);
  const buttonLabel = selected.length > 0 ? `${label} (${selected.length})` : label;

  const toggleOption = (value: string) => {
    if (selectedSet.has(value)) {
      onChange(selected.filter((v) => v !== value));
    } else {
      onChange([...selected, value]);
    }
  };

  return (
    <details className="multi-filter">
      <summary className="multi-filter-summary" aria-label={`${label} filter`}>
        {buttonLabel}
      </summary>
      <div className="multi-filter-menu">
        {options.map((opt) => (
          <label key={opt.value} className="multi-filter-option">
            <input
              type="checkbox"
              checked={selectedSet.has(opt.value)}
              onChange={() => toggleOption(opt.value)}
            />
            <span>{opt.label}</span>
          </label>
        ))}
      </div>
    </details>
  );
}
