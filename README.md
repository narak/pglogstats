# PgLogStats

A personal paragliding flight-statistics report. Flight logs are captured by
sending the `.igc` to a Telegram bot; a TypeScript CLI parses committed IGC
files into JSON, and a React + Vite SPA renders the report. Site metadata and vertical speeds
are resolved at parse time and stored in `sites.json` + `flights.json`
(`siteId` references), so the frontend resolves sites without network lookups. The optional 3D replay streams map tiles.

See [`requirements.md`](./requirements.md) and [`DESIGN.md`](./DESIGN.md) for the spec.

## Architecture

```
Telegram bot  ──►  telegram.yml (poll)  ──►  commit igc/*.igc  ──►  build.yml  ──►  Vite SPA  ──►  GitHub Pages
   (send .igc)                                                     CLI (cli/) parses igc/ → public/data/*.json
```

The committed `igc/` folder is the single source of truth.

- `cli/telegram.ts` — polls the bot, downloads new `.igc` into `igc/`.
- `cli/sync-drive.ts` — optional one-shot importer to pull existing logs out of a Drive folder into `igc/` (`npm run sync:drive`).
- `cli/` — Node/TypeScript pipeline (IGC parse, ParaglidingEarth GeoJSON lookup, JSON output).
- `src/shared/` — shared helpers and stats over already-resolved flights.
- `src/` — React SPA with hash routing: Dashboard, Flight Log, Flight Replay, Analytics.

## Develop

```bash
npm install

# Generate data from a local folder of .igc files
npm run data:local -- /absolute/path/to/your-real-igc-logs

# Run the SPA
npm run dev
```

## Replaying flights

On **Flights**, expand a row to see the route on a satellite map. The green
marker shows takeoff and the purple marker shows landing. **View 3D replay**
and the play icon beside the date open the same full-window player. Both
request browser fullscreen when supported. Exiting browser fullscreen keeps
the map, graph and playback position intact. The back arrow returns to the
expanded row with the filters and sort order intact. Flights without a matching
recording retain their summary.

The viewer starts paused with the whole route in view. Play, drag the chart
or tap the flight path to focus on the pilot. **Fit entire flight** switches
back to the overview. Tap again to return to the pilot.

- **Free** follows the pilot with your chosen orientation. Drag to orbit,
  scroll or pinch to zoom.
- **SkyViz** follows the direction of travel, steadies the view through
  thermals and widens the view at faster playback speeds. Dragging sets an
  offset from the automatic heading. Manual zoom overrides speed-based zoom.

The route appears before terrain and satellite imagery finish loading. The
sliders icon opens display options. **Reduce GPS jitter** softens alternating
horizontal GPS errors. **Keep track above terrain** uses sampled terrain to
raise the rendered route near the surface. Terrain resolution varies, so
the drawing cannot establish actual ground clearance. These corrections
affect only the 3D view.

The marker uses the glider model when available. The chart and floating
telemetry bar use recorded
altitude (GPS with a barometric fallback) and a short motion window around
each fix. The flight log's selectable lift window applies to peak rates.

### Replay keyboard shortcuts

| Keys | Action |
| --- | --- |
| Space or K | Play or pause |
| ← / → | Seek 5 seconds, or 30 with Shift |
| J / L | Seek 10 seconds |
| Home / End | Jump to takeoff or landing |
| 0 through 9 | Jump to 0% through 90% |
| ↓ / ↑ | Decrease or increase playback speed |
| I | Toggle the flight summary and telemetry bars |
| F | Toggle browser fullscreen where supported |
| ? | Show the shortcuts |
| Escape | Close the dialog, exit browser fullscreen or return to Flights |

### Replay data

