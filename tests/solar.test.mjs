import test from 'node:test';
import assert from 'node:assert/strict';

import {
  julianDay,
  julianCentury,
  sunDeclination,
  equationOfTime,
  sunPosition,
  solarNoonUtcMs,
  solarDay,
  formatTime,
  splitDuration,
  parseLocalDate,
  destinationPoint,
  distanceMeters,
  azimuthOffset,
  sampleRayPoints,
  computeHorizonObstruction,
  findAltitudeCrossing,
  hourAngleForAltitude,
  EARTH_RADIUS_M,
  SUNRISE_ALTITUDE_DEG,
} from '../src/solar.js';

/** Minutes since local midnight for an HH:MM string. */
const minutesOf = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/* -------------------------------------------------------------------------- */
/* NOAA primitives                                                            */
/* -------------------------------------------------------------------------- */

test('julianDay: J2000.0 epoch is 2451545.0', () => {
  assert.equal(julianDay(new Date(Date.UTC(2000, 0, 1, 12, 0, 0))), 2451545.0);
  assert.ok(Math.abs(julianCentury(2451545.0)) < 1e-12);
});

test('solar declination & equation of time stay in their physical ranges', () => {
  // Sample every ~5 days across a year.
  let minDec = Infinity;
  let maxDec = -Infinity;
  let minEq = Infinity;
  let maxEq = -Infinity;
  for (let day = 0; day < 366; day += 5) {
    const T = julianCentury(julianDay(new Date(Date.UTC(2027, 0, 1) + day * 86400000)));
    const dec = sunDeclination(T);
    const eq = equationOfTime(T);
    minDec = Math.min(minDec, dec);
    maxDec = Math.max(maxDec, dec);
    minEq = Math.min(minEq, eq);
    maxEq = Math.max(maxEq, eq);
  }
  assert.ok(Math.abs(minDec - -23.44) < 0.2, `min declination ${minDec}`);
  assert.ok(Math.abs(maxDec - 23.44) < 0.2, `max declination ${maxDec}`);
  assert.ok(minEq > -15 && minEq < -13, `min EoT ${minEq}`);
  assert.ok(maxEq > 15 && maxEq < 17, `max EoT ${maxEq}`);
});

test('sunPosition: solar noon in Seoul puts the sun due south at the expected altitude', () => {
  const day = solarDay('2026-12-22', 37.5665, 126.978, 9);
  const pos = sunPosition(new Date(day.solarNoon.ms), 37.5665, 126.978);
  // Due south: 180° (±1°; the meridian crossing is a minute or so from the rounded ms).
  assert.ok(Math.abs(pos.azimuth - 180) < 1.0, `noon azimuth ${pos.azimuth}`);
  // 90 − latitude + declination = 90 − 37.5665 − 23.44 ≈ 29.0°
  assert.ok(Math.abs(pos.altitude - (90 - 37.5665 - 23.44)) < 0.3, `noon altitude ${pos.altitude}`);
});

/* -------------------------------------------------------------------------- */
/* East coast (Korea) — 2027 New Year sunrise                                 */
/* -------------------------------------------------------------------------- */

