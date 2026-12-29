# 🌅 일출·일몰 방위각 지도 (Sunrise Azimuth Map)

**원하는 좌표와 날짜를 찍으면 → 그날 일출·일몰 방위각, 우리 창문·카메라가 그 방향을 보는지, 지형이 가리는지를 바로 보여 주는 도구입니다.**

API 키도, 빌드도, 런타임 의존성도 없는 정적 웹 앱 + 천문 계산 엔진입니다.
질문은 하나로 좁혀져 있습니다: *이 위도·경도에서, 이 날짜에, 해가 지평선 어느 방향으로 뜨고 지는지, 그리고 가리는 게 있는지.*

- 🇬🇧 English docs: [README.md](README.md)
- 🌐 라이브 데모 (`main` 브랜치에 GitHub Pages를 켜면): <https://opendial-kr.github.io/sunrise-azimuth-map/>
- 📄 라이선스: [MIT](LICENSE)

> 상태: v0.1.0 — 계산 엔진과 CLI는 단위 테스트 63개로 검증했고, 앱 화면은 DOM/Leaflet 스텁 스크립트로 동작을 확인했습니다([검증](#검증) 참고).
> 실제 브라우저에서의 화면 확인은 아직 하지 않았습니다.

---

## 기능

- **Leaflet 인터랙티브 지도** — 아무 곳이나 클릭하거나 관측점 핀을 끌어 옮기기. 관측점은 그냥 좌표입니다:
  위도·경도를 직접 입력하거나, **내 위치** 버튼으로 현재 위치를 받거나, 지도에서 찍으면 됩니다.
- **기본 지도 전환** — Esri 위성 지도(World Imagery) / OpenStreetMap, 각각 출처 표기 포함.
- **일출·일몰 방위선** — 방위각(°)과 현지 시각을 붙인 색깔 화살표.
- **하지↔동지 일출 방위각 부채꼴** — 6월 하지와 12월 동지의 일출 방위각 사이를 반투명 쐐기로 보여 줍니다.
  “북동향 창문은 1월 1일 일출을 놓친다”는 문제가 한눈에 보입니다.
- **창문·카메라 방향 비교** — 0~359° 슬라이더로 파란 정면 화살표를 그리고, 일출·일몰 방위가 정면에서
  오른쪽/왼쪽으로 몇 도 벗어났는지 계산합니다. (예: *정면 90° E → 일출 118.9°는 오른쪽으로 +28.9°*)
- **지형 단면·가림 확인** — 일출 방위선을 따라 키 없는 공개 DEM을 61개 지점(최대 500 m / 2 km / 10 km / 30 km)에서 샘플링하고,
  표준 굴절 계수(k = 0.13)로 지구 곡률을 보정해 겉보기 높이 차트를 그립니다. 고도각 +0.5° 초과 능선은 가림으로 표시하고,
  그 능선 때문에 실제로 보이는 일출이 몇 분 늦어지는지 추정합니다.
- **극지 백야·극야 안전** — NaN이나 예외 없이, 일출·일몰이 없는 날은 “—”로 표시합니다.
- **URL 상태 공유** — `?lat=&lng=&date=&tz=&len=&facing=&facingOn=&fan=&tile=&lang=`, **링크 복사** 버튼.
- **명령줄 도구 + AI 에이전트 안내** — `bin/sunrise-azimuth.mjs`가 같은 천문 계산(과 선택적 지형 확인)을 텍스트·JSON으로 제공하고, 루트의 [SKILL.md](SKILL.md)가 특정 플랫폼에 종속되지 않는 AI 에이전트 안내서입니다([CLI & AI agent](#cli--ai-agent-skillmd) 참고).
- **KO / EN** 전환 (기본 한국어).
- **모바일 우선 + 데스크톱 사이드 패널** 다크 글래스 레이아웃.

## 빠른 시작

```bash
git clone https://github.com/OpenDial-KR/sunrise-azimuth-map.git
cd sunrise-azimuth-map

# 아무 정적 서버나 됩니다 — 빌드도, npm install도 필요 없습니다
python3 -m http.server 8080        # 또는: npm start
# 브라우저에서 http://localhost:8080 열기

npm test                           # Node 18+ 내장 테스트 러너 (node --test)
```

ES 모듈을 쓰므로 `file://`이 아닌 `http://`/`https://`로 열어야 합니다.
“내 위치”는 보안 컨텍스트(`http://localhost` 포함)에서 동작합니다.

### URL 파라미터

| 파라미터 | 의미 | 기본값 |
| --- | --- | --- |
| `lat`, `lng` | 관측점 위도·경도 (도, 소수 5자리) | `37.6905`, `129.0351` (동쪽 지평선이 트인 중립적 해안 좌표) |
| `date` | 현지 날짜 `YYYY-MM-DD` | `2027-01-01` |
| `tz` | 고정 UTC 오프셋(시간). 예: `9`, `5.5`, `-5` | `9` (KST) |
| `len` | 방위선 길이(미터): `500`, `2000`, `10000`, `30000` | `10000` |
| `facing` | 창문·카메라 정면 방위각 0~359° (진북 기준 시계 방향) | `90` |
| `facingOn` | `0`이면 정면 화살표·비교 숨김 | 표시 |
| `fan` | `0`이면 하지↔동지 부채꼴 숨김 | 표시 |
| `tile` | `osm`이면 OpenStreetMap, 아니면 위성 | `satellite` |
| `lang` | `ko` 또는 `en` | `ko` |

### 날짜 프리셋

기본 내장 프리셋은 빠른 천문 날짜뿐입니다(위치 프리셋 없음):
`오늘`, `새해 첫날 2027-01-01`, `하지 2027-06-21`, `동지 2026-12-22`, `춘분 2027-03-21`, `추분 2027-09-23`.
하지·동지·분점 날짜는 그 순간의 **KST(UTC+9) 달력 날짜**입니다 — 예를 들어 2026년 12월 동지는
2026-12-22 05:50 KST(2026-12-21 20:50 UTC)라서 프리셋은 **2026-12-22**를 씁니다.

## CLI & AI agent (`SKILL.md`)

같은 엔진을 명령줄에서 쓸 수 있습니다. **의존성 0개, API 키 없음**이고, 루트의 `SKILL.md`가
AI 에이전트에게 언제 어떻게 호출하는지(플래그, 종료 코드, JSON 필드, 한계)를 간결하게 안내합니다.

```bash
# 텍스트 요약: 일출·일몰 방위각 + 정면 비교
node bin/sunrise-azimuth.mjs --lat 37.6905 --lng 129.0351 --date 2027-01-01 --tz 9 --facing 54

# 기계가 읽는 JSON (--terrain을 붙이면 일출 방위선을 따라 DEM 가림 확인)
node bin/sunrise-azimuth.mjs --lat 37.6861 --lng 129.0396 --date 2027-01-01 --tz 9 --terrain --json

node bin/sunrise-azimuth.mjs --help
```

| 플래그 | 의미 | 기본값 |
| --- | --- | --- |
| `--lat`, `--lng` | 관측점 좌표 (필수, `-90..90`, `-180..180`) | — |
| `--date` | 현지 날짜 `YYYY-MM-DD` | `--tz` 기준 오늘 |
| `--tz` | 고정 UTC 오프셋(시간), `-12..14` (소수 허용, DST 미반영) | `0` (UTC) |
| `--facing` | 창문·카메라 정면 방위각, `0..359` | — |
| `--terrain` | 일출 방위선 지형 확인 (Open-Meteo DEM ≈ 90 m) | 끔 |
| `--length`, `--steps` | 방위선 길이 `100..50000` m, 샘플 수 `10..99` (`--terrain`과 함께) | `10000`, `60` |
| `--json` | 구조화된 JSON 출력 | 텍스트 |
| `-h`, `--help` | 사용법 출력, 종료 코드 0 | — |

종료 코드: `0` 성공(`--help` 포함, 일출이 없어 `--terrain`을 건너뛴 경우도 성공),
`1` 인자 누락·오류(stderr), `2` 천문 계산은 성공했지만 지형 조회 실패
(출력에 천문 결과와 `terrain.errorCode`가 그대로 남습니다).

실제 실행 출력:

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

`--terrain` 사용 시 (곶·절벽으로 가려지는 테스트 좌표 `37.6861, 129.0396`, 2027-01-01 KST):

```text
Terrain (Open-Meteo DEM ≈90 m · 61 samples · 10.0 km along sunrise az 118.9°)
  Observer elevation   2 m (DEM ground, no eye height)
  Max horizon angle    +4.12°
  Blocking             YES — 167 m, elevation 14 m (+12 m above observer), angle +4.12° (threshold +0.5°)
  Estimated sunrise    08:03  (+24 min delay, UTC 23:03)
```

전체 플래그·JSON 스키마·한계는 [SKILL.md](SKILL.md)를 보세요.

## 계산 방식

### 천문 계산 (`src/solar.js`)

의존성 없는 ES 모듈로 **NOAA Solar Calculator** 식(Jean Meeus, *Astronomical Algorithms*)을 따릅니다.

- 율리우스일 → 세기, 태양 평균 황경·평균 근점이각, 중심차, 시황경, 황적 경사 보정, **적위**, **균시차**.
- 목표 고도에 대한 시각: `cos H = (sin h₀ − sin φ sin δ) / (cos φ cos δ)`.
- **일출·일몰**: 태양 중심의 기하학적 고도 **−0.833°** (대기 굴절 34′ + 태양 반지름 16′). **시민박명**: **−6°**.
- 태양 정오·남중 고도·하루 요약은 0.5초 이내로 반복 수렴해 풉니다.
- **방위각**은 **진북 기준 시계 방향**(0° N, 90° E, 180° S, 270° W):
  `az = atan2(sin H, cos H sin φ − tan δ cos φ) + 180°`.
- **백야·극야**: 시각 방정식의 해가 없으면 그 사건은 `null`, `polarStatus`는 `'polar-day'` 또는
  `'polar-night'` — NaN은 나오지 않습니다. 시민박명은 따로 계산하므로, 극야인 날에도 박명이 있으면
  (예: 12월 트롬쇠) 박명 시각은 나옵니다.

도우미 함수:

| 함수 | 용도 |
| --- | --- |
| `destinationPoint(lat, lng, bearing, metres)` | 방위선 위의 구면 목적지 좌표 |
| `azimuthOffset(targetDeg, facingDeg)` | (−180, 180] 부호 있는 차이, +이면 정면의 오른쪽 |
| `sampleRayPoints(lat, lng, bearing, maxM, steps)` | 등간격 대권 방위선 지점(단계 + 1개) |
| `computeHorizonObstruction(elevations, distances, observerElev)` | 최대 지평선 고도각, 가림 지점, 곡률 보정 프로필 |
| `findAltitudeCrossing(lat, lng, startMs, altDeg)` | 태양이 해당 고도에 오르는 첫 시각(지형 지연 일출) |
| `solarDay(date, lat, lng, tz)` | 일출·일몰·정오·시민박명·낮 길이·극지 상태 요약 |
| `formatTime(ms, tz)`, `splitDuration(min)`, `parseLocalDate(input)` | 시간대 인식 포맷 도우미 |

### 지형 (`src/elevation.js`)

- **Open-Meteo Elevation API** — `https://api.open-meteo.com/v1/elevation`, API 키 없음,
  응답 헤더 `Access-Control-Allow-Origin: *`. 데이터는 **Copernicus DEM GLO-90**(격자 약 90 m).
- 요청당 최대 **100개 좌표**(API 한도). 배치 처리, 좌표별 캐시(메모리 + 프로필은 `localStorage`에 14일),
  15초 타임아웃, 오프라인·호출 한도 시 다시 시도 가능한 오류 표시.
- **가림 계산** — 지면 거리 `d`, 해발 `e`인 지점마다:

  ```
  눈높이 기준 겉보기 높이  h = e − e_관측점 − d² · (1 − k) / (2R)
  겉보기 고도각             θ = atan2(h, d)
  ```

  `k = 0.13`(표준 굴절), `R = 6 371 008.8 m`. 방위선 위 최대 θ가 지평선 고도각이고,
  θ > +0.5°이면 **가림 능선**으로 표시합니다.
- **지연 일출 추정** — 가림이 있으면 태양 중심이 `θ_max − 0.833°`(태양 윗변이 능선을 넘는 순간)에
  도달하는 시각을 찾아 몇 분 늦는지, 현지 시각으로 몇 시인지 보여 줍니다.

### 테스트로 확인한 값

고정 UTC 오프셋, 9 = KST(UTC+9):

| 좌표 | 날짜 | 일출 | 일출 방위각 | 일몰 | 일몰 방위각 | 태양 정오(고도) | 낮 길이 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 37.6905, 129.0351 (기본값, 한반도 동해안) | 2027-01-01 | **07:39** | **118.9°** (남동) | 17:15 | 241.1° (남서) | 12:27 (29.3°) | 9시간 36분 |
| 37.80, 128.92 (한반도 동해안) | 2027-01-01 | **07:39** | **119.0°** (남동) | 17:15 | 241.1° (남서) | 12:27 (29.2°) | 9시간 36분 |
| 37.6905, 129.0351 | 2026-12-22 (동지) | 07:36 | 119.5° (남동) | 17:08 | 240.6° (남서) | 12:22 (28.9°) | 9시간 33분 |
| 서울 37.5665, 126.9780 | 2026-03-20 (춘분) | 06:34 | 89.5° | 18:43 | 270.5° | 12:39 (52.3°) | 12시간 09분 |
| 서울 37.5665, 126.9780 | 2026-06-21 (하지) | 05:11 | 59.2° | 19:56 | 300.9° | 12:33 (75.9°) | 14시간 46분 |

스발바르(북위 78.22°, 동경 15.65°)는 2026-06-21에 `polar-day`, 2026-12-22에 `polar-night`를
반환하며 일출·일몰은 `null`, NaN은 없습니다.

## 정확도와 한계 (꼭 읽어 주세요)

이 도구는 계획을 세우고 *방향*을 이해하는 데 좋습니다. 측량·항해용 장비는 아닙니다.

- **일출·일몰 시각**은 표준 −0.833° 정의를 따릅니다. 발표 기관(예: 한국천문연구원)은 굴절·고도
  모델이 조금 달라 보통 **±1~2분** 차이가 날 수 있습니다. 시각은 분 단위로 버림 표시합니다.
- **방위각**은 태양 중심이 지평선에 닿는 순간 기준 약 **±0.2°** 정확도입니다. 방위각은 **진북** 기준이며
  나침반의 자북이 아닙니다.
- **DEM 해상도 약 90 m.** 개별 **건물, 소나무, 방파제, 방호벽, 방풍림, 격자보다 좁은 절벽은 데이터에 없습니다.**
  꼭 위성 지도(앱에서 한 번에 전환)로 교차 확인하세요.
- **샘플 간격**은 *방위선 길이 ÷ 60*(10 km면 약 167 m)입니다. 샘플 사이에 있는 좁은 바위나 작은 섬은 놓칠 수 있습니다.
- **곡률 보정**은 굴절 계수 k = 0.13 고정값입니다. 실제 굴절은 기온·기압에 따라 달라집니다.
  “지연 일출”은 DEM 기반 추정치이지 약속이 아닙니다.
- **관측자 높이**는 핀 위치의 DEM 지면 고도이며 눈높이는 더하지 않습니다.
- **시간대**는 고정 UTC 오프셋입니다. 일광절약시간(DST)은 자동 반영하지 않으니 날짜에 맞는 오프셋을 고르세요.
- **극지방**은 안전하게 처리하지만(사건이 없으면 `—`), 극권 부근 시민박명 경계는 근사적입니다.
- **고도 데이터**: Open-Meteo 무료 엔드포인트는 호출 한도가 있습니다. 앱은 캐시를 적극적으로 쓰고,
  서비스가 거절하면 다시 시도 안내로 전환됩니다.
- **지도**: Esri World Imagery와 OpenStreetMap 타일은 각자의 약관을 따르며 출처 표기를 유지해야 합니다.
  트래픽이 많으면 OSM 타일 사용 정책이 적용됩니다.

## 검증

이 버전(v0.1.0 리팩터링 + CLI, Node v22.12.0)에서 실제로 실행한 것:

- `npm test` → **63 / 63 통과** (천문·기하 34개 + 고도 조회 9개 + CLI 20개).
  CLI 테스트는 `node --test`로 `bin/sunrise-azimuth.mjs`를 실행하며, 지형 테스트는
  `node --import`로 `fetch`를 스텁으로 바꿔 끼워 **실제 네트워크 호출이 전혀 없습니다**.
- **Open-Meteo Elevation API**: HTTP 200, `access-control-allow-origin: *`. 기본 좌표(37.6905, 129.0351)에서
  2027-01-01 일출 방위선(118.9°)을 따라 10 km까지 61개 DEM 샘플이 모두 **0 m**(열린 바다) →
  최대 고도각 **0.000°**, 가림 없음. 역지오코딩으로 기본 좌표가 해안선 위 육지임을 확인했습니다.
- **동지 날짜**: 2026-12-22는 12월 동지(2026-12-22 05:50 KST = 2026-12-21 20:50 UTC)의 KST 달력 날짜입니다.
  동지 프리셋은 이 날짜를 쓰며, 12월 21일과 22일의 적위·방위각 차이는 기본 좌표에서 0.05° 미만입니다
  (두 날 모두 119.5°).
- **Leaflet 1.9.4**(unpkg, SRI 해시는 내려받은 파일로 직접 재계산), **Esri World Imagery**,
  **OpenStreetMap** 타일 URL 모두 HTTP 200.
- **UI 스모크 테스트**(Node의 스크립트 DOM/Leaflet 스텁): 첫 로드, 좌표 입력 변경,
  날짜 프리셋 `2026-12-22`, 정면 슬라이더, 극야, EN/KO 전환, 레이어 토글, DEM 단면 렌더 — 런타임 오류 없음.
  `index.html`의 `data-i18n` 키 31개와 `src/app.js`의 `t()` 키가 모두 `ko`·`en` 사전에 있습니다(각 92개).
  `app.js`가 참조하는 모든 요소 ID가 `index.html`에 있습니다.
- **워크플로**: `.github/workflows/ci-pages.yml`이 유효한 YAML로 파싱되며, `deploy` 작업이
  `main`에 대한 `push`와 수동 `workflow_dispatch` 모두에서 실행됩니다.
- **CLI 실제 실행** (텍스트 모드, `37.6905, 129.0351`, 2027-01-01, `--tz 9 --facing 54`):
  일출 **07:39**, 방위각 **118.9°**, 일몰 17:15 / 241.1°, 정면 대비 **오른쪽 +64.9°**.
- **CLI 실제 `--terrain`** (`37.6861, 129.0396`, 2027-01-01, `--tz 9`, Open-Meteo 실호출):
  관측점 2 m, 최대 지형 고도각 **+4.12°**, 167 m 지점 **가림**(해발 14 m),
  지연 일출 **08:03(+24분)** — 곶·절벽 감지가 CLI에서 끝까지 동작함.
- **CLI 극야** (스발바르 2026-12-22, `--tz 1`, `--terrain`): `polar-night`, `sunrise: null`,
  지형 `status: "skipped"`(네트워크 호출 없음), NaN 없음, 종료 코드 0.
- **CLI 오류 경로**: `fetch` 오프라인 스텁 → 종료 코드 **2**, JSON에 천문 결과 유지 +
  `terrain.ok: false, errorCode: "network"`.

아직 확인하지 않은 것: 실제 브라우저에서의 렌더링(이 환경에 브라우저 런타임이 없음),
타일 화질, 터치 조작, 배포된 GitHub Pages URL. 로컬 또는 배포 후 한 번 열어 확인해 주세요.

## GitHub Pages 배포

`.github/workflows/ci-pages.yml` 워크플로가 모든 push·PR에서 `node --test`를 돌리고,
`main`에서는 저장소 루트를 정적 사이트로 배포합니다 — **빌드 없음, npm install 없음**(의존성 0개).

1. 저장소를 만들고 `main`을 push.
2. GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. 다음 `main` push, 또는 `main`에서 수동 **Run workflow**로
   `https://<user>.github.io/sunrise-azimuth-map/`에 배포됩니다.

## 프로젝트 구조

```
.
├── index.html                  # 앱 셸 (기본 한국어, app.js가 문자열 교체)
├── styles.css                  # 다크 글래스 반응형 UI
├── bin/
│   └── sunrise-azimuth.mjs     # 의존성 없는 CLI (텍스트 + --json, --terrain)
├── src/
│   ├── solar.js                # NOAA 태양 계산식, 방위선, 지평선 가림 수학
│   ├── presets.js              # 기본 좌표 + 빠른 날짜 프리셋
│   ├── elevation.js            # 키 없는 Open-Meteo 고도 조회 (배치/캐시/타임아웃)
│   └── app.js                  # Leaflet 오버레이, 요약, 정면 비교, 차트, i18n, URL 상태
├── tests/
│   ├── solar.test.mjs          # 34개
│   ├── elevation.test.mjs      # 9개
│   └── cli.test.mjs            # 20개 (CLI 실행, fetch 스텁 — 네트워크 없음)
├── SKILL.md                    # CLI용 AI 에이전트 안내서 (플래그, JSON 필드, 한계)
├── .github/workflows/ci-pages.yml
├── package.json                # "type": "module", bin/exports, scripts: test/start — 의존성 0
├── CONTRIBUTING.md
├── LICENSE                     # MIT © 2026 OpenDial-KR
├── README.md / README.ko.md
└── .gitignore
```

## 데이터 출처

- 천문 계산식: **NOAA Global Monitoring Laboratory — Solar Calculator** (J. Meeus).
- 고도: **Open-Meteo Elevation API**(<https://open-meteo.com/>)가 제공하는 **Copernicus DEM GLO-90**
  (© DLR e.V. 2010–2014, © Airbus Defence and Space GmbH 2014–2018, COPERNICUS, 유럽연합·ESA 제공).
- 지도 타일: **Esri World Imagery**(Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community),
  **© OpenStreetMap contributors**.
- 지도 라이브러리: **Leaflet 1.9.4**(BSD-2-Clause), unpkg에서 SRI 무결성 검증과 함께 로드.

## 라이선스

[MIT](LICENSE) © 2026 OpenDial-KR
