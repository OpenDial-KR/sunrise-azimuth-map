import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '..', 'bin', 'sunrise-azimuth.mjs');

/**
 * Run the CLI in a child Node process.
 * `fetchStub` is injected via `node --import data:…` so tests never touch the network.
 */
function runCli(args, { fetchStub = null } = {}) {
  const nodeArgs = [];
  if (fetchStub) {
    const preload = `data:text/javascript,${encodeURIComponent(fetchStub)}`;
    nodeArgs.push('--import', preload);
  }
  nodeArgs.push(CLI, ...args);
  return spawnSync(process.execPath, nodeArgs, { encoding: 'utf8', timeout: 15000 });
}

const OFFLINE_STUB = 'globalThis.fetch = async () => { throw new TypeError("simulated offline"); };';

/** Deterministic DEM: flat 0 m except a 50 m spike at the first sample after the observer. */
const RIDGE_STUB = `
globalThis.fetch = async (url) => {
  const count = String(url).split('latitude=')[1].split('&')[0].split(',').length;
  const elevation = Array.from({ length: count }, (_, i) => (i === 1 ? 50 : 0));
  return { ok: true, status: 200, json: async () => ({ elevation }) };
};
`;

function assertNoNonFinite(value, trail = 'result') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `non-finite number at ${trail}`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => assertNoNonFinite(v, `${trail}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertNoNonFinite(v, `${trail}.${k}`);
  }
}

/* -------------------------------------------------------------------------- */
/* Help                                                                       */
/* -------------------------------------------------------------------------- */

test('CLI: --help and -h exit 0 and print usage with flags and exit codes', () => {
  for (const flag of ['--help', '-h']) {
    const res = runCli([flag]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /Usage:/);
    assert.match(res.stdout, /--lat <num>/);
    assert.match(res.stdout, /--terrain/);
    assert.match(res.stdout, /Exit codes:/);
    assert.equal(res.stderr, '');
  }
});

/* -------------------------------------------------------------------------- */
/* Core JSON output                                                           */
/* -------------------------------------------------------------------------- */

test('CLI: east coast 2027-01-01 --tz 9 --facing 54 --json matches the NOAA engine', () => {
  const res = runCli([
    '--lat', '37.6905', '--lng', '129.0351', '--date', '2027-01-01',
    '--tz', '9', '--facing', '54', '--json',
  ]);
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);

  assert.equal(out.schemaVersion, '1.0');
  assert.deepEqual(out.input, {
    lat: 37.6905,
    lng: 129.0351,
    date: '2027-01-01',
    tzOffsetHours: 9,
    facingDeg: 54,
    terrainRequested: false,
    rayLengthM: null,
  });

  assert.equal(out.solar.polarStatus, 'normal');
  assert.equal(out.solar.sunrise, '07:39');
  assert.ok(Math.abs(out.solar.sunriseAzimuthDeg - 118.9) < 0.05, `azimuth ${out.solar.sunriseAzimuthDeg}`);
  assert.equal(out.solar.sunset, '17:15');
  assert.ok(Math.abs(out.solar.sunsetAzimuthDeg - 241.1) < 0.2, `sunset az ${out.solar.sunsetAzimuthDeg}`);
  assert.equal(out.solar.solarNoon, '12:27');
  assert.ok(Math.abs(out.solar.solarNoonAltitudeDeg - 29.3) < 0.2);
  assert.ok(out.solar.dayLengthMin > 570 && out.solar.dayLengthMin < 582);
  assert.ok(out.solar.civilDawn && out.solar.civilDusk);

  // Solstice range: summer (June) sunrise in the NE, winter (December) in the SE.
  const range = out.solar.solsticeRangeDeg;
  assert.ok(range.summer.sunriseAzimuthDeg < range.winter.sunriseAzimuthDeg);
  assert.ok(range.spanDeg > 50 && range.spanDeg < 70, `span ${range.spanDeg}`);

  // Facing 54° (NE) vs sunrise 118.9° → +64.9° to the right.
  assert.equal(out.facing.facingDeg, 54);
  assert.ok(Math.abs(out.facing.sunriseOffsetDeg - 64.9) < 0.05, `offset ${out.facing.sunriseOffsetDeg}`);
  assert.equal(out.facing.sunriseSide, 'right');
  assert.ok(out.facing.sunsetOffsetDeg < 0);
  assert.equal(out.facing.sunsetSide, 'left');

  // No terrain requested → no terrain block; notes are present.
  assert.equal(out.terrain, undefined);
  assert.ok(out.notes.azimuthReference.includes('true north'));
  assert.ok(out.notes.timezone.includes('Daylight saving'));

  assertNoNonFinite(out);
  assert.ok(!res.stdout.includes('NaN'));
});

test('CLI: --tz defaults to 0 (UTC) and says so in JSON and text output', () => {
  const json = runCli(['--lat', '37.6905', '--lng', '129.0351', '--date', '2027-01-01', '--json']);
  assert.equal(json.status, 0, json.stderr);
  const out = JSON.parse(json.stdout);
  assert.equal(out.input.tzOffsetHours, 0);
  assert.equal(out.solar.sunrise, '22:39'); // 07:39 KST = 22:39 UTC (previous UTC day)
  assert.equal(out.solar.sunriseAzimuthDeg, 118.9);

  const text = runCli(['--lat', '37.6905', '--lng', '129.0351', '--date', '2027-01-01']);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /UTC\+0/);
  assert.match(text.stdout, /no DST/);
});

test('CLI: --date defaults to today in the --tz offset', () => {
  const res = runCli(['--lat', '37.6905', '--lng', '129.0351', '--tz', '9', '--json']);
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.match(out.input.date, /^\d{4}-\d{2}-\d{2}$/);
  // "Today" in UTC+9 (allow ±1 day for a midnight race while the test runs).
  const now = Date.now();
  const candidates = [-1, 0, 1].map((d) =>
    new Date(now + 9 * 3600000 + d * 86400000).toISOString().slice(0, 10),
  );
  assert.ok(candidates.includes(out.input.date), `date ${out.input.date} not among ${candidates.join(', ')}`);
});

/* -------------------------------------------------------------------------- */
/* Polar safety                                                               */
/* -------------------------------------------------------------------------- */

test('CLI: Svalbard 2026-12-22 --tz 1 --json is polar night with nulls and zero NaN', () => {
  const res = runCli(['--lat', '78.22', '--lng', '15.65', '--date', '2026-12-22', '--tz', '1', '--json']);
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);

  assert.equal(out.solar.polarStatus, 'polar-night');
  assert.equal(out.solar.sunrise, null);
  assert.equal(out.solar.sunset, null);
  assert.equal(out.solar.sunriseAzimuthDeg, null);
  assert.equal(out.solar.sunsetAzimuthDeg, null);
  assert.equal(out.solar.sunriseUtc, null);
  assert.equal(out.solar.dayLengthMin, 0);
  assert.equal(out.solar.solsticeRangeDeg.spanDeg, null);
  assert.ok(Number.isFinite(out.solar.solarNoonAltitudeDeg));
  assert.ok(out.solar.solarNoonAltitudeDeg < -10);

  assertNoNonFinite(out);
  assert.ok(!/NaN/.test(res.stdout), 'JSON output must never contain NaN');
});

test('CLI: --facing on a polar-night date reports null offsets instead of NaN', () => {
  const res = runCli([
    '--lat', '78.22', '--lng', '15.65', '--date', '2026-12-22', '--tz', '1', '--facing', '180', '--json',
  ]);
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.facing.facingDeg, 180);
  assert.equal(out.facing.sunriseOffsetDeg, null);
  assert.equal(out.facing.sunriseSide, null);
  assert.equal(out.facing.sunsetOffsetDeg, null);
  assert.equal(out.facing.sunsetSide, null);
  assertNoNonFinite(out);
});

test('CLI: --terrain on a polar-night date skips cleanly with no network call (exit 0)', () => {
  // No fetch stub: if the CLI tried to fetch, this would fail or hit the network.
  const res = runCli([
    '--lat', '78.22', '--lng', '15.65', '--date', '2026-12-22', '--tz', '1', '--terrain', '--json',
  ]);
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.input.terrainRequested, true);
  assert.equal(out.input.rayLengthM, 10000);
  assert.equal(out.terrain.ok, true);
  assert.equal(out.terrain.status, 'skipped');
  assert.equal(out.terrain.reason, 'polar-night');
  assert.match(out.terrain.message, /does not rise/);
  assertNoNonFinite(out);
});

/* -------------------------------------------------------------------------- */
/* Text mode                                                                  */
/* -------------------------------------------------------------------------- */

test('CLI: default text mode prints the sunrise time, azimuth and facing offset', () => {
  const res = runCli([
    '--lat', '37.6905', '--lng', '129.0351', '--date', '2027-01-01', '--tz', '9', '--facing', '54',
  ]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Sunrise\s+07:39\s+az 118\.9°/);
  assert.match(res.stdout, /Sunset\s+17:15\s+az 241\.1°/);
  assert.match(res.stdout, /Facing 54° \(NE\)/);
  assert.match(res.stdout, /\+64\.9° to the right/);
  assert.match(res.stdout, /UTC\+9/);
  assert.match(res.stdout, /true NORTH/);
  assert.ok(!res.stdout.includes('NaN'));
  // Text mode is not JSON.
  assert.doesNotMatch(res.stdout, /"schemaVersion"/);
});

test('CLI: text mode on polar night shows a dash, not NaN', () => {
  const res = runCli(['--lat', '78.22', '--lng', '15.65', '--date', '2026-12-22', '--tz', '1']);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /polar-night/);
  assert.match(res.stdout, /Sunrise\s+—/);
  assert.match(res.stdout, /polar night/);
  assert.ok(!res.stdout.includes('NaN'));
});

/* -------------------------------------------------------------------------- */
/* Terrain (stubbed fetch — no real network)                                  */
/* -------------------------------------------------------------------------- */

test('CLI: --terrain with a stubbed ridge detects blocking and estimates the delay (exit 0)', () => {
  const res = runCli(
    ['--lat', '37.6905', '--lng', '129.0351', '--date', '2027-01-01', '--tz', '9', '--terrain', '--json'],
    { fetchStub: RIDGE_STUB },
  );
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);

  assert.equal(out.terrain.ok, true);
  assert.equal(out.terrain.status, 'ok');
  assert.equal(out.terrain.observerElevationM, 0);
  assert.equal(out.terrain.blocking, true);
  assert.equal(out.terrain.sampleCount, 61);
  assert.equal(out.terrain.steps, 60);
  assert.equal(out.terrain.rayLengthM, 10000);
  assert.ok(Math.abs(out.terrain.blockingDistanceM - 10000 / 60) < 1);
  assert.equal(out.terrain.blockingElevationM, 50);
  assert.ok(out.terrain.maxHorizonAngleDeg > 10, `max angle ${out.terrain.maxHorizonAngleDeg}`);
  assert.ok(out.terrain.estimatedDelayMin >= 1, `delay ${out.terrain.estimatedDelayMin}`);
  assert.match(out.terrain.estimatedDelayedSunrise, /^\d{2}:\d{2}$/);
  assert.match(out.terrain.resolutionNote, /90 m/);
  assertNoNonFinite(out);
});

test('CLI: --terrain respects --length and --steps', () => {
  const res = runCli(
    [
      '--lat', '37.6905', '--lng', '129.0351', '--date', '2027-01-01', '--tz', '9',
      '--terrain', '--length', '2000', '--steps', '20', '--json',
    ],
    { fetchStub: RIDGE_STUB },
  );
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.input.rayLengthM, 2000);
  assert.equal(out.terrain.rayLengthM, 2000);
  assert.equal(out.terrain.steps, 20);
  assert.equal(out.terrain.sampleCount, 21);
  assert.ok(Math.abs(out.terrain.blockingDistanceM - 100) < 1);
});

test('CLI: --terrain network failure exits 2 with valid JSON (solar still present)', () => {
  const res = runCli(
    ['--lat', '37.6861', '--lng', '129.0396', '--date', '2027-01-01', '--tz', '9', '--terrain', '--json'],
    { fetchStub: OFFLINE_STUB },
  );
  assert.equal(res.status, 2);
  const out = JSON.parse(res.stdout);
  assert.equal(out.solar.sunrise, '07:39');
  assert.equal(out.solar.sunriseAzimuthDeg, 118.9);
  assert.equal(out.terrain.ok, false);
  assert.equal(out.terrain.status, 'error');
  assert.equal(out.terrain.errorCode, 'network');
  assert.match(out.terrain.message, /simulated offline/);
  assertNoNonFinite(out);
});

test('CLI: --terrain network failure in text mode exits 2 and keeps the solar summary', () => {
  const res = runCli(
    ['--lat', '37.6861', '--lng', '129.0396', '--date', '2027-01-01', '--tz', '9', '--terrain'],
    { fetchStub: OFFLINE_STUB },
  );
  assert.equal(res.status, 2);
  assert.match(res.stdout, /Sunrise\s+07:39/);
  assert.match(res.stdout, /Terrain\s+ERROR \(network\)/);
  assert.match(res.stdout, /still valid/);
});

/* -------------------------------------------------------------------------- */
/* Validation errors                                                          */
/* -------------------------------------------------------------------------- */

test('CLI: invalid --lat 200 exits 1 with a helpful stderr message', () => {
  const res = runCli(['--lat', '200', '--lng', '129']);
  assert.equal(res.status, 1);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /--lat must be within -90\.\.90/);
  assert.match(res.stderr, /--help/);
});

test('CLI: missing --lng (and missing both coordinates) exits 1', () => {
  const noLng = runCli(['--lat', '37.5']);
  assert.equal(noLng.status, 1);
  assert.match(noLng.stderr, /--lng is required/);

  const none = runCli([]);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /--lat is required/);
});

test('CLI: bad --date exits 1', () => {
  for (const bad of ['2027/01/01', '2027-13-01', '2027-02-30', 'tomorrow']) {
    const res = runCli(['--lat', '37.5', '--lng', '129', '--date', bad]);
    assert.equal(res.status, 1, `date ${bad} should be rejected`);
    assert.match(res.stderr, /--date/);
  }
});

test('CLI: bad --facing (and out-of-range --tz, --length, --steps) exits 1', () => {
  const facing = runCli(['--lat', '37.5', '--lng', '129', '--facing', '360']);
  assert.equal(facing.status, 1);
  assert.match(facing.stderr, /--facing/);

  const facingText = runCli(['--lat', '37.5', '--lng', '129', '--facing', 'abc']);
  assert.equal(facingText.status, 1);
  assert.match(facingText.stderr, /--facing/);

  const tz = runCli(['--lat', '37.5', '--lng', '129', '--tz', '15']);
  assert.equal(tz.status, 1);
  assert.match(tz.stderr, /--tz/);

  const lng = runCli(['--lat', '37.5', '--lng', '181']);
  assert.equal(lng.status, 1);
  assert.match(lng.stderr, /--lng/);
});

test('CLI: --length / --steps without --terrain, or out of range, exits 1', () => {
  const noTerrain = runCli(['--lat', '37.5', '--lng', '129', '--length', '5000']);
  assert.equal(noTerrain.status, 1);
  assert.match(noTerrain.stderr, /--terrain/);

  const len = runCli(['--lat', '37.5', '--lng', '129', '--terrain', '--length', '50']);
  assert.equal(len.status, 1);
  assert.match(len.stderr, /--length/);

  const steps = runCli(['--lat', '37.5', '--lng', '129', '--terrain', '--steps', '100']);
  assert.equal(steps.status, 1);
  assert.match(steps.stderr, /--steps/);

  const stepsFrac = runCli(['--lat', '37.5', '--lng', '129', '--terrain', '--steps', '12.5']);
  assert.equal(stepsFrac.status, 1);
  assert.match(stepsFrac.stderr, /--steps/);
});

test('CLI: unknown flags and missing flag values exit 1', () => {
  const unknown = runCli(['--lat', '37.5', '--lng', '129', '--nope']);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Unknown flag/);

  const missingVal = runCli(['--lat', '37.5', '--lng']);
  assert.equal(missingVal.status, 1);
  assert.match(missingVal.stderr, /Missing value for --lng/);
});

test('CLI: negative coordinates and fractional time zones parse correctly', () => {
  // Sydney (southern hemisphere) in June → winter sunrise in the NE, summer (Dec) in the SE.
  const res = runCli(['--lat', '-33.8688', '--lng', '151.2093', '--date', '2027-06-21', '--tz', '10', '--json']);
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.input.lat, -33.8688);
  assert.equal(out.input.tzOffsetHours, 10);
  assert.equal(out.solar.polarStatus, 'normal');
  assert.ok(out.solar.sunrise);
  assert.ok(out.solar.solsticeRangeDeg.spanDeg > 30 && out.solar.solsticeRangeDeg.spanDeg < 80);

  const india = runCli(['--lat', '28.6139', '--lng', '77.209', '--date', '2027-03-21', '--tz', '5.5', '--json']);
  assert.equal(india.status, 0, india.stderr);
  const indiaOut = JSON.parse(india.stdout);
  assert.equal(indiaOut.input.tzOffsetHours, 5.5);
  assert.match(indiaOut.solar.sunrise, /^\d{2}:\d{2}$/);
});
