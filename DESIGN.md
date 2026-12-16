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
- Surfaces use thin dividers, 2 px control corners and up to 4 px panel corners.
- Use ivory primary text and muted secondary text. Amber marks interactions, selected rows and the main series. Amethyst marks keyboard focus and secondary charts.
- Use the local system sans stack with tabular figures, plus a system monospace stack for labels, dates and measurements.
- Use a 36 px standard title, a responsive 36–56 px overview title, 22 px section headings and 13–14 px body text.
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

- Inline lifetime metrics, a recent flight strip, a site index and a recessed personal records rail.
- Expandable site detail rows for dense metadata.
- Actionable notices link into filtered Flight Log state.

### 4.2 Flight Log

- Sortable table with expandable row details.
- Multi-select filters (checkbox dropdown pattern) for mobile usability.
- Active filters shown as removable chips.
- The URL query stores filters and sort order. A sort selector and direction button are available on every screen size. Mobile rows show the selected metric alongside date, site and duration.

### 4.3 Analytics

- Recharts-only visualizations.
- Tooltips carry detailed per-flight context.
- Month, site and glider bars link to the matching filter query in the flight log. Monthly totals count each flight once. The scatter plot shows duration and peak altitude.

---

## 5. Data Display Rules

- Canonical timestamps are stored in UTC in data artifacts.
- UI timestamps, date filters and calendar month buckets use the browser’s local timezone.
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
