/**
 * solar.js — Zero-dependency solar geometry & sunrise/sunset azimuth engine.
 *
 * Equations follow the NOAA Solar Calculator (based on Jean Meeus,
 * "Astronomical Algorithms"), with the standard sunrise/sunset definition:
 * the upper limb of the Sun touches the apparent horizon when the geometric
 * centre of the Sun is at -0.833° (atmospheric refraction 34′ + solar
 * semi-diameter 16′).
 *
 * Conventions
 *  - Angles are in degrees.
 *  - Azimuth is measured clockwise from true north: 0° = N, 90° = E, 180° = S, 270° = W.
 *  - Longitude is positive east, latitude positive north.
 *  - All functions are pure and safe for extreme latitudes (no NaN/throw on
 *    polar day or polar night — events that do not occur are returned as `null`).
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

/** Mean Earth radius (IUGG, metres). */
export const EARTH_RADIUS_M = 6371008.8;

/** Geometric solar altitude at standard sunrise/sunset (refraction + semi-diameter). */
export const SUNRISE_ALTITUDE_DEG = -0.833;

/** Geometric solar altitude at the start/end of civil twilight. */
export const CIVIL_TWILIGHT_ALTITUDE_DEG = -6;

/** Standard refraction coefficient used for Earth-curvature drop (1-k). */
export const REFRACTION_FACTOR_K = 0.13;

/** Default timezone offset used for formatting (Asia/Seoul, UTC+9). */
export const DEFAULT_TZ_OFFSET_HOURS = 9;

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const wrap360 = (deg) => ((deg % 360) + 360) % 360;
const round1 = (value) => Math.round(value * 10) / 10 || 0;
const round2 = (value) => Math.round(value * 100) / 100 || 0; // `|| 0` normalises -0
const pad2 = (n) => String(n).padStart(2, '0');

/* -------------------------------------------------------------------------- */
/* Julian day & NOAA solar primitives                                         */
/* -------------------------------------------------------------------------- */

/**
 * Julian Day for an instant (Date or epoch milliseconds).
 * @param {Date|number} date
 * @returns {number}
 */
export function julianDay(date) {
  const ms = date instanceof Date ? date.getTime() : Number(date);
  return ms / 86400000 + 2440587.5;
}

/** Julian centuries since J2000.0. */
export function julianCentury(jd) {
  return (jd - 2451545.0) / 36525.0;
}

/** Geometric mean longitude of the Sun (deg). */
export function geomMeanLongSun(T) {
  return wrap360(280.46646 + T * (36000.76983 + T * 0.0003032));
}

/** Geometric mean anomaly of the Sun (deg). */
export function geomMeanAnomalySun(T) {
  return 357.52911 + T * (35999.05029 - 0.0001537 * T);
}

/** Eccentricity of Earth's orbit. */
export function eccentricityEarthOrbit(T) {
  return 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
}

/** Sun's equation of the centre (deg). */
export function sunEqOfCenter(T) {
  const M = geomMeanAnomalySun(T) * DEG2RAD;
  return (
    Math.sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * M) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * M) * 0.000289
  );
}

/** Sun's true longitude (deg). */
export function sunTrueLong(T) {
  return geomMeanLongSun(T) + sunEqOfCenter(T);
}

/** Sun's apparent longitude (deg, corrected for nutation & aberration). */
export function sunApparentLong(T) {
  const omega = 125.04 - 1934.136 * T;
  return sunTrueLong(T) - 0.00569 - 0.00478 * Math.sin(omega * DEG2RAD);
}

/** Mean obliquity of the ecliptic (deg). */
export function meanObliquityOfEcliptic(T) {
  const seconds = 21.448 - T * (46.815 + T * (0.00059 - T * 0.001813));
  return 23 + (26 + seconds / 60) / 60;
}

/** Corrected obliquity of the ecliptic (deg). */
export function obliquityCorrection(T) {
  const e0 = meanObliquityOfEcliptic(T);
  const omega = 125.04 - 1934.136 * T;
  return e0 + 0.00256 * Math.cos(omega * DEG2RAD);
}

/** Solar declination (deg). */
export function sunDeclination(T) {
  const e = obliquityCorrection(T) * DEG2RAD;
  const lambda = sunApparentLong(T) * DEG2RAD;
  return Math.asin(clamp(Math.sin(e) * Math.sin(lambda), -1, 1)) * RAD2DEG;
}