Vite reads `igc/` on startup and build. When importing from another directory,
set `IGC_DIR` to that directory for `npm run dev` or `npm run build`. Restart
the dev server after importing. A flight must match both the source filename
and takeoff timestamp. Each replay adds a **public** file under
`dist/tracks/<takeoff-epoch-ms>.json` containing elapsed seconds, latitude,
longitude and altitude. These files omit the raw IGC headers. The browser
loads a track on demand for its preview or replay. Opening the 3D view
loads locally hosted CesiumJS. Tile providers receive requests for the area
in view on both maps.

### Cesium ion (optional)

The default is Esri satellite imagery over [Re:Earth terrain](https://terrain.reearth.land/).
To enable Cesium World Terrain, create a dedicated [ion token](https://ion.cesium.com/tokens)
with only `assets:read`, limited to World Terrain. Configure [Allowed URLs](https://cesium.com/learn/ion/cesium-ion-access-tokens/)
for the deployed site and any local origins you use.

Set `VITE_CESIUM_ION_TOKEN` in `.env.local` for development or as a GitHub
Actions repository secret of the same name for Pages. Restart Vite or rebuild
after changing it. **The built app exposes this token to visitors.** Keep
private scopes off it. If World Terrain fails to initialize, the viewer
tries Re:Earth, then a flat globe. The timeline, chart and telemetry work
without WebGL.

## Comparing flights

On **Flights**, select a column header to sort and select it again to reverse
the order. On narrow screens, swipe across the table for more columns.
Track length adds up the distances between
consecutive fixes. The expanded row also shows the straight line from takeoff
to landing and the farthest point from takeoff.

**Lift window** offers 5, 10, 15, 30 and 60 seconds. The default is 10 seconds.
Select the info icon beside the menu to see how lift and sink are calculated.
For each valid fix the parser finds the first fix at least that many seconds
later. It divides the altitude change by the actual elapsed time. A gain of
24 m in 12 s gives +2 m/s even if the selected window is 10 s. Each endpoint
uses GPS altitude, falling back to barometric altitude. Pairs missing either
altitude are skipped.

Max lift is the largest positive rate. Max sink is the most negative rate.
Zero means no movement in that direction across the available windows.
A dash means the reading is unavailable. The measurements describe the glider’s
vertical speed and can include GPS spikes. A longer window smooths short spikes.

**SIV sites** are excluded from personal records and both Top 10 lists. This
applies to every flight at a flagged launch, including ordinary flights there.
The log retains the measured rates, and totals and airtime charts include these
flights. Select the SIV link under Personal records to review the excluded flights.

The importer updates `isSiv` in `sites.json` for saved and new launches.
The [site matching rules](cli/site-lookup.ts) cover Let Fly HQ / Lake Berryessa,
Ölüdeniz / Babadağ, Lake Garda / Malcesine, Lake Idro, Gerlitzen and
Lake Annecy / Col de la Forclaz. Update `isSivSite` to add launch aliases.

### Isolated GPS spikes

Each import screens the original track before computing distances, altitude
and all five rate windows. It checks horizontal position and altitude separately.
A point is skipped only when all of the following hold for the same measurement.

- Both neighbouring fixes are between 1 and 15 seconds away in time.
- The point is at least 50 m from each neighbour, and at least one leg
  implies a speed of 40 m/s or more.
- The neighbours are within 20 m of each other and no farther apart than
  20% of the shorter leg.

The importer logs the filename and UTC time of each skipped fix. It keeps the
endpoints and original IGC files intact. A sensor disconnect alone does not
discard data. Multi-point drift or sustained offsets can still affect records.

Run `npm test` for the ingestion, calculation, sorting and record tests.

## Capture (Telegram)

Send a `.igc` as a document to your bot — even offline, Telegram queues it and
uploads when the phone regains signal. A scheduled workflow does the rest:

1. `.github/workflows/telegram.yml` polls the bot (~every 10 min, or manual dispatch),
   runs `npm run telegram:poll`, and commits new files into `igc/`.
2. If it committed anything, it explicitly dispatches `build.yml` (via
   `gh workflow run`), which parses, builds, and deploys, then replies in the
   chat with the deploy result. (A plain `git push` with the default
   `GITHUB_TOKEN` would *not* trigger `build.yml`'s `on: push` — GitHub
   exempts pushes made with the default token from triggering other
   workflows — so the explicit dispatch is what actually chains the two
   workflows together.)

Required secrets (repo **and** local `.env`):

- `TELEGRAM_BOT_TOKEN` — bot token from @BotFather.
- `TELEGRAM_CHAT_ID` — the only chat the bot accepts `.igc` files from.

Optional secret:

- `WE_FLY_CLOUD` — a we-fly.cloud personal API key (`flights:write` scope,
  from https://we-fly.cloud/developer). When set, each newly-captured `.igc`
  is also mirrored to we-fly.cloud right after it's saved. This is
  best-effort: an upload failure is logged but never blocks the local
  capture, commit, or build — the committed `igc/` file stays the source of
  truth for this repo. Leave the secret unset to skip mirroring entirely.

The bot must use polling (no webhook set on it). The build reads only from the
committed `igc/` folder — no Google Drive dependency.

## Import from Google Drive (optional, one-shot)

To pull existing `.igc` logs out of a Drive folder into `igc/` (e.g. a one-time
migration), set `GDRIVE_FOLDER_ID` + `GDRIVE_SERVICE_ACCOUNT` (read-only is fine,
service account needs read access to the folder) and run:

```bash
npm run sync:drive     # downloads Drive .igc files into igc/
```

Then commit the new files in `igc/` and push to trigger a build. This is a
manual convenience only; the live pipeline never touches Drive.

## Build

```bash
npm run build      # tsc -b && vite build  ->  dist/
npm run preview
```

## Site and Gear Resolution

- The CLI refuses to ingest known fixture folders (for example `igccli/test-flights`) to avoid polluting real logs.
- Glider metadata is read directly from IGC headers (`HFGTY` / `HFGID`) and embedded in each flight.

### Automatic launch matching

The CLI rechecks unassigned flights during each import. It uses the first valid
fix and resolves each flight locally whenever possible.

1. Keep saved assignments, except for a distant ParaglidingEarth result that
   conflicts with the logger's recorded name.
2. Read `HFSIT` or `HPSIT`. Reuse a nearby matching site or create a site from
   the recorded name, optional country and launch coordinates.
3. Without a header, reuse a unique historical launch within 100 m, then compare
   the nearest saved site and the local pgplanner index within 500 m.
4. If still unresolved, query the [ParaglidingEarth API](https://www.paraglidingearth.com/api/)
   over HTTPS. Only named results within 500 m qualify. Unresolved flights keep
   a null site ID and appear in the import log for review.

The CLI reads the committed [pgplanner snapshot](cli/destinations.json) during
import. The snapshot contains 6,843 destinations from [XC Atlas](https://xcatlas.org/)
and preserves separate launch points for grouped destinations. GitHub Actions
uses the same file without needing a second checkout. The flight log uses the generated flight and site data.

To refresh the catalog, copy the latest pgplanner file with
`cp ../pgplanner/data/processed/destinations.json cli/destinations.json`
and commit the replacement. Imports use that version until the next refresh.

Keep the generated JSON files when importing. They preserve historical site
names, groupings, API metadata and older flights whose IGC file is unavailable.

### Exploring the charts

Choose **Last 12 months** on Dashboard or Analytics for the current month and
the previous eleven. This leaves the saved season start month unchanged.
With an October start, Season 2026 runs from October 2025
through September 2026. In All time, the two season charts compare the latest
logged season with the previous one. Other widgets cover the full log.

Select a flying day, month, duration range, site or glider to open matching
flights. Dates use the time zone at launch when available and browser time
otherwise. Remove filter chips to widen the selection.

## Deploy

`.github/workflows/build.yml` parses the committed `igc/` folder (`npm run data:local`),
commits updated data, builds the SPA, deploys `dist/` to GitHub Pages on push to `main`
(or manual dispatch), and reports the result back to Telegram.
