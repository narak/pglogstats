# PgLogStats

A personal paragliding flight-statistics report. Flight logs are captured by
sending the `.igc` to a Telegram bot; a TypeScript CLI parses committed IGC
files into JSON, and a React + Vite SPA renders the report. Site and lift
signals are resolved at parse time and stored in `sites.json` + `flights.json`
(`siteId` references), so the frontend has no runtime lookup/config dependency.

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
- `src/` — React SPA with hash routing: Dashboard, Flight Log, Analytics.

## Develop

```bash
npm install

# Generate data from a local folder of .igc files
npm run data:local -- /absolute/path/to/your-real-igc-logs

# Run the SPA
npm run dev
```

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
uses the same file without needing a second checkout. The browser only loads
the generated flight and site data.

To refresh the catalog, copy the latest pgplanner file with
`cp ../pgplanner/data/processed/destinations.json cli/destinations.json`
and commit the replacement. Imports use that version until the next refresh.

Keep the generated JSON files when importing. They preserve historical site
names, groupings, API metadata and older flights whose IGC file is unavailable.

## Deploy

`.github/workflows/build.yml` parses the committed `igc/` folder (`npm run data:local`),
commits updated data, builds the SPA, deploys `dist/` to GitHub Pages on push to `main`
(or manual dispatch), and reports the result back to Telegram.
