# MIRA Launchpad Level 1 — 펌웨어 연동 매뉴얼 (Firmware Integration Manual)

**버전:** v1.12 (2026-12-12, 대시보드 캘리브레이션 버튼을 펌웨어 실제 엔드포인트에 연결 — `POST /api/v1/calib/gyro|accel|mag`, `GET /api/v1/calib/status`)
**대상:** ESP32 펌웨어 개발자, 대시보드 개발자
**기준 펌웨어:** MiraCamV1 (`MiraCamV1.ino`, `DashboardHttp.cpp/.h`, `DashboardProbe.cpp/.h`, `SatelliteBle.cpp/.h`, `BoardConfig.h`, `START.md`)
**기준 스키매틱:** `MIRA-LAUNCHPAD_ESP32_CAM_V1.5.pdf` (Rev V1.5, 2026-11-19, 5 sheets) — 분석 보고서 `~/workspace/mira-schematic/analysis.md` (2026-12-11)
**대시보드 구현:** `src/mission/firmware.ts`, `src/lib/session.ts`, `src/hooks/useMiraTelemetry.ts`

**주의:** v1.2는 실제 펌웨어 소스를 직접 읽어 확인한 내용이다. v1.0/v1.1의 WebSocket `/ws`, `/data`, `/health`, `/capture`, `led.set`, `rtc.sync` 등은 이 펌웨어에 **없다**. `src/mission/protocol.ts`의 확장 계약은 여전히 연동 제안일 뿐이며, 실제 펌웨어가 구현했다는 가정이 아니다. v1.3은 스키매틱 분석 결과를 반영한다. v1.4는 폴링 주기와 자세 반응을 바꾼다(§1 폴링, §3, §9 참조). v1.5는 대시보드를 100 ms 초실시간에 맞춘다(§1 폴링, §3, §9 참조). **v1.6은 펌웨어 파일(`MiraCamV1.ino`)을 직접 다시 읽어 확인한 확정 내용을 반영한다: `SAMPLE_INTERVAL_MS`는 200(5 Hz), `POST /api/v1/rtc` 존재, 솔라 INA U7(0x45) 읽기(`solar_v`/`solar_a`/`solar_w`), `battery_pct_est`(3.0 V=0% ~ 4.2 V=100% 선형 추정치), LED_CTL(GPIO15) 구동(`POST /api/v1/color/led-ctl`). v1.5에 "진행 중/예정"으로 적었던 항목이 파일에 들어 있음을 확인했으므로, 이 매뉴얼 v1.6은 그 표기를 확정 내용으로 고친다.** 단, 펌웨어는 컴파일 미검증이므로 **Arduino IDE 빌드 확인이 필요하다**. 이 매뉴얼 v1.6은 펌웨어 변경을 설명으로만 적으며, 펌웨어 파일 자체는 대시보드 저장소에 올리지 않는다. **v1.8은 컬러센서 대시보드 연동을 반영한다: 펌웨어가 이미 발행하는 `color`·`optical_status.led_ctl`을 대시보드가 표시하고, `POST /api/v1/color/led-ctl` 토글을 연결한다(§6.1·§6.2).** **v1.9는 MPU9250 드리프트·끊김 수정이다: 펌웨어 Mahony 9축 AHRS(100 Hz, §3.5)와 대시보드의 필터 쿼터니언 우선 사용·자세 필터 상태 표시. 펌웨어는 컴파일 미검증이므로 Arduino IDE 빌드 확인이 필요하다.** **v1.10은 자세 고속 스트림과 텔레메트리 분리 전송이다: 펌웨어 `SAMPLE_INTERVAL_MS` 200→500 ms(2 Hz), `GET /api/v1/attitude` 신설 — 100 Hz Mahony 결과를 센서 읽기 없이 50 ms 폴링으로 제공하고, 대시보드는 자세 관련 곳(중앙 3D·자세 페이지·항공계기)에만 이 스트림을 쓰고 나머지는 500 ms 텔레메트리로 표시한다(§1 폴링, §3.5, §9 참조). 펌웨어는 컴파일 미검증이므로 Arduino IDE 빌드 확인이 필요하다.** **v1.11은 대시보드 3D 자세 시각화 근본 개선이다(§3.5.2): WebSocket 우선·HTTP 50 ms 폴링 폴백, 자세 프레임 검증·시퀀스 게이트(중복·역전 거부, 재시작 허용), 정지 떨림 억제(펌웨어 still 신호 이용, 강한 deadband 없음), 미세 움직임 지수 수렴(smoothing 30/s), 방향 초기화(쿼터니언 기준 영점)·절대/상대 모드, 퓨전·텔레메트리 속도·렌더링 FPS·자기장 간섭 경고 표시, 보정 버튼(펌웨어 미지원으로 비활성화). 펌웨어 변경 없음 — 대시보드만 바꾼다. 펌웨어는 컴파일 미검증이므로 Arduino IDE 빌드 확인이 필요하다.** **v1.12는 대시보드 캘리브레이션 버튼을 펌웨어 실제 엔드포인트에 연결한다(§1.1·§3.6·§9): 자이로 보정 `POST /api/v1/calib/gyro`, 가속도 6면 보정 `POST /api/v1/calib/accel` + `{"face": "px"|"nx"|"py"|"ny"|"pz"|"nz"}`, 자력계 보정 `POST /api/v1/calib/mag` + `{"action": "start"|"save"|"reset"}`, 상태 조회 `GET /api/v1/calib/status`. 단일 `POST /api/v1/calibrate` 경로는 펌웨어에 존재한 적이 없으므로 대시보드 클라이언트에서 제거했다. 펌웨어 AHRS는 x-io Fusion 방식 100 Hz(부팅 자이로 바이어스 300샘플, 6면 가속도 오프셋·스케일, hard/soft-iron 자력계, NVS 저장)이며, 보정 결과는 `mira-ahrs` 네임스페이스 `cal-v1` 키에 저장돼 재부팅 후에도 유지된다. 펌웨어는 컴파일 미검증이므로 Arduino IDE 빌드 확인이 필요하다.** 스키매틱에 없는 내용은 "미확인"으로 표기하며, 스키매틱으로 확정되지 않은 24건은 §10의 확인 필요 목록에 있다.

---

## 1. 개요

MIRA Launchpad Level 1은 ESP32-CAM 기반 큐브위성 키트와 웹 대시보드(Mission Control)로 구성된다. 장치는 Wi-Fi AP를 열고, 대시보드는 HTTP 세션으로 로그인한 뒤 자세는 `/api/v1/attitude`를 50 ms마다, 나머지는 텔레메트리를 500 ms마다 조회한다(펌웨어 샘플 자체는 500 ms마다 새로워진다).

- **연결:** Wi-Fi AP `MIRA-SAT`, AP IP `192.168.4.1`, 접속 주소 `http://192.168.4.1/`
- **전송:** HTTP만 사용한다. WebSocket은 없다.
- **인증:** HTTP Basic(ID `MIRASAT` + `BoardConfig.h`의 HTTP 비밀번호) + 세션 쿠키. 비밀번호 값을 문서·코드·커밋에 적지 않는다. 대시보드에 비밀번호를 하드코딩하지 않는다.
- **형식:** JSON, UTF-8. 텔레메트리 한 개는 하나의 JSON 객체(`schema: "mira.cam-v1.sample"`).
- **폴링 (분리 전송):** 펌웨어 샘플링 주기는 500 ms(`SAMPLE_INTERVAL_MS = 500` — 샘플링 태스크가 500 ms마다 `takeSample()`을 호출해 `sequence`를 하나 올리고 스냅샷을 발행한다. `GET /api/v1/telemetry`는 그 스냅샷을 그대로 돌려줄 뿐 요청 때마다 샘플링하지 않는다). 자세는 별도 경량 엔드포인트 `GET /api/v1/attitude`가 맡는다: 100 Hz Mahony 필터 스냅샷(쿼터니언 `quat_xyzw`[x,y,z,w]·보정 자이로 `gyro_dps_corr`·AHRS 스텝 `sequence`·`uptime_ms`·`still`·`mag_calibrated`, 약 200바이트)만 보내고 센서를 일절 읽지 않으므로, 대시보드는 50 ms마다 조회한다. 새 자세 프레임이 나온 뒤 최대 50 ms 안에 받아오는 것이 목적이다. 같은 `sequence`를 다시 읽은 조회는 무시한다. 나머지 값(온도·습도·기압·배터리·거리·색상·광량)은 500 ms 텔레메트리로 표시하고, 대시보드도 500 ms마다 조회한다. 새 텔레메트리 샘플이 나온 뒤 최대 500 ms 안에 받아온다. 두 스트림의 `sequence`는 별개 namespace이다(자세 `sequence`는 100 Hz AHRS 스텝 수, 텔레메트리 `sequence`는 500 ms 샘플 수). 자세 스트림이 끊기면 대시보드는 마지막 자세를 유지하고, 텔레메트리가 1.5 s 넘게 안 오면 해당 값들을 "수신 대기"로 표시한다. 구 펌웨어(자세 엔드포인트 404)에서는 500 ms 텔레메트리의 `imu.quat_xyzw`로 폴백한다. 3D 자세 반응은 폴링보다 화면 쪽이 좌우한다: 새 자세 프레임이 오면 표시 자세(숫자·그래프)를 지체 없이 그대로 적용하고(표시 루프 lerp·50 ms 발행 스로틀 제거), 3D 모델은 샘플 사이를 보간한다(`src/lib/attitudeSmoother.ts` — 새 목표까지 측정 샘플 간격의 80%인 약 100 ms 동안 smoothstep slerp, 보간이 끝나면 다음 샘플까지 마지막 MPU9250 보정 자이로(`imu.gyro_dps_corr`)로 데드레커닝하되 250 ms·2°/s 데드밴드로 제한. 드리프트 보정은 스냅이 아니라 다음 보간에 흡수하고, 한 샘플에 45° 넘는 점프만 즉시 적용). 그래프(자세·광량·스펙트럼·배터리·환경)도 새 샘플마다 스냅샷을 즉시 발행해 갱신한다. 히스토리는 차트 창 60초분(600개)으로 제한하고, 텔레메트리 평탄 목록은 최근 300개로 제한한다.
- **주의 — 펌웨어 확정 상태 (2026-12-12 파일 확인):** `SAMPLE_INTERVAL_MS`는 **500**(2 Hz)이다. 대시보드는 텔레메트리를 500 ms 주기로 조회하므로 새 샘플을 최대 500 ms 안에 받아오고, 자세는 `/api/v1/attitude`를 50 ms 주기로 조회하므로 새 자세 프레임을 최대 50 ms 안에 받아온다. 같은 `sequence`를 다시 읽은 폴링은 화면 갱신·히스토리·그래프에 반영하지 않으므로, 배터리·환경 그래프는 여전히 새 샘플이 나올 때만 움직이고, 더 빠른 자세 폴링이 ESP32 센서 작업을 늘리지도 않는다(자세 엔드포인트는 센서를 읽지 않는다). **펌웨어는 컴파일 미검증이므로 Arduino IDE 빌드 확인이 필요하다.**

### 1.1 엔드포인트 목록 (실제)

| 메서드·경로 | 용도 | 인증 |
|---|---|---|
| `GET /` | `/launchpad/`로 리다이렉트 | 없음 |
| `GET /launchpad/` | 정적 대시보드 자산 (gzip, ETag) | 없음 |
| `POST /api/v1/session` | 세션 생성 (204 + `Set-Cookie`) | Basic + `X-Mira-Client: dashboard` |
| `GET /api/v1/session` | 세션 유효 확인 (유효 시 204, 아니면 401) | `X-Mira-Client` 헤더 필요 |
| `DELETE /api/v1/session` | 세션 종료, 쿠키 폐기 | 세션 |
| `GET /api/v1/telemetry` | 텔레메트리 JSON 1개 | 세션 쿠키 또는 Basic |
| `GET /api/v1/photo` | JPEG 정지사진 1장 | 세션 쿠키 또는 Basic |
| `POST /api/v1/rtc` | DS3231 시계 설정 (§7) | 대시보드 세션 필수 |
| `POST /api/v1/color/white` | 흰색 보정 시작 (202 `{"request_id": N}`) | 대시보드 세션 필수 |
| `POST /api/v1/color/led-test` | RGB 원색 테스트 (202) | 대시보드 세션 필수 |
| `POST /api/v1/color/led-white?action=preview\|save&g=<0-255>&b=<0-255>` | 흰색 밝기 미리보기/저장 (200, 빨강 고정 255) | 대시보드 세션 필수 |
| `POST /api/v1/color/led-ctl` | 색상 센서 모듈 조명 LED_CTL(GPIO15) 켜기/끄기 (§6) | 대시보드 세션 필수 |
| `POST /api/v1/calib/gyro` | 자이로 바이어스 재측정 — 약 3초, 위성 정지 상태 (§3.6) | 대시보드 세션 필수 |
| `POST /api/v1/calib/accel` | 가속도 6면 보정 1면 샘플 — `{"face": "px"\|"nx"\|"py"\|"ny"\|"pz"\|"nz"}`, 해당 면이 아래로 (§3.6) | 대시보드 세션 필수 |
| `POST /api/v1/calib/mag` | 자력계 보정 — `{"action": "start"\|"save"\|"reset"}` (§3.6) | 대시보드 세션 필수 |
| `GET /api/v1/calib/status` | 보정 작업 상태·면별 진행·오프셋/스케일·자력계 수집 상태 (§3.6) | 세션 쿠키 또는 Basic |

