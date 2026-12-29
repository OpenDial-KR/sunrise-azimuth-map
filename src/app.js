/**
 * app.js — Sunrise Azimuth Map UI controller.
 *
 * Zero build step: this file is loaded as an ES module directly by index.html.
 * Leaflet (window.L) is loaded from a pinned CDN <script> before this module.
 */

import {
  solarDay,
  destinationPoint,
  azimuthOffset,
  sampleRayPoints,
  computeHorizonObstruction,
  findAltitudeCrossing,
  formatTime,
  splitDuration,
  SUNRISE_ALTITUDE_DEG,
  sunDeclination,
  julianDay,
  julianCentury,
} from './solar.js';
import { DEFAULT_COORDS, DATE_PRESETS, toLocalDateString } from './presets.js';
import { fetchElevations, ElevationError } from './elevation.js';

const L = window.L;

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

const RAY_LENGTHS = [500, 2000, 10000, 30000];
const DEFAULT_LEN = 10000;
const DEFAULT_DATE = '2027-01-01';
const DEFAULT_FACING = 90;
const DEFAULT_TZ = DEFAULT_COORDS.tz;
const TERRAIN_STEPS = 60;
const PROFILE_CACHE_PREFIX = 'sunrise-azimuth-map:profile:v1:';
const PROFILE_CACHE_TTL_MS = 14 * 24 * 3600 * 1000;
const TERRAIN_BLOCKING_THRESHOLD_DEG = 0.5;
const FACING_VIEW_HALF_ANGLE_DEG = 30;

const COLORS = {
  sunrise: '#ff8a3d',
  sunset: '#8f7dff',
  facing: '#38bdf8',
  fanStroke: '#ffb066',
  fanFill: '#ff9d4d',
};

const TILES = {
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: {
      maxZoom: 19,
      maxNativeZoom: 18,
      attribution:
        'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    },
  },
  osm: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    },
  },
};

const TZ_OPTIONS = [
  { value: 9, ko: 'UTC+9 · 한국 (KST)', en: 'UTC+9 · Korea (KST)' },
  { value: 8, ko: 'UTC+8 · 중국·대만·서호주', en: 'UTC+8 · China · Taiwan · W. Australia' },
  { value: 10, ko: 'UTC+10 · 시드니·동호주 (DST 미반영)', en: 'UTC+10 · Sydney · E. Australia (no DST)' },
  { value: 7, ko: 'UTC+7 · 방콕·자카르타', en: 'UTC+7 · Bangkok · Jakarta' },
  { value: 1, ko: 'UTC+1 · 파리·베를린 (겨울)', en: 'UTC+1 · Paris · Berlin (winter)' },
  { value: 0, ko: 'UTC+0 · 런던·UTC', en: 'UTC+0 · London · UTC' },
  { value: -5, ko: 'UTC−5 · 뉴욕 (겨울)', en: 'UTC−5 · New York (winter)' },
  { value: -8, ko: 'UTC−8 · 로스앤젤레스 (겨울)', en: 'UTC−8 · Los Angeles (winter)' },
  { value: -10, ko: 'UTC−10 · 하와이', en: 'UTC−10 · Hawaii' },
  { value: 5.5, ko: 'UTC+5:30 · 인도', en: 'UTC+5:30 · India' },
];

/* -------------------------------------------------------------------------- */
/* i18n                                                                       */
/* -------------------------------------------------------------------------- */

