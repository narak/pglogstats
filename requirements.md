# PgLogStats — Requirements

**Version:** 0.3  
**Date:** 2026-06-23  
**Scope:** Single-user paragliding flight report, statically generated SPA

---

## 1. Purpose

Generate a personal paragliding flight statistics report from IGC files stored in Google Drive or a local folder.  
The pipeline produces static JSON artifacts consumed by a read-only SPA.

---

## 2. Architecture Requirements

### 2.1 Build-time pipeline

- A TypeScript CLI must:
  - fetch or read `.igc` sources,
  - parse flight metrics,
  - resolve site metadata,
  - resolve gear hints,
  - write normalized data artifacts to `public/data/`.

### 2.2 Runtime app

- The SPA must be React + Vite + TypeScript + Recharts with hash routing.
- The SPA must load data at startup from:
  - `public/data/flights.json`
  - `public/data/sites.json`
- Resolve sites at build time. Expanded flight previews may request external map imagery. Only 3D replay may also request terrain and versioned CesiumJS files from a CDN.

---

## 3. CLI Requirements

### 3.1 Input and ingestion

- Support `--drive` mode (Google Drive service account) and `--local` mode.
- Process files independently; one bad file must not abort the run.
- Accept OziExplorer 1.1 WGS 84 `.wpt` documents from the configured Telegram chat and retain landmarks across uploads and builds, including unmatched locations. Mirror only flight logs to we-fly.cloud.
- Merge waypoints within 25 m, or within 100 m when a normalized name, code or alias matches. Preserve the original position and code, retain alternate labels and report additions, merges and duplicates.
- Accept valid positions with missing codes. Use the description when available, otherwise display coordinates until a named waypoint matches within 25 m.
- Skip logs shorter than 1 minute as invalid.
- Mark flights shorter than 8 minutes as `isSledder`.
- Prevent known test-fixture paths from being ingested.

### 3.2 Parsing

Before computing track metrics, filter isolated position or altitude jumps
that return close to the preceding fix. Log each rejected point by filename
and UTC time. Preserve the raw files and track endpoints. Refresh distances,
altitude and all rate windows on reimport, including for existing flights.

For each accepted IGC file, extract:

- date
- takeoff and landing timestamps
- duration
- takeoff coordinates
- max altitude AMSL
- max climb and sink rates for 5, 10, 15, 30 and 60 seconds
- radial distance
- straight-line takeoff-to-landing distance and cumulative track length
- glider hint from IGC header fields

### 3.3 Time handling

- `takeoffTime` and `landingTime` must be stored as UTC timestamps (`YYYY-MM-DDTHH:MM:SSZ`).
- IDs must be stable and based on UTC takeoff timestamp.
- Display timestamps and group flights by launch time zone, falling back to browser time when unknown.

### 3.4 Site resolution

Resolve sites at build time using saved assignments, IGC site headers,
unambiguous repeat takeoffs within 100 m and the committed pgplanner
`cli/destinations.json`. Match individual launch points for grouped destinations.
Keep existing site IDs unless a recorded name contradicts a distant
ParaglidingEarth match.

Use the ParaglidingEarth GeoJSON API as a fallback. Limit automatic proximity
matches to 500 m. Preserve `siteId: null` when unresolved and retry on the next
import. An API outage must leave locally matched flights intact.

Resolve the IANA time zone offline from site coordinates during import. Store sites in `sites.json` and reference them by `siteId` on each flight.

### 3.5 Lift semantics

- Compute glider vertical speed from altitude change over the actual time between fixes. Each start uses the first fix at least the selected window later. Prefer GPS altitude and fall back to barometric altitude at either endpoint.
- Show the maximum positive rate as max lift and the most negative rate as max sink. Use zero for an absent direction and null if no valid pair exists.
- Use site capabilities (`supportsThermals`, `supportsSoaring`, `supportsWinch`) only as site information and filters. They cannot identify the lift used during a flight or the time spent in a type of lift.
- Lift flags must not be stored in `flights.json`.

### 3.6 Gear resolution

- Gear is inferred from IGC glider headers and stored per flight as a gear snapshot (or `null`).

---

## 4. Data Contract Requirements

### 4.1 `public/data/flights.json`

Array of flight rows containing:

- identity and source info (`id`, `sourceFileName`)
- parsed metrics including 10-second `maxClimbRate` and `maxSinkRate`
- `additionalRates` keyed by window in seconds when the source log is available
- nullable `totalDistanceKm` for track length
- UTC timestamps (`takeoffTime`, `landingTime`)
- `siteId` reference (nullable)
- gear snapshot (nullable)
- `isSledder`
- `metadataComplete`