### 1.2 없는 엔드포인트 (호출하지 말 것)

`/health`, `/data`, `/ws` (WebSocket), `/capture`, `/cmd`, `/rtc_reset`, `/token_grant`, `/flash_on`, `/flash_off`, `/uno_led_on`, `/uno_led_off`, `/api/v1/calibrate` (단일 보정 경로 — 실제 경로는 `/api/v1/calib/*` 4개, §3.6), 그리고 `led.set`, `rtc.sync`, `ble.connect` / `ble.disconnect`, `attitude.zero`, `camera.preview` 엔드포인트는 없다. 단, RTC 동기화는 `POST /api/v1/rtc`로 존재한다(§7) — `rtc.sync`라는 명령 엔드포인트가 없을 뿐이다. 대시보드는 없는 기능을 "펌웨어 미지원"으로 표시하고 버튼을 비활성화한다.

### 1.3 CORS

펌웨어는 CORS 헤더를 보내지 않는다. 브라우저에서 다른 오리진으로 직접 fetch하면 CORS/프리플라이트에서 실패한다. 대시보드는 개발 서버(Vite) 프록시를 경유한다: `vite.config.ts`의 `server.proxy`가 `/api/v1`을 `VITE_MIRA_TARGET`(기본값 `http://192.168.4.1`)으로 전달한다. 배포된 대시보드(Vercel 등)는 위성 AP IP에 닿지 않으므로, 실물 연결은 로컬 실행(`npm run dev`) 또는 위성 자체가 서빙하는 페이지에서 한다.

---

## 2. 세션과 인증

### 2.1 세션 발급

```
POST /api/v1/session
X-Mira-Client: dashboard
Authorization: Basic <base64(ID:비밀번호)>
→ 204 No Content
Set-Cookie: mira_session=<32자리 hex>; Path=/api/v1/; HttpOnly; SameSite=Strict
```

- 세션은 30분 미사용 시 만료된다. 재시작, 세션 교체(최대 2개 초과), 로그아웃 시 폐기된다.
- 새로고침해도 쿠키가 살아 있으면 세션이 이어진다.
- 로그인 화면의 프로브는 `GET /api/v1/session`으로 기존 세션 재개(204)를 먼저 시도하고, 아니면 `POST /api/v1/session`으로 로그인한다. 둘 중 하나라도 204면 위성이 응답한 것이다.

### 2.2 인증 규칙 (`authorizeApi`)

- `X-Mira-Client` 헤더가 있으면 유효한 세션 쿠키가 필요하다.
- 헤더가 없으면 `/api/v1/telemetry`와 `/api/v1/photo`는 HTTP Basic만으로 호출할 수 있다.
- `/api/v1/color/*`와 `/api/v1/rtc`는 대시보드 세션이 필수이다. Basic만으로는 403 "Dashboard client required"이다.
- 세션 만료(401) 시 대시보드는 로그인 화면으로 돌려보낸다. 로그아웃은 `DELETE /api/v1/session`을 보낸다.

---

## 3. 텔레메트리 (`GET /api/v1/telemetry`)

500 ms마다 샘플링된다(`SAMPLE_INTERVAL_MS = 500`, 2 Hz). 대시보드는 500 ms마다 조회해 새 샘플을 최대 500 ms 안에 받아오며, 같은 `sequence`를 다시 읽은 조회는 무시한다. 응답 헤더 `X-Mira-Sample-Age-Ms`에 샘플 경과 시간이 들어 있다. 자세는 별도로 `GET /api/v1/attitude`를 50 ms마다 조회한다(§3.5).

### 3.1 전체 예시 (필드명·단위 기준)

```json
{
  "schema": "mira.cam-v1.sample",
  "sequence": 42,
  "uptime_ms": 123456,
  "environment": {"temperature_c": 24.5, "humidity_pct": 40.1, "pressure_hpa": 1013.2},
  "imu": {"accel_g": [0, 0, 1], "gyro_dps": [0, 0, 0], "mag_counts": [100, 0, 0]},
  "rtc": {"status": "ok", "local_time": "2026-12-11T22:00:00", "clock_synced": false},
  "power": {"battery_v": 3.9, "battery_pct_est": 75.0, "load_a": 0.35, "bus_power_w": 1.365, "shunt_ohms": 0.1, "shunt_mv": 35,
            "ina_main_type": "INA226", "solar_v": 5.1, "solar_a": 0.12, "solar_w": 0.61, "solar_status": "ok", "ina_solar_type": "INA226"},
  "cds_v": [1.0, 2.0, 3.0, 4.0],
  "color": {"chip_id": 68, "model": 68, "clear": 1000, "red": 500, "green": 600, "blue": 400,
            "gain": 1, "integration_ms": 154, "saturated": false, "name": "white",
            "white_calibrated": false, "preview_rgb": [255, 255, 255]},
  "optical_status": {"rgb_led_interval_ms": 200, "rgb_led": "applied", "rgb_led_pwm": [255, 170, 190],
                     "tcs34725": "ok", "ack_0x52": true, "distance": "ok", "led_ctl": "on", "led_ctl_gpio": 15},
  "front_distance_raw_mm": 450,
  "front_distance_mm": 450,
  "white_calibration": {"status": "idle", "request_id": 0, "collected": 0, "target": 10,
                        "stored": false, "applied": false, "white_rgb": [0, 0, 0]},
  "led_white_balance": {"green": 170, "blue": 190},
  "camera_ready": true, "camera_model": "OV3660", "camera_enabled": true,
  "ap_ready": true, "ap_clients": 1,
  "sensor_bus_enabled": true, "sensor_bus_ready": true, "sensor_bus_status": "ok",
  "sensor_bus_scan_attempt": 1, "sensor_bus_sda": 13, "sensor_bus_scl": 14,
  "sensor_bus_ack": [104, 105, 118, 68, 82, 41, 72, 65, 50],
  "ble_bridge": {"enabled": false},
  "status_led": {"status": "ok", "red": false, "green": true, "blue": true},
  "satellite_ble": {"enabled": true, "name": "MIRA-A01", "collector": true, "peers": []}
}
```

### 3.2 필드 설명

| 필드 | 타입·단위 | 설명 |
|---|---|---|
| `schema` | string | 항상 `"mira.cam-v1.sample"`. 아니면 프레임 제외. |
| `sequence` | number (≥1) | 단조 증가 카운터. 역행하면 프레임 제외. |
| `uptime_ms` | number | 장치 uptime ms. 감소는 재부팅. |
| `environment.temperature_c` / `humidity_pct` / `pressure_hpa` | °C / % / hPa | BME280(0x76). 센서 미준비 시 필드 없음. |
| `imu.accel_g[3]` / `gyro_dps[3]` / `mag_counts[3]` | g / dps / counts | MPU9250(0x69) 원시값. `gyro_dps`는 바이어스 미보정 원시값이다(데드레커닝에는 쓰지 말 것 — 아래 `gyro_dps_corr` 참조). **주의: MPU9250 장착 방향은 스키매틱으로 확정할 수 없다**(PCB 배치 정보 없음). 대시보드의 본체→월드 축 매핑은 센서 프레임이 본체 프레임과 같다는 가정이며, 실물 중력 검증이 필요하다(§10-1). |
| `imu.quat_xyzw[4]` | — [x, y, z, w] | 펌웨어 AHRS 필터링 쿼터니언(§3.5). 센서/본체 프레임, 매 스텝 정규화. 없을 때(구 펌웨어·AHRS 미준비)는 대시보드가 원시값으로 자세를 계산한다. |
| `imu.gyro_dps_corr[3]` | dps | 바이어스 보정 자이로(원시값 − 부팅 보정 바이어스). 3D 데드레커닝은 이것을 쓴다. |
| `imu.ahrs` | object | 필터 상태(§3.5): `filter` `"mahony-9axis"`, `rate_hz` 100, `kp` 7.5, `ki` 1.7, `gyro_bias_dps[3]`, `accel_bias_g[3]`, `mag_offset_counts[3]`, `mag_calibrated` bool, `still` bool, `ready` bool. |
| `rtc.status` | string | `ok` / `clock_needs_setting` / `read_failed` / `invalid_time` |
| `rtc.local_time` | string | `YYYY-MM-DDTHH:MM:SS`. DS3231(0x68) 로컬 시간. |
| `rtc.clock_synced` | boolean | `POST /api/v1/rtc` 성공 후 `true`(DS3231 OSF 플래그를 지우고 `rtcClockSynced=true`로 설정). DS3231이 OSF를 보고하면 `false`로 돌아간다. 동기화 전에는 `false`이다. |
| `power.battery_v` | V | INA 전류 센서(0x44) 실측 전압. **경고: 스키매틱 부품명은 INA219BIDCNT인데 펌웨어는 INA226으로 읽는다**(ID 레지스터 0xFE=0x5449, 0xFF=0x2260 검사). 실장 칩이 INA219면 ID 검사가 실패해 `battery_v`·`load_a`·`bus_power_w`가 발행되지 않는다. 실물 칩 마킹·I2C ID 읽기로 즉시 확정해야 한다. 또 `battery_v`는 배터리 단자 전압(BAT+)이 아니라 **킬스위치·션트 후단 부하 레일 전압**(V_Main_Out_INA)이다. |
| `power.load_a` | A | INA 전류 센서 실측 부하 전류 (션트 0.100 Ω). INA219/INA226 불일치 경고는 `battery_v` 행 참조. |
| `power.bus_power_w` / `shunt_ohms` / `shunt_mv` | W / Ω / mV | INA 전류 센서 실측값. INA219/INA226 불일치 경고는 `battery_v` 행 참조. |
| `power.level_voltage_est_pct` | % | `BATTERY_LEVEL_V` 보정표가 채워져 있을 때만 발행된다. 보정표가 전부 0이면 이 필드 대신 아래 `battery_pct_est`가 온다. |
| `power.battery_pct_est` | % | 보정표가 비어 있을 때의 **선형 추정치**: 3.0 V=0% ~ 4.2 V=100%(리튬폴리머 1셀). 실측 잔량이 아니며, `battery_v`가 부하 레일 전압이라 부하·충전 시 처진다. 대시보드는 보정표 기반 %만 잔량 %로 표시하고, 이 추정치는 전체 텔레메트리 원문에서 확인한다. |
| `power.solar_v` / `solar_a` / `solar_w` | V / A / W | 솔라 INA U7(0x45) 실측값. `solar_v`는 패널 측 버스 전압, `solar_a`는 0.1 Ω 션트 R27을 통한 충전 전류(양수면 패널에서 보드로 흐르는 방향), `solar_w`는 둘의 곱이다. U7을 읽지 못하면 `solar_status: "unavailable"`이 오고 이 필드들은 없다. |
| `power.solar_status` / `ina_main_type` / `ina_solar_type` | string | 솔라 측정 상태(`ok` / `unavailable`), 메인·솔라 INA 칩 판별 결과(`INA226` / `INA219` / `unknown`). |
| `cds_v[4]` | V | ADS1115(0x48) 전압, 범위 ±4.096 V. 채널 실패 시 해당 원소 `null`. 대시보드는 상대 밝기 0–100(`V/4.096*100`)으로 표시하며, lux가 아니다. 순서 [X, -X, Y, -Y]는 **펌웨어가 보내는 순서 기준**이다. 어느 CdS(CdS1~4)가 본체의 어느 면인지 스키매틱에 표기가 없어 미확인이다(§10-2). |
| `color.chip_id` / `model` | number | 색상 센서: TCS34725 ID 0x44 / TCS34727 ID 0x4D (0x29). |
| `color.clear` / `red` / `green` / `blue` | 0–65535 counts | 색상 센서 raw. |
| `color.gain` / `integration_ms` / `saturated` / `name` / `white_calibrated` / `preview_rgb[3]` | — | 측정 조건과 판정 결과. |
| `optical_status.rgb_led` | string | `applied` / `off_dark` / `off_invalid_sample` / `test` / `white_preview` / `disabled` / `driver_unavailable` / `write_failed` |
| `optical_status.rgb_led_pwm[3]` | 0–255 | D7/D8 RGB PWM. **명명 주의: 펌웨어는 이 LED를 D6/D7이라 부르지만, 스키매틱에서 D7/D8이 RGB LED이고 D6은 다이오드(MMSD4148)이다.** 문서·대시보드에서는 스키매틱 번호 D7/D8을 쓰고, 펌웨어 표기 D6/D7은 병기한다. |
| `optical_status.led_ctl` / `led_ctl_gpio` | string / number | 색상 센서 모듈 조명 LED_CTL 상태(`on` / `off`)와 GPIO 번호(15). 펌웨어가 구동한다(기본 켜짐, `POST /api/v1/color/led-ctl`로 변경). 극성(active-high)은 BoardConfig 가정으로 실물 확인 필요. |
| `optical_status.tcs34725` / `ack_0x52` / `distance` | string / bool / string | 색상 센서 상태, TOF10120 ACK, 거리 상태(`ok` / `disabled` / `no_ack` / `read_failed` / `out_of_range`). TOF10120 커넥터는 **J11**이다(펌웨어 주석·START.md의 "J10"은 오기. J10은 ESP32-CAM 소켓). |
| `front_distance_raw_mm` | mm | TOF10120(0x52) 원시 읽기. 읽기 성공 시에만 존재. |
| `front_distance_mm` | mm | 100–1800 mm일 때만 존재. **측정 범위 0.1–1.8 m** (VL53L1X 0.04–4 m이 아니다). |
| `white_calibration` | object | 흰색 보정 상태(`status`, `request_id`, `collected`, `target`, `stored`, `applied`, `white_rgb`). |
| `led_white_balance.green` / `blue` | 0–255 | 저장된 흰색 밝기 (빨강 고정 255). |
| `camera_ready` / `camera_model` / `camera_enabled` | bool / string / bool | 카메라 준비 여부와 모델. **펌웨어는 OV3660을 보고한다. 대시보드 표시 라벨은 키트 결정에 따라 OV2640으로 둔다. 카메라 모델은 스키매틱에 기재가 없다**(스키매틱全文에 `OV2640`/`OV3660` 문구 0건). 모듈 실물 확인이 필요하다(§10-4). |
| `ap_ready` / `ap_clients` | bool / number | AP 활성 여부와 접속자 수. STA IP는 보고하지 않는다. |
| `sensor_bus_enabled` / `sensor_bus_ready` / `sensor_bus_status` | bool / bool / string | I2C 버스 상태. `ok` / `wire_begin_failed` / `bus_lines_low` / `scan_timeout` / `scan_error` / `no_ack`. |
| `sensor_bus_sda` / `sensor_bus_scl` | number | SDA GPIO13 / SCL GPIO14. |
| `sensor_bus_ack[]` | number[] | 응답한 I2C 주소 목록(10진수). |
| `ble_bridge.enabled` | bool | 외부 BLE UART 브리지. 이 설정에서는 비활성화. |
| `status_led.status` / `red` / `green` / `blue` | string / bool | TCA9536(0x41) 상태 LED 3종, active-low. 빨강 = 카메라 오류(카메라 켜짐 + 미준비), 초록 = AP 접속자 있음, 파랑 = AP 준비됨. **상태 LED는 개별 on/off만 가능하고 PWM이 없어 색상·밝기 조절이 안 된다**(§6 참조). |
| `satellite_ble.enabled` / `name` / `collector` | bool / string / bool | 내장 BLE. 대표 위성 이름 `MIRA-A01`, `collector: true`(`BLE_COLLECT_PEERS=true`). 상대 위성은 고유 이름과 `false`. 카메라가 켜져 있으면 내장 BLE은 기본으로 쉰다(`ENABLE_BLE_WITH_CAMERA=false`). |
| `satellite_ble.peers[]` | array (최대 2) | 상대 위성 읽기 전용 텔레메트리. §4 참조. |

