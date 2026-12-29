#!/usr/bin/env node
/**
 * sunrise-azimuth.mjs — Zero-dependency CLI for the Sunrise Azimuth Map engine.
 *
 * Compute sunrise/sunset times and azimuths (true north) for any coordinate and
 * date with the NOAA solar equations, compare them with a window or camera
 * facing direction, and optionally check whether terrain along the sunrise ray
 * blocks (or delays) sunrise using the keyless Open-Meteo Elevation API
 * (Copernicus DEM GLO-90, ~90 m grid).
 *
 * Imports only the sibling ES modules in ../src — no external packages, no API
 * keys. Works on Node 18+ (global fetch is required only for --terrain).
 *
 * Exit codes
 *   0  success (also --help, and --terrain skipped because there is no sunrise)
 *   1  invalid or missing arguments
 *   2  solar calculation succeeded but the terrain lookup failed
 */

import {
  solarDay,
  sunDeclination,
  julianCentury,
  julianDay,
  azimuthOffset,
  sampleRayPoints,
  computeHorizonObstruction,
  findAltitudeCrossing,
  formatTime,
  splitDuration,
  SUNRISE_ALTITUDE_DEG,
} from '../src/solar.js';
import { fetchElevations, ElevationError } from '../src/elevation.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const SCHEMA_VERSION = '1.0';

const BLOCKING_THRESHOLD_DEG = 0.5;
const FACING_AHEAD_EPS_DEG = 0.05;
const DEFAULT_TZ_HOURS = 0;
const MIN_TZ_HOURS = -12;
const MAX_TZ_HOURS = 14;
const DEFAULT_LENGTH_M = 10000;
const MIN_LENGTH_M = 100;
const MAX_LENGTH_M = 50000;
const DEFAULT_STEPS = 60;
const MIN_STEPS = 10;
const MAX_STEPS = 99;

const RESOLUTION_NOTE =
  'Elevation is Copernicus DEM GLO-90 (~90 m grid) via Open-Meteo. It does not ' +
  'detect buildings, trees, seawalls, breakwaters or windbreak forests, and narrow ' +
  'rocks between samples can be missed — cross-check satellite imagery for exact line-of-sight.';

const NOTES = {
  azimuthReference:
    'Azimuths are degrees clockwise from true north (0° = N, 90° = E, 180° = S, 270° = W); not magnetic north.',
  timezone:
    'Times are local wall-clock times at the fixed UTC offset input.tzOffsetHours. Daylight saving time is not applied.',
  elevationModel: RESOLUTION_NOTE,
  delayedSunrise:
    'estimatedDelayedSunrise assumes the Sun must climb to the computed max horizon angle (upper limb clearing a ridge of that apparent elevation angle). It is an estimate, not a promise.',
};

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

const USAGE = `sunrise-azimuth — sunrise/sunset azimuth & terrain obstruction CLI (zero dependencies)

Usage:
  sunrise-azimuth --lat <deg> --lng <deg> [options]

Required:
  --lat <num>          Observer latitude in degrees, -90..90 (north positive)
  --lng <num>          Observer longitude in degrees, -180..180 (east positive)

Options:
  --date <YYYY-MM-DD>  Local calendar date (default: today in the --tz offset)
  --tz <hours>         Fixed UTC offset in hours, -12..14 (default: 0 = UTC).
                       Fractional offsets such as 5.5 are allowed. DST is never applied.
  --facing <deg>       Window/camera facing azimuth, 0..359 (clockwise from true north).
                       Adds the signed left/right offset of sunrise and sunset from this direction.
  --terrain            Fetch terrain elevations along the sunrise ray (Open-Meteo Elevation
                       API, Copernicus DEM ~90 m, no API key) and check for obstruction.
  --length <m>         Ray length for --terrain, 100..50000 (default: 10000)
  --steps <n>          Samples along the ray for --terrain, integer 10..99 (default: 60)
  --json               Print machine-readable JSON instead of text
  -h, --help           Show this help and exit 0

Exit codes:
  0  Success (also --help, and --terrain skipped because there is no sunrise)
  1  Invalid or missing arguments (message on stderr)
  2  Solar calculation succeeded, but the terrain (elevation) lookup failed.
     The output still carries the solar result plus terrain.ok=false, errorCode, message.

Examples:
  sunrise-azimuth --lat 37.6905 --lng 129.0351 --date 2027-01-01 --tz 9 --facing 54
  sunrise-azimuth --lat 37.6861 --lng 129.0396 --date 2027-01-01 --tz 9 --terrain --json
  sunrise-azimuth --lat 78.22 --lng 15.65 --date 2026-12-22 --tz 1 --json

Notes:
  • Azimuths are degrees clockwise from true NORTH (not magnetic).
  • Times use the fixed UTC offset (--tz); no DST, no system time zone lookup.
  • DEM ~90 m does not resolve buildings, trees, seawalls or breakwaters.
  • Solar equations: NOAA Solar Calculator (Meeus). MIT License.
`;