/** Equation of time (minutes; apparent solar time − mean solar time). */
export function equationOfTime(T) {
  const eps = obliquityCorrection(T) * DEG2RAD;
  const L0 = geomMeanLongSun(T) * DEG2RAD;
  const e = eccentricityEarthOrbit(T);
  const M = geomMeanAnomalySun(T) * DEG2RAD;
  const y = Math.tan(eps / 2) ** 2;
  const eTime =
    y * Math.sin(2 * L0) -
    2 * e * Math.sin(M) +
    4 * e * y * Math.sin(M) * Math.cos(2 * L0) -
    0.5 * y * y * Math.sin(4 * L0) -
    1.25 * e * e * Math.sin(2 * M);
  return 4 * eTime * RAD2DEG;
}

/**
 * Atmospheric refraction correction added to a geometric altitude to obtain
 * the apparent altitude (deg). NOAA approximation; ≈0.57° at the horizon.
 */
export function refractionCorrection(altDeg) {
  if (altDeg > 85) return 0;
  const t = Math.tan(altDeg * DEG2RAD);
  let arcsec;
  if (altDeg > 5) {
    arcsec = 58.1 / t - 0.07 / (t * t * t) + 0.000086 / (t ** 5);
  } else if (altDeg > -0.575) {
    arcsec = 1735 + altDeg * (-518.2 + altDeg * (103.4 + altDeg * (-12.79 + altDeg * 0.711)));
  } else {
    arcsec = -20.774 / t;
  }
  return arcsec / 3600;
}

/* -------------------------------------------------------------------------- */
/* Sun position at an instant                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Compute the Sun's position at a given instant and place.
 * @param {Date|number} date — instant (UTC epoch)
 * @param {number} lat — latitude (deg, north positive)
 * @param {number} lng — longitude (deg, east positive)
 * @returns {{
 *   jd: number, T: number, declination: number, eqTimeMin: number,
 *   hourAngle: number, altitude: number, azimuth: number, apparentAltitude: number
 * }}
 */
export function sunPosition(date, lat, lng) {
  const ms = date instanceof Date ? date.getTime() : Number(date);
  const jd = julianDay(ms);
  const T = julianCentury(jd);
  const declination = sunDeclination(T);
  const eqTimeMin = equationOfTime(T);

  // True solar time in minutes (UTC minutes of day + equation of time + longitude).
  const utcMinutes = (((ms % 86400000) + 86400000) % 86400000) / 60000;
  const trueSolarTime = utcMinutes + eqTimeMin + 4 * lng;
  const hourAngle = trueSolarTime / 4 - 180; // deg; negative before local solar noon

  const latR = lat * DEG2RAD;
  const decR = declination * DEG2RAD;
  const haR = hourAngle * DEG2RAD;

  const sinAlt = clamp(
    Math.sin(latR) * Math.sin(decR) + Math.cos(latR) * Math.cos(decR) * Math.cos(haR),
    -1,
    1,
  );
  const altitude = Math.asin(sinAlt) * RAD2DEG;

  // Azimuth clockwise from north.
  const azimuth = wrap360(
    Math.atan2(
      Math.sin(haR),
      Math.cos(haR) * Math.sin(latR) - Math.tan(decR) * Math.cos(latR),
    ) * RAD2DEG + 180,
  );

  return {
    jd,
    T,
    declination,
    eqTimeMin,
    hourAngle,
    altitude,
    azimuth,
    apparentAltitude: altitude + refractionCorrection(altitude),
  };
}

/* -------------------------------------------------------------------------- */
/* Sunrise / sunset / solar noon                                              */
/* -------------------------------------------------------------------------- */

/**
 * Hour angle (deg, 0..180) at which the Sun's centre reaches `altitudeDeg`.
 * Returns a status instead of NaN when the Sun never reaches that altitude
 * (polar day / polar night).
 * @returns {{status: 'ok'|'always-above'|'always-below', hourAngleDeg: number|null}}
 */
