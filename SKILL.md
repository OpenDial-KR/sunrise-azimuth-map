---
name: sunrise-azimuth
description: Compute sunrise/sunset times and azimuths (true north) for any coordinate and date with NOAA solar equations, compare them against a window/camera facing direction, and check whether terrain along the sunrise ray blocks or delays sunrise using Copernicus DEM (~90 m) elevations. Use when a question needs exact sunrise/sunset direction, timing, or terrain obstruction instead of an estimate.
---

# Sunrise Azimuth CLI

Zero-dependency Node.js CLI for the **Sunrise Azimuth Map** engine. It answers, for one
coordinate and one local calendar date:

- What time does the sun rise and set, and at what **azimuth** (clockwise from true north)?
- How far left/right are sunrise and sunset from a given **facing** direction (a window, balcony, camera)?
- Does **terrain** along the sunrise ray rise above the horizon, and how many minutes could it delay the visible sunrise?

Use this instead of guessing sunrise azimuths. Azimuths change by roughly ±30–60° between the
solstices at mid-latitudes, so the date and exact coordinate matter.

## Requirements

- Node.js **18+** (uses built-in `fetch` for `--terrain` only).
- No `npm install`, no API key, no build step. `--terrain` calls the public, keyless
  [Open-Meteo Elevation API](https://open-meteo.com/en/docs/elevation-api).

## Quick commands

Run from the repository root (or after `npm link` / installing the package, as `sunrise-azimuth`):

```bash
# 1) Human-readable summary: sunrise/sunset azimuth, facing comparison
node bin/sunrise-azimuth.mjs --lat 37.6905 --lng 129.0351 --date 2027-01-01 --tz 9 --facing 54

# 2) Machine-readable JSON
node bin/sunrise-azimuth.mjs --lat 37.6905 --lng 129.0351 --date 2027-01-01 --tz 9 --json

# 3) Terrain obstruction along the sunrise ray (61 DEM samples out to 10 km) + JSON
node bin/sunrise-azimuth.mjs --lat 37.6861 --lng 129.0396 --date 2027-01-01 --tz 9 --terrain --json

# 4) Polar night: returns nulls, never NaN
node bin/sunrise-azimuth.mjs --lat 78.22 --lng 15.65 --date 2026-12-22 --tz 1 --json

# 5) Help (lists flags and exit codes)
node bin/sunrise-azimuth.mjs --help
```

### Example text output

```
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

### Example terrain output (headland-blocked coordinate)

```
Terrain (Open-Meteo DEM ≈90 m · 61 samples · 10.0 km along sunrise az 118.9°)
  Observer elevation   2 m (DEM ground, no eye height)
  Max horizon angle    +4.12°
  Blocking             YES — 167 m, elevation 14 m (+12 m above observer), angle +4.12° (threshold +0.5°)
  Estimated sunrise    08:03  (+24 min delay, UTC 23:03)
```

## Flags

| Flag | Required | Default | Meaning |
| --- | --- | --- | --- |
| `--lat <num>` | yes | — | Observer latitude, `-90..90` (north positive) |
| `--lng <num>` | yes | — | Observer longitude, `-180..180` (east positive) |
| `--date <YYYY-MM-DD>` | no | today in `--tz` | Local calendar date |
| `--tz <hours>` | no | `0` (UTC) | Fixed UTC offset, `-12..14`. Fractions allowed (e.g. `5.5`). **Always shown in output.** No DST. |
| `--facing <deg>` | no | — | Window/camera facing azimuth, `0..359` clockwise from true north |
| `--terrain` | no | off | Query Open-Meteo Elevation along the sunrise ray and check obstruction |
| `--length <m>` | with `--terrain` | `10000` | Ray length in metres, `100..50000` |
| `--steps <n>` | with `--terrain` | `60` | Samples along the ray (integer `10..99`); points fetched = n + 1 ≤ 100 (API limit) |
| `--json` | no | off | Print a single JSON document instead of text |
| `-h`, `--help` | — | — | Print usage and exit 0 |

Validation is strict: missing, unknown or out-of-range flags print a clear message to
**stderr** and exit `1`. `--length` / `--steps` without `--terrain` is an error.

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success. Also `--help`, and `--terrain` **skipped** because the sun does not rise/set on that date (polar night / polar day). |
| `1` | Invalid or missing arguments (message on stderr). |
| `2` | Solar calculation succeeded, but the **terrain lookup failed** (network, timeout, HTTP error, invalid response). Stdout still carries the complete solar result; JSON has `terrain.ok: false`, `terrain.errorCode`, `terrain.message`. |

## JSON output (`--json`, `schemaVersion: "1.0"`)

```jsonc
{
  "schemaVersion": "1.0",
  "input": {
    "lat": 37.6905, "lng": 129.0351, "date": "2027-01-01",
    "tzOffsetHours": 9, "facingDeg": 54,
    "terrainRequested": false, "rayLengthM": null
  },
  "solar": {
    "polarStatus": "normal",              // "normal" | "polar-day" | "polar-night"
    "sunrise": "07:39",                   // HH:MM in the fixed --tz offset, or null
    "sunriseUtc": "2026-12-31T22:39:06.949Z",
    "sunriseAzimuthDeg": 118.9,           // true north clockwise, or null
    "sunset": "17:15",
    "sunsetUtc": "2027-01-01T08:15:26.927Z",
    "sunsetAzimuthDeg": 241.1,
    "solarNoon": "12:27",
    "solarNoonUtc": "2027-01-01T03:27:08.544Z",
    "solarNoonAltitudeDeg": 29.3,
    "civilDawn": "07:09", "civilDusk": "17:44",   // sun at -6°, or null
    "dayLengthMin": 576.3,
    "solsticeRangeDeg": {
      "summer": { "solsticeDate": "2027-06-21", "sunriseAzimuthDeg": 59.1 },
      "winter": { "solsticeDate": "2027-12-22", "sunriseAzimuthDeg": 119.5 },
      "spanDeg": 60.4
    }
  },
  "facing": {                             // present only with --facing
    "facingDeg": 54,
    "sunriseOffsetDeg": 64.9,             // + = right (clockwise) of facing, - = left
    "sunriseSide": "right",               // "right" | "left" | "ahead"
    "sunsetOffsetDeg": -172.9,
    "sunsetSide": "left"
  },
  "terrain": {                            // present only with --terrain
    "ok": true,
    "status": "ok",                       // "ok" | "skipped" | "error"
    "observerElevationM": 2,              // DEM ground elevation at the observer (no eye height added)
    "maxHorizonAngleDeg": 4.12,           // apparent angle of the highest terrain along the ray
    "blocking": true,                     // maxHorizonAngleDeg > blockingThresholdDeg (0.5°)
    "blockingThresholdDeg": 0.5,
    "blockingDistanceM": 167,             // rounded metres; null unless blocking
    "blockingElevationM": 14,
    "blockingHeightM": 12,
    "blockingAngleDeg": 4.12,
    "blockingCurvatureDropM": 0,
    "estimatedDelayedSunrise": "08:03",   // null unless blocking and reachable within 3 h
    "estimatedDelayedSunriseUtc": "2026-12-31T23:03:10.262Z",
    "estimatedDelayMin": 24,
    "rayLengthM": 10000, "steps": 60, "sampleCount": 61,
    "resolutionNote": "Elevation is Copernicus DEM GLO-90 (~90 m grid) ..."
  },
  "notes": {
    "azimuthReference": "Azimuths are degrees clockwise from true north ... not magnetic north.",
    "timezone": "Times are local wall-clock times at the fixed UTC offset ... DST is not applied.",
    "elevationModel": "...",
    "delayedSunrise": "..."
  }
}
```

Special `terrain` shapes:

- **No sunrise on this date (polar night / polar day):** `{ "ok": true, "status": "skipped",
  "reason": "polar-night" | "polar-day", "message": "..." }` — no network call is made;
  exit code `0`.
- **Lookup failed:** `{ "ok": false, "status": "error", "errorCode": "network" | "timeout" |
  "http" | "invalid" | "unsupported", "message": "..." }` — exit code `2`.

### How to read the numbers

- **`sunriseOffsetDeg` / `sunsetOffsetDeg`** — signed angular difference
  `targetAzimuth − facingDeg` wrapped to `(-180, 180]`. Positive = to the **right**
  (clockwise) of the facing direction; `|offset| <= 0.05°` is reported as `"ahead"`.
  A typical window has a horizontal field of view of about ±30–60°.
- **`maxHorizonAngleDeg`** — highest apparent elevation angle of the terrain along the
  sunrise ray, after Earth-curvature correction with standard refraction `k = 0.13`.
  Negative means all terrain sits below eye level (e.g. open sea).
- **`blocking`** — true when `maxHorizonAngleDeg > 0.5°`.
- **`estimatedDelayedSunrise` / `estimatedDelayMin`** — when blocked, the time the Sun's
  geometric altitude reaches `maxHorizonAngleDeg − 0.833°` (the upper limb clearing the ridge).
  Search window is 3 h after geometric sunrise; otherwise `null`. This is an **estimate**.
- **`solsticeRangeDeg`** — sunrise azimuth at the local summer and winter solstice for the
  same year and coordinate. `spanDeg` is the width of the sunrise sweep across the year.
  `null` azimuths mean the Sun does not rise on that solstice date at this latitude.

## Limitations & safety notes

- **True north, not magnetic.** All azimuths are degrees clockwise from **true north**
  (0° N, 90° E, 180° S, 270° W). Compass readings differ by the local magnetic declination.
- **DEM ≈ 90 m cannot see buildings, trees, seawalls, breakwaters or windbreak forests**,
  and narrow rocks between samples can be missed (spacing = `length / steps`, ≈167 m for the
  default 10 km / 60 steps). Treat `blocking: false` as "no DEM terrain obstruction", not
  as proof of an open horizon; cross-check satellite imagery for an exact line-of-sight.
- **Observer height is DEM ground level** — no eye height, building floor, or roof height
  is added. On a high floor or cliff top, real horizons are lower (more open) than reported;
  behind a rise, the opposite.
- **Fixed UTC offset only.** `--tz` is a fixed offset; DST is never applied and the system
  time zone is ignored. Use the offset that matches the place and date (e.g. `9` for Korea,
  `10` for Sydney in June, `11` for Sydney in December).
- **Default `--tz` is `0` (UTC)** so the tool is globally neutral. If you omit `--tz`, times
  are UTC — set it explicitly for local times.
- **Polar-safe.** Events that do not occur are `null` (never `NaN`). Civil twilight is
  evaluated independently, so polar-night dates can still report twilight. Civil-twilight
  edge cases near the polar circles are approximate.
- **Accuracy.** Standard −0.833° sunrise/sunset definition; published almanacs can differ by
  ~±1–2 minutes. Azimuth accuracy ≈ ±0.2°. Not for surveying or navigation.
- **Elevation API is public and rate-limited.** Call `--terrain` sparingly; retry later on
  `errorCode: "http"` (e.g. HTTP 429) or `"timeout"`.

## Web map

For a visual check (satellite imagery, sunrise/sunset rays, facing arrow, terrain profile
chart), open `index.html` through any static server, or the hosted page:

- Local: `python3 -m http.server 8080` → <http://localhost:8080>
- Hosted: <https://opendial-kr.github.io/sunrise-azimuth-map/>

URL parameters mirror the CLI: `?lat=&lng=&date=&tz=&facing=&len=&lang=`.

## License

MIT © 2026 OpenDial-KR. Solar equations follow the NOAA Solar Calculator (J. Meeus).
Elevation data: Open-Meteo / Copernicus DEM GLO-90.