/* -------------------------------------------------------------------------- */
/* Argument parsing & validation                                              */
/* -------------------------------------------------------------------------- */

class UsageError extends Error {}

const VALUE_FLAGS = new Set(['--lat', '--lng', '--date', '--tz', '--facing', '--length', '--steps']);
const pad2 = (n) => String(n).padStart(2, '0');
const round1 = (v) => Math.round(v * 10) / 10 || 0; // `|| 0` normalises -0

function parseArgs(argv) {
  const state = { help: false, terrain: false, json: false, seen: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      state.help = true;
      continue;
    }
    if (arg === '--terrain') {
      state.terrain = true;
      continue;
    }
    if (arg === '--json') {
      state.json = true;
      continue;
    }
    if (!arg.startsWith('-')) {
      throw new UsageError(`Unexpected argument "${arg}". Positional arguments are not accepted; use --lat and --lng.`);
    }
    let name = arg;
    let value;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      name = arg.slice(0, eq);
      value = arg.slice(eq + 1);
    }
    if (!VALUE_FLAGS.has(name)) {
      throw new UsageError(`Unknown flag "${name}".`);
    }
    if (value === undefined) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new UsageError(`Missing value for ${name}.`);
      }
      value = next;
      i += 1;
    }
    if (value.trim() === '') {
      throw new UsageError(`Missing value for ${name}.`);
    }
    state.seen[name] = value;
  }
  return state;
}

function parseNumber(name, raw) {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new UsageError(`${name} must be a finite number (got "${raw}").`);
  }
  return n;
}