const I18N = {
  ko: {
    docTitle: '일출·일몰 방위각 지도 — Sunrise Azimuth Map',
    appTitle: '일출·일몰 방위각 지도',
    tagline: '위치·날짜를 찍고 일출 방위각과 지형 가림을 확인하세요',
    sectionLocation: '위치',
    latLabel: '위도',
    lngLabel: '경도',
    geoBtn: '내 위치',
    geoLoading: '위치 확인 중…',
    geoOk: '현재 위치로 옮겼어요.',
    geoError: '위치를 가져올 수 없어요. 브라우저 위치 권한을 확인해 주세요.',
    geoUnsupported: '이 브라우저는 위치 정보를 지원하지 않아요.',
    locHint: '지도를 클릭하거나 핀을 끌어 옮겨요.',
    sectionDate: '날짜·시간대',
    dateLabel: '날짜',
    tzLabel: '시간대',
    tzNote: '시간대는 고정 UTC 오프셋이에요. 일광절약시간(DST)은 자동 반영하지 않아요.',
    todayLabel: '오늘',
    sectionSummary: '태양 정보',
    cardSunrise: '일출',
    cardSunset: '일몰',
    cardNoon: '태양 정오(남중)',
    cardTwilight: '시민박명',
    cardTwilightDawn: '새벽',
    cardTwilightDusk: '저녁',
    cardTwilightNote: '태양 고도 −6° 기준',
    azLabel: '방위각',
    altLabel: '고도',
    dayLengthLabel: '낮 길이',
    durationHM: '{h}시간 {m}분',
    polarDay: '극지 백야 — 이 날은 해가 지지 않아 일출·일몰이 없어요.',
    polarNight: '극지 야간 — 이 날은 해가 뜨지 않아 일출·일몰이 없어요.',
    polarNightCivil: ' 다만 시민박명은 있어요.',
    polarDayShort: '해가 지지 않아요 (백야)',
    polarNightShort: '해가 뜨지 않아요 (극야)',
    placeSelected: '선택한 위치',
    coordsFmt: '{lat}°, {lng}°',
    sectionFacing: '창문·카메라 방향 비교',
    facingLabel: '정면 방위각',
    facingSliderAria: '정면 방위각 (정북 0°, 시계 방향)',
    facingSliderHint: '창문·베란다·카메라가 바라보는 방향(정북=0°, 시계 방향)을 맞춰 보세요.',
    facingSunriseTitle: '일출 방위',
    facingSunsetTitle: '일몰 방위',
    facingAheadBadge: '정면',
    facingRightBadge: '오른쪽 +{deg}°',
    facingLeftBadge: '왼쪽 {deg}°',
    facingAheadText: '정면과 거의 일치해요.',
    facingRightText: '정면({facing})에서 오른쪽으로 {deg}° 벗어나 있어요.',
    facingLeftText: '정면({facing})에서 왼쪽으로 {deg}° 벗어나 있어요.',
    facingWithin: '정면 시야각(±{half}°) 안에 드는 방향이에요.',
    facingOff: '정면 시야각(±{half}°) 밖이에요 — 고개를 돌리거나 자리를 옮겨야 보여요.',
    facingNote: '0°가 정면, +는 오른쪽(시계 방향), −는 왼쪽이에요. 창문 가로 시야각(보통 ±30~60°)과 견줘 보세요.',
    facingDisabled: '스위치를 켜면 정면 방위각 화살표와 일출·일몰 방위와의 치우침 각도를 계산해요.',
    facingNoEvent: '이 날은 일출·일몰이 없어 비교할 방위가 없어요.',
    sectionLayers: '지도 표시',
    tileSat: '위성 지도',
    tileOsm: '일반 지도',
    fanToggle: '하지↔동지 일출 방위각 부채꼴',
    rayLenLabel: '방위선 길이',
    legendSunrise: '일출 방위선',
    legendSunset: '일몰 방위선',
    legendFan: '하지↔동지 일출 범위',
    legendFacing: '창문·카메라 정면',
    sectionTerrain: '지형 단면·가림 확인',
    terrainAxisCaption: 'X축: 일출 방위선 거리 · Y축: 눈높이 기준 겉보기 높이(m, 곡률 보정)',
    terrainDemNote:
      'DEM 해상도 약 90 m — 개별 건물·소나무·방파제·방풍림은 잡히지 않아요. 위성 지도에서 꼭 교차 확인하세요. 관측점은 지면(DEM) 기준이에요.',
    terrainStatusLoading: '일출 방위선을 따라 지형 고도를 불러오는 중…',
    terrainStatusReady: '일출 방위선 {n}개 지점 단면 분석 완료 (DEM 약 90 m)',
    terrainStatusError: '지형 데이터를 불러오지 못했어요 (오프라인 또는 호출 한도). 잠시 뒤 다시 시도해 주세요.',
    terrainStatusNoSunrise: '이 날·이 위치에는 일출이 없어 지형 단면을 계산하지 않아요.',
    terrainRetry: '다시 불러오기',
    terrainClear: 'DEM상 뚜렷한 가림이 없어요 (최대 지형 고도각 {angle}°). 방위선 방향으로 지평선이 트여 있을 가능성이 높아요.',
    terrainBlocked: '⚠ {dist} 지점의 지형(해발 {elev} m)이 고도각 +{angle}°로 일출을 가릴 수 있어요.',
    terrainDelay: '지형 가림을 반영하면 일출이 약 {min}분 늦게 보일 수 있어요 (약 {time}).',
    terrainMaxAngle: '최대 지형 고도각',
    terrainObsElev: '관측점 해발 (DEM)',
    terrainPeakDist: '가림 지점 거리',
    terrainPeakElev: '가림 지점 해발',
    terrainCurvature: '가림 지점 곡률 보정',
    terrainPeakTag: '가림',
    terrainThresholdNote: '가림 판정: 고도각 +{threshold}° 초과',
    copyLink: '링크 복사',
    copied: '링크를 복사했어요',
    copyFail: '링크를 복사하지 못했어요 — 주소창의 URL을 복사해 주세요.',
    repoLink: 'GitHub 소스',
    footerNote:
      '천문 계산: NOAA Solar Calculator 식 · 지형: Open-Meteo Elevation (Copernicus DEM 약 90 m) · 지도: Esri World Imagery / OpenStreetMap · MIT License',
    mapLoadError: '지도 라이브러리(Leaflet)를 불러오지 못했어요. 네트워크를 확인한 뒤 새로고침해 주세요.',
    compass: ['북', '북동', '동', '남동', '남', '남서', '서', '북서'],
    compassCode: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
    fanJune: '6월 하지 일출 {az}°',
    fanDec: '12월 동지 일출 {az}°',
    facingShort: '정면',
    weekday: ['일', '월', '화', '수', '목', '금', '토'],
  },
  en: {
    docTitle: 'Sunrise & Sunset Azimuth Map',
    appTitle: 'Sunrise & Sunset Azimuth Map',
    tagline: 'Pick a place and date to check sunrise azimuth and terrain obstruction',
    sectionLocation: 'Location',
    latLabel: 'Latitude',
    lngLabel: 'Longitude',
    geoBtn: 'My location',
    geoLoading: 'Locating…',
    geoOk: 'Moved to your current location.',
    geoError: 'Could not get your location. Check the browser’s location permission.',
    geoUnsupported: 'This browser does not support geolocation.',
    locHint: 'Click the map or drag the pin to move the observer.',
    sectionDate: 'Date & time zone',
    dateLabel: 'Date',
    tzLabel: 'Time zone',
    tzNote: 'Time zones are fixed UTC offsets. Daylight saving time (DST) is not applied automatically.',
    todayLabel: 'Today',
    sectionSummary: 'Sun summary',
    cardSunrise: 'Sunrise',
    cardSunset: 'Sunset',
    cardNoon: 'Solar noon',
    cardTwilight: 'Civil twilight',
    cardTwilightDawn: 'Dawn',
    cardTwilightDusk: 'Dusk',
    cardTwilightNote: 'sun altitude −6°',
    azLabel: 'Azimuth',
    altLabel: 'Altitude',
    dayLengthLabel: 'Day length',
    durationHM: '{h} h {m} min',
    polarDay: 'Polar day — the sun does not set on this date, so there is no sunrise or sunset.',
    polarNight: 'Polar night — the sun does not rise on this date, so there is no sunrise or sunset.',
    polarNightCivil: ' Civil twilight still occurs.',
    polarDayShort: 'Sun does not set (polar day)',
    polarNightShort: 'Sun does not rise (polar night)',
    placeSelected: 'Selected location',
    coordsFmt: '{lat}°, {lng}°',
    sectionFacing: 'Window / camera facing',
    facingLabel: 'Facing azimuth',
    facingSliderAria: 'Facing azimuth (0° = north, clockwise)',
    facingSliderHint: 'Set the direction your window, balcony or camera faces (0° = north, clockwise).',
    facingSunriseTitle: 'Sunrise azimuth',
    facingSunsetTitle: 'Sunset azimuth',
    facingAheadBadge: 'Dead ahead',
    facingRightBadge: 'Right +{deg}°',
    facingLeftBadge: 'Left {deg}°',
    facingAheadText: 'Almost straight ahead.',
    facingRightText: '{deg}° to the right of facing {facing}.',
    facingLeftText: '{deg}° to the left of facing {facing}.',
    facingWithin: 'Within a ±{half}° frontal field of view.',
    facingOff: 'Outside a ±{half}° frontal field of view — you would need to turn or move.',
    facingNote: '0° is straight ahead, + is to the right (clockwise), − to the left. Compare with your window’s horizontal field of view (often ±30–60°).',
    facingDisabled: 'Turn the switch on to draw the facing arrow and compute its offset from sunrise and sunset.',
    facingNoEvent: 'No sunrise or sunset on this date, so there is nothing to compare.',
    sectionLayers: 'Map layers',
    tileSat: 'Satellite',
    tileOsm: 'Street map',
    fanToggle: 'Solstice sunrise fan (Jun ↔ Dec)',
    rayLenLabel: 'Ray length',
    legendSunrise: 'Sunrise ray',
    legendSunset: 'Sunset ray',
    legendFan: 'Solstice sunrise sweep',
    legendFacing: 'Window / camera facing',
    sectionTerrain: 'Terrain profile & obstruction',
    terrainAxisCaption: 'X: distance along the sunrise ray · Y: apparent height above eye level (m, curvature-adjusted)',
    terrainDemNote:
      'DEM resolution ≈ 90 m — individual buildings, pine trees, breakwaters and windbreak forests are not captured. Cross-check with satellite view. Observer height is ground level (DEM).',
    terrainStatusLoading: 'Loading terrain elevations along the sunrise ray…',
    terrainStatusReady: 'Terrain profile ready — {n} sample points (DEM ≈ 90 m)',
    terrainStatusError: 'Could not load elevation data (offline or rate-limited). Try again in a moment.',
    terrainStatusNoSunrise: 'There is no sunrise for this date and place, so no terrain profile is computed.',
    terrainRetry: 'Retry',
    terrainClear: 'No clear obstruction in the DEM (max terrain angle {angle}°). The horizon along this ray is likely open.',
    terrainBlocked: '⚠ Terrain at {dist} (elevation {elev} m) rises to +{angle}° and may block sunrise.',
    terrainDelay: 'Accounting for terrain, sunrise may appear about {min} min later (around {time}).',
    terrainMaxAngle: 'Max terrain angle',
    terrainObsElev: 'Observer elevation (DEM)',
    terrainPeakDist: 'Blocking distance',
    terrainPeakElev: 'Blocking elevation',
    terrainCurvature: 'Curvature drop at ridge',
    terrainPeakTag: 'Blocked',
    terrainThresholdNote: 'Blocking threshold: angle above +{threshold}°',
    copyLink: 'Copy link',
    copied: 'Link copied',
    copyFail: 'Could not copy — please copy the URL from the address bar.',
    repoLink: 'Source on GitHub',
    footerNote:
      'Astronomy: NOAA Solar Calculator equations · Terrain: Open-Meteo Elevation (Copernicus DEM ≈ 90 m) · Maps: Esri World Imagery / OpenStreetMap · MIT License',
    mapLoadError: 'Could not load the map library (Leaflet). Check your network and reload.',
    compass: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
    compassCode: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
    fanJune: 'Jun solstice sunrise {az}°',
    fanDec: 'Dec solstice sunrise {az}°',
    facingShort: 'Facing',
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  },
};

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

