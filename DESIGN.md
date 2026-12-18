# PgLogStats — Design

This file captures implementation-oriented design decisions (UI system, interaction patterns,
and engineering conventions). Product scope and feature requirements live in
`requirements.md`.

---

## 1. Design Principles

- Prioritize legible data, strong contrast and restrained styling.
- Mobile-first layouts with touch-safe controls.
- Read-only interaction model.
- Predictable navigation and filter state persistence.

---

## 2. Visual System

### 2.1 Forma theme

Use the Forma architectural dark theme. The semantic tokens in `src/styles.css`
define the palette, type and gradients for every route, including Recharts.

- The sticky navigation uses near-black chrome, a 2 px amber active rule and a graphite canvas.
- Use thin dividers and up to 4 px panel corners. Fields use a raised graphite fill, 7 px corners and a 42 px height. Use amber chevrons and highlight selected options. Preserve native touch pickers.
- Use ivory primary text and muted secondary text. Amber marks interactions, selected rows and the main series. Amethyst marks keyboard focus and secondary charts.
- Use Montserrat for the wordmark, headings and key figures, including tabular numerals for aligned measurements. Use DM Sans for body text, controls, table headers and chart labels. Bundle both variable fonts locally.
- Use a responsive 32–36 px page title, 22 px section headings and 13–14 px body text.
- Center the workspace at up to 1260 px with 16–34 px gutters. Collapse columns below 800 px and wrap the navigation below 560 px.
- Avoid decorative motion. Chart links include a larger transparent hit area for small values and have visible focus and hover states.

---

## 3. Information Architecture

- Routes:
  - `#/` Dashboard
  - `#/flights` Flight Log
  - `#/flights/replay?flight=…` Flight Replay
  - `#/analytics` Analytics
- Sticky top nav with hash-based routing.
- No Gear page.

---

## 4. Page Interaction Patterns

### 4.1 Dashboard

- Dashboard and Analytics share All time, Last 12 months and season options. Show the date range for rolling periods and seasons spanning two years.
- Lead with airtime, flights, flying days, sites and recorded track distance. Keep the automatic lifetime milestone and last flight details together above the calendar.
- Show weeks in columns, Monday first. Amber intensity increases with daily airtime. Outline future days. Hover and keyboard focus reveal day details, and selecting a flying day opens the log.
- Give longest flight, highest altitude, furthest from takeoff and best flying day equal space. Flag season records that match lifetime records. Place lift, sink and track records alongside the five sites with the most airtime.
- Preserve expandable site details and offer the full list on both pages.
- Actionable notices link into filtered Flight Log state.

### 4.2 Flight Log

- Sortable table with expandable row details.
- Both replay links open the full-page player. Browser fullscreen is optional. The right 30% of an expanded row shows a north-up satellite preview with an amber path. Stack the preview above the metrics on narrow screens.
- Float the summary and live telemetry over the map, leaving the pilot visible between them. Allow both bars to be hidden. Keep playback and the interactive altitude and lift chart below the map, with amber for altitude and amethyst for lift and the pilot.
- Center the pilot on the first paused frame. Highlight Follow pilot while tracking and turn it off during free roam. Keep free roam detached during playback and seeking until the user returns to the pilot. Free follows the pilot with manual orientation.
- In Chase, default to a 30° heading threshold, a 5°/s normal turn limit and 0.5 s of turn smoothing. Enable faster catch-up by default to ease through large course changes at up to 30°/s. Let pilots switch it off to enforce their chosen limit throughout a turn.
- Separate Map & trail and Chase camera controls into tabs. Keep the tabs and close button visible on short screens. Allow the pilot to tune panning, turn speed, threshold, smoothing, heading window, minimum movement and straightness without restarting replay.
- In Chase, let the marker circle around a moving thermal center. Default to a 150 m pan radius and a 60 s centered average. Tighten the radius as the pilot zooms in and allow direct tracking with panning off.
- Draw the path, marker, curtain and shadow from the same time-indexed display geometry. Keep the 40,000-vertex path budget across sections and prioritize detail nearest the camera. The chart, statistics and 2D preview always use the screened recordings.
- Start with Trail only enabled and 5 min selected. Keep the future route hidden until the pilot turns off Trail only. The trail, curtain and shadow share a duration, with Full extending back to takeoff. Keep playback controls visible when collapsing the timeline.
- Show nearby waypoints as mint diamonds anchored to terrain. Favor full names up close and short codes farther away. Reserve space for the pilot and suppress overlapping labels. Offer the Waypoints switch only for flights with matches.
- Keep keyboard commands local to replay and preserve native form controls. Preserve the camera and playback position across browser fullscreen changes.
- Multi-select filters (checkbox dropdown pattern) for mobile usability.
- Active filters shown as removable chips.
- The URL query stores the expanded flight, filters and sort order. Each column header sorts the flight log and a second click reverses the order. On narrow screens the date stays visible while the table scrolls horizontally.
- The shared lift window uses a segmented menu. The info button reveals how lift and sink are calculated.

### 4.3 Analytics

- Plot cumulative airtime with an amber step line. The comparison control toggles the previous season in amethyst on both time charts. Align by month and day, including February 29 where applicable.
- Group monthly bars by period. Keep values visible above the bars, rotating labels in narrow columns. Switch between airtime, flight count, flying days and track distance. Use Recharts for the time charts, rankings and scatter plot.
- Show the duration distribution as four linked rows with count, percentage and a proportional bar. Month, duration, site and glider links open the corresponding flights.
- Retain the duration versus peak altitude scatter plot with flight details on hover and both Top 10 lists.

---

## 5. Data Display Rules

- Canonical timestamps are stored in UTC in data artifacts.
- Display both flight times in the launch time zone. Group and filter by the local takeoff day. Use browser time for flights without a known zone.
- The CLI computes peak vertical speeds for each supported window from the IGC fixes. The SPA selects the matching rates once per flight for use in all views. A shared window selector saves the preference in local storage.
- Site capability flags describe launch sites only. Keep them separate from recorded climb and sink rates.

---

## 6. Engineering Conventions

- Shared domain logic lives in `src/shared/`.
- Data loading is centralized in `src/lib/useData.ts`.
- The main report uses `flights.json` and `sites.json`. Preview and replay share the most recent track and load external imagery. Only the replay route loads CesiumJS and terrain.
- Load CesiumJS and its assets from the same versioned CDN directory. Match the installed package version and reuse the loaded engine across replays. Try jsDelivr if the engine or stylesheet fails to load from Cesium's CDN.
- Keep CLI enrichment at build time; keep SPA derivation deterministic and side-effect free.
- Ingestion is decoupled from presentation: raw `.igc` files are captured into the
  committed `igc/` folder (via the Telegram poll workflow) and are the single source of
  truth for the build. Flight dedup is by takeoff timestamp in `cli/index.ts`, so
  re-capturing the same log is idempotent. Google Drive is not a build dependency;
  `npm run sync:drive` is only a manual importer for pulling old logs into `igc/`.
- The Telegram poller and local import share the waypoint matcher. Keep alternate
  labels and unmatched landmarks in the permanent `waypoints/catalog.json`.
  Publish the matching primary labels and coordinates once in `waypoints.json`.
  The browser reuses this file and applies the same 10 km rule to each replay.
  In CI, acknowledge Telegram updates after the capture commit reaches the remote.

---

## 7. Source of Truth Boundary

- `requirements.md`: what the product must do.
- `DESIGN.md`: how the UI/system is implemented to satisfy it.

When conflict occurs, update both in the same change set and keep requirements normative.
