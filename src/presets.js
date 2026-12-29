/**
 * presets.js — Neutral default location and quick date presets.
 *
 * The tool is location-agnostic: it evaluates whatever coordinate the user
 * picks on the map, types in, drags the pin to, or supplies via geolocation.
 * The default coordinate below is simply a neutral coastal point with an open
 * eastern horizon, so the first load shows a meaningful sunrise ray and
 * solstice fan. It carries no name or branding in the UI.
 */

/**
 * Default observer coordinate and fixed UTC offset (hours) when the URL has no
 * `lat` / `lng` / `tz` parameters.
 * @type {{ lat: number, lng: number, tz: number }}
 */
export const DEFAULT_COORDS = { lat: 37.6905, lng: 129.0351, tz: 9 };

/**
 * Quick date presets. Solstice/equinox dates are KST calendar dates; the
 * approximate instants are noted where the KST date differs from the commonly
 * quoted UTC date.
 *
 *  - 2026 Dec solstice:  ≈ 2026-12-22 05:50 KST (2026-12-21 20:50 UTC) → 2026-12-22
 *  - 2027 March equinox: ≈ 2027-03-21 05:25 KST (2027-03-20 20:25 UTC) → 2027-03-21
 *  - 2027 June solstice: ≈ 2027-06-21 23:00 KST (14:00 UTC) → 2027-06-21
 *  - 2027 Sept equinox:  ≈ 2027-09-23 15:00 KST (06:00 UTC) → 2027-09-23
 *
 * @typedef {{ id: string, date?: string, today?: boolean, label: { ko: string, en: string } }} DatePreset
 * @type {DatePreset[]}
 */
export const DATE_PRESETS = [
  {
    id: 'today',
    today: true,
    label: { ko: '오늘', en: 'Today' },
  },
  {
    id: 'newyear-2027',
    date: '2027-01-01',
    label: { ko: '새해 첫날', en: 'New Year’s Day' },
  },
  {
    id: 'summer-solstice',
    date: '2027-06-21',
    label: { ko: '하지', en: 'Summer solstice' },
  },
  {
    id: 'winter-solstice',
    date: '2026-12-22',
    label: { ko: '동지', en: 'Winter solstice' },
  },
  {
    id: 'spring-equinox',
    date: '2027-03-21',
    label: { ko: '춘분', en: 'Spring equinox' },
  },
  {
    id: 'autumn-equinox',
    date: '2027-09-23',
    label: { ko: '추분', en: 'Autumn equinox' },
  },
];

/**
 * Local calendar date string ('YYYY-MM-DD') for a Date object in device time.
 * @param {Date} [date=new Date()]
 */
export function toLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
