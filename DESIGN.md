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
- Multi-select filters (checkbox dropdown pattern) for mobile usability.
- Active filters shown as removable chips.
- The URL query stores filters and sort order. Each column header sorts the flight log and a second click reverses the order. On narrow screens the date stays visible while the table scrolls horizontally.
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
- Runtime consumes `flights.json` + `sites.json`; no external runtime fetches.
- Keep CLI enrichment at build time; keep SPA derivation deterministic and side-effect free.
- Ingestion is decoupled from presentation: raw `.igc` files are captured into the
  committed `igc/` folder (via the Telegram poll workflow) and are the single source of
  truth for the build. Flight dedup is by takeoff timestamp in `cli/index.ts`, so
  re-capturing the same log is idempotent. Google Drive is not a build dependency;
  `npm run sync:drive` is only a manual importer for pulling old logs into `igc/`.

---

## 7. Source of Truth Boundary

- `requirements.md`: what the product must do.
- `DESIGN.md`: how the UI/system is implemented to satisfy it.

When conflict occurs, update both in the same change set and keep requirements normative.