export function hourAngleForAltitude(lat, declDeg, altitudeDeg) {
  const latR = lat * DEG2RAD;
  const decR = declDeg * DEG2RAD;
  const denom = Math.cos(latR) * Math.cos(decR);
  if (Math.abs(denom) < 1e-12) {
    // At the geographic poles the altitude is (almost) constant during the day.
    const alt = lat > 0 ? declDeg : -declDeg;
    return { status: alt > altitudeDeg ? 'always-above' : 'always-below', hourAngleDeg: null };
  }
  const cosH = (Math.sin(altitudeDeg * DEG2RAD) - Math.sin(latR) * Math.sin(decR)) / denom;
  if (cosH > 1) return { status: 'always-below', hourAngleDeg: null };
  if (cosH < -1) return { status: 'always-above', hourAngleDeg: null };
  return { status: 'ok', hourAngleDeg: Math.acos(cosH) * RAD2DEG };
}

const wrapDayMinutes = (minutes) => ((minutes % 1440) + 1440) % 1440;
const utcMinutesOfDay = (ms) => (((ms % 86400000) + 86400000) % 86400000) / 60000;

/**
 * Find the solar noon (Sun crossing the local meridian) closest to the given
 * reference instant, for a longitude. Iterative; returns UTC epoch ms.
 * @param {number} referenceUtcMs
 * @param {number} lng
 * @returns {number}
 */
export function solarNoonUtcMs(referenceUtcMs, lng) {
  let ms = referenceUtcMs;
  for (let i = 0; i < 5; i += 1) {
    const T = julianCentury(julianDay(new Date(ms)));
    const eq = equationOfTime(T);
    // True solar time excess over 12:00, wrapped to [-720, 720) minutes.
    let diff = utcMinutesOfDay(ms) + eq + 4 * lng - 720;
    diff = ((((diff + 720) % 1440) + 1440) % 1440) - 720;
    const next = ms - diff * 60000;
    if (Math.abs(next - ms) < 250) {
      ms = next;
      break;
    }
    ms = next;
  }
  return Math.round(ms);
}

/**
 * Solve for the UTC instant closest to `solarNoonMs` (within ±12 h) when the
 * Sun's centre crosses `targetAltDeg`, rising (sign = -1) or setting (sign = +1).
 * Returns null when the crossing does not occur (polar day / night).
 */
function findEventUtcMs(solarNoonMs, lat, lng, targetAltDeg, sign) {
  const utcDayStartMs = Math.floor(solarNoonMs / 86400000) * 86400000;
  const midT = julianCentury(julianDay(new Date(solarNoonMs)));
  const h0 = hourAngleForAltitude(lat, sunDeclination(midT), targetAltDeg);
  if (h0.status !== 'ok') return null;

  // UTC minutes = 12:00 − 4·H(sign) − equation of time − 4·longitude
  let utcMin = wrapDayMinutes(720 + sign * 4 * h0.hourAngleDeg - equationOfTime(midT) - 4 * lng);
  let ms = utcDayStartMs + utcMin * 60000;

  for (let i = 0; i < 6; i += 1) {
    const T = julianCentury(julianDay(new Date(ms)));
    const h = hourAngleForAltitude(lat, sunDeclination(T), targetAltDeg);
    if (h.status !== 'ok') return null;
    const nextMin = wrapDayMinutes(720 + sign * 4 * h.hourAngleDeg - equationOfTime(T) - 4 * lng);
    const nextMs = utcDayStartMs + nextMin * 60000;
    if (Math.abs(nextMs - ms) < 500) {
      ms = nextMs;
      break;
    }
    ms = nextMs;
  }
  // The wrapped UTC minute may land on the neighbouring UT day: pick the
  // occurrence within ±12 h of solar noon (same solar day).
  while (ms - solarNoonMs > 43200000) ms -= 86400000;
  while (ms - solarNoonMs < -43200000) ms += 86400000;
  return Math.round(ms);
}

/**
 * Parse a local calendar date into { year, month, day }.
 * Accepts 'YYYY-MM-DD', a Date (local fields), or { year, month, day }.
 */
export function parseLocalDate(input) {
  if (typeof input === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
    if (!m) throw new TypeError(`Invalid date string "${input}" — expected YYYY-MM-DD`);
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      throw new RangeError(`Date out of range: "${input}"`);
    }
    return { year, month, day };
  }
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) throw new TypeError('Invalid Date');
    return { year: input.getFullYear(), month: input.getMonth() + 1, day: input.getDate() };
  }
  if (input && typeof input === 'object' && input.year != null) {
    const year = Number(input.year);
    const month = Number(input.month ?? input.m);
    const day = Number(input.day ?? input.d);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
      throw new TypeError('Invalid date object');
    }
    return { year, month, day };
  }
  throw new TypeError('Invalid date input — use "YYYY-MM-DD", a Date, or { year, month, day }');
}