test('East coast (37.8002, 128.9155) on 2027-01-01 KST: sunrise 07:38–07:41, azimuth 118–120°', () => {
  const day = solarDay('2027-01-01', 37.8002, 128.9155, 9);
  assert.equal(day.polarStatus, 'normal');
  assert.ok(day.sunrise, 'sunrise must exist');
  assert.ok(day.sunset, 'sunset must exist');

  const sunriseMinutes = day.sunrise.minutesLocal; // minutes after local midnight
  assert.ok(
    sunriseMinutes >= minutesOf('07:38') && sunriseMinutes <= minutesOf('07:41'),
    `sunrise ${day.sunrise.time} (${sunriseMinutes.toFixed(2)} min) out of 07:38–07:41 KST`,
  );
  assert.ok(day.sunrise.time >= '07:38' && day.sunrise.time <= '07:41', `formatted ${day.sunrise.time}`);
  assert.ok(
    day.sunrise.azimuthDeg >= 118 && day.sunrise.azimuthDeg <= 120,
    `sunrise azimuth ${day.sunrise.azimuthDeg} out of 118–120°`,
  );
  // Sun is at the standard -0.833° geometric altitude at the computed sunrise.
  assert.ok(Math.abs(day.sunrise.altitudeDeg - SUNRISE_ALTITUDE_DEG) < 0.05, `altitude ${day.sunrise.altitudeDeg}`);

  // Sunset should be west-south-west (~241°) around 17:14–17:17 KST.
  assert.ok(day.sunset.time >= '17:13' && day.sunset.time <= '17:18', `sunset ${day.sunset.time}`);
  assert.ok(day.sunset.azimuthDeg > 238 && day.sunset.azimuthDeg < 244, `sunset az ${day.sunset.azimuthDeg}`);

  // Day length ≈ 9 h 36 min.
  assert.ok(day.dayLengthMinutes > 570 && day.dayLengthMinutes < 582, `day length ${day.dayLengthMinutes}`);
  // Civil dawn happens before sunrise.
  assert.ok(day.civilDawn && day.civilDawn.ms < day.sunrise.ms);
  assert.ok(day.civilDusk && day.civilDusk.ms > day.sunset.ms);
});

test('East coast (37.6861, 129.0396) on 2027-01-01 KST: sunrise 07:38–07:41, azimuth 118–120°', () => {
  const day = solarDay('2027-01-01', 37.6861, 129.0396, 9);
  assert.equal(day.polarStatus, 'normal');
  assert.ok(day.sunrise);
  const minutes = day.sunrise.minutesLocal;
  assert.ok(
    minutes >= minutesOf('07:38') && minutes <= minutesOf('07:41'),
    `sunrise ${day.sunrise.time} out of 07:38–07:41 KST`,
  );
  assert.ok(
    day.sunrise.azimuthDeg >= 118 && day.sunrise.azimuthDeg <= 120,
    `sunrise azimuth ${day.sunrise.azimuthDeg} out of 118–120°`,
  );
  // ~120 km ESE of 37.8002, 128.9155: within a minute, almost the same azimuth.
  const reference = solarDay('2027-01-01', 37.8002, 128.9155, 9);
  assert.ok(Math.abs(day.sunrise.ms - reference.sunrise.ms) < 120000);
  assert.ok(Math.abs(day.sunrise.azimuthDeg - reference.sunrise.azimuthDeg) < 0.5);
});

test('the KST date boundary is respected (Jan 1 sunrise is 22:39 UTC on Dec 31)', () => {
  const day = solarDay('2027-01-01', 37.8002, 128.9155, 9);
  const utc = new Date(day.sunrise.ms).toISOString();
  assert.ok(utc.startsWith('2026-12-31T22:'), `unexpected UTC sunrise instant ${utc}`);
  assert.equal(formatTime(day.sunrise.ms, 9), day.sunrise.time);
  // Time zone offset shifts the displayed wall-clock time but not the instant.
  const inUtc = solarDay('2027-01-01', 37.8002, 128.9155, 0);
  assert.equal(formatTime(day.sunrise.ms, 0), inUtc.sunrise.time);
  assert.notEqual(inUtc.sunrise.time, day.sunrise.time);
});

/* -------------------------------------------------------------------------- */
/* Equinox & solstice behaviour                                               */
/* -------------------------------------------------------------------------- */

for (const date of ['2026-03-20', '2026-09-23']) {
  test(`Seoul (37.5665, 126.9780) on ${date}: sunrise azimuth ≈ 90°, sunset ≈ 270°`, () => {
    const day = solarDay(date, 37.5665, 126.978, 9);
    assert.ok(day.sunrise && day.sunset);
    assert.ok(
      Math.abs(day.sunrise.azimuthDeg - 90) < 2,
      `sunrise az ${day.sunrise.azimuthDeg} not within 2° of 90°`,
    );
    assert.ok(
      Math.abs(day.sunset.azimuthDeg - 270) < 2,
      `sunset az ${day.sunset.azimuthDeg} not within 2° of 270°`,
    );
    // Day length is close to 12 h at the equinox.
    assert.ok(Math.abs(day.dayLengthMinutes - 720) < 20, `day length ${day.dayLengthMinutes} min`);
  });
}

