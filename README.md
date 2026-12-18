# PgLogStats

A personal paragliding flight-statistics report. Flight logs are captured by
sending the `.igc` to a Telegram bot; a TypeScript CLI parses committed IGC
files into JSON, and a React + Vite SPA renders the report. Site metadata and vertical speeds
are resolved at parse time and stored in `sites.json` + `flights.json`
(`siteId` references), so the frontend resolves sites without network lookups. The optional 3D replay loads CesiumJS from a CDN and streams map tiles.

See [`requirements.md`](./requirements.md) and [`DESIGN.md`](./DESIGN.md) for the spec.

## Architecture

```
Telegram (.igc, .wpt) → telegram.yml → igc/ and waypoints/catalog.json
                                              ↓
                                  build.yml → Vite SPA → GitHub Pages
```

Flights come from the committed `igc/` folder. The permanent waypoint catalog
lives in [`waypoints/catalog.json`](./waypoints/catalog.json).

- `cli/telegram.ts` — polls the bot, saves flight logs and merges waypoint uploads.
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
and the play icon beside the date open the same full-page player. Use the
fullscreen button or **F** to enter browser fullscreen. Exiting fullscreen keeps
the map, graph and playback position intact. The back arrow returns to the
expanded row with the filters and sort order intact. Flights without a matching
recording retain their summary.

The viewer starts paused at takeoff with **32×** playback selected.
**Trail only** starts on and shows the last **5 minutes** of flight.
Under **Display options → Trail length**, choose a shorter trail or select
**Full** to show the path from takeoff to the pilot. The ground shadow and
altitude curtain share this setting. Press **T** or use the trail button
beside the keyboard icon to reveal the entire route.

The camera follows the pilot from the moment the replay opens. The
highlighted **Follow pilot** crosshair on the right shows that tracking
is active. Click it to fit the flight and explore the terrain. Playing,
pausing and seeking keep your chosen view. Click the crosshair again or
pick a camera mode to resume following.

Use **Flight data** below the settings button or press **I** to hide or show
the summary and telemetry. On mobile, the chevron beside the keyboard icon
collapses the timeline while keeping the playback controls available.

- **Chase** starts behind the pilot looking along the averaged course
  when a clear heading is available. It eases into turns, steadies the view
  through thermals and widens the view at faster playback speeds. Drag to
  adjust the viewing angle. Manual zoom overrides speed-based zoom.
- **Free** follows the pilot with your chosen orientation. Drag to orbit,
  scroll or pinch to zoom.

Open **Display options → Chase camera** to adjust panning and turns. Changes
apply immediately and are saved in this browser when storage is available.
Chase averages positions before and after the current time so the pilot can
circle while the camera follows the drift of the thermal. Zooming in limits
the pan radius to 10% of the camera range. Set **Pan radius** to **Off** for
direct tracking. The marker and instruments always follow the flight.

With panning enabled, **Auto** heading also checks for circling over half
the pan window at low speeds. A fixed heading window uses only its own interval.

**Faster catch-up** helps Chase face forward after a reversal. When the camera
is more than 60° off the accepted course, the turn limit rises gradually,
reaching 30°/s at 90°. Chase eases back to the normal limit as it lines up.
Turn this option off for a strict maximum at every angle. It has no effect
if your normal limit is already 30°/s or higher.

**Reset Chase defaults** restores the following values.

| Setting | Default | Range |
| --- | --- | --- |
| Pan radius | 150 m | Off or 5–300 m from the averaged center |
| Pan window | 60 s | 10–120 s of flight time |
| Heading threshold | 30° | 0–45° from the last accepted course |
| Maximum turn speed | 5°/s | 5–45° per real second for normal turns |
| Turn smoothing | 0.5 s | 0.05–0.8 s, higher for gentler turns |
| Heading window | Auto (45 s at 32×) | 1–120 s, or Auto for 8–70 s based on playback speed |
| Minimum movement | 70 m | 0–100 m of displacement across the window |
| Minimum straightness | 65% | 0–100% straight-line distance divided by distance flown |
| Faster catch-up | On | On or off |

The sliders icon or **O** opens display options. **Map & trail** groups flight
path, terrain and track rendering settings. **Reduce GPS jitter** softens alternating
horizontal GPS errors. **Keep track above terrain** uses sampled terrain to
raise the rendered route near the surface. Terrain resolution varies, so
the drawing cannot establish actual ground clearance. These corrections
affect only the 3D view.

The marker uses the glider model when available. The altitude trace uses
recorded GPS altitude with a barometric fallback. **Display options → Lift
window** changes the averaging interval shared with the flight log. The lift
curve, hover preview and telemetry show the same vertical speed. Each average
is plotted at the midpoint of its interval. The ends use the nearest full
average, and flights shorter than the window use the whole flight.

### Replay keyboard shortcuts

| Keys | Action |
| --- | --- |
| Space or K | Play or pause |
| ← / → | Seek 5 seconds, or 30 with Shift |
| J / L | Seek 10 seconds |
| Home / End | Jump to takeoff or landing |
| 0 through 9 | Jump to 0% through 90% |
| ↓ / ↑ | Decrease or increase playback speed |
| T | Switch between trail only and the full route |
| I | Toggle the flight summary and telemetry bars |
| F | Toggle browser fullscreen where supported |
| O | Open display options |
| ? | Show the shortcuts |
| Escape | Close the dialog, exit browser fullscreen or return to Flights |

