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
- No runtime site lookup or external API calls are allowed.

---

## 3. CLI Requirements

### 3.1 Input and ingestion

- Support `--drive` mode (Google Drive service account) and `--local` mode.
- Process files independently; one bad file must not abort the run.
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
- UI display may localize timestamps to browser timezone.

### 3.4 Site resolution

Resolve sites at build time using saved assignments, IGC site headers,
unambiguous repeat takeoffs within 100 m and the committed pgplanner
`cli/destinations.json`. Match individual launch points for grouped destinations.
Keep existing site IDs unless a recorded name contradicts a distant
ParaglidingEarth match.

Use the ParaglidingEarth GeoJSON API as a fallback. Limit automatic proximity
matches to 500 m. Preserve `siteId: null` when unresolved and retry on the next
import. An API outage must leave locally matched flights intact.

Resolved sites are stored in `sites.json`; flights store only `siteId`.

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

- location identity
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

All views share a lift window selector with an explanation of the calculation. Default to 10 seconds and remember the selection in the browser when storage is available. Missing readings display as a dash, sort last and are excluded from records.

Exclude flights at SIV sites from personal records and Top 10 rankings for every window. Keep all flights in the log, totals and activity charts. Show the SIV label and link to the filtered log from the record and ranking views.

### 5.2 Dashboard

- lifetime summaries (flights, airtime, unique sites),
- recent activity,
- personal records including max lift and max sink for the selected window,
- site list with expandable details and external API reference link,
- metadata-incomplete notice linking to filtered log view.

### 5.3 Flight Log

- a table sortable in both directions by date, site, glider, duration, max altitude AMSL, track length, max lift and max sink on desktop and mobile,
- multi-select filters for site, glider, and site capabilities,
- filter chips and URL query persistence for filters and sort order,
- expandable row details including source filename and key metrics,
- local-time display for UTC timestamps.

### 5.4 Analytics

- total airtime by month with each flight counted once,
- links from month, site and glider bars to the corresponding filtered flight log,
- per-site and per-glider rankings,
- duration vs altitude scatter plot with rich tooltip context,
- top-10 duration and altitude tables.

---

## 6. CI/CD Requirements

- GitHub Actions must run data generation and SPA build on push/manual dispatch.
- Workflow must commit updated `public/data/flights.json` and `public/data/sites.json` when changed.
- Required secrets:
  - `GDRIVE_SERVICE_ACCOUNT`
  - `GDRIVE_FOLDER_ID`

---

## 7. Non-Functional Requirements

| Concern | Requirement |
|---|---|
| Privacy | No telemetry and no external runtime calls |
| Mobile | Dashboard, Flight Log, and Analytics usable on mobile |
| Routing | Hash-based routing for GitHub Pages |
| Reliability | Per-file parse failures are non-fatal |