test('Seoul on the summer solstice (2026-06-21): sunrise in the northeast (< 65°)', () => {
  const day = solarDay('2026-06-21', 37.5665, 126.978, 9);
  assert.ok(day.sunrise);
  assert.ok(day.sunrise.azimuthDeg < 65, `summer sunrise az ${day.sunrise.azimuthDeg}`);
  assert.ok(day.sunrise.azimuthDeg > 50, `summer sunrise az ${day.sunrise.azimuthDeg} implausibly low`);
  // Sunset in the northwest (> 295°).
  assert.ok(day.sunset.azimuthDeg > 295, `summer sunset az ${day.sunset.azimuthDeg}`);
});

test('Seoul: winter-solstice sunrise lies between summer and autumn azimuths (sweep 59° → 119°)', () => {
  const summer = solarDay('2026-06-21', 37.5665, 126.978, 9);
  // KST calendar date of the December 2026 solstice is 2026-12-22 (05:50 KST).
  const winter = solarDay('2026-12-22', 37.5665, 126.978, 9);
  assert.ok(winter.sunrise.azimuthDeg > 112 && winter.sunrise.azimuthDeg < 124, `winter az ${winter.sunrise.azimuthDeg}`);
  assert.ok(winter.sunrise.azimuthDeg - summer.sunrise.azimuthDeg > 50);
  // The New Year sunrise azimuth is within 1° of the winter-solstice azimuth.
  const newYear = solarDay('2027-01-01', 37.5665, 126.978, 9);
  assert.ok(Math.abs(newYear.sunrise.azimuthDeg - winter.sunrise.azimuthDeg) < 1);
});

/* -------------------------------------------------------------------------- */
/* Polar edge cases — graceful, no NaN, no throw                              */
/* -------------------------------------------------------------------------- */