const $ = (id) => document.getElementById(id);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round5 = (v) => Math.round(v * 1e5) / 1e5;
const normalizeLng = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;
const pad2 = (n) => String(n).padStart(2, '0');

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function t(key, vars) {
  const dict = I18N[state.lang] ?? I18N.ko;
  const fallback = I18N.ko[key];
  let str = dict[key] ?? fallback ?? key;
  if (typeof str !== 'string') return str;
  if (vars) {
    str = str.replace(/\{(\w+)\}/g, (_, name) => (vars[name] != null ? String(vars[name]) : ''));
  }
  return str;
}

function compassName(deg) {
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return { name: t('compass')[idx], code: t('compassCode')[idx] };
}

/** e.g. "남동(SE) 119.0°" (ko) or "SE 119.0°" (en) */
function azText(az) {
  const { name, code } = compassName(az);
  return state.lang === 'ko' ? `${name}(${code}) ${az.toFixed(1)}°` : `${code} ${az.toFixed(1)}°`;
}

/** e.g. "동(E)" or "E" */
function compassLabel(deg) {
  const { name, code } = compassName(deg);
  return state.lang === 'ko' ? `${name}(${code})` : code;
}

function fmtDist(meters) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 2 : 1)} km`;
}

function fmtSignedDeg(deg) {
  if (Math.abs(deg) < 0.005) return '0.0°';
  return `${deg > 0 ? '+' : '−'}${Math.abs(deg).toFixed(2)}°`;
}

function fmtOffset(offsetHours) {
  const sign = offsetHours < 0 ? '−' : '+';
  const abs = Math.abs(offsetHours);
  const h = Math.floor(abs);
  const m = Math.round((abs - h) * 60);
  return `UTC${sign}${h}${m ? `:${pad2(m)}` : ''}`;
}

function weekdayLabel(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const names = t('weekday');
  return state.lang === 'ko' ? `${names[wd]}요일` : names[wd];
}

function isValidDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function durationText(minutes) {
  const { hours, minutes: mins } = splitDuration(minutes);
  return t('durationHM', { h: hours, m: mins });
}

/* -------------------------------------------------------------------------- */
/* State & URL                                                                */
/* -------------------------------------------------------------------------- */

function readStateFromUrl() {
  const s = {
    lat: DEFAULT_COORDS.lat,
    lng: DEFAULT_COORDS.lng,
    date: DEFAULT_DATE,
    tz: DEFAULT_TZ,
    len: DEFAULT_LEN,
    facing: DEFAULT_FACING,
    facingOn: true,
    fan: true,
    tile: 'satellite',
    lang: 'ko',
  };

  let params;
  try {
    params = new URLSearchParams(window.location.search);
  } catch {
    return s;
  }
  const num = (key) => {
    const raw = params.get(key);
    if (raw == null || raw === '') return null;
    const v = Number(raw);
    return Number.isFinite(v) ? v : null;
  };

  const lat = num('lat');
  const lng = num('lng');
  if (lat != null && lng != null && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
    s.lat = round5(lat);
    s.lng = round5(lng);
  }
  const date = params.get('date');
  if (date && isValidDateString(date)) s.date = date;
  const tz = num('tz');
  if (tz != null && tz >= -12 && tz <= 14) s.tz = tz;
  const len = num('len');
  if (len != null && RAY_LENGTHS.includes(len)) s.len = len;
  const facing = num('facing');
  if (facing != null) s.facing = ((Math.round(facing) % 360) + 360) % 360;
  if (params.get('facingOn') === '0') s.facingOn = false;
  if (params.get('fan') === '0') s.fan = false;
  if (params.get('tile') === 'osm') s.tile = 'osm';
  if (params.get('lang') === 'en') s.lang = 'en';

  return s;
}

function buildShareUrl() {
  const params = new URLSearchParams();
  params.set('lat', state.lat.toFixed(5));
  params.set('lng', state.lng.toFixed(5));
  params.set('date', state.date);
  if (state.tz !== DEFAULT_TZ) params.set('tz', String(state.tz));
  if (state.len !== DEFAULT_LEN) params.set('len', String(state.len));
  params.set('facing', String(state.facing));
  if (!state.facingOn) params.set('facingOn', '0');
  if (!state.fan) params.set('fan', '0');
  if (state.tile !== 'satellite') params.set('tile', state.tile);
  params.set('lang', state.lang);
  return `${window.location.pathname}?${params.toString()}`;
}

function syncUrl() {
  try {
    const url = buildShareUrl();
    window.history.replaceState(null, '', url);
  } catch {
    /* file:// or sandboxed context — ignore */
  }
}

const state = readStateFromUrl();

/* -------------------------------------------------------------------------- */
/* DOM references                                                             */
/* -------------------------------------------------------------------------- */

const dom = {
  langKo: $('lang-ko'),
  langEn: $('lang-en'),
  latInput: $('lat-input'),
  lngInput: $('lng-input'),
  geoBtn: $('geo-btn'),
  geoStatus: $('geo-status'),
  dateInput: $('date-input'),
  tzSelect: $('tz-select'),
  datePresets: $('date-presets'),
  summaryDate: $('summary-date'),
  summaryPlace: $('summary-place'),
  summaryCards: $('summary-cards'),
  polarNotice: $('polar-notice'),
  facingToggle: $('facing-toggle'),
  facingControls: $('facing-controls'),
  facingValue: $('facing-value'),
  facingSlider: $('facing-slider'),
  facingResults: $('facing-results'),
  tileSatellite: $('tile-satellite'),
  tileOsm: $('tile-osm'),
  fanToggle: $('fan-toggle'),
  lenSelect: $('len-select'),
  terrainStatus: $('terrain-status'),
  profileCanvas: $('profile-canvas'),
  terrainDetails: $('terrain-details'),
  terrainMessage: $('terrain-message'),
  terrainRetry: $('terrain-retry'),
  copyLink: $('copy-link'),
  repoLink: $('repo-link'),
  toast: $('toast'),
  mapEl: $('map'),
  mapWrap: $('map-wrap'),
};

/* -------------------------------------------------------------------------- */
/* Leaflet map & overlays                                                     */
/* -------------------------------------------------------------------------- */

let map = null;
let tileLayers = null;
let activeTileName = null;
let observerMarker = null;
let overlay = null;

function zoomForLength(len, lat) {
  const width = map ? map.getSize().x : 700;
  const targetPx = clamp(width * 0.85, 240, 520);
  const res = len / targetPx; // metres per pixel
  const latScale = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
  const z = Math.log2((156543.03392 * latScale) / res);
  return clamp(Math.round(z), 3, 18);
}

function observerIcon() {
  return L.divIcon({
    className: 'observer-icon',
    html: '<div class="observer-dot" title="Observer"></div>',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function initMap() {
  if (!L) {
    dom.mapEl.innerHTML = `<p class="noscript">${escapeHtml(t('mapLoadError'))}</p>`;
    return;
  }
  map = L.map('map', {
    zoomControl: true,
    minZoom: 2,
    maxZoom: 19,
    zoomSnap: 1,
    worldCopyJump: false,
    attributionControl: true,
  });
  map.setView([state.lat, state.lng], zoomForLength(state.len, state.lat));

  tileLayers = {
    satellite: L.tileLayer(TILES.satellite.url, TILES.satellite.options),
    osm: L.tileLayer(TILES.osm.url, TILES.osm.options),
  };
  activeTileName = state.tile;
  tileLayers[activeTileName].addTo(map);

  overlay = {
    fan: L.layerGroup().addTo(map),
    sunrise: L.layerGroup().addTo(map),
    sunset: L.layerGroup().addTo(map),
    facing: L.layerGroup().addTo(map),
  };

  observerMarker = L.marker([state.lat, state.lng], {
    draggable: true,
    icon: observerIcon(),
    keyboard: false,
    zIndexOffset: 1000,
    title: 'Observer',
  }).addTo(map);

  observerMarker.on('dragend', () => {
    const p = observerMarker.getLatLng();
    setObserver(p.lat, p.lng);
  });

  map.on('click', (e) => {
    setObserver(e.latlng.lat, e.latlng.lng);
  });

  // Leaflet needs a nudge after the grid layout settles.
  setTimeout(() => map && map.invalidateSize(), 50);
}

function setTile(name) {
  if (!map || !tileLayers || name === activeTileName) return;
  tileLayers[activeTileName].remove();
  activeTileName = name;
  tileLayers[name].addTo(map);
  state.tile = name;
}

function labelMarker(lat, lng, text, cls) {
  return L.marker([lat, lng], {
    icon: L.divIcon({
      className: 'ray-label-wrap',
      html: `<div class="ray-label ${cls}">${escapeHtml(text)}</div>`,
      iconSize: [0, 0],
    }),
    interactive: false,
    keyboard: false,
  });
}

function addRay(group, cls, bearingDeg, text, weight, { dashed = false } = {}) {
  const lat = state.lat;
  const lng = state.lng;
  const len = state.len;
  const origin = [lat, lng];
  const end = destinationPoint(lat, lng, bearingDeg, len);
  const color = COLORS[cls];

  const line = L.polyline([origin, [end.lat, end.lng]], {
    color,
    weight,
    opacity: 0.95,
    lineCap: 'round',
    dashArray: dashed ? '12 9' : null,
  });
  line.addTo(group);

  // Arrowhead triangle at the tip.
  const headLen = len * 0.085;
  const halfW = Math.max(len * 0.032, headLen * 0.32);
  const base = destinationPoint(lat, lng, bearingDeg, Math.max(len - headLen, len * 0.5));
  const left = destinationPoint(base.lat, base.lng, bearingDeg - 90, halfW);
  const right = destinationPoint(base.lat, base.lng, bearingDeg + 90, halfW);
  L.polygon(
    [
      [end.lat, end.lng],
      [left.lat, left.lng],
      [right.lat, right.lng],
    ],
    { color, weight: 0, fillColor: color, fillOpacity: 0.95, interactive: false },
  ).addTo(group);

  labelMarker(end.lat, end.lng, text, cls).addTo(group);
}

/**
 * KST calendar date of the December solstice for a year: whichever of Dec 21 / Dec 22
 * sits closer to the declination minimum (e.g. 2026-12-22 05:50 KST → 2026-12-22).
 */
function decemberSolsticeDate(year) {
  const decAt = (ms) => sunDeclination(julianCentury(julianDay(ms)));
  const dec21 = decAt(Date.UTC(year, 11, 21, 3)); // Dec 21 12:00 KST
  const dec22 = decAt(Date.UTC(year, 11, 22, 3)); // Dec 22 12:00 KST
  return dec21 <= dec22 ? `${year}-12-21` : `${year}-12-22`;
}

/** June & December solstice sunrise azimuths for the selected year/location. */
function solsticeAzimuths(solar) {
  const year = Number(solar.date.slice(0, 4));
  try {
    const june = solarDay(`${year}-06-21`, state.lat, state.lng, state.tz).sunrise;
    const dec = solarDay(decemberSolsticeDate(year), state.lat, state.lng, state.tz).sunrise;
    if (!june || !dec) return null;
    const span = azimuthOffset(dec.azimuthDeg, june.azimuthDeg); // signed: June → Dec
    if (!(span > 0) || span > 180) return null;
    return { juneAz: june.azimuthDeg, decAz: dec.azimuthDeg, span };
  } catch {
    return null;
  }
}

function renderOverlays(solar) {
  if (!map || !overlay) return;
  Object.values(overlay).forEach((group) => group.clearLayers());

  const origin = [state.lat, state.lng];
  const len = state.len;

  // --- Solstice sunrise fan (translucent wedge) -------------------------
  if (state.fan) {
    const fan = solsticeAzimuths(solar);
    if (fan) {
      const steps = 28;
      const arc = [];
      for (let i = 0; i <= steps; i += 1) {
        const az = fan.juneAz + (fan.span * i) / steps;
        const p = destinationPoint(state.lat, state.lng, az, len);
        arc.push([p.lat, p.lng]);
      }
      L.polygon([origin, ...arc], {
        stroke: false,
        fillColor: COLORS.fanFill,
        fillOpacity: 0.15,
        interactive: false,
      }).addTo(overlay.fan);

      // Dashed boundary lines for both solstice sunrises.
      [fan.juneAz, fan.decAz].forEach((az) => {
        const p = destinationPoint(state.lat, state.lng, az, len);
        L.polyline([origin, [p.lat, p.lng]], {
          color: COLORS.fanStroke,
          weight: 1.5,
          opacity: 0.75,
          dashArray: '5 7',
          interactive: false,
        }).addTo(overlay.fan);
      });

      const mid = destinationPoint(state.lat, state.lng, fan.juneAz, len * 0.62);
      labelMarker(mid.lat, mid.lng, t('fanJune', { az: fan.juneAz.toFixed(1) }), 'solstice').addTo(overlay.fan);
      const mid2 = destinationPoint(state.lat, state.lng, fan.decAz, len * 0.62);
      labelMarker(mid2.lat, mid2.lng, t('fanDec', { az: fan.decAz.toFixed(1) }), 'solstice').addTo(overlay.fan);
    }
  }

  // --- Sunrise & sunset rays ---------------------------------------------
  if (solar.sunrise) {
    const az = solar.sunrise.azimuthDeg;
    addRay(overlay.sunrise, 'sunrise', az, `${t('cardSunrise')} ${az.toFixed(1)}° · ${solar.sunrise.time}`, 5);
  }
  if (solar.sunset) {
    const az = solar.sunset.azimuthDeg;
    addRay(overlay.sunset, 'sunset', az, `${t('cardSunset')} ${az.toFixed(1)}° · ${solar.sunset.time}`, 4.5);
  }

  // --- Facing arrow --------------------------------------------------------
  if (state.facingOn) {
    addRay(
      overlay.facing,
      'facing',
      state.facing,
      `${t('facingShort')} ${state.facing}° · ${compassLabel(state.facing)}`,
      4,
      { dashed: true },
    );
  }

  if (observerMarker) observerMarker.setLatLng(origin);
}

/* -------------------------------------------------------------------------- */
/* Summary, facing, terrain UI                                                */
/* -------------------------------------------------------------------------- */

let currentSolar = null;

function renderSummary(solar) {
  dom.summaryDate.textContent = `${solar.date} (${weekdayLabel(solar.date)})`;
  dom.summaryPlace.textContent = `${t('placeSelected')} · ${t('coordsFmt', {
    lat: state.lat.toFixed(4),
    lng: state.lng.toFixed(4),
  })}`;

  const cards = [];

  // Sunrise
  if (solar.sunrise) {
    cards.push(`<div class="stat sunrise">
      <div class="stat-head"><span aria-hidden="true">🌅</span><span>${escapeHtml(t('cardSunrise'))}</span></div>
      <div class="stat-time">${solar.sunrise.time}</div>
      <div class="stat-sub">${escapeHtml(t('azLabel'))} <strong>${escapeHtml(azText(solar.sunrise.azimuthDeg))}</strong></div>
    </div>`);
  } else {
    const short = solar.polarStatus === 'polar-day' ? t('polarDayShort') : t('polarNightShort');
    cards.push(`<div class="stat sunrise">
      <div class="stat-head"><span aria-hidden="true">🌅</span><span>${escapeHtml(t('cardSunrise'))}</span></div>
      <div class="stat-time">—</div>
      <div class="stat-sub">${escapeHtml(short)}</div>
    </div>`);
  }

  // Sunset
  if (solar.sunset) {
    cards.push(`<div class="stat sunset">
      <div class="stat-head"><span aria-hidden="true">🌇</span><span>${escapeHtml(t('cardSunset'))}</span></div>
      <div class="stat-time">${solar.sunset.time}</div>
      <div class="stat-sub">${escapeHtml(t('azLabel'))} <strong>${escapeHtml(azText(solar.sunset.azimuthDeg))}</strong></div>
    </div>`);
  } else {
    const short = solar.polarStatus === 'polar-day' ? t('polarDayShort') : t('polarNightShort');
    cards.push(`<div class="stat sunset">
      <div class="stat-head"><span aria-hidden="true">🌇</span><span>${escapeHtml(t('cardSunset'))}</span></div>
      <div class="stat-time">—</div>
      <div class="stat-sub">${escapeHtml(short)}</div>
    </div>`);
  }

  // Solar noon
  cards.push(`<div class="stat noon">
    <div class="stat-head"><span aria-hidden="true">☀️</span><span>${escapeHtml(t('cardNoon'))}</span></div>
    <div class="stat-time">${solar.solarNoon.time}</div>
    <div class="stat-sub">${escapeHtml(t('altLabel'))} <strong>${solar.solarNoon.altitudeDeg.toFixed(1)}°</strong></div>
  </div>`);

  // Civil twilight
  if (solar.civilDawn || solar.civilDusk) {
    const dawn = solar.civilDawn ? solar.civilDawn.time : '—';
    const dusk = solar.civilDusk ? solar.civilDusk.time : '—';
    cards.push(`<div class="stat twilight">
      <div class="stat-head"><span aria-hidden="true">🌆</span><span>${escapeHtml(t('cardTwilight'))}</span></div>
      <div class="stat-time small">${escapeHtml(t('cardTwilightDawn'))} ${dawn}<br />${escapeHtml(t('cardTwilightDusk'))} ${dusk}</div>
      <div class="stat-sub">${escapeHtml(t('cardTwilightNote'))}</div>
    </div>`);
  } else {
    cards.push(`<div class="stat twilight">
      <div class="stat-head"><span aria-hidden="true">🌆</span><span>${escapeHtml(t('cardTwilight'))}</span></div>
      <div class="stat-time">—</div>
      <div class="stat-sub">${escapeHtml(solar.polarStatus === 'polar-day' ? t('polarDayShort') : t('polarNightShort'))}</div>
    </div>`);
  }

  let foot = '';
  if (solar.dayLengthMinutes != null) {
    foot += `<span>${escapeHtml(t('dayLengthLabel'))} <strong>${escapeHtml(durationText(solar.dayLengthMinutes))}</strong></span>`;
  }
  // Keep .summary-grid as the 2-column grid; append the foot line after it.
  dom.summaryCards.innerHTML = cards.join('');
  let footEl = dom.summaryCards.parentElement.querySelector('.summary-foot');
  if (!footEl) {
    footEl = document.createElement('div');
    footEl.className = 'summary-foot';
    dom.summaryCards.insertAdjacentElement('afterend', footEl);
  }
  footEl.innerHTML = foot;
  footEl.hidden = !foot;

  // Polar notice
  if (solar.polarStatus !== 'normal') {
    let msg = t(solar.polarStatus === 'polar-day' ? 'polarDay' : 'polarNight');
    if (solar.polarStatus === 'polar-night' && (solar.civilDawn || solar.civilDusk)) msg += t('polarNightCivil');
    dom.polarNotice.textContent = msg;
    dom.polarNotice.hidden = false;
  } else {
    dom.polarNotice.hidden = true;
    dom.polarNotice.textContent = '';
  }
}

function renderFacing(solar) {
  dom.facingValue.textContent = `${pad2(state.facing)}° · ${compassLabel(state.facing)}`;
  dom.facingControls.classList.toggle('dimmed', !state.facingOn);

  if (!state.facingOn) {
    dom.facingResults.innerHTML = `<p class="hint small">${escapeHtml(t('facingDisabled'))}</p>`;
    return;
  }

  const facingText = `${pad2(state.facing)}° ${compassLabel(state.facing)}`;
  const items = [];

  const addItem = (cls, titleKey, target) => {
    if (!target) return;
    const off = azimuthOffset(target.azimuthDeg, state.facing);
    const abs = Math.abs(off);
    const dir = off > 0.05 ? 'right' : off < -0.05 ? 'left' : 'ahead';
    const absText = abs.toFixed(1);
    let verdict;
    let badge;
    if (dir === 'ahead') {
      verdict = t('facingAheadText');
      badge = t('facingAheadBadge');
    } else {
      verdict = t(dir === 'right' ? 'facingRightText' : 'facingLeftText', { facing: facingText, deg: absText });
      badge = t(dir === 'right' ? 'facingRightBadge' : 'facingLeftBadge', { deg: absText });
    }
    verdict += ` ${t(abs <= FACING_VIEW_HALF_ANGLE_DEG ? 'facingWithin' : 'facingOff', { half: FACING_VIEW_HALF_ANGLE_DEG })}`;
    items.push(`<div class="facing-item ${cls}">
      <div class="fi-main">
        <div class="fi-title">${escapeHtml(t(titleKey))}</div>
        <div class="fi-az">${escapeHtml(azText(target.azimuthDeg))}</div>
        <div class="fi-verdict">${escapeHtml(verdict)}</div>
      </div>
      <span class="facing-badge ${dir}">${escapeHtml(badge)}</span>
    </div>`);
  };

  addItem('sunrise', 'facingSunriseTitle', solar.sunrise);
  addItem('sunset', 'facingSunsetTitle', solar.sunset);

  if (!items.length) {
    items.push(`<p class="hint small">${escapeHtml(t('facingNoEvent'))}</p>`);
  }
  dom.facingResults.innerHTML = `${items.join('')}<p class="hint small">${escapeHtml(t('facingNote'))}</p>`;
}

/* -------------------------------------------------------------------------- */
/* Terrain profile                                                            */
/* -------------------------------------------------------------------------- */

let terrainTimer = null;
let terrainSeq = 0;
let terrainAbort = null;
let lastAttemptKey = null;
let lastAttemptFailed = false;
let lastTerrain = null; // { obs, elevations, solar, key }

function loadCachedProfile(key) {
  try {
    const raw = window.localStorage.getItem(PROFILE_CACHE_PREFIX + key);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.elevations) || !data.elevations.every((v) => Number.isFinite(v))) return null;
    if (Date.now() - data.ts > PROFILE_CACHE_TTL_MS) return null;
    return data.elevations;
  } catch {
    return null;
  }
}

function saveCachedProfile(key, elevations) {
  try {
    window.localStorage.setItem(PROFILE_CACHE_PREFIX + key, JSON.stringify({ elevations, ts: Date.now() }));
  } catch {
    /* storage full or blocked — caching is optional */
  }
}

function setTerrainStatus(text, isError = false) {
  dom.terrainStatus.textContent = text;
  dom.terrainStatus.classList.toggle('error', Boolean(isError));
}

function clearProfileCanvas() {
  const canvas = dom.profileCanvas;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const cssW = Math.max(220, canvas.clientWidth || 320);
  const cssH = 188;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
  }
}

function niceTicks(min, max, maxCount) {
  const span = max - min;
  if (!(span > 0)) return [0];
  const rawStep = span / maxCount;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.ceil(min / step - 1e-9) * step;
  const out = [];
  for (let v = start; v <= max + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

function fmtTick(v) {
  const abs = Math.abs(v);
  const body = abs >= 100 ? abs.toFixed(0) : abs >= 10 ? abs.toFixed(0) : abs.toFixed(1).replace(/\.0$/, '');
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${body}`;
}