### 3.3 없는 데이터 (지어내지 말 것)

- **스펙트럼(AS7341) 데이터가 없다.** `spectrum` 필드 자체가 없다. 대시보드는 스펙트럼 페이지를 "펌웨어 미지원"으로 표시하고, 색상 센서(TCS3472) RGBC 값은 전체 텔레메트리 원문에서 확인한다.
- **roll/pitch/yaw는 직접 보내지 않는다.** 대신 필터링된 쿼터니언 `imu.quat_xyzw`를 보낸다(§3.5). 대시보드는 쿼터니언에서 roll/pitch/yaw를 뽑아 표시하고, 쿼터니언이 없으면(구 펌웨어) 원시값으로 직접 계산한다.
- **epoch `measuredAt`이 없다.** 수신 시각은 브라우저가 부여한다. RTC `local_time`은 문자열이다.
- **태양전지 충전 전류가 측정된다.** 솔라 INA U7(0x45)을 읽어 `power.solar_v` / `solar_a` / `solar_w`와 `solar_status`를 발행한다(§3.2). `solar_a` 양수면 패널에서 보드로 충전 전류가 흐르는 방향이다. 배터리 전류(`load_a`)는 INA 전류 센서 실측이다.
- **배터리 잔량 %는 추정치로 온다.** `BATTERY_LEVEL_V` 보정표가 비어 있어 `level_voltage_est_pct` 대신 `battery_pct_est`(3.0 V=0% ~ 4.2 V=100% 선형 추정치)가 발행된다. 실측이 아니므로 대시보드는 보정표 기반 %만 잔량 %로 표시한다.
- **전력 데이터 자체가 안 나올 수 있다.** 스키매틱 부품명 INA219와 펌웨어 전제 INA226이 다르다(§3.2 `power.battery_v` 행 참조). 실장 칩이 INA219면 `battery_v`·`load_a`·`bus_power_w`가 발행되지 않는다.

### 3.4 대시보드 매핑 (`src/mission/firmware.ts`)

`v1Satellite(raw, receivedAt)`가 샘플을 대시보드 Satellite 모델로 바꾼다. `schema`·`sequence`·`uptime_ms` 검증 실패 시 `null`을 반환한다. `v1Network`는 AP 전용 네트워크 상태(`staIp: null`)를 만든다. `v1PeerSatellite`는 BLE 피어를 Satellite B로 바꾼다(§4). 배터리 `percent`는 `number | null`이다. `imu.quat_xyzw`는 노름이 0.5–2 밖이면 버리고, `gyro_dps_corr`와 `imu.ahrs`는 있을 때만 `Satellite.imu`/`Satellite.ahrs`에 담는다.

### 3.5 자세 AHRS와 드리프트 원인 분리 (Mahony 9축, 100 Hz)

펌웨어(`MiraCamV1.ino`, 로컬 파일만 — 저장소에 올리지 않음)가 MPU9250 자세를 직접 계산한다. 필터는 100 Hz 내부 태스크(`mira-ahrs`, 10 ms)로 돌고, 그 결과는 두 갈래로 나간다. 전체 텔레메트리에는 500 ms마다 `imu.quat_xyzw`·`gyro_dps_corr`·`imu.ahrs`를 싣고, 경량 엔드포인트 `GET /api/v1/attitude`(§3.5.1)는 같은 결과를 센서 읽기 없이 50 ms 폴링으로 제공한다.