test('Svalbard (78.22, 15.65) on 2026-06-21: polar day, no sunrise/sunset, no NaN', () => {
  const day = solarDay('2026-06-21', 78.22, 15.65, 1);
  assert.equal(day.polarStatus, 'polar-day');
  assert.equal(day.sunrise, null);
  assert.equal(day.sunset, null);
  assert.equal(day.dayLengthMinutes, 1440);
  assert.ok(Number.isFinite(day.solarNoon.altitudeDeg));
  assert.ok(Number.isFinite(day.solarNoon.azimuthDeg));
  // Make sure nothing anywhere is NaN or Infinity.
  const walk = (value) => {
    if (typeof value === 'number') assert.ok(Number.isFinite(value), `non-finite number in result`);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(day);
});

test('Svalbard (78.22, 15.65) on 2026-12-22: polar night, no sunrise/sunset, no NaN', () => {
  const day = solarDay('2026-12-22', 78.22, 15.65, 1);
  assert.equal(day.polarStatus, 'polar-night');
  assert.equal(day.sunrise, null);
  assert.equal(day.sunset, null);
  assert.equal(day.civilDawn, null);
  assert.equal(day.dayLengthMinutes, 0);
  // Midday sun is well below the horizon (90 − 78.22 − 23.44 ≈ −11.7°).
  assert.ok(day.solarNoon.altitudeDeg < -10 && day.solarNoon.altitudeDeg > -13);
  const walk = (value) => {
    if (typeof value === 'number') assert.ok(Number.isFinite(value), 'non-finite number in result');
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(day);
});

test('exact geographic pole: hourAngleForAltitude reports a polar state instead of dividing by zero', () => {
  const northJune = solarDay('2026-06-21', 90, 0, 0);
  assert.equal(northJune.polarStatus, 'polar-day');
  assert.equal(northJune.sunrise, null);
  const northDec = solarDay('2026-12-22', 90, 0, 0);
  assert.equal(northDec.polarStatus, 'polar-night');
  assert.equal(northDec.sunrise, null);

  const southDec = hourAngleForAltitude(-90, -23.44, -0.833); // southern summer
  assert.equal(southDec.status, 'always-above');
  assert.equal(southDec.hourAngleDeg, null);
});

test('polar night with civil twilight still reports civilDawn/civilDusk (Tromsø, 69.65°N)', () => {
  // Tromsø on Dec 22 is in polar night for sunrise (-0.833°) but has civil twilight.
  const day = solarDay('2026-12-22', 69.6492, 18.9553, 1);
  assert.equal(day.polarStatus, 'polar-night');
  assert.equal(day.sunrise, null);
  assert.ok(day.civilDawn, 'civil dawn should exist in Tromsø in December');
  assert.ok(day.civilDusk, 'civil dusk should exist in Tromsø in December');
  assert.ok(day.civilDawn.ms < day.solarNoon.ms && day.solarNoon.ms < day.civilDusk.ms);
});

/* -------------------------------------------------------------------------- */
/* Formatting & parsing helpers                                               */
/* -------------------------------------------------------------------------- */

test('formatTime: fixed UTC offsets (default KST +9)', () => {
  const inst = Date.UTC(2027, 0, 1, 22, 39, 0);
  assert.equal(formatTime(inst, 9), '07:39');
  assert.equal(formatTime(inst), '07:39');
  assert.equal(formatTime(inst, 0), '22:39');
  assert.equal(formatTime(inst, -5), '17:39');
  assert.equal(formatTime(Date.UTC(2026, 11, 31, 15, 4, 0), 9), '00:04');
  assert.equal(formatTime(inst, 5.5), '04:09');
});

test('splitDuration', () => {
  assert.deepEqual(splitDuration(576), { hours: 9, minutes: 36, totalMinutes: 576 });
  assert.deepEqual(splitDuration(59.6), { hours: 1, minutes: 0, totalMinutes: 60 });
  assert.deepEqual(splitDuration(0), { hours: 0, minutes: 0, totalMinutes: 0 });
});

test('parseLocalDate accepts YYYY-MM-DD, Date objects and {year,month,day}', () => {
  assert.deepEqual(parseLocalDate('2027-01-01'), { year: 2027, month: 1, day: 1 });
  assert.deepEqual(parseLocalDate(new Date(2027, 0, 1, 12)), { year: 2027, month: 1, day: 1 });
  assert.deepEqual(parseLocalDate({ year: 2026, month: 12, day: 21 }), { year: 2026, month: 12, day: 21 });
  assert.throws(() => parseLocalDate('2027/01/01'), TypeError);
  assert.throws(() => parseLocalDate('2027-13-01'), RangeError);
  assert.throws(() => parseLocalDate(null), TypeError);
});

test('solarDay validates its time zone argument', () => {
  assert.throws(() => solarDay('2027-01-01', 37.5, 129, Number.NaN), TypeError);
});

/* -------------------------------------------------------------------------- */
/* azimuthOffset                                                              */
/* -------------------------------------------------------------------------- */

test('azimuthOffset: signed difference in (-180, 180], positive = right of facing', () => {
  assert.equal(azimuthOffset(119, 90), 29);
  assert.equal(azimuthOffset(90, 119), -29);
  assert.equal(azimuthOffset(350, 10), -20);
  assert.equal(azimuthOffset(10, 350), 20);
  assert.equal(azimuthOffset(180, 0), 180);
  assert.equal(azimuthOffset(0, 180), 180);
  assert.equal(azimuthOffset(359, 1), -2);
  assert.equal(azimuthOffset(1, 359), 2);
  assert.equal(azimuthOffset(30, 30), 0);
  assert.ok(Object.is(azimuthOffset(30, 30), 0), 'should not return -0');
  // Wrap-around of input values.
  assert.equal(azimuthOffset(750, 10), 20);
  assert.equal(azimuthOffset(10, 370), 0);
  assert.equal(azimuthOffset(-90, 90), 180);
  // Always in (-180, 180].
  for (let target = 0; target < 360; target += 7) {
    for (let facing = 0; facing < 360; facing += 13) {
      const off = azimuthOffset(target, facing);
      assert.ok(off > -180 && off <= 180, `offset ${off} out of range for ${target}/${facing}`);
      // Same angular direction as the naive difference.
      const naive = (((target - facing) % 360) + 360) % 360;
      assert.ok(Math.abs((((naive - off) % 360) + 360) % 360) < 1e-9);
    }
  }
});

/* -------------------------------------------------------------------------- */
/* destinationPoint / distanceMeters / sampleRayPoints                        */
/* -------------------------------------------------------------------------- */

test('destinationPoint: 1° of arc along the equator is one degree of longitude', () => {
  const meterPerDeg = (EARTH_RADIUS_M * Math.PI) / 180;
  const p = destinationPoint(0, 0, 90, meterPerDeg);
  assert.ok(Math.abs(p.lat) < 1e-9, `lat ${p.lat}`);
  assert.ok(Math.abs(p.lng - 1) < 1e-9, `lng ${p.lng}`);
});

test('destinationPoint: bearing 0 moves due north, bearing 180 due south', () => {
  const d = 10000;
  const north = destinationPoint(37.5, 129, 0, d);
  assert.ok(north.lat > 37.5);
  assert.ok(Math.abs(north.lng - 129) < 1e-9);
  const south = destinationPoint(37.5, 129, 180, d);
  assert.ok(south.lat < 37.5);
  assert.ok(Math.abs(south.lng - 129) < 1e-9);
  // distance round-trip (spherical consistency)
  assert.ok(Math.abs(distanceMeters(37.5, 129, north.lat, north.lng) - d) < 1e-3);
  assert.ok(Math.abs(distanceMeters(37.5, 129, south.lat, south.lng) - d) < 1e-3);
});

test('destinationPoint: bearing 119° from the default coordinate (37.6905, 129.0351) is east-south-east (lat down, lng up)', () => {
  const p = destinationPoint(37.6905, 129.0351, 119, 10000);
  // Bearing 119° is 29° south of due east.
  assert.ok(p.lng > 129.0351, 'eastward');
  assert.ok(p.lat < 37.6905, 'southward component for bearing 119° (90° < 119° < 180°)');
  assert.ok(Math.abs(distanceMeters(37.6905, 129.0351, p.lat, p.lng) - 10000) < 1e-3);
  // A 59° (summer-solstice) ray goes north-east: lat increases.
  const summer = destinationPoint(37.6905, 129.0351, 59, 10000);
  assert.ok(summer.lat > 37.6905 && summer.lng > 129.0351);
});

test('destinationPoint handles antimeridian wrap', () => {
  const p = destinationPoint(0, 179.95, 90, 20000);
  assert.ok(p.lng < 0, `expected wrapped negative longitude, got ${p.lng}`);
  assert.ok(p.lng > -180);
});

test('sampleRayPoints: steps+1 points, ordered, ends exactly at maxDistance', () => {
  const pts = sampleRayPoints(37.6905, 129.0351, 119, 10000, 60);
  assert.equal(pts.length, 61);
  assert.deepEqual(pts[0], { lat: 37.6905, lng: 129.0351, distanceM: 0 });
  assert.equal(pts[60].distanceM, 10000);
  for (let i = 1; i < pts.length; i += 1) {
    assert.ok(pts[i].distanceM > pts[i - 1].distanceM);
    const d = distanceMeters(37.6905, 129.0351, pts[i].lat, pts[i].lng);
    assert.ok(Math.abs(d - pts[i].distanceM) < 1e-3, `point ${i}: ${d} vs ${pts[i].distanceM}`);
  }
  // Steps default: 60 → 61 points
  assert.equal(sampleRayPoints(0, 0, 45, 1000).length, 61);
  // Minimum one step
  assert.equal(sampleRayPoints(0, 0, 45, 1000, 0).length, 2);
});

/* -------------------------------------------------------------------------- */
/* computeHorizonObstruction                                                  */
/* -------------------------------------------------------------------------- */

test('computeHorizonObstruction: a 300 m hill 5 km away blocks the horizon at ~3.39°', () => {
  const obs = computeHorizonObstruction([0, 10, 300, 20, 0], [0, 1000, 5000, 8000, 10000], 2);
  const drop = (0.87 * 5000 * 5000) / (2 * EARTH_RADIUS_M);
  const expected = (Math.atan((300 - 2 - drop) / 5000) * 180) / Math.PI;
  assert.ok(Math.abs(obs.maxAngleDeg - expected) < 0.01, `${obs.maxAngleDeg} vs ${expected}`);
  assert.equal(obs.blocking, true);
  assert.equal(obs.blockingDistanceM, 5000);
  assert.equal(obs.blockingElevationM, 300);
  assert.equal(obs.blockingHeightM, 298);
  assert.ok(Math.abs(obs.blockingAngleDeg - 3.39) < 0.01);
  assert.ok(Math.abs(obs.curvatureDropAtBlockingM - drop) < 0.1);
  assert.equal(obs.profile.length, 4, 'the distance-0 sample is skipped');
  assert.deepEqual(obs.profile.map((p) => p.distanceM), [1000, 5000, 8000, 10000]);
});

test('computeHorizonObstruction: flat sea at eye level 2 m is not a blocker (negative angles)', () => {
  const distances = [500, 1000, 2000, 5000, 10000, 20000];
  const obs = computeHorizonObstruction(distances.map(() => 0), distances, 2);
  assert.equal(obs.blocking, false);
  assert.ok(obs.maxAngleDeg < 0, `max angle should be below eye level, got ${obs.maxAngleDeg}`);
  assert.ok(obs.maxAngleDeg > -0.1, `max angle ${obs.maxAngleDeg} should sit just below the eye-level line`);
  // The apparent sea horizon grazes the surface where −2/d meets the curvature drop (≈5 km for a 2 m eye).
  assert.equal(obs.maxAnglePoint.distanceM, 5000);
  assert.equal(obs.blockingDistanceM, null);
});

test('computeHorizonObstruction: Earth curvature hides a 600 m mountain 100 km away', () => {
  const obs = computeHorizonObstruction([600], [100000], 2);
  const drop = (0.87 * 1e10) / (2 * EARTH_RADIUS_M);
  assert.ok(Math.abs(drop - 682.9) < 0.5, `drop ${drop}`);
  assert.ok(obs.maxAngleDeg < 0, `should be hidden below the horizon, got ${obs.maxAngleDeg}`);
  assert.equal(obs.blocking, false);
  // With the curvature switched off (refractionFactor = 1 → no drop) it would look like a 0.34° ridge.
  const noCurvature = computeHorizonObstruction([600], [100000], 2, { refractionFactor: 1 });
  assert.ok(Math.abs(noCurvature.maxAngleDeg - 0.342) < 0.01);
  assert.equal(noCurvature.blocking, false); // still below the 0.5° blocking threshold
  // A larger (1 − k) drop pushes the same mountain further below the horizon.
  const moreDrop = computeHorizonObstruction([600], [100000], 2, { refractionFactor: 0.5 });
  assert.ok(moreDrop.maxAngleDeg < noCurvature.maxAngleDeg && moreDrop.maxAngleDeg > obs.maxAngleDeg);
});

test('computeHorizonObstruction: threshold & options', () => {
  // 40 m rise at 5 km → atan((40−2−1.7)/5000) ≈ 0.416° (below default 0.5°, above a 0.3° threshold)
  const obs = computeHorizonObstruction([40], [5000], 2);
  assert.ok(obs.maxAngleDeg > 0.35 && obs.maxAngleDeg < 0.45, `angle ${obs.maxAngleDeg}`);
  assert.equal(obs.blocking, false);
  const strict = computeHorizonObstruction([40], [5000], 2, { blockingThresholdDeg: 0.3 });
  assert.equal(strict.blocking, true);
  assert.equal(strict.blockingDistanceM, 5000);
});

test('computeHorizonObstruction: empty / zero-distance / non-finite inputs never return NaN', () => {
  const empty = computeHorizonObstruction([], [], 5);
  assert.equal(empty.maxAngleDeg, 0);
  assert.equal(empty.blocking, false);
  assert.deepEqual(empty.profile, []);
  assert.equal(empty.maxAnglePoint, null);

  const zeroDist = computeHorizonObstruction([100], [0], 5);
  assert.equal(zeroDist.profile.length, 0);
  assert.equal(zeroDist.blocking, false);

  const messy = computeHorizonObstruction([10, Number.NaN, 50], [1000, 2000, 3000], 0);
  assert.equal(messy.profile.length, 2);
  assert.ok(Number.isFinite(messy.maxAngleDeg));
  // Mismatched array lengths use the shorter one.
  const short = computeHorizonObstruction([10, 20, 30], [1000], 0);
  assert.equal(short.profile.length, 1);
});

test('computeHorizonObstruction: an observer on a hill sees terrain below eye level as negative', () => {
  // Observer at 100 m, terrain at 50 m, 2 km away: clearly below.
  const obs = computeHorizonObstruction([50, 40, 0], [1000, 2000, 5000], 100);
  assert.ok(obs.maxAngleDeg < -1);
  assert.equal(obs.blocking, false);
});

/* -------------------------------------------------------------------------- */
/* findAltitudeCrossing — terrain-delayed sunrise estimate                    */
/* -------------------------------------------------------------------------- */

test('findAltitudeCrossing: returns the geometric sunrise instant itself when starting there', () => {
  const day = solarDay('2027-01-01', 37.6905, 129.0351, 9);
  const ms = findAltitudeCrossing(37.6905, 129.0351, day.sunrise.ms, SUNRISE_ALTITUDE_DEG, { maxMinutes: 30 });
  assert.ok(ms != null);
  assert.ok(Math.abs(ms - day.sunrise.ms) < 5000, `crossing ${new Date(ms).toISOString()} vs ${new Date(day.sunrise.ms).toISOString()}`);
});

test('findAltitudeCrossing: a 3° ridge delays sunrise by tens of minutes and hits the target altitude', () => {
  const day = solarDay('2027-01-01', 37.6905, 129.0351, 9);
  const targetAlt = 3 - 0.833; // geometric altitude at which the upper limb clears a 3° ridge
  const ms = findAltitudeCrossing(37.6905, 129.0351, day.sunrise.ms, targetAlt, { maxMinutes: 180 });
  assert.ok(ms != null, 'should reach 2.167° within 3 hours');
  const delayMin = (ms - day.sunrise.ms) / 60000;
  assert.ok(delayMin > 10 && delayMin < 40, `delay ${delayMin.toFixed(1)} min`);
  const pos = sunPosition(new Date(ms), 37.6905, 129.0351);
  assert.ok(Math.abs(pos.altitude - targetAlt) < 0.05, `altitude at crossing ${pos.altitude}`);
});

test('findAltitudeCrossing: returns null when the target is never reached in the window', () => {
  const day = solarDay('2027-01-01', 37.6905, 129.0351, 9);
  const ms = findAltitudeCrossing(37.6905, 129.0351, day.sunrise.ms, 89, { maxMinutes: 60 });
  assert.equal(ms, null);
});

/* -------------------------------------------------------------------------- */
/* solarNoonUtcMs                                                             */
/* -------------------------------------------------------------------------- */

test('solarNoonUtcMs: converges near local noon for Seoul (≈03:27 UTC = 12:27 KST)', () => {
  const ref = Date.UTC(2027, 0, 1, 3, 0, 0);
  const noon = solarNoonUtcMs(ref, 128.9155);
  const min = (noon - Date.UTC(2027, 0, 1, 0, 0, 0)) / 60000;
  assert.ok(min > 200 && min < 215, `solar noon UTC minutes ${min}`);
  // Fixed point: calling again with its own result does not move it.
  assert.ok(Math.abs(solarNoonUtcMs(noon, 128.9155) - noon) < 1000);
});