function fmtAxisDist(m) {
  if (m >= 1000) {
    const km = m / 1000;
    return `${Number.isInteger(km) ? km.toFixed(0) : km.toFixed(1)} km`;
  }
  return `${Math.round(m)} m`;
}

function drawProfileChart(obs) {
  const canvas = dom.profileCanvas;
  const pts = obs.profile;
  if (!pts || pts.length === 0) {
    clearProfileCanvas();
    return;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const cssW = Math.max(220, canvas.clientWidth || 320);
  const cssH = 188;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const font = getComputedStyle(document.body).fontFamily || 'sans-serif';
  const pad = { l: 42, r: 12, t: 16, b: 24 };
  const W = cssW - pad.l - pad.r;
  const H = cssH - pad.t - pad.b;
  const maxDist = pts[pts.length - 1].distanceM || 1;

  let yMax = 0;
  let yMin = 0;
  for (const p of pts) {
    if (p.apparentHeightM > yMax) yMax = p.apparentHeightM;
    if (p.apparentHeightM < yMin) yMin = p.apparentHeightM;
  }
  if (yMax <= 0) yMax = 10;
  const span = Math.max(1, yMax - yMin);
  yMax += span * 0.16;
  yMin -= span * 0.06;

  const x = (d) => pad.l + (d / maxDist) * W;
  const y = (h) => pad.t + (1 - (h - yMin) / (yMax - yMin)) * H;

  // Grid + Y ticks
  const ticks = niceTicks(yMin, yMax, 4);
  ctx.font = `10px ${font}`;
  ctx.lineWidth = 1;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const tick of ticks) {
    const yy = Math.round(y(tick)) + 0.5;
    if (yy < pad.t - 2 || yy > pad.t + H + 2) continue;
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.moveTo(pad.l, yy);
    ctx.lineTo(pad.l + W, yy);
    ctx.stroke();
    ctx.fillStyle = 'rgba(147,161,184,0.92)';
    ctx.fillText(fmtTick(tick), pad.l - 6, yy);
  }

  // X ticks
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(147,161,184,0.92)';
  const xTicks = 4;
  for (let i = 0; i <= xTicks; i += 1) {
    const d = (maxDist * i) / xTicks;
    const xx = clamp(x(d), pad.l + 16, pad.l + W - 16);
    ctx.fillText(fmtAxisDist(d), xx, pad.t + H + 7);
  }

  // Eye-level (0 m) dashed line
  const y0 = Math.round(y(0)) + 0.5;
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(255,255,255,0.38)';
  ctx.beginPath();
  ctx.moveTo(pad.l, y0);
  ctx.lineTo(pad.l + W, y0);
  ctx.stroke();
  ctx.restore();

  // Terrain fill
  const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + H);
  grad.addColorStop(0, 'rgba(255,157,77,0.5)');
  grad.addColorStop(0.55, 'rgba(255,157,77,0.16)');
  grad.addColorStop(1, 'rgba(255,157,77,0.02)');
  ctx.beginPath();
  ctx.moveTo(x(pts[0].distanceM), pad.t + H);
  for (const p of pts) ctx.lineTo(x(p.distanceM), y(p.apparentHeightM));
  ctx.lineTo(x(pts[pts.length - 1].distanceM), pad.t + H);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Terrain outline
  ctx.beginPath();
  pts.forEach((p, i) => {
    const xx = x(p.distanceM);
    const yy = y(p.apparentHeightM);
    if (i === 0) ctx.moveTo(xx, yy);
    else ctx.lineTo(xx, yy);
  });
  ctx.strokeStyle = '#ffb066';
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Blocking peak marker
  if (obs.blocking && obs.maxAnglePoint) {
    const bp = obs.maxAnglePoint;
    const bx = x(bp.distanceM);
    const by = y(bp.apparentHeightM);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(255,107,107,0.85)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx, pad.t + H);
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ff6b6b';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const label = `${t('terrainPeakTag')} ${fmtDist(bp.distanceM)} · +${bp.angleDeg.toFixed(1)}°`;
    ctx.font = `600 10.5px ${font}`;
    const tw = ctx.measureText(label).width;
    let lx = bx + 8;
    if (lx + tw + 8 > cssW - 4) lx = bx - tw - 14;
    lx = Math.max(4, lx);
    let ly = by - 13;
    if (ly < pad.t + 8) ly = by + 14;
    ctx.fillStyle = 'rgba(8,13,26,0.92)';
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(lx - 4, ly - 8, tw + 10, 16, 6);
      ctx.fill();
    } else {
      ctx.fillRect(lx - 4, ly - 8, tw + 10, 16);
    }
    ctx.fillStyle = '#ffb3b3';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx + 1, ly);
  }
}