- **필터:** Mahony 9축 AHRS. 상수 `MAHONY_KP = 7.5`, `MAHONY_KI = 1.7` (Ki 적분항이 장기 드리프트를 보정; 적분은 ±1 rad/s로 클램프). 자이로는 rad/s로 통일하고 측정된 dt(최대 0.1 s로 클램프)를 쓰며, 쿼터니언은 매 스텝 정규화한다. 자력계가 안 읽히면 그 스텝은 6축(가속도+자이로)으로 돈다.
- **자이로 바이어스 보정:** 부팅 시 정지 상태에서 300개 샘플(약 3 s) 평균. 이후 모든 자이로 값에서 뺀다. 바이어스는 `imu.ahrs.gyro_bias_dps`로 발행한다.
- **가속도계 바이어스 보정:** 같은 300개 샘플 평균에서 중력 방향(1 g 단위벡터)을 빼서 그 방향의 오프셋만 제거한다. 위성을 수평으로 둘 필요는 없고, 가만히 두기만 하면 된다.
- **자력계 hard-iron 보정:** 축별 min/max를 계속 추적해 `(min+max)/2`를 오프셋으로 쓴다. 축별 범위가 200 counts를 넘을 때만 그 축 오프셋을 적용하고, 3축이 모두 넘으면 `mag_calibrated: true`이다. 보정이 끝나려면 위성을 천천히 한 바퀴 돌려야 한다. 모터·금속·배터리 근처에서는 자력계가 왜곡될 수 있어, 그럴 때는 오프셋이 천천히 다시 잡힌다.
- **정지 재보정:** 보정된 자이로가 2°/s 미만이고 |가속도|가 1 g ± 0.05 g인 상태가 1 s(100 스텝) 이어지면 정지로 보고, 바이어스를 스텝마다 0.05%씩 천천히 다시 맞춘다. 움직이는 동안에는 절대 건드리지 않는다.
- **I2C 공유:** 100 Hz 태스크와 500 ms 샘플러가 MPU 레지스터를 번갈아 읽으므로 `ahrsI2cMutex`로 감싼다. 뮤텍스를 못 잡은 스텝은 건너뛰고, 샘플러를 막지 않는다.
- **대시보드 사용법:** `imu.quat_xyzw`가 있으면 그것을 우선 쓰고(`resolveLiveAttitude`, `src/lib/sensorAttitude.ts`), 없으면 기존 accel/mag 계산으로 폴백한다. 3D 뷰어의 slerp 보간·데드레커닝(PR #16)은 그대로이며, 데드레커닝 자이로는 바이어스 보정된 `gyro_dps_corr`를 쓴다. 자세·광량 페이지에 필터 상태 카드(필터 종류·자이로 바이어스·자력계 보정·정지 재보정·사용 중인 자세 출처)가 있다.

**드리프트 원인 분리 (기여도 순):**

| # | 원인 | 기여도 | 근거·확인법 |
|---|---|---|---|
| 1 | **자이로 바이어스 미보정 (주원인)** | 가장 큼 | 구 펌웨어는 원시 자이로를 그대로 보내고 대시보드가 gz를 적분했으므로, 정지 상태에서도 요가 수 °/s로 흘렀다. 부팅 보정 후 정지 시 요가 멈추는지 확인한다. |
| 2 | **센서 융합 부재** | 큼 | 롤/피치는 샘플 1개짜리 가속도계 값, 요는 자력계 lerp(불안정 게이트가 자주 거부해 사실상 자이로 적분)이라 잡음·드리프트를 잡을 구조가 없었다. Mahony 필터가 100 Hz로 융합한다. |
| 3 | **자력계 미보정** | 중간 | hard-iron 오프셋이 요를 휘게 한다. `mag_calibrated`가 false면 위성을 한 바퀴 돌려 보정이 끝나는지 확인한다. |
| 4 | **2 Hz 텔레메트리 주기** | 끊김만, 드리프트 아님 | 500 ms 간격은 화면 끊김(계단 현상)의 원인이고 드리프트의 원인이 아니다. 자세는 별도 50 ms 스트림(`GET /api/v1/attitude`, §3.5.1)으로 보내고 PR #16 slerp·데드레커닝이 화면을 메우며, 필터가 100 Hz로 돌면서 근본적으로 해결한다. |


### 3.5.1 자세 고속 스트림 `GET /api/v1/attitude` (v1.10)

전체 텔레메트리(`SAMPLE_INTERVAL_MS = 500`, 2 Hz)는 온도·습도·기압·배터리·거리·색상 같은 느린 값에는 충분하지만, 자세를 500 ms마다만 보내면 3D가 계단처럼 끊긴다. 그래서 자세만 별도 경량 엔드포인트로 분리했다.

- **요청:** `GET /api/v1/attitude` — 인증은 텔레메트리와 동일(대시보드 세션 쿠키 또는 Basic, `authorizeApi`). 응답은 약 200바이트 JSON이다.
- **응답(준비됨):** `{"schema":"mira.cam-v1.attitude","sequence":12345,"uptime_ms":67890,"ready":true,"quat_xyzw":[x,y,z,w],"gyro_dps_corr":[gx,gy,gz],"still":false,"mag_calibrated":true}` — `quat_xyzw`는 Mahony 쿼터니언 [x, y, z, w], `gyro_dps_corr`는 바이어스 보정된 자이로(°/s), `sequence`는 100 Hz AHRS 스텝 수(텔레메트리 `sequence`와 별개 namespace), `uptime_ms`는 해당 스텝의 `millis()`이다.
- **응답(미준비):** AHRS 태스크가 아직 스텝을 만들지 못했거나 MPU가 다운된 상태면 `{"schema":"mira.cam-v1.attitude","sequence":0,"uptime_ms":<millis>,"ready":false}`를 200으로 보낸다. 대시보드는 이 경우 마지막 자세를 유지한다.
- **구현:** 100 Hz AHRS 태스크(`mira-ahrs`)가 매 스텝 뒤 `ahrsI2cMutex` 안에서 쿼터니언·보정 자이로·스텝 sequence를 작은 스냅샷(`ahrsQuatSnap`·`ahrsGyroCorrDps`·`ahrsAttitudeSeq`·`ahrsAttitudeMs`)에 복사한다. 핸들러는 같은 뮤텍스를 5 ms 타임아웃으로 잡고 복사본만 읽는다 — I2C를 건드리지 않으므로 샘플러를 막지 않고, 반쯤 갱신된 쿼터니언을 읽을 수 없다. 뮤텍스를 못 잡으면 503 `attitude_busy`를 보내고 대시보드는 마지막 자세를 유지한다.
- **폴링:** 대시보드는 50 ms마다 조회한다(`ATTITUDE_POLL_MS = 50`). 100 Hz 필터 스텝 사이에서 최대 ~5스텝 뒤처지고, 20 ms로 더 빠르게 해도 필터 자체가 100 Hz라 새로워지는 정보가 없고 HTTP 오버헤드만 늘어나므로 50 ms로 정했다. 같은 `sequence`를 다시 읽으면 무시한다.
- **동기화:** 두 스트림은 `sequence`와 시간으로 맞춘다. 대시보드는 자세 프레임의 `receivedAt`(브라우저 수신 시각)으로 신선도를 재고, 500 ms 넘게 새 프레임이 없으면 자세 스트림을 끊김으로 보고 마지막 자세를 유지한다. 텔레메트리는 1.5 s 넘게 성공 폴링이 없으면 해당 값들을 "수신 대기"로 표시한다. 자세 프레임만으로 스냅샷 히스토리를 쌓지 않는다(60 s 차트 창이 넘치지 않게 텔레메트리 샘플 때만 히스토리에 추가한다).
- **폴백:** 구 펌웨어는 `/api/v1/attitude`에 404를 보낸다. 대시보드는 그 경우 자세 루프를 멈추고 500 ms 텔레메트리의 `imu.quat_xyzw`로 자세를 표시한다(분리 전 동작과 동일).
- **WebSocket 우선 (v1.11, 대시보드만):** 펌웨어에 WebSocket 서버가 아직 없다(2026-12-12 로컬 `MiraCamV1` 소스 확인 — WebSocket 서버 코드 자체가 없음). 그래서 대시보드는 세션마다 `ws(s)://<호스트>/api/v1/attitude`를 먼저 시도하고, 2초 안에 연결·프레임이 없거나 소켓이 끊기면 50 ms HTTP 폴링으로 영구 폴백한다. WebSocket이 생기면 같은 경로·같은 `mira.cam-v1.attitude` JSON 프레임을 보내면 되고, 대시보드는 코드 변경 없이 WebSocket으로 받는다(검증·시퀀스 게이트는 두 전송 방식에 동일하게 적용된다). `/ws`라는 별도 경로는 없다.
- **주의:** 펌웨어는 컴파일 미검증이므로 Arduino IDE 빌드 확인이 필요하다. 펌웨어 파일 자체는 대시보드 저장소에 올리지 않는다.
**실물 확인이 필요한 부분:** 부팅 보정 때 위성이 정말 정지해 있었는지(흔들리면 바이어스가 틀어진다), 자력계 보정용 한 바퀴 회전 후 `mag_calibrated`가 true가 되는지, 정지 10분 뒤 요 드리프트가 몇 °인지, MPU9250 장착 방향(§10-1, 중력 실험). **펌웨어는 컴파일 미검증이므로 Arduino IDE 빌드 확인이 필요하다.**

### 3.5.2 대시보드 3D 자세 시각화 — 근본 원인 분석과 개선 (v1.11, 대시보드만)

대시보드가 이미 가지고 있던 것(PR #12 100 ms 폴링 → v1.10 50 ms 분리 스트림, PR #16 slerp 보간 + 자이로 데드레커닝, PR #17 항공계기, PR #20 Mahony 쿼터니언 우선 사용) 위에, 코드를 직접 읽어 찾은 근본 원인 6가지와 그 수정이다. 펌웨어는 바꾸지 않았다.

| # | 근본 원인 | 증상 | 수정 (파일) |
|---|---|---|---|
| 1 | 자세 프레임 순서 검증 없음 — `useMiraTelemetry`가 `sequence !== last`만 보고, 뒤집힌(작은) sequence도 적용했다. 늦은 HTTP 응답이 먼저 온 응답을 덮을 수 있었다. | 가끔 자세가 한 프레임 뒤로 점프 | `AttitudeSequenceGate` (`src/lib/attitudeStream.ts`): 엄격히 더 큰 sequence만 적용. 중복·역전은 폐기. sequence 리셋 + `uptime_ms` 1초 이상 후퇴가 함께 오면 펌웨어 재시작으로 보고 허용. 후크와 `useMissionSystem` 엔진 틱 양쪽에 적용. |
| 2 | 쿼터니언 검증이 수신 지점이 아니라 표시 지점에서만 — 후크가 원시 `quatXyzw`를 그대로 `AttitudeFrame`에 저장했다. | 반쯤 갱신된 프레임이 한 틱 동안 렌더될 수 있음 | `parseAttitudePayload()` (`src/lib/attitudeStream.ts`): HTTP·WebSocket 공통 검증 — 스키마·정수 sequence/uptime·유한성·노름 0.5–2, 노름은 정규화. `ready:false`는 null(마지막 자세 유지), 손상 프레임은 예외 → 마지막 자세 유지. |
| 3 | 펌웨어 `still` 플래그를 받기만 하고 쓰지 않음 — 정지 상태의 Mahony 미세 잡음이 매 샘플 새 보간을 열어 모델을 떨게 했다. | 정지 상태에서 지속적인 미세 떨림·드리프트처럼 보임 | `AttitudeSmoother` 정지 고정: `still`일 때 0.5° 이하 변화는 표시 자세를 고정. 0.5° 넘는 움직임은 그대로 따르므로 stale still 플래그가 실제 회전을 얼릴 수 없다. 정지 중에는 자이로 데드레커닝도 멈춘다. 강한 deadband는 쓰지 않았다 — 고정은 펌웨어 자체의 정지 판정이 게이트한다. |
| 4 | 고정 100 ms 보간 창 — 0.2°짜리 미세 움직임에도 100 ms smoothstep을 열어, 정지 잡음이 매번 움직이는 것처럼 보였다. | 정지 떨림 증폭, 느린 회전의 계단감 | 미세 스텝(≤ 2°)은 지수 수렴: `ATTITUDE_SMOOTHING = 30`/s, 프레임 독립적 alpha = 1 − exp(−30·dt). 60 FPS에서 프레임당 ≈ 0.39, 시정수 ≈ 33 ms. 모든 미세 스텝은 끝까지 수렴하므로 느린 실제 회전은 절대 무시되지 않는다(아래 조정법 참조). |
| 5 | 방향 초기화가 두 갈래로 갈림 — 호스트의 영점(RPY 뺄셈)은 개요 화면 표시용, 자세 페이지는 A/B 공통 영점(엔진 명령, B 위성까지 신선해야 동작). 실물 위성 1대만 있을 때는 자세 페이지에서 초기화가 안 됐다. RPY 뺄셈은 피치 ±90° 근처에서도 틀어진다. | "방향 초기화"가 화면에 따라 다르게 동작 | `system.zeroA()` (`src/mission/useMissionSystem.ts`): A 단독 영점. 현재 절대 자세(쿼터니언 포함)를 영점으로 저장하고, 표시는 `displayOrientation`이 쿼터니언 공간에서 `q_rel = q0⁻¹ · q`로 계산한다 — 360° 요·상하 반전에서도 올바르다. `clearZero()`는 절대 방위각 모드로 복귀. 기존 A/B 공통 영점(미션용)은 그대로 둔다. |
| 6 | 속도·간섭을 재지 않음 — 퓨전 속도·스트림 속도·FPS가 표시되지 않았고, AK8963 자기장 간섭 경고가 없었다. | 느림·끊김·요 틀어짐의 원인을 화면에서 알 수 없음 | 자세 페이지 "자세 제어 · 상태" 카드: 전송 방식(WebSocket/HTTP 폴링 50ms/텔레메트리 폴백 500ms), 센서 퓨전 속도(적용 프레임 실측 Hz, AHRS 100 Hz 병기), 텔레메트리 속도(새 샘플 실측 Hz), 렌더링 FPS(3D 프레임 실측), 정지 상태, 자기장 간섭 경고(AK8963 노름이 학습한 기준에서 ±30–40% 벗어나면 경고 — 자세를 바꾸지 않고 안내만 한다). |

**좌표계 (바뀐 것 없음, 확인만):** 센서 좌표계 = 본체 좌표계라는 가정 아래, 본체→월드 변환은 `BODY_TO_WORLD`(X축 기준 −90° 회전) 켤레 변환으로 쿼터니언 전 경로에 적용된다. Euler 직접 회전은 어디에도 없다 — RPY는 표시용 숫자일 뿐이고, 3D는 항상 쿼터니언으로 돈다(짐벌락 없음, 360° 연속 회전·상하 반전 지원). **MPU9250 장착 방향은 스키매틱으로 확정할 수 없어(PCB 배치 정보 없음) 실물 중력 검증이 필요하다** — 검증 전에는 매핑 가정을 바꾸지 않는다(§10.2-1).

**센서 단위·갱신 상태 (확인):** 가속도 g, 자이로 °/s, 자력계 AK8963 raw counts. 자력계는 500 ms 텔레메트리로만 오고 50 ms 자세 프레임에는 없다 — 요의 자기장 보정은 500 ms마다 갱신되고, 그 사이에는 Mahony 필터 내부 상태가 유지된다. `gyro_dps_corr`는 바이어스 보정된 자이로(데드레커닝은 이것만 쓴다 — 원시 `gyro_dps`를 적분하면 보정 전 바이어스가 다시 들어간다).

**주요 파라미터:**
- `ATTITUDE_POLL_MS = 50` (HTTP 폴백), `TELEMETRY_POLL_MS = 500`, AHRS 100 Hz (펌웨어).
- `ATTITUDE_SMOOTHING = 30` (1/s, `src/lib/attitudeSmoother.ts`) — 초기값. 미세 스텝(≤ 2°) 지수 수렴 속도.
- `ATTITUDE_MICRO_STEP_DEG = 2`, `ATTITUDE_STILL_HOLD_DEG = 0.5`, 보간 창 = 측정 간격의 80% (100–200 ms 클램프), 데드레커닝 250 ms 캡·2°/s 데드밴드, 45° 초과 점프는 즉시 적용(영점 재설정).
- 시퀀스 게이트: 재시작 판정 = `uptime_ms` 1초 이상 후퇴와 함께 sequence 감소. 자세 끊김 판정 = 500 ms 무수신, 텔레메트리 끊김 = 1.5 s 무수신.

**smoothing 30 조정법 (실측):** 위성을 10분 정지시켜 3D 모델을 본다. (1) 떨림이 보이면 5씩 낮춘다(25 → 20 → 15). 15 아래로는 내리지 않는다 — 느린 회전이 눈에 띄게 늦어진다. (2) 손으로 천천히 돌렸을 때 모델이 뒤처지면 5씩 높인다(35 → 40). 60을 넘기면 smoothing이 사실상 꺼진다. (3) 바꿀 때마다 "정지 10분 드리프트"와 "90° 회전 후 복귀 오차"를 다시 재고, 값을 `ATTITUDE_SMOOTHING` 한 곳에서만 바꾼다(다른 상수는 건드리지 않는다). 자동 테스트(`scripts/check-attitude.mjs`)는 30을 고정값으로 검증하므로, 값을 바꾸면 테스트의 `ATTITUDE_SMOOTHING` 기대값도 함께 바꾼다.

**캘리브레이션 UI 동작:** 자세 페이지 "자세 제어 · 상태" 카드의 보정 버튼이 펌웨어 실제 엔드포인트에 연결돼 있다(§3.6). 자이로 보정은 `POST /api/v1/calib/gyro`(약 3초, 정지 상태), 가속도 보정은 면 선택(6면, 기본 `nz`) 뒤 `POST /api/v1/calib/accel` + `{"face": ...}`(면당 약 1초, 해당 면이 아래로), 자기계 보정은 `POST /api/v1/calib/mag` + `{"action": "start"|"save"|"reset"}`(수집 시작 → 천천히 전 방향 회전 → 저장)이다. 자이로·가속도 작업은 `GET /api/v1/calib/status` 폴링으로 완료를 확인하고, 저장된 보정 상태는 5초마다 새로고침해 표시한다. 구 펌웨어(404)에서는 버튼이 "펌웨어 미지원" 표시와 함께 비활성화된다. 단일 `POST /api/v1/calibrate` 경로는 펌웨어에 없으므로 호출하지 않는다. 설정 페이지의 기존 보정 카드(LEGACY)는 라이브 모드에서 비활성화된 채로 남아 있다(레거시 명령 엔드포인트가 없음).

### 3.6 센서 보정 — AHRS 캘리브레이션 (`/api/v1/calib/*`, v1.12)

펌웨어 AHRS는 x-io Fusion 방식 9축 필터(100 Hz, in-file 포트 — Arduino 의존성이 아닌 펌웨어 내 구현, gain 0.5, 가속도 거부 15°, 자력계 거부 20°)이며, 보정값은 NVS `mira-ahrs` 네임스페이스 `cal-v1` 키에 저장돼 재부팅 후에도 유지된다. 부팅 시 저장된 보정이 없으면 자이로 바이어스 보정(300샘플, 약 3초, 정지 상태)을 한 번 수행한다. 대시보드는 아래 4개 엔드포인트로 보정을 다시 실행할 수 있다. **단일 `POST /api/v1/calibrate` 경로는 펌웨어에 존재한 적이 없다** — v1.11까지 대시보드에 있던 그 경로의 클라이언트는 v1.12에서 제거했다.

| 메서드·경로 | 요청 | 응답 | 비고 |
|---|---|---|---|
| `POST /api/v1/calib/gyro` | `{}` (빈 JSON) | 202 `{"job_id": N, "status": "running"}` | 자이로 바이어스 재측정, 300샘플·약 3초, 위성 정지 필수 |
| `POST /api/v1/calib/accel` | `{"face": "px"\|"nx"\|"py"\|"ny"\|"pz"\|"nz"}` (또는 `?face=px`) | 202 `{"job_id": N, "face": "pz", "status": "running"}` | 1면 샘플, 100샘플·약 1초, 해당 면이 아래로(지면 방향) + 정지 |
| `POST /api/v1/calib/mag` | `{"action": "start"\|"save"\|"reset"}` | 200 `{"action": "start", "status": "mag_collecting"}` (save는 `mag_offset_counts`·`mag_scale` 포함) | 아래 자력계 흐름 참조 |
| `GET /api/v1/calib/status` | — | 200 `{"schema": "mira.cam-v1.calib", ...}` (아래 스키마) | 작업 상태·면별 진행·보정값 조회 |

- **인증:** 3개 POST는 대시보드 세션 필수(`authorizeDashboard`, `/rtc`·`/color/*`와 동일). `GET /api/v1/calib/status`만 세션 또는 Basic(`authorizeApi`)이다.
- **비동기 작업:** POST는 작업을 걸고 바로 202/200으로 답한다. 실제 측정은 100 Hz AHRS 태스크가 수행하므로 HTTP나 샘플러를 막지 않는다. 자이로·가속도 작업은 정지(`still`) 샘플만 소비한다 — 움직인 샘플은 버려지고, 움직임이 감지되면 작업이 `failed_moved`로 끝나며 기존 보정은 유지된다. 대시보드는 작업 시작 뒤 `GET /api/v1/calib/status`를 500 ms마다 조회해 `job`이 0이 될 때까지 기다린다.
- **자이로:** `GYRO_CAL_SAMPLES = 300`. 평균 바이어스(°/s)를 구해 NVS에 저장하고 `status: "done"`, 움직임 감지 시 `"failed_moved"`(기존 바이어스 유지).
- **가속도 6면:** 면 번호는 `px=0, nx=1, py=2, ny=3, pz=4, nz=5`. 한 번의 호출은 한 면만 측정한다(`status: "face_done"`). 6면이 모두 끝나면 축별 오프셋·스케일을 계산해 NVS에 저장하고 `status: "done"`이 된다. 측정값 범위가 비정상이면 `"failed_range"`. 대시보드는 6개 면 선택 버튼(+X/−X/+Y/−Z/…)과 완료 표시(✓)를 보여주며, 기본 선택은 `nz`(바닥면 — 큐브가 normally 놓인 자세 그대로 측정 가능)이다.
- **자력계:** `start`는 min/max 트래커를 지우고 수집(`calibMagActive`)을 시작한다 — 이후 위성을 천천히 모든 방향으로 돌린다. `save`는 트래커에서 hard-iron 오프셋 `(min+max)/2`과 soft-iron 스케일(평균 범위/축 범위, 0.5–2로 제한)을 계산해 NVS에 저장한다. 축별 범위(span)가 200 counts(`MAG_RANGE_MIN_COUNTS`)를 넘지 않으면 409 `{"error": "mag_span_too_small"}`으로 실패한다 — 더 크게 돌린 뒤 다시 저장한다. `reset`은 저장된 자력계 보정을 지우고 오프셋 0·스케일 1로 되돌린다. 저장된 자력계 보정이 없을 때만 실행 중 트래커가 자동 적용되고, 저장된 보정이 있으면 트래커는 `save`를 누를 때까지 참고용이다.
- **오류 코드:** 401 세션 만료, 404 구 펌웨어(엔드포인트 없음 — 대시보드는 버튼을 비활성화한다), 409 `calib_busy`(다른 보정 작업 실행 중) / `mag_span_too_small`(자력계 저장 시 범위 부족), 503 `ahrs_unavailable`(MPU/AHRS 미기동) / `attitude_busy`(I2C 뮤텍스 획득 실패), 400 `invalid_face` / `invalid_action`.
- **상태 스키마 (`GET /api/v1/calib/status`):** `{"schema": "mira.cam-v1.calib", "job_id": N, "job": 0|1|2 (0=없음, 1=자이로, 2=가속도 면), "status": "idle"|"running"|"face_done"|"done"|"failed_moved"|"failed_range"|"mag_collecting", "still": bool, "fusion_rate_hz": 99.8, "gyro": {"calibrated": bool, "bias_dps": [x, y, z]}, "accel": {"calibrated": bool, "faces_done": [px, nx, py, ny, pz, nz], "offset_g": [x, y, z], "scale": [x, y, z]}, "mag": {"calibrated": bool, "collecting": bool, "span_counts": [x, y, z], "offset_counts": [x, y, z], "scale": [x, y, z], "field_ut": 42.5}}`.
- **대시보드 동작 (`src/mission/firmware.ts` — `requestFirmwareGyroCalibration` / `requestFirmwareAccelCalibration` / `requestFirmwareMagCalibration` / `fetchFirmwareCalibStatus`, `FIRMWARE_CALIBRATION_SUPPORTED = true`; `src/components/MissionConsoleHost.tsx`): 자세 페이지 "자세 제어 · 상태" 카드에서 자이로 보정(버튼 1개), 가속도 보정(면 선택 6개 + 보정 버튼), 자기계 보정(수집 시작·보정 저장·보정 초기화 3개)을 실행한다. 저장된 보정 상태는 세션 시작 시 한 번 조회하고 5초마다 새로고침해, 버튼을 누르기 전에도 자이로 바이어스·가속도 면별 진행(n/6)·자기계 보정 여부를 표시한다. 자이로·가속도 작업은 완료·실패가 확정될 때까지 상태를 폴링한다. 구 펌웨어(404)에서는 버튼이 "펌웨어 미지원"으로 비활성화된다.

**실물 확인이 필요한 부분:** 자이로 보정 때 위성이 정말 정지해 있었는지(흔들리면 `failed_moved`), 6면 보정 뒤 오프셋·스케일이 합리적인지(오프셋 수 0.01 g 수준, 스케일 1 근처), 자력계 한 바퀴 회전 후 `save`가 200을 돌려주고 `mag_calibrated`가 true가 되는지, 재부팅 뒤에도 보정값이 유지되는지(NVS). **펌웨어는 컴파일 미검증이므로 Arduino IDE 빌드 확인이 필요하다.**

---

## 4. BLE 상대 위성 (`satellite_ble.peers`, 읽기 전용)

대표 위성이 수집한 상대 위성 최대 2대의 텔레메트리이다. 대시보드는 이 목록만 표시한다. 연결 요청·LED 제어 엔드포인트가 없으므로, 상대 위성은 **읽기 전용**이다.

```json
{"address": "AA:BB:CC:DD:EE:FF", "name": "MIRA-B02", "connected": true, "rssi_at_scan": -55, "age_ms": 1200,
 "telemetry": {"sequence": 7, "temperature_c": 23, "humidity_pct": 41, "pressure_hpa": 1012,
               "battery_v": 3.8, "distance_mm": 800, "rgb": [10, 20, 30], "camera_ready": true}}
```

- `age_ms`가 3000 ms 미만이고 `connected`일 때만 신선한 값으로 취급한다.
- 피어 텔레메트리에는 자세·CdS·스펙트럼이 없다. 피어의 전방 거리는 피어가 본 물체까지의 거리이며, TOF10120은 물체 ID를 식별하지 못한다.
- 대시보드는 과거의 가상 피어(MIRA-LV1-B/C, UNKNOWN-7F 등 하드코딩 값)를 표시하지 않는다.

---

## 5. 카메라 사진 (`GET /api/v1/photo`)

- JPEG 정지사진 1장을 반환한다. 카메라 미준비 시 503.
- 펌웨어 자체 프로브(`DashboardProbe.cpp`)는 JPEG SOI/EOI, 크기 4–160,000 bytes, `Content-Type: image/jpeg`를 검증한다. 대시보드는 같은 방식으로 검증하되 크기는 최대 2 MB까지 허용한다.
- **프리뷰 스트림은 없다.** 대시보드는 `/api/v1/photo`로 정지사진을 촬영하고 기록한다. 해상도는 펌웨어 기본값이며, 대시보드에서 선택하지 않는다.
- 촬영은 명령이 아니라 사진 GET이다. `capture` 명령·촬영 토큰 엔드포인트는 없다.

---

## 6. LED — 2종 구분 (상태 LED + RGB LED D7/D8)

**정정 (2026-12-12, 스키매틱 V1.5 분석): "ESP32 LED는 색상을 제어하는 LED가 아니다. 켜기/끄기만 된다"는 전제는 틀렸습니다.** 이 말은 LED 2종 중 한쪽(상태 LED)에만 맞습니다.

| LED | 구동 | 제어 가능 여부 | 펌웨어 동작 |
|---|---|---|---|
| 상태 LED 3색(R/G/B, 외부 보드 J19 경유) | TCA9536DGKR(U10, I2C 0x41), 220Ω ×3, active-low | **개별 on/off만 가능 (PWM 없음)** | 자동 구동 전용. 빨강 = 카메라 오류, 초록 = AP 클라이언트 있음, 파랑 = AP 준비됨. 사용자 API 없음. |
| RGB LED D7/D8 (RGB_AAA3528LSEEZGKQBKS, 공통 애노드) | LP5569RTWR(U11, I2C 0x32) | **채널별 8비트 PWM → 색상 혼합·밝기 조절 가능** | 자동 구동 전용. 색상 센서 측정 결과로 1초 주기 자동 추종(측정 → 적분 → 팔레트 색상 설정, 흰색 기본값 R255/G170/B190). |
| Power LED D3 (적색) | +3.3V 직결 | 제어 불가 (상시 점등) | — |
| 충전 LED D4(청색, 완료)/D5(적색, 충전 중) | TP4056 U3 STDBY/CHRG | 제어 불가 (충전 IC 자동) | — |

**명명 주의: 펌웨어는 RGB LED를 D7/D8로 고쳤다(이전 표기 D6/D7은 스키매틱 D6 다이오드와 충돌해 정정됨).** 문서·대시보드에서는 스키매틱 번호 D7/D8을 쓴다.

**대시보드에서 사용자가 켜고 끌 수 있는 LED는 색상 센서 모듈 조명 LED_CTL(GPIO15) 하나뿐이다**(`POST /api/v1/color/led-ctl`, §6.1). 상태 LED는 펌웨어 자동 구동 전용, RGB LED(D7/D8)는 색상 센서 자동 추종 전용이다. 아래 엔드포인트는 LED on/off가 아니라 색상 LED 테스트·보정 기능이다.

| 엔드포인트 | 동작 |
|---|---|
| `POST /api/v1/color/led-test` | 빨강 → 초록 → 파랑 → 꺼짐을 ~2초씩 순환 (202) |
| `POST /api/v1/color/white` | 흰색 보정 시작 (202 `{"request_id": N}`) |
| `POST /api/v1/color/led-white?action=preview\|save&g=<0-255>&b=<0-255>` | 흰색 밝기 미리보기/저장 (200, 빨강 고정 255) |

### 6.1 `POST /api/v1/color/led-ctl` — 색상 센서 모듈 조명

```
POST /api/v1/color/led-ctl
Content-Type: application/json
{"on": true}   // ?on=1 쿼리 형태도 받는다
→ 200 {"led_ctl": "on", "gpio": 15}
```

- TYE-CS001 모듈(J18)의 내장 조명 LED를 켜고 끈다. 스키매틱 경로 J10-4 ↔ J18-5, GPIO15. 기본 켜짐.
- 대시보드 세션 필수. 오류: 401 세션 만료, 503 `led_ctl_unavailable`, 400 `invalid_led_ctl`.
- 상태는 텔레메트리 `optical_status.led_ctl`(`on`/`off`) + `led_ctl_gpio`(15)로 매 샘플 보고된다. 대시보드는 스펙트럼 페이지의 색상 센서 카드와 시스템 설정의 LED 카드에서 상태를 보여주고, 같은 버튼으로 켜고 끌 수 있다(실시간 모드 전용, 데모 모드에서는 비활성화).
- **극성 미확인:** `LED_CTL_ACTIVE_HIGH=true`는 BoardConfig 가정이다. 실물에서 반대로 동작하면 펌웨어 플래그를 뒤집어야 한다(대시보드에서 바꿀 수 없음). GPIO15는 ESP32 스트래핑 핀이라 부팅 후에만 출력으로 구동한다.

- 상태 LED(TCA9536, §3.2)는 텔레메트리에서 상태만 확인한다. 켜기/끄기 명령은 없다.
- 대시보드의 ESP32 LED 켜기/끄기(`led.set`) 버튼은 이 펌웨어에 엔드포인트가 없으므로 비활성화하고 "펌웨어 미지원" 안내를 표시한다. **RTC 동기화 버튼은 `POST /api/v1/rtc`로 연결돼 동작한다(§7).**
- **LED_CTL 구동:** 색상 센서 모듈 조명 LED_CTL은 GPIO15로 확정됐고(스키매틱 J10-4 ↔ J18-5), **펌웨어가 GPIO15를 구동한다**(기본 켜짐, `POST /api/v1/color/led-ctl`로 on/off, `optical_status.led_ctl`으로 상태 보고). 극성은 `LED_CTL_ACTIVE_HIGH=true`라는 BoardConfig 가정으로, 실물 확인이 필요하다(§10-14). GPIO15는 ESP32 스트래핑 핀이라 부팅 후에만 출력으로 구동한다. 펌웨어의 "LED blanking"은 D7/D8만 끄는 것이다.

### 6.2 대시보드 색상 센서 표시 (TCS34725, TYE-CS001)

펌웨어는 매 샘플(200 ms) `color` 객체로 RGBC raw counts(`red`/`green`/`blue`/`clear`, 0–65535), 판정된 색상 이름(`name`: red/orange/yellow/green/cyan/blue/purple/pink/white/dark), 보정된 미리보기 RGB(`preview_rgb`, 0–255 ×3), 칩 모델(`model`: TCS34725/TCS34727)과 ID(`chip_id`: 0x44/0x4D), 게인(`gain`, 4×)·적분 시간(`integration_ms`, 24 ms)·포화 여부(`saturated`)·흰색 보정 여부(`white_calibrated`)를 보내고, `optical_status`로 센서 상태(`tcs34725`), D7/D8 RGB LED 상태(`rgb_led`, PWM `rgb_led_pwm`)와 LED_CTL 상태(`led_ctl`, `led_ctl_gpio`)를 보낸다. 대시보드는 이를 다음 위치에 표시한다.

| 위치 | 표시 내용 |
|---|---|
| 스펙트럼 페이지 상단 — 색상 센서 카드 | 색상 스와치(preview_rgb), 감지된 색상 이름, RGBC 막대 + raw counts, 모델·칩 ID, 게인·적분·포화·흰색 보정, D7/D8 RGB LED 상태·PWM, LED_CTL 상태 + 켜기/끄기 버튼 |
| 자세·광량 페이지 — 색상 센서 줄임 카드 | 스와치, 감지된 색상 이름, RGBC counts, LED_CTL 상태 (버튼 없음) |
| 시스템 설정 — LED 카드 | D7/D8 RGB LED 상태·PWM, LED_CTL 상태 + 켜기/끄기 버튼 |
| 종합 관제 — 장치 상태 ACK/ERR | 색상 센서 TCS3472 ACK/ERR (신선한 `color` 수신 여부) |
| 텔레메트리 다운로드 (CSV/JSON) | `color` 필드와 `opticalStatus` 포함 |

- AS7341 스펙트럼(8밴드) 데이터는 이 펌웨어가 보내지 않으므로, 스펙트럼 페이지의 8밴드 그래프는 데모용이며 실시간 모드에서는 0으로 보인다. 실제 색상 값은 위 색상 센서 카드에서 확인한다. 데모 모드에서는 색상 데이터가 없어 카드가 "수신 대기"로 뜬다(가짜 값을 넣지 않는다).
- LED_CTL 토글은 실시간 모드 전용이다. 버튼을 누르면 현재 보고된 상태의 반대로 `POST /api/v1/color/led-ctl`을 보내고, 100 ms 텔레메트리 폴링이 새 상태를 ~200 ms 안에 반영한다.

---

## 7. RTC (DS3231)

- 텔레메트리 `rtc` 필드로 상태와 로컬 시간만 읽는다 (§3.2). `clock_synced`는 `POST /api/v1/rtc` 성공 후 `true`가 되고, DS3231이 OSF(발진 정지)를 보고하면 `false`로 돌아간다.
- **RTC 설정·동기화 엔드포인트가 있다.** 대시보드의 RTC 초기화 버튼은 `POST /api/v1/rtc`를 호출한다. DS3231 SQW/INT 핀도 스키매틱상 미연결이다.

### 7.1 `POST /api/v1/rtc`

```
POST /api/v1/rtc
X-Mira-Client: dashboard
Cookie: mira_session=<세션>
Content-Type: application/json
{"epoch": 1767225600}
→ 200 {"rtc": "ok", "epoch": 1767225600, "local_time": "2026-01-01T00:00:00"}
```

- **인증:** 대시보드 세션 필수(§2.2). `X-Mira-Client: dashboard` 헤더 없이 호출하면 403 "Dashboard client required"이다.
- **요청:** JSON `{"epoch": <Unix 초>}` 또는 쿼리 `?epoch=<Unix 초>`. 대시보드는 브라우저 로컬 시간의 Unix epoch(초)를 보낸다.
- **시간대 기준 — 중요:** 펌웨어는 받은 epoch을 **UTC 그대로** DS3231에 저장한다. `gmtime`으로 UTC 벽시계로 변환해 BCD로 쓰고, OSF 플래그를 지운 뒤 `clock_synced=true`로 바꾼다. 따라서 DS3231에 저장되는 시간은 **UTC 벽시계**이며, 한국(UTC+9)에서는 대시보드에 표시되는 RTC 시간이 컴퓨터 벽시계보다 9시간 느리게 보인다. epoch 자체는 시간대와 무관한 절대 시각이므로, 동기화 정확도에는 영향이 없다.
- **유효 범위:** epoch 1767225600(2026-01-01) ~ 4102444800(2099-12-31). DS3231 연도 범위(2000–2099) 밖이면 400 `epoch_out_of_range`이다.
- **오류:** 503 `rtc_unavailable`(DS3231 미발견 또는 RTC 비활성화), 400 `invalid_epoch`(epoch 없음) / `epoch_out_of_range`, 500 `rtc_write_failed`(DS3231 쓰기 실패). 401이면 세션이 만료된 것이므로 로그인 화면으로 돌려보낸다.
- RTC가 `clock_needs_setting`이면 대시보드는 "RTC 설정 필요"로 표시한다. 이 버튼으로 맞추면 된다.
- **주의:** 펌웨어는 컴파일 미검증이므로 Arduino IDE 빌드 확인이 필요하다.

---

## 8. I2C 배선·주소

SDA GPIO13 / SCL GPIO14.

| 장치 | 주소 | 비고 |
|---|---|---|
| DS3231 RTC | 0x68 | 시간 |
| MPU9250 IMU | 0x69 | accel/gyro/mag. **장착 방향은 스키매틱으로 확정 불가**(§10-1). AD0 상태도 모듈 내부에 의존해 0x69 확정 불가(§10-11). |
| BME280 환경 | 0x76 | 온도/습도/기압. SDO가 모듈 내부라 0x76 확정 불가(§10-12). 펌웨어는 0x76→0x77 폴백. |
| INA 전류 센서 (메인 U6) | 0x44 | 전압·전류 실측. **스키매틱 부품명은 INA219BIDCNT인데 펌웨어는 INA226으로 읽는다 — 최우선 불일치**(§3.2 참조). |
| INA 전류 센서 (솔라 U7) | 0x45 | 솔라 전류 측정 회로가 있으며 **펌웨어가 읽는다**(`solar_v` / `solar_a` / `solar_w`, §3.2). 대시보드 태양전지 충전량/전류량은 이 실측값이다. |
| TOF10120 거리 | 0x52 | 0.1–1.8 m. 커넥터는 **J11**(펌웨어 주석의 "J10"은 오기). |
| 색상 센서 TCS3472 | 0x29 | RGBC. 모듈명 TYE-CS001만 있고 칩명(TCS34725/34727)은 스키매틱에 없음(§10-14). |
| ADS1115 CdS 4채널 | 0x48 | 전압 ±4.096 V. CdS1~4의 본체 면 대응은 미확인(§10-2). |
| LP5569 RGB 드라이버 | 0x32 | D7/D8 (펌웨어 표기 D6/D7). ADDR·EN 핀 판독은 스키매틱만으로 확정 불가(§10-6, §10-7). |
| TCA9536 상태 LED | 0x41 | 빨강/초록/파랑. on/off만 가능. |
| SC16IS750 UART | 0x4D | BLE 브리지. 외장 BLE은 현재 비활성화(`ENABLE_EXTERNAL_BLE=false`). |

---

## 9. 대시보드 동작 요약

- 로그인: `GET /api/v1/session` 재개 → `POST /api/v1/session` (Basic + `X-Mira-Client: dashboard`). 프로브 타임아웃 2초. 후보 주소: 마지막 연결 주소 → `http://192.168.4.1`.
- 실시간: 자세는 WebSocket이 있으면 WebSocket으로, 없으면 `GET /api/v1/attitude` 50 ms 폴링으로 받고, 나머지는 `GET /api/v1/telemetry` 500 ms 폴링(새 샘플은 500 ms마다, 같은 `sequence`는 무시). 새 샘플마다 스냅샷을 즉시 발행해 그래프를 갱신하고, 새 자세 프레임마다 스냅샷을 즉시 발행해 자세·항공계기·3D를 갱신한다. 401이면 로그인 화면으로. 자세 스트림이 끊기면 마지막 자세를 유지하고, 텔레메트리가 1.5 s 넘게 안 오면 해당 값들을 "수신 대기"로 표시한다.
- 자세: 펌웨어 Mahony AHRS 쿼터니언(`imu.quat_xyzw`, §3.5)을 우선 사용하고, 없으면 대시보드가 원시값으로 계산한다. 3D는 샘플 간격의 80% 동안 slerp 보간하고(미세 스텝 ≤ 2°는 smoothing 30/s 지수 수렴), 보간 뒤에는 바이어스 보정 자이로(`imu.gyro_dps_corr`)로 데드레커닝한다(250 ms 캡, 2°/s 데드밴드, 정지 중에는 멈춤). 자세 프레임은 검증·시퀀스 게이트를 통과한 것만 적용한다(중복·역전 폐기, 재시작 허용). 방향 초기화는 쿼터니언 기준 영점(`zeroA`)이며 절대/상대 모드 전환이 있다. 자세·광량 페이지의 자세 필터 카드에 필터 종류·자이로 바이어스·자력계 보정·정지 재보정이 표시되고, "자세 제어 · 상태" 카드에 전송 방식·퓨전 속도·텔레메트리 속도·렌더링 FPS·정지 상태·자기장 간섭 경고·보정 상태가 표시된다.
- 사진: `GET /api/v1/photo` JPEG 검증 후 기록.
- 로그아웃: `DELETE /api/v1/session`.
- RTC 동기화: `POST /api/v1/rtc`로 연결됨. 버튼을 누르면 브라우저 로컬 시간의 Unix epoch(초)을 보내고, 성공 시 "RTC SYNC ACK" 초록 표시와 `clock_synced=true` 반영, 실패 시 오류 표시. DS3231에는 UTC 벽시계로 저장된다(§7.1).
- 미지원으로 비활성화: ESP32 LED 켜기/끄기(`led.set`), UNO LED, 촬영 토큰, 임의 명령(`/cmd`), BLE 연결/해제, 상대 위성 LED 제어, 카메라 프리뷰 스트림, 자세 영점 명령, 센서 보정(`POST /api/v1/calibrate` 없음 — 자세 페이지 보정 버튼 비활성화, §3.5.2 참조).
- Demo/마스터 합성 텔레메트리 경로는 이 변경과 무관하게 유지된다. `protocol.ts`의 WebSocket 확장 계약은 제안 단계이다.

---

## 10. 스키매틱(V1.5) 분석 반영과 확인 필요 목록

스키매틱 `MIRA-LAUNCHPAD_ESP32_CAM_V1.5.pdf`를 펌웨어(MiraCamV1)와 대조한 분석 보고서(2026-12-11) 기준이다. 스키매틱에 없는 내용은 "미확인"으로 표기하며, 추측으로 사양을 지어내지 않는다. 아래 24건은 스키매틱만으로 확정할 수 없어 실물·모듈·원본 CAD로 확인해야 한다.

### 10.1 펌웨어와 어긋나는 부분 (대시보드 표시와 직접 관련)

| # | 심각도 | 내용 |
|---|---|---|
| 1 | **최우선** | **INA 칩 불일치: 스키매틱 INA219BIDCNT(U6/U7) vs 펌웨어 INA226.** 펌웨어는 0xFE=0x5449, 0xFF=0x2260(ID 레지스터)을 요구하는데 INA219에는 0xFE/0xFF ID 레지스터가 없다. 실장 칩이 INA219면 `battery_v`·`load_a`·`bus_power_w`가 발행되지 않는다. 실물 칩 마킹·I2C ID 읽기로 즉시 확정해야 한다. 펌웨어 코드를 고치는 것이 아니라, 대시보드·매뉴얼에 경고를 명시하는 것이 이번 작업 범위이다. |
| 2 | 높음 | **솔라 INA U7(0x45) 읽기 — 확정.** 펌웨어가 U7을 읽어 `solar_v` / `solar_a` / `solar_w`를 발행한다(§3.2). 대시보드의 "태양전지 충전량/전류량" 표시는 이 실측값이다. |
| 3 | 높음 | **LED_CTL(GPIO15) 구동 — 확정.** 펌웨어가 GPIO15를 구동한다(기본 켜짐, `POST /api/v1/color/led-ctl`). 극성(active-high)은 BoardConfig 가정으로 실물 확인이 필요하다. |
| 4 | 높음 | **사용자 LED 제어 API 없음.** 상태 LED는 펌웨어 자동 구동만, RGB LED(D7/D8)는 색상 추종 자동 구동만 가능하다. |
| 5 | 중간 | **RGB LED 번호 명명 충돌.** 펌웨어·START.md의 "D6/D7"은 스키매틱 D7/D8이다. 스키매틱 D6은 다이오드이다. |
| 6 | 중간 | **TOF 커넥터 번호 오기(펌웨어 주석).** TOF10120은 **J11**이다. J10은 ESP32-CAM 소켓이다. |
| 7 | 중간 | **RTC 설정 기능 — 확정.** 펌웨어는 `POST /api/v1/rtc`로 DS3231에 시간을 쓴다(§7). 대시보드 RTC 버튼이 연결돼 있다. |
| 8 | 중간 | **배터리 잔량 — 추정치로 발행.** `BATTERY_LEVEL_V[5]`가 전부 0이라 `level_voltage_est_pct` 대신 `battery_pct_est`(3.0 V=0% ~ 4.2 V=100% 선형 추정치)가 발행된다. `battery_v`는 부하 레일 전압이다. |
| 9 | 중간 | **LP5569 ADDR·EN 핀 판독 불일치 위험.** 펌웨어는 0x32를 쓰는데(ADDR=GND 전제), 스키매틱 이미지상 ADDR 핀 배선이 불명확하고 EN/PWM·CLK 핀이 GND에 연결된 것으로 보인다. 데이터시트 대조가 필요하다. |
| 10 | 낮음 | **MPU 자세 변환은 펌웨어 AHRS 쿼터니언으로 바뀜(§3.5).** 펌웨어가 센서/본체 프레임 쿼터니언을 보내고, 본체→월드 변환은 여전히 대시보드 책임이며, 스키매틱은 장착 방향 근거를 주지 않는다. |
| 11 | 낮음 | **BLE_CONNECTED GPIO 비트.** 펌웨어는 SC16IS750 GPIO 레지스터 비트 4를 연결 상태로 읽는다. U13 측 핀 대응은 재확인 필요하다. 외장 BLE이 비활성화 상태라 현재 실효는 낮다. |
| 12 | 낮음 | **`battery_v` 명명 주의.** `battery_v`는 INA U6 버스 전압(= 부하 레일 V_Main_Out_INA)이지 배터리 단자 전압(BAT+)이 아니다. |

### 10.2 스키매틱만으로 확정할 수 없는 부분 (24건)

| # | 항목 | 이유 / 확인 방법 |
|---|---|---|
| 1 | MPU9250 장착 방향(칩 X/Y/Z축이 본체의 어느 방향인지) | 스키매틱은 논리 회로만 있음. PCB 레이아웃·실장 방향 확인 또는 실물 중력 실험 필요. 검증법: (1) 상단 솔라 패널(+Z)이 위를 향하도록 수평으로 두고 정치 → 가속도가 (0, 0, +1)g에 가까운지, (2) 본체 +X 면이 아래 → (+1, 0, 0)g, (3) 본체 +Y 면이 아래 → (0, +1, 0)g인지 확인. 중력 방향과 반대 부호로 나오면 축 부호가 뒤집힌 것이고, 다른 축에 1g가 나오면 축이 바뀐 것이다. 검증 전에는 대시보드의 본체→월드 축 매핑 가정을 바꾸지 않는다. |
| 2 | CdS 4개가 본체의 어느 면(X/−X/Y/−Y)인지 | 스키매틱에 CdS1~4의 물리적 위치 표기 없음. PCB 레이아웃·실물 확인 필요. |
| 3 | 상태 LED 실물의 부품명·Vf·위치 | J19 너머 외부 보드라 스키매틱에 없음. 외부 보드 도면·실물 확인 필요. |
| 4 | 카메라 모델(OV2640/OV3660) | 스키매틱에 문구 없음. 모듈 실물·펌웨어 PID 판별 필요. 대시보드 표시 라벨 OV2640은 키트 결정으로 유지한다. |
| 5 | INA 실장 칩(INA219 vs INA226) | 스키매틱 부품명과 펌웨어가 다름. 실물 칩 마킹·0xFE/0xFF 읽기 필요. |
| 6 | LP5569 ADDR 핀(20번) 연결 | 이미지상 VLED/LED1_R 배선과 겹쳐 확정 판독 불가. 원본 CAD·실물 확인 필요. |
| 7 | LP5569 EN/PWM·CLK 핀의 GND 연결 여부와 그 영향 | 이미지상 GND로 보이나 데이터시트 대조·실물 동작 확인 필요. |
| 8 | TP4056 주변 Q2/D6/R11 회로의 정확한 동작 | PROG·TEMP 노드 배선이 이미지상 겹침. 설계자·원본 CAD 확인 필요. |
| 9 | TP4056 충전 전류 주석("3k=500mA")과 공식(1200/R) 불일치 | 주석이 틀렸거나 다른 상수 사용. 설계자 확인 필요 (R8=3.74k → 공식 기준 약 321 mA). |
| 10 | J15-1번 핀 연결(+3.3V인지 GND인지) | 이미지상 판독 애매. 원본 CAD·실물 확인 필요. |
| 11 | MPU9250 모듈의 AD0 상태(→ 주소 0x69 근거) | AD0 핀이 J15 미연결 핀 중 하나일 수 있어 모듈 내부에 의존. 모듈 실물·I2C 스캔 필요. |
| 12 | BME280 주소(0x76 vs 0x77) | SDO가 모듈 내부라 스키매틱으로 확정 불가. 모듈 실물·I2C 스캔 필요. |
| 13 | DS3231 모듈의 EEPROM(0x57) 유무·종별 | 모듈 내부라 스키매틱에 없음. 모듈 실물 확인 필요. |
| 14 | TYE-CS001 모듈의 칩(TCS34725 vs TCS34727)·조명 LED 기본 상태 | 모듈 내부라 스키매틱에 없음. 펌웨어 ID 판별·실물 확인 필요. |
| 15 | TOF10120·BME280 모듈의 내부 배선·풀업 여부 | 모듈 내부라 스키매틱에 없음. |
| 16 | RBF 잭(SW1) 접점의 정확한 동작 | 3.5mm 잭 심볼만으로 상시 닫힘/열림 확정 불가. 잭 데이터시트·실물 확인 필요. |
| 17 | 킬스위치(J4) 점퍼의 기본 장착 여부 | 스키매틱은 점퍼 존재만 표시. 조립 상태 확인 필요. |
| 18 | SW4(I2C 풀업 스위치) 기본 위치 | 심볼만으로 on/off 확정 불가. 실물 확인 필요. |
| 19 | 외장 BLE 모듈(U13 BoT-nLE523) 안테나 형태·U13 핀↔제어 넷 대응 | 모듈 내장 안테나 추정이나 스키매틱에 명시 없음. 모듈 데이터시트·실물 확인 필요. |
| 20 | 솔라 패널(J2)·배터리(J3) 스펙(전압·용량·극성) | 커넥터만 있고 패널·배터리 스펙 표기 없음. 실물·구매 스펙 확인 필요. |
| 21 | USB 전원만으로의 구동 안정성 | TP4056 BAT 경로로 구동되는 구조로 보이나, 배터리 없이 장시간 구동 시의 안정성은 스키매틱만으로 보장 불가. |
| 22 | AI-Thinker 모듈 내장 LED(플래시 LED) 배선·GPIO | 모듈 내부라 스키매틱 범위 밖. 모듈 데이터시트 확인 필요. |
| 23 | VLED 전압값 | LP5569 차지펌프 출력이나 스키매틱에 수치 표기 없음. |
| 24 | 상태 LED Green/Blue의 실제 밝기 | Vf·실물 부품명을 몰라 전류 추정치만 가능. |

## 11. 테스트·검증 체크리스트

- [ ] 로그인: `POST /api/v1/session` 204 + 쿠키, 새로고침 후 세션 유지, 30분 미사용 후 401
- [ ] 텔레메트리: 자세 50 ms 폴링(`GET /api/v1/attitude`, `sequence`는 AHRS 스텝 수) + 나머지 500 ms 폴링·500 ms 샘플(2 Hz), `sequence` 단조 증가, `schema` 검증, 401 시 로그인 화면
- [ ] 자세 스트림 끊김: `/api/v1/attitude`를 막으면 마지막 자세가 유지되고 "자세 스트림 끊김" 안내가 뜨는지, 텔레메트리를 막으면 온도·배터리·거리·색상 값이 "수신 대기"로 바뀌는지 확인
- [ ] 센서 탈착: 거리 센서를 빼면 `optical_status.distance`가 `no_ack`로 바뀌고 대시보드에 ERR 표시 (자동 감지, 빼보기 버튼 없음)
- [ ] 사진: `/api/v1/photo` JPEG 검증, 카메라 미준비 시 503 처리
- [ ] RTC: `rtc.status` 표시, 동기화 버튼 동작 확인 — 버튼을 누르면 `POST /api/v1/rtc`로 브라우저 시간(epoch, 초)이 전송되고, 성공 시 "RTC SYNC ACK" 초록 표시와 `clock_synced=true`, 실패 시 오류 표시. DS3231에는 UTC 벽시계로 저장되므로 한국에서는 표시 시간이 9시간 느리게 보인다. 오류 응답(503 `rtc_unavailable` 등)도 확인
- [ ] LED: `led.set` 버튼 비활성화, 색상 LED 테스트/보정은 별도 기능임을 확인. 상태 LED는 on/off만, RGB LED(D7/D8)는 LP5569 PWM 색상·밝기 가능함을 구분해 확인. LED_CTL(GPIO15)은 펌웨어 구동(기본 켜짐, `POST /api/v1/color/led-ctl`), 극성은 실물 확인. LED_CTL 토글 버튼(스펙트럼 색상 카드·설정 LED 카드)이 실시간 모드에서 동작하고 상태가 텔레메트리에 반영되는지 확인
- [ ] 색상 센서: 스펙트럼 페이지 상단 카드에 스와치·감지된 색상 이름·RGBC counts·모델·게인/적분·포화·흰색 보정·D7/D8 PWM·LED_CTL 상태가 실제 텔레메트리로 표시되는지 확인. 자세·광량 페이지 줄임 카드와 CSV/JSON 다운로드(`color`·`opticalStatus`)도 확인. AS7341 8밴드 그래프는 실시간 모드에서 0(데모용)임을 확인
- [ ] BLE: 실제 피어만 표시, 가상 피어 없음, 피어 LED 제어 불가 확인
- [ ] 배터리: 전압 표시, `battery_pct_est`(3.0 V=0% ~ 4.2 V=100% 선형 추정치)는 원문에서 확인, `load_a` 실측 표시, 솔라 `solar_v`/`solar_a`/`solar_w` 표시. **INA219/INA226: 실물 칩 마킹과 0xFE/0xFF ID 읽기로 실장 칩 확정. INA219면 전력 데이터가 안 나오는지 확인**
- [ ] CdS: 전압 → 상대 밝기 0–100 표시, lux로 표시하지 않음
- [ ] 스펙트럼 페이지: 실시간 모드에서는 AS7341 8밴드 그래프가 0(데모용)이고, 실제 색상 값은 상단 색상 센서 카드(TCS34725)에서 확인
- [ ] MPU9250 장착 방향: 실물 중력 실험(§10.2-1)으로 센서 프레임이 본체 프레임과 같은지 검증
- [ ] AHRS: 전원을 켤 때 위성을 가만히 두면 부팅 후 `imu.ahrs.gyro_bias_dps`가 발행되는지, 정지 10분 뒤 요 드리프트가 몇 °인지, 위성을 천천히 한 바퀴 돌리면 `mag_calibrated`가 true가 되는지, 자세·광량 페이지 자세 필터 카드에 필터 종류·바이어스·보정 상태가 표시되는지, 구 펌웨어(쿼터니언 없음)에서도 대시보드 계산 자세로 폴백되는지 확인. **펌웨어는 컴파일 미검증 — Arduino IDE 빌드 확인 필요**
- [ ] 센서 보정 (v1.12, 실물 필요): 자세 페이지 "자세 제어 · 상태" 카드에서 (1) 자이로 보정 — 위성을 가만히 두고 누르면 약 3초 뒤 "자이로 보정됨"과 바이어스(°/s)가 표시되는지, 흔들면 "움직임이 감지됐습니다"로 실패하는지 확인한다. (2) 가속도 6면 보정 — 면을 하나씩 아래로 두고 누르면 해당 면에 ✓가 뜨고 6/6이 되면 "가속도 보정됨"이 되는지, 오프셋·스케일이 합리적인지(오프셋 수 0.01 g 수준, 스케일 1 근처) 확인한다. (3) 자기계 보정 — 수집 시작을 누르면 "자기계 수집 중"이 되고, 천천히 전 방향으로 돌린 뒤 저장을 누르면 "자기계 보정됨"이 되는지, 돌리기 전 저장을 누르면 409 `mag_span_too_small` 오류가 뜨는지 확인한다. (4) 재부팅 뒤에도 보정 상태가 유지되는지(NVS) 확인한다. (5) 구 펌웨어에서는 버튼이 "펌웨어 미지원"으로 비활성화되는지 확인한다.
- [ ] 자세 하드웨어 테스트 (v1.11, 실물 필요 — 자동 테스트로 대체 불가): (1) 정지 10분 드리프트 — 수평으로 두고 10분 뒤 롤·피치·요 변화량을 기록한다. 합격 기준: 요 2° 이내, 롤/피치 1° 이내. 넘으면 `ATTITUDE_SMOOTHING`을 5씩 낮춰 다시 잰다. (2) 각 축 90°·180°·360° 회전 — X·Y·Z축마다 90°·180°·360°를 돌리고 표시 각도가 실제와 ±3° 이내인지 확인한다. 360° 회전은 끊기지 않고 한 바퀴를 도는지 본다. (3) 복귀 오차 — 360° 돌린 뒤 원래 자세로 되돌렸을 때 표시가 0° 근처(±3° 이내)로 돌아오는지 확인한다. (4) 느린 회전 — 10°/s 이하로 천천히 돌릴 때 모델이 따라오는지(무시되지 않는지) 확인한다. (5) 빠른 회전 — 180°/s 이상으로 빠르게 돌릴 때 모델이 뒤처지거나 튀지 않는지 확인한다. (6) 상하 반전 — 위성을 뒤집었을 때(피치·롤 180°) 3D 모델이 뒤집힌 자세를 그대로 보이는지, 숫자가 튀지 않는지 확인한다. (7) 카메라·Wi-Fi 동시 작동 — 사진 캡처를 반복하면서 자세 스트림이 끊기거나 FPS가 떨어지지 않는지 확인한다. (8) 자기장 간섭 — 자석·모터를 가까이 가져갔을 때 "자기장 간섭 경고"가 뜨고, 멀리 두면 사라지는지 확인한다. 간섭 중 요가 틀어지는 정도도 기록한다. (9) 지연 측정 — 위성을 손으로 돌린 뒤 3D 모델이 따라오기까지의 지연을 체감·기록한다(목표 150 ms 이내). (10) 방향 초기화 — 임의 자세에서 "방향 초기화"를 누르면 표시가 0/0/0이 되고, 다시 돌리면 그 자세를 기준으로 움직이는지, 토글을 누르면 절대 방위각으로 돌아오는지 확인한다.

---

## 12. 변경 기록

| 버전 | 날짜 | 변경 |
|---|---|---|
| v1.0 | 2026-12-11 | `protocol.ts` 연동 제안 v1 기준 초안 |
| v1.1 | 2026-12-11 | LED 제어 `led.set` 추가 (잘못된 가정 — 이 펌웨어에 없음) |
| v1.2 | 2026-12-11 | 실제 펌웨어 소스 기준 전면 교체: HTTP 세션 인증, `/api/v1/*` 엔드포인트, 실제 텔레메트리 스키마, `/ws`·`/data`·`/health`·`/capture`·`led.set`·`rtc.sync` 없음 명시, TOF10120/INA226 실측/TCS3472/TCA9536/D6·D7 자동 동작 반영, 스펙트럼 없음 명시, OV3660 보고 vs OV2640 표시 라벨 구분 |
| v1.3 | 2026-12-12 | 스키매틱 V1.5 분석 반영: LED 2종 구분(상태 LED on/off 전용 + RGB LED D7/D8 LP5569 PWM 색상·밝기 가능, 펌웨어 표기 D6/D7 병기), INA219(스키매틱) vs INA226(펌웨어) 최우선 불일치 경고, `battery_v`는 부하 레일 전압, 솔라 INA U7(0x45) 미독·LED_CTL(GPIO15) 미구동·RTC 쓰기 없음 명시, TOF J11 정정, MPU9250 장착 방향·CdS 면 대응·카메라 모델 미확인 주의, 미확인 24건 확인 필요 목록(§10) 추가 |
| v1.4 | 2026-12-12 | 폴링 주기와 자세 반응 개선: 대시보드 폴링 250 ms 유지, 표시 루프 lerp 0.15→0.35/프레임·React 상태 발행 120 ms→50 ms·뷰어 slerp 속도 8→25(약 0.5° 미만 즉시 적용) |
| v1.5 | 2026-12-12 | 초실시간화: 대시보드 폴링 250 ms → 100 ms, 자세 즉시 반영(표시 lerp·50 ms 스로틀 제거, 뷰어 목표 쿼터니언 즉시 복사 + 0.5° 미만 잔차만 τ 20 ms slerp), 그래프 새 샘플마다 즉시 갱신(스냅샷 즉시 발행), 히스토리 3000 → 600개(차트 60초 창)·텔레메트리 목록 300개로 제한. 펌웨어 변경은 설명으로만 반영 — 파일 확인 결과 `SAMPLE_INTERVAL_MS`는 아직 1000, RTC 설정 엔드포인트·솔라 INA U7(0x45) 읽기·배터리 잔량 보정표·LED_CTL(GPIO15) 구동은 펌웨어 파일에 없음(별도 펌웨어 작업 진행 중, 반영 후 재확인 필요). 펌웨어 파일 자체는 저장소에 올리지 않음 |
| v1.6 | 2026-12-12 | 펌웨어 확정 사항 반영(파일 직접 확인): `SAMPLE_INTERVAL_MS` 200 ms(5 Hz), `POST /api/v1/rtc` 존재 — 대시보드 RTC 버튼 연결(브라우저 epoch 초 전송, 성공 시 "RTC SYNC ACK" + `clock_synced=true`, 실패 시 오류 표시; DS3231에는 UTC 벽시계로 저장), 솔라 INA U7(0x45) 읽기(`solar_v`/`solar_a`/`solar_w` + `solar_status`), `battery_pct_est`(3.0 V=0% ~ 4.2 V=100% 선형 추정치, 보정표가 비어 있을 때 발행), LED_CTL(GPIO15) 구동(`POST /api/v1/color/led-ctl`, 기본 켜짐, 극성 실물 확인 필요). v1.5의 "진행 중/예정" 표기를 확정 내용으로 고침. **펌웨어는 컴파일 미검증 — Arduino IDE 빌드 확인 필요.** 펌웨어 파일 자체는 저장소에 올리지 않음 |
| v1.7 | 2026-12-12 | 3D 자세 끊김 수정: 5 Hz 샘플을 즉시 복사하던 방식에서 샘플 사이 보간으로 변경(`src/lib/attitudeSmoother.ts`). 새 목표까지 측정 샘플 간격의 80%(5 Hz에서 약 160 ms) 동안 smoothstep 쿼터니언 slerp, 보간 완료 후 다음 샘플까지 마지막 MPU9250 자이로(`imu.gyro_dps`, 본체 프레임)로 데드레커닝(250 ms 캡, 2°/s 데드밴드). 드리프트는 스냅 없이 다음 보간에 흡수해 보정하고, 한 샘플에 45° 넘는 점프(영점 재설정 등)만 즉시 적용. 숫자·그래프는 여전히 새 샘플을 즉시 표시하고 3D 움직임만 부드럽게 한다. 펌웨어 샘플 주기는 바꾸지 않음(200 ms 유지). |
| v1.8 | 2026-12-12 | 컬러센서 대시보드 연동: 펌웨어가 이미 발행하는 `color`(RGBC·색상 이름·preview_rgb·모델/칩 ID·게인/적분·포화·흰색 보정)와 `optical_status`(tcs34725·rgb_led·rgb_led_pwm·led_ctl)를 대시보드가 파싱해 표시 — 스펙트럼 페이지 상단 색상 센서 카드(스와치·감지 색상·RGBC·LED_CTL 토글), 자세·광량 페이지 줄임 카드, 설정 LED 카드(LED_CTL 상태·토글), CSV/JSON 다운로드 포함. `POST /api/v1/color/led-ctl` 클라이언트(`requestFirmwareLedCtl`, 대시보드 세션 필수) 추가 — 대시보드에서 켜고 끌 수 있는 LED는 LED_CTL 하나뿐임을 명시. 펌웨어 파일 변경 없음(로컬 `MiraCamV1.ino`는 이미 RGBC·LED_CTL 발행 — 컴파일은 여전히 미검증, Arduino IDE 빌드 확인 필요). 스펙트럼 페이지의 AS7341 8밴드 그래프는 데모용임을 명시 |
| v1.9 | 2026-12-12 | MPU9250 드리프트·끊김 수정(§3.5): 펌웨어 Mahony 9축 AHRS 100 Hz 내부 태스크(부팅 자이로 바이어스 300샘플 보정, 중력 기준 가속도계 바이어스, min/max hard-iron 자력계 오프셋, 정지 1 s 시 느린 바이어스 재보정, Kp 7.5/Ki 1.7, rad/s 통일·측정 dt·매 스텝 정규화, I2C 뮤텍스) — `imu.quat_xyzw`[x,y,z,w]·`gyro_dps_corr`·`imu.ahrs` 신규 발행, 원시 필드 유지. 대시보드는 필터 쿼터니언 우선·없으면 기존 계산으로 폴백(`resolveLiveAttitude`), 데드레커닝은 보정 자이로 사용, 자세·광량 페이지에 자세 필터 상태 카드 추가, i18n 7개 언어에 새 문구 14개 추가. **펌웨어는 컴파일 미검증 — Arduino IDE 빌드 확인 필요. 펌웨어 파일 자체는 저장소에 올리지 않음** |
| v1.10 | 2026-12-12 | 자세 고속 스트림과 텔레메트리 분리 전송(§1·§3.5·§9): 펌웨어 `SAMPLE_INTERVAL_MS` 200→500 ms(2 Hz), `GET /api/v1/attitude` 신설 — 100 Hz Mahony 스냅샷(쿼터니언·보정 자이로·AHRS 스텝 sequence·uptime_ms·still·mag_calibrated)을 센서 읽기 없이 제공, 대시보드는 50 ms 폴링. 대시보드는 중앙 3D·자세 페이지·항공계기에만 고속 스트림을 쓰고(100 ms 엔진 틱 발행), 나머지 값은 500 ms 텔레메트리로 표시. 자세 스트림 끊기면 마지막 자세 유지(500 ms 무수신 시 끊김 안내), 텔레메트리 1.5 s 무수신 시 해당 값 "수신 대기". 구 펌웨어(404)에서는 500 ms 텔레메트리 쿼터니언으로 폴백. **펌웨어는 컴파일 미검증 — Arduino IDE 빌드 확인 필요. 펌웨어 파일 자체는 저장소에 올리지 않음** |
| v1.11 | 2026-12-12 | 대시보드 3D 자세 시각화 근본 개선(§3.5.2, 대시보드만 — 펌웨어 변경 없음): WebSocket 우선·HTTP 50 ms 폴링 폴백(`src/hooks/useMiraTelemetry.ts`, `src/lib/attitudeStream.ts` 신규 — 펌웨어에 WebSocket 서버가 없어 현재는 폴링이 실제 경로), 자세 프레임 검증·시퀀스 게이트(중복·역전 폐기, 재시작 허용), 정지 떨림 억제(펌웨어 still 신호로 0.5° 이하 고정 + 정지 중 데드레커닝 정지, 강한 deadband 없음), 미세 스텝 지수 수렴(`ATTITUDE_SMOOTHING = 30`/s, 실측 조정법 §3.5.2 참조), 방향 초기화 쿼터니언 기준 영점(`zeroA`)·절대/상대 모드 전환, 자세 페이지 "자세 제어 · 상태" 카드(전송 방식·퓨전/텔레메트리 속도·렌더링 FPS·정지 상태·자기장 간섭 경고·보정 상태), 보정 버튼 클라이언트 구현 + 펌웨어 미지원으로 비활성화(`POST /api/v1/calibrate` 없음), 실물 하드웨어 테스트 체크리스트(§11). 자동 테스트 `scripts/check-attitude.mjs`에 검증 추가(페이로드 검증·WS URL·시퀀스 게이트·자기장 모니터·정지 고정·미세 스텝 수렴·360° 연속·상하 반전)하고 `npm run test:mission`에 연결. i18n 7개 언어에 새 문구 25개 추가. **펌웨어는 컴파일 미검증 — Arduino IDE 빌드 확인 필요. 펌웨어 파일 자체는 저장소에 올리지 않음** |
| v1.12 | 2026-12-12 | 대시보드 캘리브레이션 버튼을 펌웨어 실제 엔드포인트에 연결(§1.1·§3.6·§9): `POST /api/v1/calib/gyro`(자이로, ~3초·정지), `POST /api/v1/calib/accel` + `{"face"}`(가속도 6면, 면당 ~1초·해당 면 아래로), `POST /api/v1/calib/mag` + `{"action": "start"\|"save"\|"reset"}`(자력계 수집·저장·초기화), `GET /api/v1/calib/status`(작업 상태·면별 진행·보정값). 단일 `POST /api/v1/calibrate` 경로는 펌웨어에 존재한 적이 없으므로 대시보드 클라이언트에서 제거(`requestFirmwareCalibration` 삭제, `FIRMWARE_CALIBRATION_SUPPORTED = true`). 자세 페이지 UI: 면 선택 6개(기본 `nz`, 완료 면 ✓)·자력계 시작/저장/초기화·자이로 바이어스·면별 진행·자기계 상태 표시, 저장된 보정 상태 5초마다 새로고침, 작업 완료까지 상태 폴링, 구 펌웨어 404 시 버튼 비활성화. `scripts/check-mission.mjs`에 클라이언트 검증 추가(gyro/accel/mag/status, 404/409/401, `/calibrate` 미호출). i18n 7개 언어에 새 문구 20개 추가. 펌웨어 AHRS는 x-io Fusion 방식 100 Hz + NVS 보정(`mira-ahrs`/`cal-v1`)임을 명시. **펌웨어는 컴파일 미검증 — Arduino IDE 빌드 확인 필요. 펌웨어 파일 자체는 저장소에 올리지 않음** |

---

## 참고

- MPU9250/OV3660/TOF10120/TCS3472/BME280/DS3231/INA219·INA226 드라이버, I2C 배선·버스 스케줄, ToF 광원 간섭, 카메라 해상도 적용 및 BLE 안정성은 실기 검증 대상이다. 모터 제어나 실제 도킹 구동 기능은 없다.
- 카메라 모듈: 펌웨어는 OV3660을 보고하지만, 키트 카메라 확정은 OV2640이므로 대시보드 표시 라벨은 OV2640으로 둔다. 카메라 모델은 스키매틱에 기재가 없어 모듈 실물 확인이 필요하다.
- 스키매틱 분석 보고서: `~/workspace/mira-schematic/analysis.md` (대상 `MIRA-LAUNCHPAD_ESP32_CAM_V1.5.pdf`, 2026-12-11). 이 매뉴얼 §10이 그 결과를 요약한다.