/** Format an instant as 'HH:MM' in a fixed UTC offset (hours, may be fractional). */
export function formatTime(ms, tzOffsetHours = DEFAULT_TZ_OFFSET_HOURS) {
  const shifted = new Date(ms + tzOffsetHours * 3600000);
  return `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

/** Split a duration in minutes into { hours, minutes, totalMinutes } (minutes rounded). */
export function splitDuration(totalMinutes) {
  const rounded = Math.round(totalMinutes);
  return {
    hours: Math.floor(rounded / 60),
    minutes: rounded % 60,
    totalMinutes: rounded,
  };
}

/**
 * Compute the full solar day for a local calendar date and place.
 *
 * @param {string|Date|{year:number,month:number,day:number}} dateInput — local calendar date
 * @param {number} lat — latitude (deg)
 * @param {number} lng — longitude (deg, east positive)
 * @param {number} [tzOffsetHours=9] — fixed UTC offset used for the local date & times
 * @returns {{
 *   date: string, lat: number, lng: number, tzOffsetHours: number,
 *   polarStatus: 'normal'|'polar-day'|'polar-night',
 *   solarNoon: {ms:number, minutesLocal:number, time:string, azimuthDeg:number, altitudeDeg:number, declinationDeg:number},
 *   sunrise: object|null, sunset: object|null,
 *   civilDawn: object|null, civilDusk: object|null,
 *   dayLengthMinutes: number|null
 * }}
 */
export function solarDay(dateInput, lat, lng, tzOffsetHours = DEFAULT_TZ_OFFSET_HOURS) {
  const { year, month, day } = parseLocalDate(dateInput);
  const tz = Number(tzOffsetHours);
  if (!Number.isFinite(tz)) throw new TypeError('tzOffsetHours must be a finite number');
  const dateStr = `${year}-${pad2(month)}-${pad2(day)}`;

  // UTC instant of local 00:00 and local 12:00 for the requested date.
  const localMidnightUtcMs = Date.UTC(year, month - 1, day) - tz * 3600000;
  const localNoonUtcMs = localMidnightUtcMs + 12 * 3600000;

  const noonMs = solarNoonUtcMs(localNoonUtcMs, lng);

  const noonPos = sunPosition(new Date(noonMs), lat, lng);
  const solarNoon = {
    ms: noonMs,
    minutesLocal: (noonMs - localMidnightUtcMs) / 60000,
    time: formatTime(noonMs, tz),
    azimuthDeg: round1(noonPos.azimuth),
    altitudeDeg: round1(noonPos.altitude),
    declinationDeg: round1(noonPos.declination),
  };

  const eventAt = (targetAltDeg, sign) => {
    const ms = findEventUtcMs(noonMs, lat, lng, targetAltDeg, sign);
    if (ms == null) return null;
    const pos = sunPosition(new Date(ms), lat, lng);
    return {
      ms,
      minutesLocal: (ms - localMidnightUtcMs) / 60000,
      time: formatTime(ms, tz),
      azimuthDeg: round1(pos.azimuth),
      altitudeDeg: round1(pos.altitude),
      hourAngleDeg: round1(pos.hourAngle),
    };
  };

  const sunrise = eventAt(SUNRISE_ALTITUDE_DEG, -1);
  const sunset = eventAt(SUNRISE_ALTITUDE_DEG, +1);
  const civilDawn = eventAt(CIVIL_TWILIGHT_ALTITUDE_DEG, -1);
  const civilDusk = eventAt(CIVIL_TWILIGHT_ALTITUDE_DEG, +1);

  let polarStatus = 'normal';
  let dayLengthMinutes = null;
  if (sunrise && sunset) {
    dayLengthMinutes = (sunset.ms - sunrise.ms) / 60000;
  } else if (noonPos.altitude > SUNRISE_ALTITUDE_DEG) {
    polarStatus = 'polar-day';
    dayLengthMinutes = 1440;
  } else {
    polarStatus = 'polar-night';
    dayLengthMinutes = 0;
  }

  return {
    date: dateStr,
    lat,
    lng,
    tzOffsetHours: tz,
    polarStatus,
    solarNoon,
    sunrise,
    sunset,
    civilDawn,
    civilDusk,
    dayLengthMinutes: dayLengthMinutes == null ? null : round1(dayLengthMinutes),
  };
}

/**
 * Find the first instant at or after `startMs` when the Sun's geometric
 * altitude climbs to `targetAltDeg` (linear interpolation between 1-minute
 * samples). Useful for estimating a terrain-delayed sunrise.
 *
 * @returns {number|null} epoch ms, or null if not reached within `maxMinutes`
 */
export function findAltitudeCrossing(lat, lng, startMs, targetAltDeg, options = {}) {
  const stepMin = options.stepMinutes ?? 1;
  const maxMin = options.maxMinutes ?? 240;
  const stepMs = stepMin * 60000;

  let prevMs = startMs;
  let prevAlt = sunPosition(new Date(prevMs), lat, lng).altitude;
  if (prevAlt >= targetAltDeg) return prevMs;

  for (let elapsed = stepMin; elapsed <= maxMin + 1e-9; elapsed += stepMin) {
    const ms = startMs + elapsed * 60000;
    const alt = sunPosition(new Date(ms), lat, lng).altitude;
    if (alt >= targetAltDeg && alt > prevAlt) {
      const frac = (targetAltDeg - prevAlt) / (alt - prevAlt);
      return Math.round(prevMs + frac * stepMs);
    }
    prevMs = ms;
    prevAlt = alt;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Great-circle helpers (rays on the map)                                     */
/* -------------------------------------------------------------------------- */

/**
 * Destination point given start, initial bearing and distance on a sphere.
 * @param {number} lat
 * @param {number} lng
 * @param {number} bearingDeg — clockwise from north
 * @param {number} distanceMeters
 * @param {number} [radiusM=EARTH_RADIUS_M]
 * @returns {{lat: number, lng: number}}
 */
export function destinationPoint(lat, lng, bearingDeg, distanceMeters, radiusM = EARTH_RADIUS_M) {
  const delta = distanceMeters / radiusM;
  const theta = bearingDeg * DEG2RAD;
  const phi1 = lat * DEG2RAD;
  const lambda1 = lng * DEG2RAD;

  const sinPhi2 = clamp(
    Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta),
    -1,
    1,
  );
  const phi2 = Math.asin(sinPhi2);
  const lambda2 =
    lambda1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
      Math.cos(delta) - Math.sin(phi1) * sinPhi2,
    );

  return {
    lat: phi2 * RAD2DEG,
    lng: ((((lambda2 * RAD2DEG + 540) % 360) + 360) % 360) - 180,
  };
}

/**
 * Great-circle distance between two points (metres, haversine).
 */
export function distanceMeters(lat1, lng1, lat2, lng2, radiusM = EARTH_RADIUS_M) {
  const phi1 = lat1 * DEG2RAD;
  const phi2 = lat2 * DEG2RAD;
  const dPhi = (lat2 - lat1) * DEG2RAD;
  const dLambda = (lng2 - lng1) * DEG2RAD;
  const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return 2 * radiusM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

/**
 * Signed angle from `facingDeg` to `targetDeg`, in (-180, 180].
 * Positive = target lies to the right (clockwise) of the facing direction.
 *
 *   azimuthOffset(119, 90)  → +29   (sunrise is 29° right of due east)
 *   azimuthOffset(350, 10)  → -20   (left of facing)
 *   azimuthOffset(180, 0)   → +180
 */
export function azimuthOffset(targetDeg, facingDeg) {
  const raw = (((targetDeg - facingDeg) % 360) + 360) % 360; // [0, 360)
  let offset = raw > 180 ? raw - 360 : raw; // (-180, 180]
  if (offset === 0) offset = 0; // avoid -0
  return offset;
}

/**
 * Points along a great-circle ray from (lat, lng) at a constant bearing.
 * Returns `steps + 1` points including the observer at distance 0.
 * @returns {Array<{lat:number, lng:number, distanceM:number}>}
 */
export function sampleRayPoints(lat, lng, bearingDeg, maxDistanceM, steps = 60, radiusM = EARTH_RADIUS_M) {
  const n = Math.max(1, Math.floor(steps));
  const points = [];
  for (let i = 0; i <= n; i += 1) {
    const d = (maxDistanceM * i) / n;
    if (d === 0) {
      points.push({ lat, lng, distanceM: 0 });
    } else {
      const p = destinationPoint(lat, lng, bearingDeg, d, radiusM);
      points.push({ lat: p.lat, lng: p.lng, distanceM: d });
    }
  }
  return points;
}

/* -------------------------------------------------------------------------- */
/* Horizon obstruction from a terrain elevation profile                       */
/* -------------------------------------------------------------------------- */

/**
 * Evaluate how terrain along a ray obstructs the horizon.
 *
 * For each sample at ground distance d and elevation e (metres above sea
 * level), the apparent height above the observer's eye level is
 *
 *   h_app = e − e_observer − d² · (1 − k) / (2R)
 *
 * and the apparent elevation angle is atan2(h_app, d). The Earth-curvature
 * drop uses the standard refraction factor k = 0.13 (effective radius
 * R / (1 − k)), i.e. the terrain drops 0.87·d²/(2R) below the tangent plane.
 *
 * Note: elevations are ground level from a digital elevation model; buildings,
 * trees and breakwaters are not included.
 *
 * @param {number[]} elevations — DEM elevations (m) along the ray
 * @param {number[]} distances — ground distance from observer (m), same order
 * @param {number} observerElevationM — observer's ground elevation (m)
 * @param {{refractionFactor?: number, earthRadiusM?: number, blockingThresholdDeg?: number}} [options]
 * @returns {{
 *   maxAngleDeg: number, horizonAngleDeg: number, blocking: boolean,
 *   blockingThresholdDeg: number,
 *   blockingDistanceM: number|null, blockingElevationM: number|null,
 *   blockingHeightM: number|null, blockingAngleDeg: number, curvatureDropAtBlockingM: number|null,
 *   maxAnglePoint: {distanceM:number, elevationM:number, angleDeg:number, apparentHeightM:number, curvatureDropM:number}|null,
 *   profile: Array<{distanceM:number, elevationM:number, curvatureDropM:number, apparentHeightM:number, angleDeg:number}>
 * }}
 */
export function computeHorizonObstruction(elevations, distances, observerElevationM, options = {}) {
  const k = options.refractionFactor ?? REFRACTION_FACTOR_K;
  const R = options.earthRadiusM ?? EARTH_RADIUS_M;
  const threshold = options.blockingThresholdDeg ?? 0.5;

  const n = Math.min(elevations?.length ?? 0, distances?.length ?? 0);
  const profile = [];
  let maxAngleDeg = -Infinity;
  let maxIdx = -1;

  for (let i = 0; i < n; i += 1) {
    const d = distances[i];
    const e = elevations[i];
    if (!Number.isFinite(d) || !Number.isFinite(e) || d <= 0) continue;
    const curvatureDropM = (d * d * (1 - k)) / (2 * R);
    const apparentHeightM = e - observerElevationM - curvatureDropM;
    const angleDeg = Math.atan2(apparentHeightM, d) * RAD2DEG;
    profile.push({
      distanceM: d,
      elevationM: e,
      curvatureDropM,
      apparentHeightM,
      angleDeg,
    });
    if (angleDeg > maxAngleDeg) {
      maxAngleDeg = angleDeg;
      maxIdx = profile.length - 1;
    }
  }

  if (profile.length === 0) {
    return {
      maxAngleDeg: 0,
      horizonAngleDeg: 0,
      blocking: false,
      blockingThresholdDeg: threshold,
      blockingDistanceM: null,
      blockingElevationM: null,
      blockingHeightM: null,
      blockingAngleDeg: 0,
      curvatureDropAtBlockingM: null,
      maxAnglePoint: null,
      profile: [],
    };
  }

  const peak = profile[maxIdx];
  const blocking = maxAngleDeg > threshold;

  return {
    maxAngleDeg: round2(maxAngleDeg),
    horizonAngleDeg: round2(maxAngleDeg),
    blocking,
    blockingThresholdDeg: threshold,
    blockingDistanceM: blocking ? peak.distanceM : null,
    blockingElevationM: blocking ? peak.elevationM : null,
    blockingHeightM: blocking ? round1(peak.elevationM - observerElevationM) : null,
    blockingAngleDeg: blocking ? round2(peak.angleDeg) : 0,
    curvatureDropAtBlockingM: blocking ? round1(peak.curvatureDropM) : null,
    maxAnglePoint: {
      distanceM: peak.distanceM,
      elevationM: peak.elevationM,
      angleDeg: round2(peak.angleDeg),
      apparentHeightM: round1(peak.apparentHeightM),
      curvatureDropM: round1(peak.curvatureDropM),
    },
    profile,
  };
}