function renderTerrainResult(result) {
  const { obs, elevations, solar } = result;
  setTerrainStatus(t('terrainStatusReady', { n: obs.profile.length }), false);
  dom.terrainRetry.hidden = true;

  drawProfileChart(obs);

  const rows = [];
  rows.push([t('terrainMaxAngle'), fmtSignedDeg(obs.maxAngleDeg)]);
  rows.push([t('terrainObsElev'), `${Math.round(elevations[0])} m`]);
  if (obs.blocking) {
    rows.push([t('terrainPeakDist'), fmtDist(obs.blockingDistanceM)]);
    rows.push([
      t('terrainPeakElev'),
      `${Math.round(obs.blockingElevationM)} m (+${Math.round(obs.blockingHeightM)} m)`,
    ]);
    rows.push([t('terrainCurvature'), `−${Number(obs.curvatureDropAtBlockingM).toFixed(1)} m`]);
  }
  dom.terrainDetails.innerHTML = rows
    .map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`)
    .join('');

  let msgHtml;
  let cls;
  if (obs.blocking) {
    cls = 'warn';
    let text = t('terrainBlocked', {
      dist: fmtDist(obs.blockingDistanceM),
      elev: Math.round(obs.blockingElevationM),
      angle: obs.blockingAngleDeg.toFixed(1),
    });
    const targetAlt = obs.maxAngleDeg - 0.833; // geometric altitude where the upper limb clears the ridge
    if (solar.sunrise && targetAlt > SUNRISE_ALTITUDE_DEG) {
      const delayed = findAltitudeCrossing(state.lat, state.lng, solar.sunrise.ms, targetAlt, { maxMinutes: 180 });
      if (delayed != null) {
        const delayMin = Math.round((delayed - solar.sunrise.ms) / 60000);
        if (delayMin >= 1) {
          const delayText = t('terrainDelay', { min: delayMin, time: formatTime(delayed, state.tz) });
          msgHtml = `${escapeHtml(text)}<br><strong>${escapeHtml(delayText)}</strong>`;
        }
      }
    }
    if (!msgHtml) msgHtml = escapeHtml(text);
  } else {
    cls = 'ok';
    msgHtml = escapeHtml(t('terrainClear', { angle: fmtSignedDeg(obs.maxAngleDeg) }));
  }
  dom.terrainMessage.className = `terrain-message ${cls}`;
  dom.terrainMessage.innerHTML = `${msgHtml}<br><span class="hint small">${escapeHtml(
    t('terrainThresholdNote', { threshold: TERRAIN_BLOCKING_THRESHOLD_DEG }),
  )}</span>`;
  dom.terrainMessage.hidden = false;
}

function showTerrainError() {
  setTerrainStatus(t('terrainStatusError'), true);
  dom.terrainRetry.hidden = false;
  dom.terrainDetails.innerHTML = '';
  dom.terrainMessage.hidden = true;
  dom.terrainMessage.innerHTML = '';
  clearProfileCanvas();
}

function showTerrainNoSunrise() {
  setTerrainStatus(t('terrainStatusNoSunrise'), false);
  dom.terrainRetry.hidden = true;
  dom.terrainDetails.innerHTML = '';
  dom.terrainMessage.hidden = true;
  dom.terrainMessage.innerHTML = '';
  clearProfileCanvas();
  lastTerrain = null;
}

function scheduleTerrainAnalysis(solar, immediate = false) {
  window.clearTimeout(terrainTimer);
  terrainTimer = window.setTimeout(() => {
    runTerrainAnalysis(solar, immediate);
  }, immediate ? 0 : 450);
}

async function runTerrainAnalysis(solar, force = false) {
  if (!solar.sunrise) {
    lastAttemptKey = `none:${state.lat.toFixed(4)},${state.lng.toFixed(4)}`;
    lastAttemptFailed = false;
    showTerrainNoSunrise();
    return;
  }

  const az = solar.sunrise.azimuthDeg;
  const steps = TERRAIN_STEPS;
  const maxDist = state.len;
  const key = `${state.lat.toFixed(4)},${state.lng.toFixed(4)},${az.toFixed(2)},${maxDist},${steps}`;

  if (!force && key === lastAttemptKey) {
    // Already showing this profile (or waiting for the user to retry an error).
    return;
  }
  lastAttemptKey = key;
  lastAttemptFailed = false;

  const seq = ++terrainSeq;
  if (terrainAbort) terrainAbort.abort();
  const controller = new AbortController();
  terrainAbort = controller;

  let elevations = loadCachedProfile(key);
  if (!elevations) {
    setTerrainStatus(t('terrainStatusLoading'), false);
    dom.terrainDetails.innerHTML = '';
    dom.terrainMessage.hidden = true;
    dom.terrainRetry.hidden = true;
    clearProfileCanvas();
    try {
      const points = sampleRayPoints(state.lat, state.lng, az, maxDist, steps);
      elevations = await fetchElevations(points, { signal: controller.signal });
    } catch (err) {
      if (seq !== terrainSeq) return; // superseded by a newer request
      if (err instanceof ElevationError && err.code === 'timeout' && controller.signal.aborted) {
        if (seq === terrainSeq) {
          lastAttemptFailed = true;
          showTerrainError();
        }
        return;
      }
      lastAttemptFailed = true;
      showTerrainError();
      return;
    }
    if (seq !== terrainSeq) return;
    saveCachedProfile(key, elevations);
  }

  if (seq !== terrainSeq) return;

  const distances = Array.from({ length: steps + 1 }, (_, i) => (maxDist * i) / steps);
  const obs = computeHorizonObstruction(elevations, distances, elevations[0], {
    blockingThresholdDeg: TERRAIN_BLOCKING_THRESHOLD_DEG,
  });
  lastTerrain = { obs, elevations, solar, key };
  renderTerrainResult(lastTerrain);
}

/* -------------------------------------------------------------------------- */
/* Input sync & rendering                                                     */
/* -------------------------------------------------------------------------- */

function buildTzOptions() {
  dom.tzSelect.innerHTML = '';
  const known = new Set(TZ_OPTIONS.map((o) => o.value));
  for (const opt of TZ_OPTIONS) {
    dom.tzSelect.add(new Option(opt[state.lang], String(opt.value)));
  }
  if (!known.has(state.tz)) {
    dom.tzSelect.add(new Option(fmtOffset(state.tz), String(state.tz)));
  }
}

function buildLenOptions() {
  dom.lenSelect.innerHTML = '';
  for (const len of RAY_LENGTHS) {
    dom.lenSelect.add(new Option(fmtAxisDist(len), String(len)));
  }
}

function buildDatePresets() {
  dom.datePresets.innerHTML = '';
  for (const preset of DATE_PRESETS) {
    const date = preset.today ? toLocalDateString() : preset.date;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.date = date;
    btn.dataset.preset = preset.id;
    btn.textContent = preset.today ? `${preset.label[state.lang]} (${date.slice(5).replace('-', '/')})` : preset.label[state.lang];
    dom.datePresets.appendChild(btn);
  }
}

function applyLanguage() {
  document.documentElement.lang = state.lang;
  document.title = t('docTitle');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const value = t(el.dataset.i18n);
    if (typeof value === 'string') el.textContent = value;
  });
  dom.langKo.setAttribute('aria-pressed', String(state.lang === 'ko'));
  dom.langEn.setAttribute('aria-pressed', String(state.lang === 'en'));
  dom.facingSlider.setAttribute('aria-label', t('facingSliderAria'));
  dom.geoBtn.setAttribute('aria-label', t('geoBtn'));
  buildTzOptions();
  buildLenOptions();
  buildDatePresets();
}

function syncInputs() {
  dom.latInput.value = state.lat.toFixed(5);
  dom.lngInput.value = state.lng.toFixed(5);
  dom.dateInput.value = state.date;
  dom.tzSelect.value = String(state.tz);
  dom.lenSelect.value = String(state.len);
  dom.facingSlider.value = String(state.facing);
  dom.facingToggle.checked = state.facingOn;
  dom.fanToggle.checked = state.fan;

  const tiles = [
    [dom.tileSatellite, 'satellite'],
    [dom.tileOsm, 'osm'],
  ];
  for (const [btn, name] of tiles) {
    const on = state.tile === name;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  dom.datePresets.querySelectorAll('.chip').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.date === state.date);
  });
}

let facingRaf = 0;

function render() {
  currentSolar = solarDay(state.date, state.lat, state.lng, state.tz);
  syncInputs();
  renderSummary(currentSolar);
  renderFacing(currentSolar);
  renderOverlays(currentSolar);
  syncUrl();
  scheduleTerrainAnalysis(currentSolar);
}

function onFacingInput() {
  const value = Number(dom.facingSlider.value);
  state.facing = ((Math.round(Number.isFinite(value) ? value : 0) % 360) + 360) % 360;
  if (facingRaf) return;
  facingRaf = window.requestAnimationFrame(() => {
    facingRaf = 0;
    if (!currentSolar) return;
    renderFacing(currentSolar);
    renderOverlays(currentSolar);
    syncUrl();
  });
}

function setObserver(lat, lng, { fly = false } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  state.lat = round5(clamp(lat, -90, 90));
  state.lng = round5(normalizeLng(lng));
  if (map && observerMarker) {
    observerMarker.setLatLng([state.lat, state.lng]);
    if (fly) map.flyTo([state.lat, state.lng], zoomForLength(state.len, state.lat), { duration: 0.6 });
  }
  render();
}

/* -------------------------------------------------------------------------- */
/* Toast, copy link, geolocation                                              */
/* -------------------------------------------------------------------------- */

let toastTimer = null;

function showToast(message) {
  dom.toast.textContent = message;
  dom.toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => dom.toast.classList.remove('show'), 2400);
}

async function copyShareLink() {
  const url = new URL(buildShareUrl(), window.location.href).href;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url);
      showToast(t('copied'));
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    showToast(ok ? t('copied') : t('copyFail'));
  } catch {
    showToast(t('copyFail'));
  }
}

function locateMe() {
  if (!navigator.geolocation) {
    dom.geoStatus.textContent = t('geoUnsupported');
    dom.geoStatus.classList.add('error');
    return;
  }
  dom.geoStatus.classList.remove('error');
  dom.geoStatus.textContent = t('geoLoading');
  dom.geoBtn.disabled = true;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      dom.geoBtn.disabled = false;
      dom.geoStatus.classList.remove('error');
      dom.geoStatus.textContent = t('geoOk');
      setObserver(pos.coords.latitude, pos.coords.longitude, { fly: true });
    },
    () => {
      dom.geoBtn.disabled = false;
      dom.geoStatus.classList.add('error');
      dom.geoStatus.textContent = t('geoError');
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
  );
}

/* -------------------------------------------------------------------------- */
/* Event binding                                                              */
/* -------------------------------------------------------------------------- */

function bindEvents() {
  dom.langKo.addEventListener('click', () => setLang('ko'));
  dom.langEn.addEventListener('click', () => setLang('en'));

  const applyCoordInputs = () => {
    const lat = Number(dom.latInput.value);
    const lng = Number(dom.lngInput.value);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || dom.latInput.value.trim() === '' || dom.lngInput.value.trim() === '') {
      syncInputs();
      return;
    }
    if (lat < -90 || lat > 90) {
      syncInputs();
      return;
    }
    setObserver(lat, lng);
    if (map) map.panTo([state.lat, state.lng]);
  };
  dom.latInput.addEventListener('change', applyCoordInputs);
  dom.lngInput.addEventListener('change', applyCoordInputs);

  dom.geoBtn.addEventListener('click', locateMe);

  dom.dateInput.addEventListener('change', () => {
    const value = dom.dateInput.value;
    if (!isValidDateString(value)) {
      dom.dateInput.value = state.date;
      return;
    }
    state.date = value;
    render();
  });

  dom.datePresets.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip || !chip.dataset.date) return;
    state.date = chip.dataset.date;
    render();
  });

  dom.tzSelect.addEventListener('change', () => {
    const value = Number(dom.tzSelect.value);
    if (!Number.isFinite(value)) return;
    state.tz = value;
    render();
  });

  dom.tileSatellite.addEventListener('click', () => {
    setTile('satellite');
    syncInputs();
    syncUrl();
  });
  dom.tileOsm.addEventListener('click', () => {
    setTile('osm');
    syncInputs();
    syncUrl();
  });

  dom.fanToggle.addEventListener('change', () => {
    state.fan = dom.fanToggle.checked;
    if (currentSolar) {
      renderOverlays(currentSolar);
      syncUrl();
    }
  });

  dom.facingToggle.addEventListener('change', () => {
    state.facingOn = dom.facingToggle.checked;
    if (!currentSolar) return;
    renderFacing(currentSolar);
    renderOverlays(currentSolar);
    syncUrl();
  });

  dom.facingSlider.addEventListener('input', onFacingInput);

  dom.lenSelect.addEventListener('change', () => {
    const len = Number(dom.lenSelect.value);
    if (!RAY_LENGTHS.includes(len)) return;
    state.len = len;
    if (map) map.setView([state.lat, state.lng], zoomForLength(state.len, state.lat), { animate: true });
    render();
  });

  dom.copyLink.addEventListener('click', copyShareLink);

  dom.terrainRetry.addEventListener('click', () => {
    if (!currentSolar) return;
    lastAttemptKey = null;
    lastAttemptFailed = false;
    runTerrainAnalysis(currentSolar, true);
  });

  // Redraw the chart when its container is resized (panel width, rotation…).
  if ('ResizeObserver' in window) {
    let lastW = 0;
    const ro = new ResizeObserver(() => {
      const w = dom.profileCanvas.clientWidth;
      if (w && Math.abs(w - lastW) > 2) {
        lastW = w;
        if (lastTerrain && lastAttemptKey === lastTerrain.key) drawProfileChart(lastTerrain.obs);
      }
    });
    ro.observe(dom.profileCanvas.parentElement);
  }
}

function setLang(code) {
  if (code !== 'ko' && code !== 'en') return;
  if (state.lang === code) return;
  state.lang = code;
  applyLanguage();
  render();
  // Refresh localized terrain text for the profile already on screen.
  if (lastTerrain && lastTerrain.key === lastAttemptKey) {
    renderTerrainResult(lastTerrain);
  } else if (lastAttemptFailed) {
    showTerrainError();
  } else if (currentSolar && !currentSolar.sunrise) {
    showTerrainNoSunrise();
  }
}

/* -------------------------------------------------------------------------- */
/* Boot                                                                       */
/* -------------------------------------------------------------------------- */

function init() {
  applyLanguage();
  initMap();
  bindEvents();
  render();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