### Free roam

These controls apply when **Follow pilot** is off. Hold movement
keys together to combine actions. Pan and zoom scale with viewing distance
and work while playback is paused.

| Control | Action |
| --- | --- |
| Left drag or W A S D | Pan across the terrain |
| Right or middle drag | Orbit and tilt around the center of the view |
| Shift + left drag | Look around from the current position |
| Wheel or pinch | Zoom at the pointer |
| Q / E | Orbit left or right |
| R / V | Tilt up or down |
| + / − | Zoom in or out |
| Shift with movement keys | Move twice as fast |
| H | Refit the flight without following the pilot |

### Replay data

Vite reads `igc/` on startup and build. When importing from another directory,
set `IGC_DIR` to that directory for `npm run dev` or `npm run build`. Restart
the dev server after importing. A flight must match both the source filename
and takeoff timestamp. Each replay adds a **public** file under
`dist/tracks/<takeoff-epoch-ms>.json` containing elapsed seconds, latitude,
longitude and altitude. These files omit the raw IGC headers. The browser
loads a track on demand for its preview or replay. Tile providers receive
requests for the area in view on both maps.

Only opening a 3D replay loads CesiumJS. The app requests the engine and
stylesheet from Cesium's CDN and tries jsDelivr if either fails to load.
Workers, textures and decoders use the same CDN as the loaded engine. Both
URLs use the installed `cesium` package version so the runtime matches the
TypeScript definitions. The build leaves these files out of `dist/`.

### Adding waypoints

Send an **OziExplorer 1.1** `.wpt` document in **WGS 84** to the same Telegram
bot you use for flight logs. The bot reports additions, merges and duplicates.
It saves the parsed landmarks in `waypoints/catalog.json`, including ones that
have no matching flights yet. Sending an updated file with the same name adds
to the catalog. Telegram uploads need no filenames specific to a site.

For a local import, copy the file into [`waypoints/`](./waypoints/) and restart
the dev server. The data import step (`npm run data:local`) also saves these
landmarks to the catalog.

- Within **25 m**, overlapping markers merge even if the names differ.
- From **25 m to 100 m**, the code, name or an alias must match. Matching
  ignores capitalization, punctuation, accents and spaces.
- Beyond **100 m**, even identical codes stay separate.

The first position and code stay fixed. A descriptive name can replace a
code-only label. Other distinct names and codes become aliases. The importer
prefers matches with more shared labels, then the nearest location.

If a code is blank, the importer uses the description. If both are blank,
the coordinates serve as a temporary label. A named point within 25 m can
replace that label on a later upload. Invalid coordinates still cause the
whole file to be rejected.

The build publishes a single `dist/waypoints.json` containing each landmark
within 10 km of any replay track's recorded fixes. Each appears once, even
when several flights pass it. Unmatched landmarks and aliases stay in the
permanent catalog.

The browser loads this file on the first 3D replay and reuses it across
flights until the page reloads. It shows only waypoints within 10 km of a
recorded fix on the selected track, including legs far from launch.

Matching flights show mint diamonds on the terrain by default. Zoom in for
full names or out for short codes. Use **Display options → Map & trail →
Waypoints** to hide them. The switch appears only on matching replays.

Markers use ground height from the map. File altitudes do not change the
flight track or telemetry.

### Cesium ion (optional)

The default is Esri satellite imagery over [Re:Earth terrain](https://terrain.reearth.land/).
Both work without an ion token. If satellite images repeatedly fail to load,
the replay shows streets and retries the satellite layer once. To try again
without restarting playback, open **Display options → Map & trail** and
switch **Surface** to **Streets**, then back to **Satellite imagery**.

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

Send an `.igc` or `.wpt` document to your bot. The scheduled workflow handles both.

1. `.github/workflows/telegram.yml` polls the bot (~every 10 min, or manual dispatch),
   runs `npm run telegram:poll`, and commits new flights and waypoint changes.
2. The workflow confirms handled updates after saving changes to GitHub.
   Invalid waypoint documents are skipped in full and reported in chat.
   Failed downloads stay queued for the next poll.
3. If it committed anything, it explicitly dispatches `build.yml` (via
   `gh workflow run`), which parses, builds, and deploys, then replies in the
   chat with the deploy result. (A plain `git push` with the default
   `GITHUB_TOKEN` would *not* trigger `build.yml`'s `on: push` — GitHub
   exempts pushes made with the default token from triggering other
   workflows — so the explicit dispatch is what actually chains the two
   workflows together.)

Required secrets (repo **and** local `.env`):

- `TELEGRAM_BOT_TOKEN` — bot token from @BotFather.
- `TELEGRAM_CHAT_ID` — the only chat the bot accepts `.igc` and `.wpt` files from.

Optional secret:

- `WE_FLY_CLOUD` — a we-fly.cloud personal API key (`flights:write` scope,
  from https://we-fly.cloud/developer). When set, each newly-captured `.igc`
  is also mirrored to we-fly.cloud right after it's saved. This is
  best-effort: an upload failure is logged but never blocks the local
  capture, commit, or build — the committed `igc/` file stays the source of
  truth for this repo. Leave the secret unset to skip mirroring entirely.

The bot uses polling. Only flights are mirrored to we-fly.cloud.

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
