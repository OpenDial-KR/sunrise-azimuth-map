import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildElevationUrl,
  fetchElevations,
  clearElevationCache,
  ElevationError,
  ELEVATION_ENDPOINT,
  MAX_POINTS_PER_REQUEST,
} from '../src/elevation.js';

const jsonResponse = (body, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  json: async () => body,
});

test('buildElevationUrl: comma-separated, 5-decimal coordinates, no API key', () => {
  const url = buildElevationUrl([
    { lat: 37.6905, lng: 129.0351 },
    { lat: 37.6861234, lng: 129.0444444 },
  ]);
  assert.ok(url.startsWith(`${ELEVATION_ENDPOINT}?latitude=`));
  assert.ok(url.includes('latitude=37.69050,37.68612'));
  assert.ok(url.includes('longitude=129.03510,129.04444'));
  assert.ok(!/api[_-]?key/i.test(url), 'no API key in URL');
});

test('fetchElevations: one request for ≤100 points, aligned results', async () => {
  clearElevationCache();
  const points = Array.from({ length: 25 }, (_, i) => ({ lat: 37.69 + i * 0.0001, lng: 129.03 + i * 0.0001 }));
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const count = url.split('latitude=')[1].split('&')[0].split(',').length;
    return jsonResponse({ elevation: Array.from({ length: count }, (_, i) => i * 2) });
  };
  const result = await fetchElevations(points, { fetchImpl });
  assert.equal(calls.length, 1);
  assert.equal(result.length, 25);
  assert.equal(result[0], 0);
  assert.equal(result[24], 48);
});

test('fetchElevations: batches of at most 100 points', async () => {
  clearElevationCache();
  const points = Array.from({ length: 230 }, (_, i) => ({ lat: 37.5 + i * 0.00001, lng: 129 + i * 0.00001 }));
  const batchSizes = [];
  const fetchImpl = async (url) => {
    const count = url.split('latitude=')[1].split('&')[0].split(',').length;
    batchSizes.push(count);
    assert.ok(count <= MAX_POINTS_PER_REQUEST, `batch of ${count} exceeds the API limit`);
    return jsonResponse({ elevation: Array.from({ length: count }, () => 1.5) });
  };
  const result = await fetchElevations(points, { fetchImpl });
  assert.deepEqual(batchSizes, [100, 100, 30]);
  assert.equal(result.length, 230);
  assert.ok(result.every((v) => v === 1.5));
});

test('fetchElevations: cached coordinates are not requested again', async () => {
  clearElevationCache();
  const points = [
    { lat: 37.6905, lng: 129.0351 },
    { lat: 37.6915, lng: 129.0361 },
  ];
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    const count = url.split('latitude=')[1].split('&')[0].split(',').length;
    return jsonResponse({ elevation: Array.from({ length: count }, () => 7) });
  };
  await fetchElevations(points, { fetchImpl });
  assert.equal(calls, 1);

  // Second call: one cached point + one new point → a single new request.
  const second = await fetchElevations([points[0], { lat: 37.6999, lng: 129.0499 }], { fetchImpl });
  assert.equal(calls, 2);
  assert.equal(second[0], 7);

  // Third call: everything cached → no network at all.
  const third = await fetchElevations(points, { fetchImpl });
  assert.equal(calls, 2);
  assert.deepEqual(third, [7, 7]);
});

test('fetchElevations: HTTP errors raise ElevationError with code "http"', async () => {
  clearElevationCache();
  const fetchImpl = async () => jsonResponse({}, { ok: false, status: 429 });
  await assert.rejects(
    fetchElevations([{ lat: 1.00001, lng: 2.00001 }], { fetchImpl }),
    (err) => err instanceof ElevationError && err.code === 'http' && /429/.test(err.message),
  );
});

test('fetchElevations: network errors raise ElevationError with code "network"', async () => {
  clearElevationCache();
  const fetchImpl = async () => {
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(
    fetchElevations([{ lat: 1.00002, lng: 2.00002 }], { fetchImpl }),
    (err) => err instanceof ElevationError && err.code === 'network',
  );
});

test('fetchElevations: invalid payloads raise ElevationError with code "invalid"', async () => {
  clearElevationCache();
  await assert.rejects(
    fetchElevations([{ lat: 3.00001, lng: 4.00001 }], { fetchImpl: async () => jsonResponse({ nope: true }) }),
    (err) => err instanceof ElevationError && err.code === 'invalid',
  );
  await assert.rejects(
    fetchElevations([{ lat: 3.00002, lng: 4.00002 }], { fetchImpl: async () => jsonResponse({ elevation: ['x'] }) }),
    (err) => err instanceof ElevationError && err.code === 'invalid',
  );
  await assert.rejects(
    fetchElevations([{ lat: 3.00003, lng: 4.00003 }], { fetchImpl: async () => jsonResponse({ elevation: [1, 2] }) }),
    (err) => err instanceof ElevationError && err.code === 'invalid',
  );
});

test('fetchElevations: honours an already-aborted AbortSignal', async () => {
  clearElevationCache();
  const controller = new AbortController();
  controller.abort();
  let called = false;
  const fetchImpl = async (url, { signal }) => {
    called = true;
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return jsonResponse({ elevation: [0] });
  };
  await assert.rejects(
    fetchElevations([{ lat: 5.00001, lng: 6.00001 }], { fetchImpl, signal: controller.signal }),
    (err) => err instanceof ElevationError && err.code === 'timeout',
  );
  assert.equal(called, true);
});

test('fetchElevations: times out cleanly', async () => {
  clearElevationCache();
  const fetchImpl = (url, { signal }) =>
    new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    });
  await assert.rejects(
    fetchElevations([{ lat: 7.00001, lng: 8.00001 }], { fetchImpl, timeoutMs: 30 }),
    (err) => err instanceof ElevationError && err.code === 'timeout',
  );
});