function isValidCalendarDate(str) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  if (y < 100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function todayInOffset(tzOffsetHours) {
  const shifted = new Date(Date.now() + tzOffsetHours * 3600000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

function validateOptions(parsed) {
  const { seen } = parsed;

  const lat = parseNumber('--lat', seen['--lat']);
  if (lat === undefined) throw new UsageError('--lat is required (-90..90).');
  if (lat < -90 || lat > 90) throw new UsageError(`--lat must be within -90..90 (got ${lat}).`);

  const lng = parseNumber('--lng', seen['--lng']);
  if (lng === undefined) throw new UsageError('--lng is required (-180..180).');
  if (lng < -180 || lng > 180) throw new UsageError(`--lng must be within -180..180 (got ${lng}).`);

  const tzRaw = parseNumber('--tz', seen['--tz']);
  const tz = tzRaw === undefined ? DEFAULT_TZ_HOURS : tzRaw;
  if (tz < MIN_TZ_HOURS || tz > MAX_TZ_HOURS) {
    throw new UsageError(`--tz must be a fixed UTC offset within -12..14 hours (got ${tz}).`);
  }

  let date;
  if (seen['--date'] !== undefined) {
    date = seen['--date'].trim();
    if (!isValidCalendarDate(date)) {
      throw new UsageError(`--date must be a real calendar date in YYYY-MM-DD format (got "${seen['--date']}").`);
    }
  } else {
    date = todayInOffset(tz);
  }

  const facingRaw = parseNumber('--facing', seen['--facing']);
  let facingDeg = null;
  if (facingRaw !== undefined) {
    if (facingRaw < 0 || facingRaw > 359) {
      throw new UsageError(`--facing must be within 0..359 degrees clockwise from true north (got ${facingRaw}).`);
    }
    facingDeg = facingRaw;
  }

  if (!parsed.terrain && (seen['--length'] !== undefined || seen['--steps'] !== undefined)) {
    throw new UsageError('--length and --steps can only be used together with --terrain.');
  }

  let lengthM = DEFAULT_LENGTH_M;
  if (seen['--length'] !== undefined) {
    lengthM = parseNumber('--length', seen['--length']);
    if (lengthM < MIN_LENGTH_M || lengthM > MAX_LENGTH_M) {
      throw new UsageError(`--length must be within ${MIN_LENGTH_M}..${MAX_LENGTH_M} metres (got ${lengthM}).`);
    }
  }

  let steps = DEFAULT_STEPS;
  if (seen['--steps'] !== undefined) {
    steps = parseNumber('--steps', seen['--steps']);
    if (!Number.isInteger(steps) || steps < MIN_STEPS || steps > MAX_STEPS) {
      throw new UsageError(`--steps must be an integer within ${MIN_STEPS}..${MAX_STEPS} (got ${seen['--steps']}).`);
    }
  }

  return { lat, lng, tz, date, facingDeg, terrain: parsed.terrain, lengthM, steps, json: parsed.json };
}

/* -------------------------------------------------------------------------- */
/* Solstice sunrise range                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Local calendar date (in the given fixed offset) of a solstice: whichever of
 * the 20th/21st/22nd has the local-noon declination closest to the extreme.
 * @param {number} year
 * @param {5|11} monthIndex — 5 = June, 11 = December
 * @param {number} tz — fixed UTC offset (hours)
 * @param {boolean} findMax — true for the June solstice (max declination), false for December
 */
function solsticeDateLocal(year, monthIndex, tz, findMax) {
  let best = null;
  for (const d of [20, 21, 22]) {
    const ms = Date.UTC(year, monthIndex, d, 12) - tz * 3600000;
    const dec = sunDeclination(julianCentury(julianDay(ms)));
    const score = findMax ? dec : -dec;
    if (!best || score > best.score) {
      best = { score, date: `${year}-${pad2(monthIndex + 1)}-${pad2(d)}` };
    }
  }
  return best.date;
}

function computeSolsticeRange(date, lat, lng, tz) {
  const year = Number(date.slice(0, 4));
  const juneDate = solsticeDateLocal(year, 5, tz, true);
  const decDate = solsticeDateLocal(year, 11, tz, false);
  const june = solarDay(juneDate, lat, lng, tz).sunrise;
  const dec = solarDay(decDate, lat, lng, tz).sunrise;
  const juneAz = june ? june.azimuthDeg : null;
  const decAz = dec ? dec.azimuthDeg : null;

  // Local seasons: June is summer in the northern hemisphere, December in the south.
  const northern = lat >= 0;
  const summerDate = northern ? juneDate : decDate;
  const winterDate = northern ? decDate : juneDate;
  const summerAz = northern ? juneAz : decAz;
  const winterAz = northern ? decAz : juneAz;

  const spanDeg =
    summerAz != null && winterAz != null
      ? round1(Math.abs(azimuthOffset(summerAz, winterAz)))
      : null;

  return {
    summer: { solsticeDate: summerDate, sunriseAzimuthDeg: summerAz },
    winter: { solsticeDate: winterDate, sunriseAzimuthDeg: winterAz },
    spanDeg,
  };
}

/* -------------------------------------------------------------------------- */
/* Facing comparison                                                          */
/* -------------------------------------------------------------------------- */

function sideOf(offsetDeg) {
  if (Math.abs(offsetDeg) <= FACING_AHEAD_EPS_DEG) return 'ahead';
  return offsetDeg > 0 ? 'right' : 'left';
}

function facingOffset(targetAzDeg, facingDeg) {
  if (targetAzDeg == null) return { offsetDeg: null, side: null };
  const offsetDeg = round1(azimuthOffset(targetAzDeg, facingDeg));
  return { offsetDeg, side: sideOf(offsetDeg) };
}

function buildFacing(facingDeg, sunriseAzDeg, sunsetAzDeg) {
  const sunrise = facingOffset(sunriseAzDeg, facingDeg);
  const sunset = facingOffset(sunsetAzDeg, facingDeg);
  return {
    facingDeg,
    sunriseOffsetDeg: sunrise.offsetDeg,
    sunriseSide: sunrise.side,
    sunsetOffsetDeg: sunset.offsetDeg,
    sunsetSide: sunset.side,
  };
}

/* -------------------------------------------------------------------------- */
/* Terrain obstruction along the sunrise ray                                  */
/* -------------------------------------------------------------------------- */

async function analyzeTerrain(config, day) {
  if (!day.sunrise) {
    const reason = day.polarStatus === 'polar-night' ? 'polar-night' : 'polar-day';
    return {
      ok: true,
      status: 'skipped',
      reason,
      message:
        reason === 'polar-night'
          ? 'The sun does not rise on this date (polar night), so there is no sunrise ray to check terrain against.'
          : 'The sun does not set on this date (polar day) — there is no sunrise event to check terrain against.',
      resolutionNote: RESOLUTION_NOTE,
    };
  }

  const { lat, lng, tz, lengthM, steps } = config;
  const az = day.sunrise.azimuthDeg;

  try {
    const points = sampleRayPoints(lat, lng, az, lengthM, steps);
    const elevations = await fetchElevations(points);
    const distances = Array.from({ length: steps + 1 }, (_, i) => (lengthM * i) / steps);
    const obs = computeHorizonObstruction(elevations, distances, elevations[0], {
      blockingThresholdDeg: BLOCKING_THRESHOLD_DEG,
    });

    let estimatedDelayMin = null;
    let estimatedDelayedSunrise = null;
    let estimatedDelayedSunriseUtc = null;

    if (obs.blocking) {
      // Upper limb clears the ridge when the geometric altitude reaches maxAngle − 0.833°.
      const targetAlt = obs.maxAngleDeg + SUNRISE_ALTITUDE_DEG;
      if (targetAlt > SUNRISE_ALTITUDE_DEG) {
        const delayedMs = findAltitudeCrossing(lat, lng, day.sunrise.ms, targetAlt, { maxMinutes: 180 });
        if (delayedMs != null) {
          const delayMin = Math.round((delayedMs - day.sunrise.ms) / 60000);
          if (delayMin >= 1) {
            estimatedDelayMin = delayMin;
            estimatedDelayedSunrise = formatTime(delayedMs, tz);
            estimatedDelayedSunriseUtc = new Date(delayedMs).toISOString();
          }
        }
      }
    }

    return {
      ok: true,
      status: 'ok',
      observerElevationM: round1(elevations[0]),
      maxHorizonAngleDeg: obs.maxAngleDeg,
      blocking: obs.blocking,
      blockingThresholdDeg: BLOCKING_THRESHOLD_DEG,
      blockingDistanceM: obs.blockingDistanceM == null ? null : Math.round(obs.blockingDistanceM),
      blockingElevationM: obs.blockingElevationM,
      blockingHeightM: obs.blockingHeightM,
      blockingAngleDeg: obs.blockingAngleDeg,
      blockingCurvatureDropM: obs.curvatureDropAtBlockingM,
      estimatedDelayedSunrise,
      estimatedDelayedSunriseUtc,
      estimatedDelayMin,
      rayLengthM: lengthM,
      steps,
      sampleCount: obs.profile.length + 1,
      resolutionNote: RESOLUTION_NOTE,
    };
  } catch (err) {
    const errorCode = err instanceof ElevationError ? err.code : 'unknown';
    return {
      ok: false,
      status: 'error',
      errorCode,
      message: err?.message ?? String(err),
      resolutionNote: RESOLUTION_NOTE,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Formatting helpers (text mode)                                             */
/* -------------------------------------------------------------------------- */

const compassName = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

function fmtOffsetHours(h) {
  const sign = h < 0 ? '-' : '+';
  const abs = Math.abs(h);
  const whole = Math.floor(abs);
  const mins = Math.round((abs - whole) * 60);
  return `UTC${sign}${whole}${mins ? `:${pad2(mins)}` : ''}`;
}

function fmtSignedDeg(deg, digits = 1) {
  if (Math.abs(deg) < 0.005) return `0.${'0'.repeat(digits)}°`;
  return `${deg > 0 ? '+' : '-'}${Math.abs(deg).toFixed(digits)}°`;
}

function fmtDist(meters) {
  if (meters == null) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 2 : 1)} km`;
}

function fmtDuration(min) {
  const { hours, minutes } = splitDuration(min);
  return `${hours}h ${pad2(minutes)}m`;
}

function renderText(out) {
  const { input, solar, facing, terrain } = out;
  const lines = [];
  const wd = new Date(Date.UTC(...input.date.split('-').map((v, i) => (i === 1 ? Number(v) - 1 : Number(v)))));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][wd.getUTCDay()];

  lines.push(`Sunrise Azimuth — ${input.date} (${weekday})`);
  lines.push(
    `Location ${input.lat.toFixed(5)}, ${input.lng.toFixed(5)} · time zone ${fmtOffsetHours(input.tzOffsetHours)} (fixed offset, no DST)`,
  );
  lines.push(`Polar status: ${solar.polarStatus}`);
  lines.push('');

  if (solar.sunrise) {
    lines.push(
      `  Sunrise        ${solar.sunrise}  az ${solar.sunriseAzimuthDeg.toFixed(1)}° (${compassName(solar.sunriseAzimuthDeg)})  · UTC ${solar.sunriseUtc.slice(11, 16)}`,
    );
  } else {
    const why = solar.polarStatus === 'polar-day' ? 'polar day — the sun does not set' : 'polar night — the sun does not rise';
    lines.push(`  Sunrise        —  (${why})`);
  }
  if (solar.sunset) {
    lines.push(
      `  Sunset         ${solar.sunset}  az ${solar.sunsetAzimuthDeg.toFixed(1)}° (${compassName(solar.sunsetAzimuthDeg)})  · UTC ${solar.sunsetUtc.slice(11, 16)}`,
    );
  } else {
    const why = solar.polarStatus === 'polar-day' ? 'polar day — the sun does not set' : 'polar night — the sun does not rise';
    lines.push(`  Sunset         —  (${why})`);
  }
  lines.push(`  Solar noon     ${solar.solarNoon}  altitude ${solar.solarNoonAltitudeDeg.toFixed(1)}°`);
  lines.push(
    `  Civil twilight ${solar.civilDawn ?? '—'} / ${solar.civilDusk ?? '—'}  (sun at −6°)`,
  );
  lines.push(`  Day length     ${fmtDuration(solar.dayLengthMin)}  (${solar.dayLengthMin} min)`);

  const sr = solar.solsticeRangeDeg;
  if (sr.spanDeg != null) {
    lines.push(
      `  Solstice sunrise range  summer ${sr.summer.sunriseAzimuthDeg.toFixed(1)}° (${sr.summer.solsticeDate}) ↔ winter ${sr.winter.sunriseAzimuthDeg.toFixed(1)}° (${sr.winter.solsticeDate})  · span ${sr.spanDeg.toFixed(1)}°`,
    );
  } else {
    lines.push('  Solstice sunrise range  — (no sunrise at the solstices at this latitude)');
  }

  if (facing) {
    lines.push('');
    lines.push(`Facing ${facing.facingDeg}° (${compassName(facing.facingDeg)})`);
    const facingLine = (label, azDeg, offsetDeg, side) => {
      if (azDeg == null || offsetDeg == null) return `  ${label}  — (no such event on this date)`;
      const where =
        side === 'ahead'
          ? 'dead ahead (0.0°)'
          : `${fmtSignedDeg(offsetDeg)} to the ${side} (${Math.abs(offsetDeg).toFixed(1)}° ${side} of facing)`;
      return `  ${label} ${azDeg.toFixed(1)}° → ${where}`;
    };
    lines.push(facingLine('Sunrise', solar.sunriseAzimuthDeg, facing.sunriseOffsetDeg, facing.sunriseSide));
    lines.push(facingLine('Sunset ', solar.sunsetAzimuthDeg, facing.sunsetOffsetDeg, facing.sunsetSide));
  }

  if (terrain) {
    lines.push('');
    if (terrain.status === 'skipped') {
      lines.push(`Terrain  skipped — ${terrain.message}`);
    } else if (terrain.status === 'error') {
      lines.push(`Terrain  ERROR (${terrain.errorCode}) — ${terrain.message}`);
      lines.push('         The solar calculation above is still valid.');
    } else {
      lines.push(
        `Terrain (Open-Meteo DEM ≈90 m · ${terrain.sampleCount} samples · ${fmtDist(terrain.rayLengthM)} along sunrise az ${solar.sunriseAzimuthDeg.toFixed(1)}°)`,
      );
      lines.push(`  Observer elevation   ${terrain.observerElevationM} m (DEM ground, no eye height)`);
      lines.push(`  Max horizon angle    ${fmtSignedDeg(terrain.maxHorizonAngleDeg, 2)}`);
      if (terrain.blocking) {
        lines.push(
          `  Blocking             YES — ${fmtDist(terrain.blockingDistanceM)}, elevation ${Math.round(terrain.blockingElevationM)} m (+${Math.round(terrain.blockingHeightM)} m above observer), angle ${fmtSignedDeg(terrain.blockingAngleDeg, 2)} (threshold +${terrain.blockingThresholdDeg}°)`,
        );
        if (terrain.estimatedDelayMin != null) {
          lines.push(
            `  Estimated sunrise    ${terrain.estimatedDelayedSunrise}  (+${terrain.estimatedDelayMin} min delay, UTC ${terrain.estimatedDelayedSunriseUtc.slice(11, 16)})`,
          );
        } else {
          lines.push('  Estimated sunrise    — (Sun does not reach the ridge angle within 3 h of sunrise)');
        }
      } else {
        lines.push(`  Blocking             no — DEM shows no ridge above +${terrain.blockingThresholdDeg}°`);
      }
      lines.push(`  Note: ${terrain.resolutionNote}`);
    }
  }

  lines.push('');
  lines.push('Notes:');
  lines.push('  • Azimuths are degrees clockwise from true NORTH (not magnetic).');
  lines.push(`  • Times are wall-clock at ${fmtOffsetHours(input.tzOffsetHours)} (fixed UTC offset); DST is not applied.`);
  lines.push('  • DEM ≈ 90 m does not detect buildings, trees, seawalls or breakwaters.');
  return `${lines.join('\n')}\n`;
}

/* -------------------------------------------------------------------------- */
/* Main                                                                       */
/* -------------------------------------------------------------------------- */

export async function run(argv) {
  const parsed = parseArgs(argv);
  if (parsed.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const config = validateOptions(parsed);

  const day = solarDay(config.date, config.lat, config.lng, config.tz);
  const sunriseAz = day.sunrise ? day.sunrise.azimuthDeg : null;
  const sunsetAz = day.sunset ? day.sunset.azimuthDeg : null;

  const solar = {
    polarStatus: day.polarStatus,
    sunrise: day.sunrise ? day.sunrise.time : null,
    sunriseUtc: day.sunrise ? new Date(day.sunrise.ms).toISOString() : null,
    sunriseAzimuthDeg: sunriseAz,
    sunset: day.sunset ? day.sunset.time : null,
    sunsetUtc: day.sunset ? new Date(day.sunset.ms).toISOString() : null,
    sunsetAzimuthDeg: sunsetAz,
    solarNoon: day.solarNoon.time,
    solarNoonUtc: new Date(day.solarNoon.ms).toISOString(),
    solarNoonAltitudeDeg: day.solarNoon.altitudeDeg,
    civilDawn: day.civilDawn ? day.civilDawn.time : null,
    civilDusk: day.civilDusk ? day.civilDusk.time : null,
    dayLengthMin: day.dayLengthMinutes,
    solsticeRangeDeg: computeSolsticeRange(config.date, config.lat, config.lng, config.tz),
  };

  const facing = config.facingDeg != null ? buildFacing(config.facingDeg, sunriseAz, sunsetAz) : null;
  const terrain = config.terrain ? await analyzeTerrain(config, day) : null;

  const output = {
    schemaVersion: SCHEMA_VERSION,
    input: {
      lat: config.lat,
      lng: config.lng,
      date: config.date,
      tzOffsetHours: config.tz,
      facingDeg: config.facingDeg,
      terrainRequested: config.terrain,
      rayLengthM: config.terrain ? config.lengthM : null,
    },
    solar,
    ...(facing ? { facing } : {}),
    ...(terrain ? { terrain } : {}),
    notes: NOTES,
  };

  if (config.json) {
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  } else {
    process.stdout.write(renderText(output));
  }

  return terrain && terrain.ok === false ? 2 : 0;
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  run(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      if (err instanceof UsageError) {
        process.stderr.write(`sunrise-azimuth: error: ${err.message}\nRun "sunrise-azimuth --help" for usage.\n`);
        process.exitCode = 1;
        return;
      }
      process.stderr.write(`sunrise-azimuth: unexpected error: ${err?.stack ?? err}\n`);
      process.exitCode = 1;
    });
}
