/**
 * elevation.js — Keyless terrain elevation fetcher for the sunrise ray.
 *
 * Uses the public Open-Meteo Elevation API (https://open-meteo.com/en/docs/elevation-api),
 * which serves Copernicus DEM GLO-90 data (~90 m grid) and requires NO API key.
 * The endpoint answers with `Access-Control-Allow-Origin: *`, so it can be
 * called directly from a static page on GitHub Pages.
 *
 * What the DEM does NOT see: individual buildings, pine trees, windbreak
 * forests, breakwaters, seawalls, or the curvature of a cliff face finer than
 * the ~90 m grid. Always cross-check with satellite view.
 *
 * No DOM APIs are used at module level, so this file is importable in Node
 * tests and workers.
 */

export const ELEVATION_ENDPOINT = 'https://api.open-meteo.com/v1/elevation';

/** Open-Meteo accepts at most 100 coordinates per request. */
export const MAX_POINTS_PER_REQUEST = 100;

const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_BATCH_SIZE = MAX_POINTS_PER_REQUEST;

/** In-memory cache: "lat.toFixed(5),lng.toFixed(5)" → elevation (m). */
const elevationCache = new Map();

/** Error thrown for elevation lookup failures, with a machine-readable `code`. */
export class ElevationError extends Error {
  /**
   * @param {string} message
   * @param {'timeout'|'network'|'http'|'invalid'|'unsupported'} code
   */
  constructor(message, code) {
    super(message);
    this.name = 'ElevationError';
    this.code = code;
  }
}

/** Clear the in-memory elevation cache (handy for tests). */
export function clearElevationCache() {
  elevationCache.clear();
}

/** Cache key for a coordinate (≈1 m precision). */
export function elevationCacheKey(point) {
  return `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`;
}

/**
 * Build the Open-Meteo Elevation request URL for a list of points.
 * @param {Array<{lat:number,lng:number}>} points
 */
export function buildElevationUrl(points) {
  const lats = points.map((p) => p.lat.toFixed(5)).join(',');
  const lngs = points.map((p) => p.lng.toFixed(5)).join(',');
  return `${ELEVATION_ENDPOINT}?latitude=${lats}&longitude=${lngs}`;
}

async function requestBatch(url, { fetchImpl, timeoutMs, signal }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    let response;
    try {
      response = await fetchImpl(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
    } catch (err) {
      if (controller.signal.aborted) {
        throw new ElevationError('Elevation request timed out or was cancelled', 'timeout');
      }
      throw new ElevationError(`Network error while fetching elevation: ${err?.message ?? err}`, 'network');
    }

    if (!response.ok) {
      throw new ElevationError(`Elevation service returned HTTP ${response.status}`, 'http');
    }

    let body;
    try {
      body = await response.json();
    } catch {
      throw new ElevationError('Elevation service returned invalid JSON', 'invalid');
    }

    const values = body?.elevation;
    if (!Array.isArray(values) || values.length === 0) {
      throw new ElevationError('Elevation response has no elevation array', 'invalid');
    }
    return values;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Fetch DEM elevations (metres above sea level) for an ordered list of points.
 * Results are cached by coordinate; already-cached points are not re-requested.
 * Requests are split into batches of at most `batchSize` (max 100) points.
 *
 * @param {Array<{lat:number,lng:number}>} points
 * @param {{
 *   fetchImpl?: typeof fetch, timeoutMs?: number, batchSize?: number,
 *   signal?: AbortSignal, useCache?: boolean
 * }} [options]
 * @returns {Promise<number[]>} elevations aligned with `points`
 * @throws {ElevationError}
 */
export async function fetchElevations(points, options = {}) {
  if (!Array.isArray(points)) throw new TypeError('points must be an array');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new ElevationError('fetch is not available in this environment', 'unsupported');
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const batchSize = Math.min(MAX_POINTS_PER_REQUEST, Math.max(1, Math.floor(options.batchSize ?? DEFAULT_BATCH_SIZE)));
  const useCache = options.useCache ?? true;

  const result = new Array(points.length);
  const missing = [];
  points.forEach((point, index) => {
    const key = elevationCacheKey(point);
    if (useCache && elevationCache.has(key)) result[index] = elevationCache.get(key);
    else missing.push(index);
  });

  for (let start = 0; start < missing.length; start += batchSize) {
    const indices = missing.slice(start, start + batchSize);
    const batch = indices.map((i) => points[i]);
    const url = buildElevationUrl(batch);
    const values = await requestBatch(url, { fetchImpl, timeoutMs, signal: options.signal });
    if (values.length !== batch.length) {
      throw new ElevationError(
        `Elevation response count mismatch (expected ${batch.length}, got ${values.length})`,
        'invalid',
      );
    }
    indices.forEach((pointIndex, j) => {
      const elevation = Number(values[j]);
      if (!Number.isFinite(elevation)) {
        throw new ElevationError('Elevation response contained a non-numeric value', 'invalid');
      }
      if (useCache) elevationCache.set(elevationCacheKey(points[pointIndex]), elevation);
      result[pointIndex] = elevation;
    });
  }

  return result;
}