Must not contain embedded site objects or per-flight lift flags.

### 4.2 `public/data/sites.json`

Array of unique site objects containing:

- location identity and optional IANA `timeZone`
- descriptive metadata
- site capability flags (`supportsThermals`, `supportsSoaring`, `supportsWinch`)
- optional `isSiv` flag for launches used for SIV training
- optional raw API details

---

## 5. SPA Feature Requirements

### 5.1 Routes

- `#/` Dashboard
- `#/flights` Flight Log
- `#/analytics` Analytics

No Gear route.

The dashboard, flight log and analytics share a segmented lift window menu with the calculation explained behind an info button. Replay uses the same setting under Display options for the lift curve, cursor and telemetry. Default to 10 seconds and remember the selection in the browser when storage is available. Missing readings display as a dash, sort last and are excluded from records.

Exclude flights at SIV sites from personal records and Top 10 rankings for every window. Keep all flights in the log, totals and activity charts. Show the SIV label and link to the filtered log from the record and ranking views.

### 5.2 Dashboard

- Share All time, Last 12 months and single season selections with Analytics. Last 12 months covers the current month and the preceding eleven. Default seasons to January, remember the start month locally and name seasons by ending year.
- Show airtime in hours and minutes, flight count, distinct flying days, unique sites and total track distance with coverage for missing tracks.
- Show automatic lifetime airtime milestones at 100, 250, 500, 1,000 hours and each subsequent thousand.
- Show the most recent flight in the selected period and days since takeoff.
- Display daily airtime on a linked calendar with the busiest month by airtime.
- Include longest flight, highest altitude, furthest distance from launch, best day by combined airtime, max lift and sink for the selected window and longest track. Identify lifetime bests in the season view.
- Show the top five sites by airtime with expandable details, an external API reference and access to all sites.
- Link metadata notices to the filtered log.

### 5.3 Flight Log

- a table sortable in both directions via column headers for date, site, glider, duration, max altitude AMSL, track length, max lift and max sink on desktop and mobile,
- multi-select filters for site, glider, and site capabilities that close on Escape or clicking outside,
- filter chips and URL query persistence for filters and sort order,
- expandable row details including source filename and key metrics,
- on-demand full-viewport 3D replay with free orbit, full-route view, keyboard playback and seeking, floating flight summary and telemetry bars, and a synchronized altitude and lift chart,
- an initial paused view following the pilot with progressive imagery and terrain, configurable Chase (default) and Free camera modes, click-to-seek on the visible path and display-only GPS smoothing and terrain corrections,
- a five-minute trail by default with a Full option extending back to takeoff, keyboard shortcuts for Trail only and Display options and a reset for saved Chase preferences,
- optional terrain markers in 3D replay for OziExplorer 1.1 WGS 84 waypoints within 10 km of any recorded fix, with distance-based labels and a visibility switch,
- a flat satellite preview in expanded rows with a direct link to the full-page 3D map and interactive chart, optional browser fullscreen, a configurable trail-only view and a collapsible mobile timeline,
- local takeoff dates and flight times with time zone in expanded details,
- exclusive upper duration limits and an optional SIV exclusion for links from records.

### 5.4 Analytics

- cumulative airtime through today and monthly airtime, flight count, flying days or track distance, with visible monthly values on mobile and an optional comparison to the preceding twelve months,
- in All time, use the latest logged season for both time charts and all flights for the remaining widgets,
- counts and percentages for flight durations below 30 minutes, 30 to under 60, 60 to under 120 and 120 minutes or more,
- links from month, duration, site and glider bars to the corresponding filtered log,
- per-site and per-glider rankings,
- duration vs altitude scatter plot with rich tooltip context,
- top-10 duration and altitude tables.

---

## 6. CI/CD Requirements

- GitHub Actions must run data generation and SPA build on push/manual dispatch.
- Workflow must commit updated `public/data/flights.json`, `public/data/sites.json` and `waypoints/catalog.json` when changed. Telegram capture must persist changes before acknowledging uploads.
- Required secrets:
  - `GDRIVE_SERVICE_ACCOUNT`
  - `GDRIVE_FOLDER_ID`

---

## 7. Non-Functional Requirements

| Concern | Requirement |
|---|---|
| Privacy | No usage tracking. Public replay tracks contain only elapsed time, position and altitude. Map services receive tile requests when a flight preview or replay opens. |
| Mobile | Dashboard, Flight Log, and Analytics usable on mobile |
| Routing | Hash-based routing for GitHub Pages |
| Reliability | Per-file parse failures are non-fatal |
