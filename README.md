# 🌅 Sunrise Azimuth Map

**Pick any coordinate and a date → see the sunrise/sunset azimuth, how far your window or camera is from it, and whether terrain gets in the way.**

A zero-API-key, zero-build static web app and a dependency-free solar geometry engine.
It answers one narrow question: *for this latitude and longitude, on this date, where on
the horizon does the sun rise and set, and does anything block it?*

- 🇰🇷 한국어 문서: [README.ko.md](README.ko.md)
- 🌐 Live demo (once GitHub Pages is enabled on `main`): <https://opendial-kr.github.io/sunrise-azimuth-map/>
- 📄 License: [MIT](LICENSE)

> Status: v0.1.0 — the engine and CLI are unit-tested (63 tests) and the app has been
> smoke-tested with a scripted DOM/Leaflet stub (see [Verification](#verification)); it has
> not yet been checked in a live browser session.

---

## Features

- **Interactive Leaflet map** — click anywhere or drag the observer pin. The observer is just
  a coordinate: type latitude/longitude directly, press **My location** for geolocation, or
  pick a point on the map.
- **Base map switcher** — Esri World Imagery (satellite) or OpenStreetMap, each with proper
  attribution.
- **Sunrise & sunset azimuth rays** — colour-coded arrows with degree + local time labels.
- **Solstice sunrise fan** — a translucent wedge between the June and December solstice
  sunrise azimuths. It makes the “NE window misses the January sunrise” problem obvious at
  a glance.
- **Window / camera facing comparison** — a 0–359° slider draws a blue facing arrow and
  reports how far left or right sunrise and sunset sit from straight ahead
  (e.g. *facing 90° E → sunrise 118.9° is +28.9° to the right*).
- **Terrain profile & obstruction check** — samples a keyless public DEM along the sunrise
  ray (61 points, up to 500 m / 2 km / 10 km / 30 km), applies Earth curvature with a
  standard refraction factor (k = 0.13), draws an apparent-height chart, flags a blocking
  ridge above +0.5°, and estimates how many minutes a ridge would delay the visible sunrise.
- **Polar day / polar night safe** — no NaNs or crashes; events that do not happen are
  shown as “—”.
- **Shareable URL state** — `?lat=&lng=&date=&tz=&len=&facing=&facingOn=&fan=&tile=&lang=`
  with a **Copy link** button.
- **Command-line tool + AI agent guide** — `bin/sunrise-azimuth.mjs` gives the same solar
  calculations (and optional terrain check) as text or JSON; [SKILL.md](SKILL.md) is a
  vendor-neutral guide for AI agents (see [CLI & AI agent](#cli--ai-agent-skillmd)).
- **KO / EN** language toggle (Korean by default).
- **Mobile-first + desktop side panel** dark-glass layout.

## Quick start

```bash
git clone https://github.com/OpenDial-KR/sunrise-azimuth-map.git
cd sunrise-azimuth-map

# any static server works — there is no build step and nothing to npm install
python3 -m http.server 8080        # or: npm start
# open http://localhost:8080

npm test                           # Node 18+ built-in test runner (node --test)
```

The page loads ES modules, so open it over `http://` / `https://` (not `file://`).
“My location” needs a secure context (`http://localhost` counts).

### URL parameters

| Param | Meaning | Default |
| --- | --- | --- |
| `lat`, `lng` | Observer latitude / longitude (degrees, 5 decimals) | `37.6905`, `129.0351` (a neutral coastal point with an open eastern horizon) |
| `date` | Local calendar date `YYYY-MM-DD` | `2027-01-01` |
| `tz` | Fixed UTC offset in hours (e.g. `9`, `5.5`, `-5`) | `9` (KST) |
| `len` | Ray length in metres: `500`, `2000`, `10000`, `30000` | `10000` |
| `facing` | Window / camera facing azimuth, 0–359° (clockwise from true north) | `90` |
| `facingOn` | `0` hides the facing arrow & comparison | shown |
| `fan` | `0` hides the solstice fan | shown |
| `tile` | `osm` for OpenStreetMap; otherwise satellite | `satellite` |
| `lang` | `ko` or `en` | `ko` |

### Date presets

The only built-in presets are the quick astronomical dates (no location presets):
`Today`, `New Year’s Day 2027-01-01`, `Summer solstice 2027-06-21`,
`Winter solstice 2026-12-22`, `Spring equinox 2027-03-21`, `Autumn equinox 2027-09-23`.
Solstice/equinox dates are **KST (UTC+9) calendar dates** of the instant — e.g. the
December 2026 solstice falls at 2026-12-22 05:50 KST (2026-12-21 20:50 UTC), so the preset
uses **2026-12-22**.

## CLI & AI agent (`SKILL.md`)

The same engine is available from the command line with **zero dependencies** and no API key.
`SKILL.md` in the repository root is a concise, vendor-neutral guide that tells an AI agent
when and how to call it (flags, exit codes, JSON fields, limitations).

```bash
# Text summary: sunrise/sunset azimuth + facing comparison
node bin/sunrise-azimuth.mjs --lat 37.6905 --lng 129.0351 --date 2027-01-01 --tz 9 --facing 54

# Machine-readable JSON (add --terrain to check DEM obstruction along the sunrise ray)
node bin/sunrise-azimuth.mjs --lat 37.6861 --lng 129.0396 --date 2027-01-01 --tz 9 --terrain --json

node bin/sunrise-azimuth.mjs --help
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `--lat`, `--lng` | Observer coordinate (required, `-90..90`, `-180..180`) | — |
| `--date` | Local calendar date `YYYY-MM-DD` | today in `--tz` |
| `--tz` | Fixed UTC offset in hours, `-12..14` (fractional allowed, no DST) | `0` (UTC) |
| `--facing` | Window/camera facing azimuth, `0..359` | — |
| `--terrain` | Check terrain along the sunrise ray (Open-Meteo DEM ≈ 90 m) | off |
| `--length`, `--steps` | Ray length `100..50000` m, samples `10..99` (with `--terrain`) | `10000`, `60` |
| `--json` | Print structured JSON | text |
| `-h`, `--help` | Usage text, exit 0 | — |

Exit codes: `0` success (also `--help`, and `--terrain` skipped because there is no sunrise),
`1` invalid/missing arguments (stderr), `2` solar result OK but the terrain lookup failed
(the output still contains the solar result and `terrain.errorCode`).

Actual output:

```text
Sunrise Azimuth — 2027-01-01 (Fri)
Location 37.69050, 129.03510 · time zone UTC+9 (fixed offset, no DST)
Polar status: normal

  Sunrise        07:39  az 118.9° (SE)  · UTC 22:39
  Sunset         17:15  az 241.1° (SW)  · UTC 08:15
  Solar noon     12:27  altitude 29.3°
  Civil twilight 07:09 / 17:44  (sun at −6°)
  Day length     9h 36m  (576.3 min)
  Solstice sunrise range  summer 59.1° (2027-06-21) ↔ winter 119.5° (2027-12-22)  · span 60.4°

Facing 54° (NE)
  Sunrise 118.9° → +64.9° to the right (64.9° right of facing)
  Sunset  241.1° → -172.9° to the left (172.9° left of facing)

Notes:
  • Azimuths are degrees clockwise from true NORTH (not magnetic).
  • Times are wall-clock at UTC+9 (fixed UTC offset); DST is not applied.
  • DEM ≈ 90 m does not detect buildings, trees, seawalls or breakwaters.
```

With `--terrain` (headland-blocked test coordinate `37.6861, 129.0396`, 2027-01-01 KST):

```text
Terrain (Open-Meteo DEM ≈90 m · 61 samples · 10.0 km along sunrise az 118.9°)
  Observer elevation   2 m (DEM ground, no eye height)
  Max horizon angle    +4.12°
  Blocking             YES — 167 m, elevation 14 m (+12 m above observer), angle +4.12° (threshold +0.5°)
  Estimated sunrise    08:03  (+24 min delay, UTC 23:03)
```

See [SKILL.md](SKILL.md) for the full flag table, JSON schema and limitations.

## How it works

### Astronomy (`src/solar.js`)

Zero-dependency ES module following the **NOAA Solar Calculator** equations (from Jean
Meeus, *Astronomical Algorithms*):

- Julian day → Julian century, geometric mean longitude / anomaly, equation of the centre,
  apparent solar longitude, corrected obliquity, **solar declination**, **equation of time**.
- Hour angle for a target altitude: `cos H = (sin h₀ − sin φ sin δ) / (cos φ cos δ)`.
- **Sunrise / sunset**: the Sun’s geometric centre reaches **−0.833°** (atmospheric
  refraction 34′ + solar semi-diameter 16′). **Civil twilight**: **−6°**.
- Solar noon, noon altitude and the full solar-day summary are solved iteratively to
  better than 0.5 s.
- **Azimuth** is measured clockwise from **true north** (0° N, 90° E, 180° S, 270° W), from
  the hour angle: `az = atan2(sin H, cos H sin φ − tan δ cos φ) + 180°`.
- **Polar day / polar night**: when the hour-angle equation has no solution the event is
  returned as `null` and `polarStatus` is `'polar-day'` or `'polar-night'` — never NaN.
  Civil twilight is evaluated separately, so a polar-night day can still report twilight
  (e.g. Tromsø in December).

Helpers:

| Function | Purpose |
| --- | --- |
| `destinationPoint(lat, lng, bearing, metres)` | spherical destination for sightline rays |
| `azimuthOffset(targetDeg, facingDeg)` | signed offset in (−180, 180], + = right of facing |
| `sampleRayPoints(lat, lng, bearing, maxM, steps)` | evenly spaced great-circle ray points (steps + 1) |
| `computeHorizonObstruction(elevations, distances, observerElev)` | max apparent horizon angle, blocking point, curvature-corrected profile |
| `findAltitudeCrossing(lat, lng, startMs, altDeg)` | first time the Sun rises to a given altitude (terrain-delayed sunrise) |
| `solarDay(date, lat, lng, tz)` | the full summary: sunrise, sunset, solar noon, civil dawn/dusk, day length, polar status |
| `formatTime(ms, tz)`, `splitDuration(min)`, `parseLocalDate(input)` | timezone-aware formatting helpers |

### Terrain (`src/elevation.js`)

- **Open-Meteo Elevation API** — `https://api.open-meteo.com/v1/elevation`, no API key,
  responds with `Access-Control-Allow-Origin: *`. Data is **Copernicus DEM GLO-90**
  (≈ 90 m grid).
- Up to **100 coordinates per request** (the API limit); requests are batched, cached per
  coordinate (in memory; profiles are also cached in `localStorage` for 14 days), time out
  after 15 s and surface a retryable error when offline or rate-limited.
- **Obstruction math** — for each sample at ground distance `d` and elevation `e`:

  ```
  apparent height above eye level  h = e − e_observer − d² · (1 − k) / (2R)
  apparent elevation angle         θ = atan2(h, d)
  ```

  with `k = 0.13` (standard refraction), `R = 6 371 008.8 m`. The maximum θ along the ray is
  the horizon angle; θ > +0.5° is flagged as a **blocking ridge**.
- **Delayed sunrise estimate** — when blocked, the app finds when the Sun’s centre reaches
  `θ_max − 0.833°` (the upper limb clearing the ridge) and reports the delay in minutes and
  the corresponding local time.

### Example values (checked by tests)

Fixed UTC offsets, 9 = KST (UTC+9):

| Coordinate | Date | Sunrise | Sunrise azimuth | Sunset | Sunset azimuth | Solar noon (altitude) | Day length |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 37.6905, 129.0351 (default, east coast of Korea) | 2027-01-01 | **07:39** | **118.9°** (SE) | 17:15 | 241.1° (SW) | 12:27 (29.3°) | 9 h 36 min |
| 37.80, 128.92 (east coast of Korea) | 2027-01-01 | **07:39** | **119.0°** (SE) | 17:15 | 241.1° (SW) | 12:27 (29.2°) | 9 h 36 min |
| 37.6905, 129.0351 | 2026-12-22 (winter solstice) | 07:36 | 119.5° (SE) | 17:08 | 240.6° (SW) | 12:22 (28.9°) | 9 h 33 min |
| Seoul 37.5665, 126.9780 | 2026-03-20 (equinox) | 06:34 | 89.5° | 18:43 | 270.5° | 12:39 (52.3°) | 12 h 09 min |
| Seoul 37.5665, 126.9780 | 2026-06-21 (summer solstice) | 05:11 | 59.2° | 19:56 | 300.9° | 12:33 (75.9°) | 14 h 46 min |

Svalbard (78.22° N, 15.65° E) returns `polar-day` on 2026-06-21 and `polar-night` on
2026-12-22, with `null` sunrise/sunset and no NaN values.

## Accuracy & limitations (please read)

This tool is good for planning and for understanding *direction*. It is not a surveying or
navigation instrument.

- **Sunrise/sunset time** follows the standard −0.833° definition. Published almanacs
  (e.g. KASI) use slightly different refraction/elevation conventions, so expect agreement
  typically within **±1–2 minutes**. Times are floored to the minute.
- **Azimuth** is accurate to roughly **±0.2°** for the moment the Sun’s centre reaches the
  horizon. Azimuths are **true north**, not magnetic.
- **DEM resolution ≈ 90 m.** Individual **buildings, pine trees, breakwaters, sea walls,
  windbreak forests and cliffs narrower than the grid are not in the data.** Always
  cross-check with the satellite layer (the app puts Esri World Imagery one tap away).
- **Sampling spacing** along the ray is *ray length / 60* (≈ 167 m for a 10 km ray). A
  narrow rock or islet between samples can be missed.
- **Curvature correction** uses a constant refraction factor k = 0.13; real refraction
  varies with temperature and pressure. The “delayed sunrise” is a DEM-based estimate, not
  a promise.
- **Observer height** is the DEM ground elevation at the pin — no eye height is added.
- **Time zones** are fixed UTC offsets. Daylight saving time is **not** applied
  automatically; pick the offset that matches your date.
- **Polar regions** are handled gracefully (no events → `—`), but civil-twilight edge cases
  near the polar circles are approximate.
- **Elevation data**: Open-Meteo’s free endpoint is rate-limited (public-service limits).
  The app caches aggressively and degrades to a retry message when the service refuses.
- **Maps**: Esri World Imagery and OpenStreetMap tiles are governed by their own terms;
  keep the attributions. OpenStreetMap’s tile usage policy applies for heavy traffic.

## Verification

What was actually run for this version (v0.1.0 refactor + CLI, Node v22.12.0):

- `npm test` → **63 / 63 pass** (34 solar/geometry + 9 elevation fetcher + 20 CLI).
  The CLI tests spawn `bin/sunrise-azimuth.mjs` with `node --test`; terrain cases inject a
  stubbed `fetch` via `node --import`, so the suite makes **zero real network calls**.
- **Open-Meteo Elevation API**: HTTP 200, `access-control-allow-origin: *`. Along the
  2027-01-01 sunrise ray (118.9°) from the default coordinate (37.6905, 129.0351), all 61
  DEM samples out to 10 km are **0 m** (open sea) → max horizon angle **0.000°**, no
  blocking. A reverse geocode confirms the default point sits on land at the shoreline.
- **Solstice date**: 2026-12-22 is the KST calendar date of the December solstice
  (2026-12-22 05:50 KST = 2026-12-21 20:50 UTC); the winter-solstice preset uses it, and
  declination/azimuth on Dec 21 and Dec 22 differ by < 0.05° at the default coordinate
  (119.5° on both dates).
- **Leaflet 1.9.4** from unpkg (with SRI hashes recomputed from the downloaded files),
  **Esri World Imagery** and **OpenStreetMap** tile URLs: all HTTP 200.
- **UI smoke test** (scripted DOM/Leaflet stub in Node): initial load, coordinate input
  change, date preset `2026-12-22`, facing slider, polar night, EN/KO toggle, layer toggles,
  and the DEM profile render — no runtime errors. All 31 `data-i18n` keys and every `t()` key
  used in `src/app.js` exist in both the `ko` and `en` dictionaries (92 keys each), and every
  element ID referenced by `app.js` exists in `index.html`.
- **Workflow**: `.github/workflows/ci-pages.yml` parses as valid YAML; the `deploy` job now
  runs for both `push` and manual `workflow_dispatch` on `main`.
- **CLI live run** (text mode, `37.6905, 129.0351`, 2027-01-01, `--tz 9 --facing 54`):
  sunrise **07:39** at **118.9°**, sunset 17:15 at 241.1°, facing offset **+64.9° right**.
- **CLI live `--terrain`** (`37.6861, 129.0396`, 2027-01-01, `--tz 9`, real Open-Meteo call):
  observer 2 m, max horizon angle **+4.12°**, **blocking** at 167 m (elevation 14 m),
  estimated sunrise **08:03 (+24 min)** — cliff/headland detection works end-to-end.
- **CLI polar night** (Svalbard 2026-12-22, `--tz 1`, `--terrain`): `polar-night`, `sunrise: null`,
  terrain `status: "skipped"` with no network call, no NaN; exit 0.
- **CLI error path**: simulated offline `fetch` → exit **2**, JSON keeps the solar result and
  reports `terrain.ok: false, errorCode: "network"`.

Not yet verified: rendering in a live browser (no browser runtime is available in this
environment), real tile visual quality, touch interactions, and the deployed GitHub Pages
URL. Please open the page once locally or after deployment and check those.

## Deploying to GitHub Pages

The workflow at `.github/workflows/ci-pages.yml` runs `node --test` on every push and pull
request and, on `main`, publishes the repository root as a static site — **no build step,
no npm install** (there are no dependencies).

1. Create the repository and push `main`.
2. On GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The next push to `main`, or a manual **Run workflow** on `main`, deploys to
   `https://<user>.github.io/sunrise-azimuth-map/`.

## Project structure

```
.
├── index.html                  # app shell (Korean default strings; swapped by app.js)
├── styles.css                  # dark-glass responsive UI
├── bin/
│   └── sunrise-azimuth.mjs     # zero-dependency CLI (text + --json, --terrain)
├── src/
│   ├── solar.js                # NOAA solar equations, rays, horizon obstruction math
│   ├── presets.js              # default coordinate + quick date presets
│   ├── elevation.js            # keyless Open-Meteo elevation fetcher (batch/cache/timeout)
│   └── app.js                  # Leaflet map overlays, summary, facing, chart, i18n, URL state
├── tests/
│   ├── solar.test.mjs          # 34 tests
│   ├── elevation.test.mjs      # 9 tests
│   └── cli.test.mjs            # 20 tests (spawns the CLI; fetch is stubbed, no network)
├── SKILL.md                    # AI agent guide for the CLI (flags, JSON fields, limits)
├── .github/workflows/ci-pages.yml
├── package.json                # "type": "module", bin/exports, scripts: test/start — zero dependencies
├── CONTRIBUTING.md
├── LICENSE                     # MIT © 2026 OpenDial-KR
├── README.md / README.ko.md
└── .gitignore
```

## Data & credits

- Solar equations: **NOAA Global Monitoring Laboratory — Solar Calculator** (J. Meeus).
- Elevation: **Open-Meteo Elevation API** (<https://open-meteo.com/>) serving **Copernicus
  DEM GLO-90** (© DLR e.V. 2010–2014, © Airbus Defence and Space GmbH 2014–2018, provided
  under COPERNICUS by the European Union and ESA).
- Map tiles: **Esri World Imagery** (Source: Esri, Maxar, Earthstar Geographics, and the GIS
  User Community) and **© OpenStreetMap contributors**.
- Map library: **Leaflet 1.9.4** (BSD-2-Clause), loaded from unpkg with SRI.

## License

[MIT](LICENSE) © 2026 OpenDial-KR
