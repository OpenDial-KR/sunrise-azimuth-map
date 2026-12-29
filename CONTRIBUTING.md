# Contributing

Thanks for taking a look! This is a small, zero-dependency static web app and solar
geometry engine. Bug reports, accuracy fixes, translation fixes and small usability
improvements are all welcome.

## Ground rules

- **No build step, no runtime dependencies.** `index.html`, `styles.css` and `src/*.js`
  are served as-is. Core math (`src/solar.js`), the elevation fetcher
  (`src/elevation.js`) and the CLI (`bin/sunrise-azimuth.mjs`) must stay dependency-free so
  they run in Node tests and in a plain Node 18+ shell.
- **Keep it keyless.** Do not add API keys or services that require accounts. Any
  public data source must support CORS, be free for public use, and be credited.
- **Honest numbers.** Accuracy claims must be backed by a test or a cited source. If
  something is an approximation (e.g. the terrain-delayed sunrise estimate), say so
  in the UI and the README.
- **Both languages.** User-facing text lives in the `I18N` dictionary in `src/app.js`
  (`ko` and `en`). Add every new string to both.
- **Attribution.** If you touch map layers or data sources, keep the required
  attribution text intact (Esri World Imagery, OpenStreetMap, Open-Meteo, Copernicus DEM).

## Development

Requirements: a browser and Node.js 18+ (for tests). Nothing to install.

```bash
# serve the static files locally (any static server works)
python3 -m http.server 8080
# → http://localhost:8080

# run the unit tests (Node's built-in test runner)
npm test            # same as: node --test
```

The app must be served over `http://` or `https://` (ES modules do not load from
`file://`). Geolocation also needs a secure context (`localhost` is fine).

## Project layout

```
index.html            markup (KO by default; strings swapped by app.js)
styles.css            dark-glass responsive styles
bin/sunrise-azimuth.mjs  zero-dependency CLI (text / --json / --terrain)
src/solar.js          NOAA solar equations + great-circle + horizon obstruction math
src/presets.js        default coordinate & quick date presets
src/elevation.js      keyless Open-Meteo Elevation fetcher (batching, cache, timeout)
src/app.js            UI controller: map overlays, summary, facing comparison, chart, i18n
SKILL.md              vendor-neutral AI agent guide for the CLI
package.json          bin/exports, scripts: test/start — zero dependencies
tests/                node --test suites (solar, elevation, cli)
```

### CLI & SKILL.md

- `bin/sunrise-azimuth.mjs` imports directly from `../src/solar.js` and `../src/elevation.js`.
  Keep it zero-dependency and keep its exit codes stable: `0` success (also help and
  polar-skip), `1` invalid arguments, `2` solar OK but terrain lookup failed.
- If you add or rename a flag or JSON field, update `SKILL.md`, `--help`, the READMEs and
  `tests/cli.test.mjs` together.
- `tests/cli.test.mjs` spawns the CLI and must stay network-free: inject a stubbed `fetch`
  with `node --import data:…` instead of calling Open-Meteo.

## Default coordinate & date presets

The tool is deliberately location-agnostic: the map, coordinate inputs and geolocation are
the only ways to set the observer. `src/presets.js` holds just:

- `DEFAULT_COORDS` — the neutral fallback coordinate (with its fixed UTC offset) used when
the URL has no `lat`/`lng`/`tz`. Keep it a plain coordinate with no place branding in the UI.
- `DATE_PRESETS` — quick astronomical dates (today, New Year's Day, solstices, equinoxes).
  Solstice/equinox dates must be the **KST (UTC+9) calendar date** of the instant, with the
  UTC instant noted in a comment.

## Pull requests

1. Keep changes focused; one topic per PR.
2. Run `npm test` and make sure everything passes.
3. If you change math, add or adjust tests in `tests/`.
4. If you change the CLI, keep `tests/cli.test.mjs`, `SKILL.md` and both READMEs in sync.
5. If you change the UI, describe what you checked in a browser (desktop + mobile width).
6. Do not commit secrets, personal data, or scraped datasets.

## Reporting bugs

Open an issue with: the URL state (lat/lng/date/tz), what you expected, what you saw,
and the browser/OS. For accuracy reports, please include the source you compared
against (e.g. an almanac page).

## License

By contributing you agree that your contributions are licensed under the MIT License
(see `LICENSE`).
