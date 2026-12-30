/** ESP32-CAM V1.0 firmware client (MiraCamV1) — Raw 프로토콜 (raw v1).
 *
 *  텔레메트리는 JSON이 아니라 측정값만 정해진 순서대로 콤마로 이어 보낸
 *  숫자열입니다. 순서표·샘플·코드표: mira-lv1-raw-protocol.md,
 *  파서: src/lib/rawProtocol.ts. 값이 없으면 칸이 비고(null), 참/거짓은
 *  1/0, 상태는 코드표 숫자입니다.
 *
 *  - AP SSID "MIRA-SAT", AP IP 192.168.4.1, dashboard at http://192.168.4.1/
 *  - GET /api/v1/attitude = `A,...` 24칸: 100 Hz Fusion 계산 결과
 *    (순번+계산 시각+쿼터니언+보정 자이로/가속도/자력). I2C를 읽지 않고
 *    마지막 계산 결과만 복사하므로 빠릅니다. mutex가 바쁘면 503 대신
 *    직전 줄을 재전송합니다(순번 같음 → 순번 게이트가 버리고 자이로
 *    예측이 메웁니다). 대시보드는 50 ms마다 조회합니다.
 *  - GET /api/v1/telemetry = `T,...` 152칸(구 펌웨어 151·149칸도 수신):
 *    200 ms(5 Hz) 전체 샘플. 150–151번 칸은 촬영 토큰
 *    남은 수/전체 수(부팅 시 10개, 촬영 성공마다 1개 차감),
 *    마지막 152번 칸은 안전/저전력 모드 0/1입니다.
 *    머리말→BME280→MPU9250→DS3231→INA 메인·솔라·단자전압추정·충전상태→
 *    CdS x4→TCS34725→광학·LED·TX→TOF→흰색보정→상태LED→시스템→
 *    외장 모듈 상대 위성 2슬롯→브리지. 대시보드는 200 ms마다 조회해
 *    그래프·측정값에 쓰고, 원문 표시는 1초마다 갱신합니다.
 *  - 명령은 기존 HTTP + JSON 그대로: POST/GET/DELETE /api/v1/session,
 *    GET /api/v1/photo, POST /api/v1/rtc, POST /api/v1/color/white,
 *    /color/led-test, /color/led-white, /color/led-ctl (LED_CTL GPIO15),
 *    POST /api/v1/led/builtin (ESP32 내장 플래시 LED GPIO4, 상태는 T 90번 칸),
 *    POST /api/v1/calib/gyro, /calib/accel, /calib/mag (MPU6500은
 *    409 magnetometer_not_present), GET /api/v1/calib/status (imu
 *    객체가 모델 MPU9250/MPU6500·who_am_i·has_magnetometer·filter를
 *    알려주는 권위 소스 — Raw T줄에는 모델 칸이 없습니다), VLOP /api/v1/color/* (src/optical/api.ts),
 *    외장 블루투스 모듈 GET /api/v1/ble/ext/status,
 *    POST /api/v1/ble/ext/send, POST /api/v1/ble/ext/clear,
 *    POST /api/v1/ble/ext/role (메인/서브 위성 역할 선택),
 *    POST /api/v1/ble/ext/name (블루투스 이름만 변경),
 *    위성 와이파이(AP) GET/POST /api/v1/system/ap
 *    (이름·비밀번호 변경, 성공 후 위성 재부팅),
 *    안전/저전력 모드 POST /api/v1/system/safe-mode
 *    {enabled} -> {ok,safe_mode} (구 펌웨어 404).
 *    없는 엔드포인트: /health, /data, /ws (WebSocket 서버 없음),
 *    /capture, /cmd, /flash_on 등. 호출하지 마세요.
 *  - Auth: POST /api/v1/session with HTTP Basic + X-Mira-Client: dashboard
 *    issues a session cookie (mira_session, Path=/api/v1/, 30 min idle).
 *    No CORS headers: same-origin Vite dev proxy or a page served by the
 *    satellite itself.
 *  - 배터리 (측정/추정 구분): 레일 전압·부하 전류·솔라 전압/전류는 INA
 *    측정값. 잔량 %는 LiPo 방전 곡선 표 추정, 단자 전압은
 *    레일+전류×션트저항 추정, 충전 상태 코드(0 모름/1 솔라 충전/
 *    2 완료 추정/3 방전/4 외부 전원 추정)는 TP4056 CHRG/STDBY가 ESP32에
 *    미연결이라 솔라 전류와 전압 추세로 판단한 추정입니다. INA 종류는
 *    실장 칩 자동 판별(219/226)이 T 51·56번 칸으로 옵니다.
 *  - LED 구분: ESP32 내장 LED(GPIO4 플래시, 밝고 전류를 많이 씀) /
 *    PCB RGB LED D7·D8(LP5569, 펌웨어 자동) / 상태 LED 3색(TCA9536,
 *    펌웨어 자동) / 색센서 조명 LED_CTL(GPIO15, 대시보드 토글, 극성은
 *    LED_CTL_ACTIVE_HIGH 가정 — 실물 확인 필요).
 *  - 자세: x-io Fusion 9축 100 Hz. 강한 스무딩/데드밴드로 드리프트를
 *    숨기지 않습니다. MPU9250 장착 방향은 스키매틱으로 확정할 수 없어
 *    센서 프레임=본체 프레임으로 가정합니다(중력 확인 필요).
 *  - 카메라 모델 코드는 T 115번 칸(2640/3660). 키트 표시 라벨은
 *    OV2640으로 유지합니다 (DISPLAY_CAMERA_MODEL).
 *  - 촬영 토큰이 0이면 GET /api/v1/photo는 403
 *    camera_tokens_exhausted로 거부됩니다. fetchFirmwarePhoto가
 *    이를 CameraTokensExhaustedError로 구분해 던집니다.
 *  - POST /api/v1/camera/tokens/refill = 토큰을 전체 개수(10개)로
 *    다시 채웁니다(재시작 불필요, 대시보드 세션 필요).
 *  - 내부 데이터 모델(V1Sample/Satellite)은 유지합니다:
 *    rawTelemetryToV1Sample이 Raw 줄을 기존 내부 형태로 옮기고,
 *    새 값(솔라·충전 상태·내장 LED 등)은 모델 확장 필드로 들어갑니다.
 */
import { firmwareApiUrl, firmwareBasicAuth, FIRMWARE_CLIENT_HEADER, FIRMWARE_CLIENT_ID } from '../lib/session';
import {
  parseRawAttitude, parseRawTelemetry, vec3Numbers, quatNumbers, codeName,
  RTC_STATUS_BY_CODE, COLOR_NAME_BY_CODE, TCS_STATUS_BY_CODE, RGB_LED_BY_CODE,
  RGB_MODE_BY_CODE, TX_RESULT_BY_CODE, DISTANCE_STATUS_BY_CODE,
  WHITE_STATUS_BY_CODE, SENSOR_BUS_STATUS_BY_CODE, IMU_STATUS_BY_CODE,
  type RawTelemetry,
} from '../lib/rawProtocol';
export type { RawTelemetry, RawAttitude } from '../lib/rawProtocol';
import type { ImuModel, Network, Reading, Satellite, V1Peer } from './model';

/** Firmware telemetry publish cadence: a new raw `T` line (sequence+1)
 *  every 200 ms (5 Hz). */
export const FIRMWARE_SAMPLE_MS = 200;
/** Pre-split single-loop poll cadence (100 ms). Kept as a named constant
 *  for the mission test only; the live polling loops use
 *  ATTITUDE_POLL_MS and TELEMETRY_POLL_MS below. */
export const FIRMWARE_POLL_MS = 100;
/** Fast attitude stream poll cadence: 50 ms (20 Hz). GET
 *  /api/v1/attitude serves the 100 Hz Fusion result from a snapshot
 *  (no I2C reads), but 50 HTTP requests/s still load the ESP32's
 *  single web server alongside telemetry/camera, so the poll runs at
 *  20 Hz: the value's age is then at most ~60 ms + HTTP round trip,
 *  which the viewer's gyro prediction (cap 60 ms) and sample-to-sample
 *  interpolation (80% of the measured interval) already cover — the
 *  smoother is interval-based, not fixed at the old 20 ms cadence
 *  (see attitudeSmoother; 50 ms cadence tracking is asserted in
 *  scripts/check-attitude.mjs). When
 *  the firmware mutex is busy it resends the previous line (same
 *  sequence) instead of a 503 — the sequence gate drops the duplicate
 *  and gyro prediction covers the gap. */
export const ATTITUDE_POLL_MS = 50;
/** Full telemetry poll cadence: 200 ms (5 Hz), matching
 *  FIRMWARE_SAMPLE_MS. Graphs and readouts use this fast data; only the
 *  raw-line terminal display refreshes once a second
 *  (RAW_LINE_DISPLAY_MS). Polls that re-read an already-seen sequence
 *  are ignored by useMiraTelemetry. */
export const TELEMETRY_POLL_MS = 200;
/** Safe/low-power mode telemetry cadence: the firmware sends only
 *  minimal info every 2 s and AHRS/BLE/colour/camera stop, so the
 *  dashboard polls telemetry every 2 s and pauses the 50 ms attitude
 *  poll while raw field 152 reports safe_mode=1. Turning safe mode
 *  off is a POST from system settings; the next 2 s telemetry poll
 *  then sees safe_mode=0 and fast polling resumes. */
export const SAFE_MODE_TELEMETRY_POLL_MS = 2000;
/** Raw telemetry line display cadence: the terminal appends one `T`
 *  line per second even though telemetry arrives every 200 ms. */
export const RAW_LINE_DISPLAY_MS = 1000;
/** Attitude fetch timeout: a hung request must not stall the 50 ms
 *  loop for seconds; the next poll simply retries. */
export const ATTITUDE_TIMEOUT_MS = 1000;
export const FIRMWARE_TELEMETRY_TIMEOUT_MS = 6500;
export const FIRMWARE_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
/** Camera module label shown in the dashboard (kit decision). The firmware
 *  itself reports OV3660 — see Satellite.cameraModel for the live value. */
export const DISPLAY_CAMERA_MODEL = 'OV2640';

export type V1Sample = Record<string, unknown>;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const num = (v: unknown): number | null => (finite(v) ? v : null);
const numArray = (v: unknown, length: number): number[] | null => {
  if (!Array.isArray(v) || v.length !== length || !v.every(finite)) return null;
  return v as number[];
};
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** IMU identity from a firmware JSON imu object: model
 *  ("MPU9250" | "MPU6500"), has_magnetometer (bool), who_am_i.
 *  The MPU6500 is 6-axis (no AK8963 magnetometer); the MPU9250 is
 *  9-axis. Old firmware sent none of these fields and only ever
 *  supported the MPU9250, so a missing model defaults to MPU9250
 *  with a magnetometer — that is a fact about old firmware, not a
 *  guess. An explicit model:null (the raw adapter sets it while the
 *  IMU is not answering) stays unknown so hold-last-value can keep
 *  the last identified model. When the model is known it decides
 *  hasMagnetometer (a 6500 physically has no magnetometer even if a
 *  stray flag says otherwise); has_magnetometer alone also
 *  identifies the part. */
export interface ImuIdentity {
  model: ImuModel | null;
  hasMagnetometer: boolean | null;
  whoAmI: number | null;
  /** AHRS filter name ("fusion-9axis" / "fusion-6axis"), null while
   *  the firmware has not identified the IMU yet. */
  filter?: string | null;
  /** Firmware imu.status string, when reported. */
  status?: string | null;
}
export function parseImuIdentity(imu: Record<string, unknown> | undefined): ImuIdentity {
  // who_am_i=0 means "not identified yet" in calib/status, not a
  // real WHO_AM_I value.
  const whoAmI = Number.isInteger(imu?.who_am_i) && (imu!.who_am_i as number) > 0 && (imu!.who_am_i as number) <= 255
    ? (imu!.who_am_i as number) : null;
  const filter = typeof imu?.filter === 'string' && imu.filter ? imu.filter : null;
  const status = typeof imu?.status === 'string' && imu.status ? imu.status : null;
  const rawModel = typeof imu?.model === 'string' ? imu.model.trim().toUpperCase() : null;
  const model: ImuModel | null = rawModel === 'MPU9250' || rawModel === 'MPU6500' ? rawModel : null;
  const flag = typeof imu?.has_magnetometer === 'boolean' ? imu.has_magnetometer : null;
  if (model) return { model, hasMagnetometer: model === 'MPU9250', whoAmI, filter, status };
  if (imu && 'model' in imu && imu.model === null) return { model: null, hasMagnetometer: flag, whoAmI, filter, status };
  if (flag !== null) return { model: flag ? 'MPU9250' : 'MPU6500', hasMagnetometer: flag, whoAmI, filter, status };
  return { model: 'MPU9250', hasMagnetometer: true, whoAmI, filter, status };
}

export class FirmwareHttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.name = 'FirmwareHttpError'; this.status = status; }
}
export class FirmwareSessionExpiredError extends Error {
  constructor() { super('세션이 만료됐습니다. 다시 로그인해 주세요.'); this.name = 'FirmwareSessionExpiredError'; }
}

type FetchFn = typeof fetch;
const sessionHeaders = (): Record<string, string> => ({ [FIRMWARE_CLIENT_HEADER]: FIRMWARE_CLIENT_ID });

async function firmwareFetch(baseUrl: string, path: string, init: RequestInit, fetchFn: FetchFn = fetch): Promise<Response> {
  return fetchFn(firmwareApiUrl(baseUrl, path), { credentials: 'include', cache: 'no-store', ...init });
}

/** Create a dashboard session. Returns true only on HTTP 204. */
export async function startFirmwareSession(baseUrl: string, user: string, pass: string, fetchFn: FetchFn = fetch): Promise<boolean> {
  const res = await firmwareFetch(baseUrl, '/session', {
    method: 'POST',
    headers: { ...sessionHeaders(), Authorization: firmwareBasicAuth(user, pass) },
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  return res.status === 204;
}

/** True when the session cookie is still valid (HTTP 204), false on 401. */
export async function checkFirmwareSession(baseUrl: string, fetchFn: FetchFn = fetch): Promise<boolean> {
  const res = await firmwareFetch(baseUrl, '/session', {
    headers: sessionHeaders(),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  return res.status === 204;
}

/** End the dashboard session on the satellite (best effort). */
export async function endFirmwareSession(baseUrl: string, fetchFn: FetchFn = fetch): Promise<void> {
  try {
    await firmwareFetch(baseUrl, '/session', {
      method: 'DELETE',
      headers: sessionHeaders(),
      signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
    }, fetchFn);
  } catch { /* Disconnect must not fail when the satellite is already gone. */ }
}

/** One full-telemetry fetch: the parsed raw `T` line plus the internal
 *  sample shape the console already consumes (rawTelemetryToV1Sample).
 *  The internal model is unchanged, so screens did not have to move when
 *  the wire format did. */
export interface TelemetryFetch {
  raw: RawTelemetry;
  sample: V1Sample;
}

/** GET /api/v1/telemetry — one raw `T,...` line (152 fields; 151
 *  from old firmware without the safe-mode field, or 149 without the
 *  camera-token fields too; text/plain).
 *  Throws FirmwareSessionExpiredError on 401 so the UI can ask for login
 *  again, and a parse Error when the line is not a raw v1 packet (old
 *  JSON firmware included — the dashboard now speaks raw only). */
export async function fetchFirmwareTelemetry(baseUrl: string, fetchFn: FetchFn = fetch): Promise<TelemetryFetch> {
  const res = await firmwareFetch(baseUrl, '/telemetry', {
    headers: sessionHeaders(),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (!res.ok) throw new FirmwareHttpError(res.status, `텔레메트리 요청 실패 (HTTP ${res.status})`);
  const raw = parseRawTelemetry(await res.text());
  return { raw, sample: rawTelemetryToV1Sample(raw) };
}

/** One fast attitude frame (raw `A` line). quatXyzw is [x, y, z, w] from
 *  the firmware Fusion filter; gyroDpsCorr is the bias-corrected gyro in
 *  deg/s. sequence counts 100 Hz AHRS steps (not telemetry samples), so
 *  it advances ~5 steps between 50 ms polls — only equality with the
 *  last applied sequence matters (mutex-busy resend), never the step
 *  size. uptimeMs is the firmware compute time of this frame, the basis
 *  for dead-reckoning prediction in the viewer. */
export interface AttitudeSample {
  sequence: number;
  uptimeMs: number;
  ready: boolean;
  quatXyzw: [number, number, number, number] | null;
  gyroDpsCorr: [number, number, number] | null;
  accelGCorr: [number, number, number] | null;
  magUtCorr: [number, number, number] | null;
  magValid: boolean;
  still: boolean;
  magCalibrated: boolean;
  fusionRateHz: number | null;
  accelRejected: boolean;
  magRejected: boolean;
  calibFlags: number | null;
}

/** GET /api/v1/attitude returned 404: old firmware without the fast
 *  attitude endpoint. The caller stops the attitude loop and falls back
 *  to the quaternion in the 200 ms telemetry line. */
export class FirmwareEndpointMissingError extends Error {
  constructor(path: string) { super(`펌웨어에 ${path} 엔드포인트가 없습니다.`); this.name = 'FirmwareEndpointMissingError'; }
}

/** GET /api/v1/attitude — one raw `A,...` line (24 fields, text/plain).
 *  Returns null while the filter has not produced a step yet (ready=0:
 *  AHRS task not started or MPU down) — the dashboard keeps the last
 *  attitude in that case. Throws FirmwareSessionExpiredError on 401 and
 *  FirmwareEndpointMissingError on 404 (old firmware). The quaternion is
 *  validated here (norm 0.5–2, then normalised) so a corrupt frame never
 *  reaches the viewer; a bad gyro only drops to null. */
export async function fetchFirmwareAttitude(baseUrl: string, fetchFn: FetchFn = fetch): Promise<AttitudeSample | null> {
  const res = await firmwareFetch(baseUrl, '/attitude', {
    headers: sessionHeaders(),
    signal: AbortSignal.timeout(ATTITUDE_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/attitude');
  if (!res.ok) throw new FirmwareHttpError(res.status, `자세 스트림 요청 실패 (HTTP ${res.status})`);
  const raw = parseRawAttitude(await res.text());
  if (!raw.ready) return null;
  const quat = quatNumbers(raw.quatXyzw);
  if (!quat) throw new Error('자세 스트림 응답이 올바르지 않습니다.');
  const norm = Math.hypot(quat[0], quat[1], quat[2], quat[3]);
  if (!(norm > 0.5) || !(norm < 2)) throw new Error('자세 스트림 응답이 올바르지 않습니다.');
  return {
    sequence: raw.sequence,
    uptimeMs: raw.uptimeMs,
    ready: true,
    quatXyzw: [quat[0] / norm, quat[1] / norm, quat[2] / norm, quat[3] / norm],
    gyroDpsCorr: vec3Numbers(raw.gyroDpsCorr),
    accelGCorr: vec3Numbers(raw.accelGCorr),
    magUtCorr: vec3Numbers(raw.magUtCorr),
    magValid: raw.magValid === true,
    still: raw.still === true,
    magCalibrated: raw.magCalibrated === true,
    fusionRateHz: raw.fusionRateHz,
    accelRejected: raw.accelRejected === true,
    magRejected: raw.magRejected === true,
    calibFlags: raw.calibFlags,
  };
}

export interface BuiltinLedResult { on: boolean; gpio: number; }

/** POST /api/v1/led/builtin — switch the ESP32 module's built-in flash
 *  LED (GPIO4, AI Thinker ESP32-CAM). This is NOT the PCB RGB LED
 *  (D7/D8), NOT the TCA9536 status LEDs and NOT the colour-sensor
 *  illumination LED_CTL (GPIO15) — those keep their own controls/state.
 *  Body {"on": true/false}; the state is reported back in raw telemetry
 *  field 90. Auth: the dashboard session. The flash LED is bright and
 *  draws real current: left on, it heats up and drains the battery. */
export async function requestFirmwareBuiltinLed(baseUrl: string, on: boolean, fetchFn: FetchFn = fetch): Promise<BuiltinLedResult> {
  const res = await firmwareFetch(baseUrl, '/led/builtin', {
    method: 'POST',
    headers: { ...sessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ on }),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/led/builtin');
  if (!res.ok) {
    let detail = '';
    try { const body = (await res.json()) as { error?: unknown }; if (typeof body.error === 'string') detail = ` (${body.error})`; } catch { /* keep the HTTP status only */ }
    throw new FirmwareHttpError(res.status, `ESP32 내장 LED 요청 실패 (HTTP ${res.status}${detail})`);
  }
  let body: Record<string, unknown> = {};
  try { body = (await res.json()) as Record<string, unknown>; } catch { /* state comes back in telemetry field 90 */ }
  const reported = typeof body.on === 'boolean' ? body.on
    : body.builtin_led === 'on' ? true
    : body.builtin_led === 'off' ? false
    : on;
  return { on: reported, gpio: Number.isSafeInteger(body.gpio) ? (body.gpio as number) : 4 };
}

/** Sensor-calibration endpoint support. The V1 firmware implements
 *  the AHRS calibration API as four endpoints (verified 2026-12-12
 *  against MiraCamV1.ino — x-io Fusion AHRS, NVS-stored calibration):
 *
 *  - POST /api/v1/calib/gyro — re-measure the gyro bias, ~3 s, keep
 *    the satellite still. Body: {}. 202 {"job_id":N,"status":"running"}
 *  - POST /api/v1/calib/accel — one 6-face sample, ~1 s still, with
 *    the named face DOWN. Body {"face":"px"|"nx"|"py"|"ny"|"pz"|"nz"}.
 *    All six faces -> offset/scale computed + NVS-saved. 202
 *    {"job_id":N,"face":"pz","status":"running"}
 *  - POST /api/v1/calib/mag — Body {"action":"start"|"save"|"reset"}.
 *    start clears the min/max tracker, then rotate the satellite
 *    through all orientations; save computes the hard-iron offset +
 *    soft-iron scale from the tracker and persists to NVS; reset
 *    clears the stored mag calibration. 200
 *    {"action":"start","status":"mag_collecting"}
 *  - GET /api/v1/calib/status — job state, per-face progress,
 *    offsets, scales, mag spans, still flag and measured Fusion rate.
 *
 *  There is NO single POST /api/v1/calibrate endpoint (the earlier
 *  dashboard client called that path and it never existed). All four
 *  endpoints are dashboard-session only (authorizeDashboard, like
 *  /rtc and /color/*), except GET /api/v1/calib/status which accepts
 *  the dashboard session or Basic (authorizeApi). The gyro/accel
 *  jobs run inside the 100 Hz AHRS task and never block HTTP; they
 *  consume still samples only, so a moved sample fails the job
 *  (status "failed_moved") instead of corrupting the calibration.
 *  Old firmware without these endpoints answers 404: the caller
 *  (MissionConsoleHost) disables the buttons the same way instead
 *  of failing loudly on every click. */
export const FIRMWARE_CALIBRATION_SUPPORTED = true;

/** The six accelerometer calibration faces. The named face must be
 *  DOWN (facing the ground) while its sample is taken; the firmware
 *  maps px=0, nx=1, py=2, ny=3, pz=4, nz=5. */
export const CALIB_FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'] as const;
export type CalibFace = (typeof CALIB_FACES)[number];
export const CALIB_FACE_LABELS: Record<CalibFace, string> = {
  px: '+X', nx: '−X', py: '+Y', ny: '−Y', pz: '+Z', nz: '−Z',
};
/** Magnetometer calibration actions: start collecting, save the
 *  tracker as the stored calibration, or clear the stored one. */
export type CalibMagAction = 'start' | 'save' | 'reset';
/** One on-demand calibration request from the attitude page. */
export type CalibrationRequest =
  | { kind: 'gyro' }
  | { kind: 'accel'; face: CalibFace }
  | { kind: 'mag'; action: CalibMagAction }
  | { kind: 'white' }
  | { kind: 'white-reset' }
  | { kind: 'tof'; action: 'set'; referenceMm: number }
  | { kind: 'tof'; action: 'reset' }
  | { kind: 'cds'; action: 'capture' | 'reset' };

export interface CalibJobResult {
  jobId: number;
  status: string;
  face?: CalibFace;
}

export interface CalibMagResult {
  action: CalibMagAction;
  status: string;
  magOffsetCounts?: number[];
  magScale?: number[];
}

export interface CalibStatus {
  jobId: number;
  /** 0 = none, 1 = gyro job, 2 = accel-face job (firmware AhrsCalibJob). */
  job: number;
  status: string;
  still: boolean;
  fusionRateHz: number;
  gyro: { calibrated: boolean; biasDps: [number, number, number] };
  accel: {
    calibrated: boolean;
    /** facesDone[0..5] = px, nx, py, ny, pz, nz. */
    facesDone: [boolean, boolean, boolean, boolean, boolean, boolean];
    offsetG: [number, number, number];
    scale: [number, number, number];
  };
  mag: {
    calibrated: boolean;
    collecting: boolean;
    spanCounts: [number, number, number];
    offsetCounts: [number, number, number];
    scale: [number, number, number];
    fieldUt: number;
  };
  /** Safe/low-power mode (firmware rejects calibration with 409
   *  safe_mode while on). Null on firmware that does not report it
   *  in calib status yet. */
  safeMode: boolean | null;
  /** Fitted IMU identity when calib/status carries an imu object
   *  (model / has_magnetometer / who_am_i). Null on old firmware;
   *  imuHasMagnetometer=false (MPU6500, 6-axis) means the mag
   *  section above is absent by design, not a calibration fault. */
  imuModel: ImuModel | null;
  imuHasMagnetometer: boolean | null;
  imuWhoAmI: number | null;
  imuFilter: string | null;
  imuStatus: string | null;
  /** ToF offset calibration; null on old firmware without the
   *  tof/cds status fields (needs a firmware update). */
  tof: { offsetMm: number; calibrated: boolean } | null;
  /** CdS dark-current baseline per channel (V); null on old firmware. */
  cds: { darkV: [number, number, number, number]; calibrated: boolean } | null;
}

/** Read the firmware's {"error": "..."} detail when a calibration
 *  request fails, so the UI can name the cause (calib_busy,
 *  ahrs_unavailable, invalid_face, invalid_action,
 *  mag_span_too_small) instead of only the HTTP status. */
async function calibErrorDetail(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === 'string' && body.error) return ` (${body.error})`;
  } catch { /* keep the HTTP status only */ }
  return '';
}

const boolArray6 = (v: unknown): [boolean, boolean, boolean, boolean, boolean, boolean] | null => {
  if (!Array.isArray(v) || v.length !== 6 || !v.every((b) => typeof b === 'boolean')) return null;
  return v as [boolean, boolean, boolean, boolean, boolean, boolean];
};
const numTriple = (v: unknown): [number, number, number] | null => {
  const a = numArray(v, 3);
  return a ? [a[0], a[1], a[2]] : null;
};

/** POST /api/v1/calib/gyro — re-measure the gyro bias (~3 s, keep the
 *  satellite still). 202 {"job_id":N,"status":"running"}; the job
 *  finishes inside the AHRS task, so poll GET /api/v1/calib/status
 *  until status is "done" or "failed_moved". Throws
 *  FirmwareEndpointMissingError on 404 (old firmware) and
 *  FirmwareSessionExpiredError on 401. 409 calib_busy when another
 *  calibration job is already running; 503 ahrs_unavailable when
 *  the MPU/AHRS is not up. */
export async function requestFirmwareGyroCalibration(baseUrl: string, fetchFn: FetchFn = fetch): Promise<CalibJobResult> {
  const res = await firmwareFetch(baseUrl, '/calib/gyro', {
    method: 'POST',
    headers: { ...sessionHeaders(), 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/calib/gyro');
  if (!res.ok) throw new FirmwareHttpError(res.status, `자이로 보정 요청 실패 (HTTP ${res.status}${await calibErrorDetail(res)})`);
  const body = (await res.json()) as { job_id?: unknown; status?: unknown };
  if (!Number.isSafeInteger(body.job_id) || typeof body.status !== 'string') throw new Error('자이로 보정 응답이 올바르지 않습니다.');
  return { jobId: body.job_id as number, status: body.status };
}

/** POST /api/v1/calib/accel — sample one 6-face accelerometer face
 *  (~1 s still, the named face DOWN). 202
 *  {"job_id":N,"face":"pz","status":"running"}; poll
 *  GET /api/v1/calib/status until status is "face_done" (this face
 *  stored), "done" (all six faces -> offset/scale computed and
 *  NVS-saved) or "failed_range"/"failed_moved". Same error contract
 *  as requestFirmwareGyroCalibration, plus 400 invalid_face. */
export async function requestFirmwareAccelCalibration(baseUrl: string, face: CalibFace, fetchFn: FetchFn = fetch): Promise<CalibJobResult> {
  const res = await firmwareFetch(baseUrl, '/calib/accel', {
    method: 'POST',
    headers: { ...sessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ face }),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/calib/accel');
  if (!res.ok) throw new FirmwareHttpError(res.status, `가속도 보정 요청 실패 (HTTP ${res.status}${await calibErrorDetail(res)})`);
  const body = (await res.json()) as { job_id?: unknown; face?: unknown; status?: unknown };
  if (!Number.isSafeInteger(body.job_id) || typeof body.status !== 'string') throw new Error('가속도 보정 응답이 올바르지 않습니다.');
  return { jobId: body.job_id as number, status: body.status, face: body.face as CalibFace | undefined };
}

/** POST /api/v1/calib/mag — magnetometer calibration. start clears
 *  the min/max tracker (then rotate the satellite through all
 *  orientations); save computes the hard-iron offset + soft-iron
 *  scale and persists to NVS; reset clears the stored mag
 *  calibration. 200 {"action":"start","status":"mag_collecting"}
 *  (save answers with mag_offset_counts/mag_scale). 409
 *  mag_span_too_small when save is pressed before any axis span
 *  exceeds 200 counts — rotate more first. Same 401/404 contract
 *  as the other calibration calls. */
export async function requestFirmwareMagCalibration(baseUrl: string, action: CalibMagAction, fetchFn: FetchFn = fetch): Promise<CalibMagResult> {
  const res = await firmwareFetch(baseUrl, '/calib/mag', {
    method: 'POST',
    headers: { ...sessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/calib/mag');
  if (!res.ok) throw new FirmwareHttpError(res.status, `자기계 보정 요청 실패 (HTTP ${res.status}${await calibErrorDetail(res)})`);
  const body = (await res.json()) as { action?: unknown; status?: unknown; mag_offset_counts?: unknown; mag_scale?: unknown };
  if (typeof body.status !== 'string') throw new Error('자기계 보정 응답이 올바르지 않습니다.');
  return {
    action: (typeof body.action === 'string' ? body.action : action) as CalibMagAction,
    status: body.status,
    magOffsetCounts: numTriple(body.mag_offset_counts) ?? undefined,
    magScale: numTriple(body.mag_scale) ?? undefined,
  };
}

/** GET /api/v1/calib/status — the calibration job state
 *  (schema mira.cam-v1.calib): running job id/kind, status string
 *  ("idle" | "running" | "face_done" | "done" | "failed_moved" |
 *  "failed_range" | "mag_collecting"), still flag, measured Fusion
 *  rate, gyro bias, accel per-face progress + offset/scale, and mag
 *  collecting state + spans + offset/scale + field strength. Throws
 *  FirmwareEndpointMissingError on 404 (old firmware) and
 *  FirmwareSessionExpiredError on 401. */
export async function fetchFirmwareCalibStatus(baseUrl: string, fetchFn: FetchFn = fetch): Promise<CalibStatus> {
  const res = await firmwareFetch(baseUrl, '/calib/status', {
    headers: sessionHeaders(),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/calib/status');
  if (!res.ok) throw new FirmwareHttpError(res.status, `보정 상태 조회 실패 (HTTP ${res.status})`);
  const body = (await res.json()) as Record<string, unknown>;
  const gyro = isRecord(body.gyro) ? body.gyro : undefined;
  const accel = isRecord(body.accel) ? body.accel : undefined;
  const mag = isRecord(body.mag) ? body.mag : undefined;
  const imuIdentity = isRecord(body.imu) ? parseImuIdentity(body.imu) : null;
  const gyroBias = gyro ? numTriple(gyro.bias_dps) : null;
  const facesDone = accel ? boolArray6(accel.faces_done) : null;
  const offsetG = accel ? numTriple(accel.offset_g) : null;
  const accelScale = accel ? numTriple(accel.scale) : null;
  const spanCounts = mag ? numTriple(mag.span_counts) : null;
  const offsetCounts = mag ? numTriple(mag.offset_counts) : null;
  const magScale = mag ? numTriple(mag.scale) : null;
  const tof = isRecord(body.tof) ? body.tof : undefined;
  const cds = isRecord(body.cds) ? body.cds : undefined;
  const cdsDark = cds ? numArray(cds.dark_v, 4) : null;
  // MPU6500 (6-axis) has no magnetometer: new firmware may omit the
  // mag object or null its triples. That is 해당 없음, not a malformed
  // response — accept it and report neutral zeros. A present-but-broken
  // mag object on a magnetometer part still throws.
  const magAbsent = imuIdentity?.hasMagnetometer === false || !mag;
  const magOk = !!mag && mag.calibrated !== undefined && !!spanCounts && !!offsetCounts && !!magScale;
  if (
    body.schema !== 'mira.cam-v1.calib' || !Number.isSafeInteger(body.job_id) ||
    !Number.isSafeInteger(body.job) || typeof body.status !== 'string' ||
    !gyro || gyro.calibrated === undefined || !gyroBias ||
    !accel || accel.calibrated === undefined || !facesDone || !offsetG || !accelScale ||
    (!magOk && !magAbsent)
  ) throw new Error('보정 상태 응답이 올바르지 않습니다.');
  return {
    jobId: body.job_id as number,
    job: body.job as number,
    status: body.status as string,
    still: body.still === true,
    fusionRateHz: finite(body.fusion_rate_hz) ? (body.fusion_rate_hz as number) : 0,
    gyro: { calibrated: gyro.calibrated === true, biasDps: gyroBias },
    accel: { calibrated: accel.calibrated === true, facesDone, offsetG, scale: accelScale },
    mag: magOk ? {
      calibrated: mag!.calibrated === true,
      collecting: mag!.collecting === true,
      spanCounts: spanCounts!, offsetCounts: offsetCounts!, scale: magScale!,
      fieldUt: finite(mag!.field_ut) ? (mag!.field_ut as number) : 0,
    } : {
      calibrated: false, collecting: false,
      spanCounts: [0, 0, 0], offsetCounts: [0, 0, 0], scale: [1, 1, 1], fieldUt: 0,
    },
    imuModel: imuIdentity?.model ?? (magAbsent && !mag ? 'MPU6500' : null),
    imuHasMagnetometer: imuIdentity?.hasMagnetometer ?? (magAbsent && !mag ? false : null),
    imuWhoAmI: imuIdentity?.whoAmI ?? null,
    imuFilter: imuIdentity?.filter ?? null,
    imuStatus: imuIdentity?.status ?? null,
    safeMode: typeof body.safe_mode === 'boolean' ? body.safe_mode : null,
    tof: tof && finite(tof.offset_mm)
      ? { offsetMm: tof.offset_mm as number, calibrated: tof.calibrated === true }
      : null,
    cds: cds && cdsDark
      ? { darkV: [cdsDark[0], cdsDark[1], cdsDark[2], cdsDark[3]], calibrated: cds.calibrated === true }
      : null,
  };
}

export interface TofCalibResult { action: 'set' | 'reset'; offsetMm: number; calibrated: boolean; rawMm?: number; }
export interface CdsCalibResult { action: 'capture' | 'reset'; darkV: [number, number, number, number]; calibrated: boolean; }

/** POST /api/v1/calib/tof — ToF10120 offset calibration. "set" sends
 *  the ruler-measured reference distance; the firmware stores
 *  offset = reference - latest raw reading in NVS and adds it to
 *  every later distance (raw field stays untouched). "reset" clears
 *  the offset. 409 tof_no_reading when no recent valid reading,
 *  409 safe_mode in safe mode, 404 on old firmware. */
export async function requestFirmwareTofCalibration(
  baseUrl: string, action: 'set' | 'reset', referenceMm?: number, fetchFn: FetchFn = fetch,
): Promise<TofCalibResult> {
  const res = await firmwareFetch(baseUrl, '/calib/tof', {
    method: 'POST',
    headers: { ...sessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(action === 'set' ? { action, reference_mm: referenceMm } : { action }),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/calib/tof');
  if (!res.ok) throw new FirmwareHttpError(res.status, `거리센서 보정 요청 실패 (HTTP ${res.status}${await calibErrorDetail(res)})`);
  const body = (await res.json()) as { offset_mm?: unknown; calibrated?: unknown; raw_mm?: unknown };
  if (!finite(body.offset_mm)) throw new Error('거리센서 보정 응답이 올바르지 않습니다.');
  return {
    action, offsetMm: body.offset_mm as number, calibrated: body.calibrated === true,
    rawMm: finite(body.raw_mm) ? (body.raw_mm as number) : undefined,
  };
}

/** POST /api/v1/calib/cds — CdS dark-current baseline. "capture"
 *  stores the current raw volts of all four channels (sensors
 *  covered) in NVS; later readings have the baseline subtracted
 *  (never below 0). "reset" clears it. 409 cds_no_reading when no
 *  recent channel data, 409 safe_mode in safe mode, 404 on old
 *  firmware. */
export async function requestFirmwareCdsCalibration(
  baseUrl: string, action: 'capture' | 'reset', fetchFn: FetchFn = fetch,
): Promise<CdsCalibResult> {
  const res = await firmwareFetch(baseUrl, '/calib/cds', {
    method: 'POST',
    headers: { ...sessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/calib/cds');
  if (!res.ok) throw new FirmwareHttpError(res.status, `CdS 보정 요청 실패 (HTTP ${res.status}${await calibErrorDetail(res)})`);
  const body = (await res.json()) as { dark_v?: unknown; calibrated?: unknown };
  const dark = numArray(body.dark_v, 4);
  if (!dark) throw new Error('CdS 보정 응답이 올바르지 않습니다.');
  return { action, darkV: [dark[0], dark[1], dark[2], dark[3]], calibrated: body.calibrated === true };
}

/** POST /api/v1/color/white/reset — clear the stored white
 *  reference. (POST /api/v1/color/reset only re-initialises the
 *  sensor; it does not clear the white calibration.) 404 on old
 *  firmware, 409 safe_mode in safe mode. */
export async function requestFirmwareWhiteReset(baseUrl: string, fetchFn: FetchFn = fetch): Promise<void> {
  const res = await firmwareFetch(baseUrl, '/color/white/reset', {
    method: 'POST', headers: sessionHeaders(),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/color/white/reset');
  if (!res.ok) throw new FirmwareHttpError(res.status, `흰색 보정 초기화 실패 (HTTP ${res.status}${await calibErrorDetail(res)})`);
}

/* ---- External Bluetooth module (BoT-nLE523, UART bridge) ----
 *  Bluetooth runs on the external BoT-nLE523 module only: the ESP32
 *  built-in BLE is not used, so the camera and Bluetooth work at the
 *  same time. The firmware bridges the module over HTTP for the
 *  접근 · BLE page:
 *  - GET /api/v1/ble/ext/status — {enabled, ready,
 *    connected_pin_high, rx_bytes, tx_bytes, last_rx_text, baud,
 *    name, role, state, peer_address, rssi, peer_name, rssi_age_ms,
 *    connect_requested, module_address, satellite_id}.
 *    enabled = module power/feature on, ready = UART bridge up,
 *    connected_pin_high = the module's STATE pin reads high (a peer
 *    is connected). rx/tx_bytes are cumulative counters since boot or
 *    the last clear; last_rx_text is the most recent received text.
 *    name = the module's advertised name (the satellite name, up to 8
 *    chars), role = "client" (this satellite finds and connects to the
 *    peer) or the receiving side, state = link state string,
 *    peer_address / rssi = the peer (peer_address also names the
 *    not-yet-connected candidate the module found; rssi is null when
 *    no signal was measured — never invent a value). peer_name = the
 *    peer satellite's advertised name (= its satellite ID),
 *    rssi_age_ms = how old the rssi reading is, connect_requested =
 *    a manual connect request is in effect (see below),
 *    module_address = this module's own BLE address, satellite_id =
 *    this satellite's ID as reported over Bluetooth.
 *    Older firmware answers without the added fields; those fields
 *    then stay null and the card shows "—" for them.
 *  - POST /api/v1/ble/ext/connect {} / POST /api/v1/ble/ext/disconnect
 *    {} — manual link control from the dashboard buttons (no more
 *    auto-connect): connect asks the module to find and connect to
 *    the peer, disconnect drops the link / cancels the request.
 *    Older firmware without them answers 404 and only the buttons
 *    are disabled with the usual "펌웨어 미지원" note.
 *  - POST /api/v1/ble/ext/send {"text":"..."} — writes the text to
 *    the module UART; answers {ok, sent_bytes}.
 *  - POST /api/v1/ble/ext/clear — resets the byte counters and the
 *    last received text.
 *  - POST /api/v1/ble/ext/role {"role":"mother"|"slave","name":"..."}
 *    (name optional, max 8 chars) — picks this satellite's Bluetooth
 *    role. The wire values stay "mother"/"slave"; on screen they are
 *    메인 위성 (수집자, "mother") and 서브 위성 ("slave"): the main
 *    satellite (collector) finds and connects to the sub satellite,
 *    the sub satellite advertises and waits. The two satellites must
 *    hold different roles to connect. The choice is stored on the
 *    satellite (NVS) and survives reboot; answers
 *    {ok, role, name, collector}. The status answer then also carries
 *    satellite_role, collector, desired_name and role_source
 *    ("nvs" = saved choice, "default" = firmware default). Older
 *    firmware has none of those fields and no /role endpoint (404):
 *    the card then estimates the current role from the older
 *    role/name fields and disables switching.
 *  - POST /api/v1/ble/ext/name {"name":"..."} (max 8 chars) — changes
 *    only the advertised Bluetooth name, without touching the role;
 *    answers {ok, name, role, collector}. Older firmware without the
 *    endpoint answers 404 and only the name-only apply is disabled.
 *  - GET /api/v1/system/ap — the satellite Wi-Fi (AP) settings:
 *    {ssid, source, password_set}. POST /api/v1/system/ap
 *    {"ssid":"...","password"?} changes the AP name and, when a
 *    password is given, the AP password (omitted password keeps the
 *    current one); answers {ok, ssid, restarting:true} and the
 *    satellite reboots, so the dashboard must be rejoined through the
 *    new Wi-Fi name (address stays 192.168.4.1). Validation failures
 *    answer 400: the password must be at least 8 characters and must
 *    differ from the dashboard login password (letters/digits mix
 *    does not matter) — otherwise Wi-Fi works but the HTTP API stays
 *    off and the dashboard cannot log in. Older firmware without the
 *    endpoint answers 404.
 *  Old firmware without these endpoints answers 404
 *  (FirmwareEndpointMissingError) and the card shows the usual
 *  "펌웨어 미지원" note instead of polling forever. */
/** Bluetooth role of this satellite. The wire values stay
 *  "mother"/"slave"; the dashboard shows them as 메인 위성 (수집자)
 *  ("mother", collector — finds and connects to the peer) and
 *  서브 위성 ("slave", advertises and waits). */
export type ExtBleSatelliteRole = 'mother' | 'slave';

export interface ExtBleStatus {
  enabled: boolean;
  ready: boolean;
  connectedPinHigh: boolean;
  /** Real peer link state from the firmware `connected` field
   *  (+CONNECTED notice / peer telemetry). Null on old firmware
   *  without the field. Never derive this from connectedPinHigh:
   *  that pin's polarity is unverified, and a stuck-high reading
   *  used to show 연결됨 and disable 연결하기 while nothing was
   *  connected, so the connect request was never sent. */
  connected: boolean | null;
  rxBytes: number;
  txBytes: number;
  /** Peer text only (MIRA1 telemetry and module notices excluded by
   *  new firmware; splitBleRxText cleans up old-firmware mixes). */
  lastRxText: string;
  /** Received MIRA1 telemetry lines only; '' on old firmware. */
  lastRxTelemetryText: string;
  baud: number | null;
  /** Advertised module name (= satellite name); null on old firmware. */
  name: string | null;
  /** "client" = this satellite connects to the peer; null on old firmware. */
  role: string | null;
  /** Link state string from the firmware; null on old firmware. */
  state: string | null;
  /** Peer BLE address; also set for the not-yet-connected candidate
   *  the module found. Null when none / old firmware. */
  peerAddress: string | null;
  /** Peer RSSI (dBm); null when no signal measured / old firmware.
   *  Never substitute a made-up default — the UI shows "—". */
  rssi: number | null;
  /** Peer satellite's advertised name (= peer satellite ID); null
   *  when unknown / old firmware. */
  peerName: string | null;
  /** Age of the rssi reading in ms; null when not reported. */
  rssiAgeMs: number | null;
  /** A manual connect request is in effect; null on old firmware. */
  connectRequested: boolean | null;
  /** This module's own BLE address; null on old firmware. */
  moduleAddress: string | null;
  /** This satellite's ID as reported over Bluetooth; null on old
   *  firmware. */
  satelliteId: string | null;
  /** Per-satellite UID from the ESP32 MAC (same suffix as the BLE/AP
   *  names); null on old firmware. Two dashboards showing the same
   *  UID are looking at the same satellite; different UIDs with the
   *  same moduleAddress mean duplicate factory module addresses. */
  satelliteUid: string | null;
  /** Saved satellite role ("mother" = 메인 위성 / "slave" = 서브 위성);
   *  null on old firmware. */
  satelliteRole: ExtBleSatelliteRole | null;
  /** True when this satellite is the collector (메인 위성); null on old
   *  firmware that does not report it. */
  collector: boolean | null;
  /** Desired advertised name (max 8 chars); null on old firmware. */
  desiredName: string | null;
  /** Where the role came from: "nvs" (saved) or "default"; null on
   *  old firmware. Unknown strings pass through as-is. */
  roleSource: string | null;
  /** Module name/role match the desired config; false means the
   *  module is stuck in the wrong role (neither scanning nor
   *  advertising) and the firmware is retrying. Null on old firmware. */
  configMatched: boolean | null;
  /** Collector scan state ("idle"/"scanning"/...); null on old firmware. */
  scanState: string | null;
}


/** One row of the 접근 · BLE 상대 위성 목록. */
export interface BlePeerRow {
  key: string; name: string; address: string; connected: boolean;
  rssi: number | null; rssiIsScan: boolean; ageMs: number | null;
  telemetry?: V1Peer['telemetry'];
}

/** Merge the telemetry peer list with the ext-status peer into ONE row
 *  per physical peer satellite.
 *
 *  Why this exists: the raw `T` line's peer slots carry NO name/address
 *  (rawTelemetryToV1Sample synthesizes "상대 위성 1" with an empty
 *  address), while GET /api/v1/ble/ext/status reports the same single
 *  peer's real name/address. Matching only on exact name/address
 *  therefore appended the status peer as a second row — one satellite
 *  shown twice. The external module links to at most one peer
 *  (firmware fills peer slot 1 only, peer_count is 0/1), so:
 *   - rows are deduped by normalized address (colons/case ignored) or
 *     real name;
 *   - the status peer merges into the matching row, else into the
 *     placeholder row (raw slot without identity), else into the sole
 *     row; it is appended only when no row can be that peer.
 *  Merging keeps the telemetry and fills in the real name/address and
 *  the fresher status RSSI. Nothing is invented: unknown values stay
 *  "—"/null. */
export function buildBlePeerRows(
  peers: V1Peer[],
  status: Pick<ExtBleStatus, 'peerName' | 'peerAddress' | 'rssi' | 'rssiAgeMs' | 'connected'> | null,
): BlePeerRow[] {
  const normAddr = (v: string | null | undefined) => (v ?? '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  const realName = (v: string | null | undefined) => {
    const name = (v ?? '').trim();
    return name && name !== '—' && !/^상대 위성( \d+)?$/.test(name) ? name : null;
  };
  const samePeer = (a: { name: string; address: string }, b: { name: string | null; address: string | null }) =>
    (!!normAddr(a.address) && normAddr(a.address) === normAddr(b.address)) ||
    (!!realName(a.name) && !!realName(b.name) && realName(a.name)!.toUpperCase() === realName(b.name)!.toUpperCase());
  const rows: BlePeerRow[] = [];
  for (const peer of peers) {
    const rssi = Number.isFinite(peer.rssi_at_scan) && peer.rssi_at_scan !== 0 ? peer.rssi_at_scan : null;
    const existing = rows.find((row) => samePeer(row, peer));
    if (existing) {
      if (!realName(existing.name) && realName(peer.name)) existing.name = peer.name.trim();
      if (!normAddr(existing.address) && normAddr(peer.address)) existing.address = peer.address;
      existing.connected = existing.connected || peer.connected;
      if (existing.rssi === null) existing.rssi = rssi;
      if (existing.ageMs === null) existing.ageMs = peer.age_ms ?? null;
      existing.telemetry = existing.telemetry ?? peer.telemetry;
      continue;
    }
    rows.push({
      key: normAddr(peer.address) || realName(peer.name) || peer.name || `peer-${rows.length}`,
      name: peer.name?.trim() || '—', address: peer.address?.trim() || '—',
      connected: peer.connected, rssi, rssiIsScan: true,
      ageMs: peer.age_ms ?? null, telemetry: peer.telemetry,
    });
  }
  if (status && (status.peerName || status.peerAddress)) {
    const target = rows.find((row) => samePeer(row, { name: status.peerName, address: status.peerAddress }))
      ?? rows.find((row) => !realName(row.name) && !normAddr(row.address))
      ?? (rows.length === 1 ? rows[0] : undefined);
    if (target) {
      if (status.peerName) target.name = status.peerName;
      if (status.peerAddress) target.address = status.peerAddress;
      target.connected = target.connected || status.connected === true;
      if (status.rssi !== null) { target.rssi = status.rssi; target.rssiIsScan = false; }
      if (target.ageMs === null) target.ageMs = status.rssiAgeMs;
    } else {
      rows.push({
        key: normAddr(status.peerAddress) || status.peerName || 'peer',
        name: status.peerName ?? '—', address: status.peerAddress ?? '—',
        connected: status.connected === true, rssi: status.rssi, rssiIsScan: false,
        ageMs: status.rssiAgeMs,
      });
    }
  }
  return rows;
}

/** Shared error contract for the ext-BLE calls (and, with a different
 *  label, the AP-settings calls below): 401 session expired, 404
 *  endpoint missing (old firmware), other non-2xx HTTP error with the
 *  firmware's {"error": "..."} detail when present. The label only
 *  names the request in the error message. */
async function extBleJson(baseUrl: string, path: string, init: RequestInit, fetchFn: FetchFn, label = '외장 블루투스 모듈'): Promise<Record<string, unknown>> {
  const res = await firmwareFetch(baseUrl, path, {
    ...init,
    headers: { ...sessionHeaders(), ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError(`/api/v1${path}`);
  if (!res.ok) throw new FirmwareHttpError(res.status, `${label} 요청 실패 (HTTP ${res.status}${await calibErrorDetail(res)})`);
  const body = (await res.json().catch(() => null)) as unknown;
  return isRecord(body) ? body : {};
}

/** GET /api/v1/ble/ext/status — external Bluetooth module state. */
export async function fetchFirmwareExtBleStatus(baseUrl: string, fetchFn: FetchFn = fetch): Promise<ExtBleStatus> {
  const body = await extBleJson(baseUrl, '/ble/ext/status', { method: 'GET' }, fetchFn);
  if (typeof body.enabled !== 'boolean' || typeof body.ready !== 'boolean' || typeof body.connected_pin_high !== 'boolean') {
    throw new Error('외장 블루투스 모듈 상태 응답이 올바르지 않습니다.');
  }
  const text = (v: unknown): string | null =>
    typeof v === 'string' && v.trim() ? v.trim() : null;
  return {
    enabled: body.enabled,
    ready: body.ready,
    connectedPinHigh: body.connected_pin_high,
    connected: typeof body.connected === 'boolean' ? body.connected : null,
    rxBytes: finite(body.rx_bytes) ? (body.rx_bytes as number) : 0,
    txBytes: finite(body.tx_bytes) ? (body.tx_bytes as number) : 0,
    lastRxText: typeof body.last_rx_text === 'string' ? body.last_rx_text : '',
    lastRxTelemetryText: typeof body.last_rx_telemetry_text === 'string' ? body.last_rx_telemetry_text : '',
    baud: finite(body.baud) ? (body.baud as number) : null,
    // Added fields: absent (or null) on old firmware / no peer — never
    // invented, the card shows "—" instead.
    name: text(body.name),
    role: text(body.role),
    state: text(body.state),
    peerAddress: text(body.peer_address),
    rssi: finite(body.rssi) ? (body.rssi as number) : null,
    peerName: text(body.peer_name),
    rssiAgeMs: finite(body.rssi_age_ms) ? (body.rssi_age_ms as number) : null,
    connectRequested: typeof body.connect_requested === 'boolean' ? body.connect_requested : null,
    moduleAddress: text(body.module_address),
    satelliteId: text(body.satellite_id),
    satelliteUid: text(body.satellite_uid),
    satelliteRole: body.satellite_role === 'mother' || body.satellite_role === 'slave' ? body.satellite_role : null,
    collector: typeof body.collector === 'boolean' ? body.collector : null,
    desiredName: text(body.desired_name),
    roleSource: text(body.role_source),
    configMatched: typeof body.config_matched === 'boolean' ? body.config_matched : null,
    scanState: text(body.scan_state),
  };
}


/** Split a mixed received-text buffer into peer text vs MIRA1
 *  telemetry. New firmware already separates them
 *  (last_rx_text / last_rx_telemetry_text); this is the fallback for
 *  old firmware whose last_rx_text mixes everything, and it also
 *  drops module notices (+OK, +CONNECTED, scan hits, AT+INFO?
 *  replies) so 받은 문구 shows the peer's text only. */
export function splitBleRxText(raw: string): { text: string; telemetry: string } {
  const textLines: string[] = [];
  const telemetryLines: string[] = [];
  for (const chunk of (raw ?? '').split(/\r?\n/)) {
    let rest = chunk;
    while (rest) {
      const at = rest.indexOf('MIRA1,');
      if (at > 0) { pushRxLine(rest.slice(0, at)); rest = rest.slice(at); continue; }
      pushRxLine(rest);
      break;
    }
  }
  function pushRxLine(line: string) {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('MIRA1,')) telemetryLines.push(trimmed);
    else if (trimmed.startsWith('+') || trimmed === 'OK' || trimmed === 'ERROR' ||
             /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5},/.test(trimmed)) return; // module notice
    else textLines.push(trimmed);
  }
  return { text: textLines.join('\n'), telemetry: telemetryLines.join('\n') };
}

/** POST /api/v1/ble/ext/send {"text": "..."} — send text through the
 *  external module; resolves with the firmware's sent_bytes count. */
export async function requestFirmwareExtBleSend(baseUrl: string, text: string, fetchFn: FetchFn = fetch): Promise<{ ok: boolean; sentBytes: number }> {
  const body = await extBleJson(baseUrl, '/ble/ext/send', { method: 'POST', body: JSON.stringify({ text }) }, fetchFn);
  return {
    ok: body.ok === true,
    sentBytes: finite(body.sent_bytes) ? (body.sent_bytes as number) : 0,
  };
}

/** POST /api/v1/ble/ext/clear — reset rx/tx counters + last text. */
export async function requestFirmwareExtBleClear(baseUrl: string, fetchFn: FetchFn = fetch): Promise<void> {
  await extBleJson(baseUrl, '/ble/ext/clear', { method: 'POST', body: '{}' }, fetchFn);
}

/** POST /api/v1/ble/ext/connect {} — manual connect: ask the module
 *  to find the peer satellite and connect (the dashboard buttons
 *  replace auto-connect). Answers {ok, ...}; the link state itself
 *  is read back from GET /ble/ext/status (connected /
 *  connect_requested). Old firmware without the endpoint answers
 *  404 (FirmwareEndpointMissingError); 401 session expired. */
export async function requestFirmwareExtBleConnect(baseUrl: string, fetchFn: FetchFn = fetch): Promise<{ ok: boolean }> {
  const body = await extBleJson(baseUrl, '/ble/ext/connect', { method: 'POST', body: '{}' }, fetchFn);
  return { ok: body.ok === true };
}

/** POST /api/v1/ble/ext/disconnect {} — manual disconnect: drop the
 *  peer link and cancel any pending connect request. Answers
 *  {ok, ...}; state is read back from GET /ble/ext/status. Old
 *  firmware without the endpoint answers 404
 *  (FirmwareEndpointMissingError); 401 session expired. */
export async function requestFirmwareExtBleDisconnect(baseUrl: string, fetchFn: FetchFn = fetch): Promise<{ ok: boolean }> {
  const body = await extBleJson(baseUrl, '/ble/ext/disconnect', { method: 'POST', body: '{}' }, fetchFn);
  return { ok: body.ok === true };
}

/** POST /api/v1/ble/ext/role {"role": "mother"|"slave", "name"?} — set
 *  this satellite's Bluetooth role (and optionally its advertised
 *  name, max 8 chars; omitted name keeps the firmware's choice). The
 *  firmware stores the choice so it survives reboot and answers
 *  {ok, role, name, collector}. Old firmware without the endpoint
 *  answers 404 (FirmwareEndpointMissingError). */
export interface ExtBleNameResult {
  ok: boolean;
  /** Advertised name after the change; null when not reported. */
  name: string | null;
  /** Role after the change ("mother" = 메인 / "slave" = 서브). */
  role: ExtBleSatelliteRole | null;
  collector: boolean | null;
}

/** POST /api/v1/ble/ext/name {"name": "..."} — change only the
 *  advertised Bluetooth name (max 8 chars, trimmed here like the role
 *  call), without touching the 메인/서브 role. Answers
 *  {ok, name, role, collector}. Old firmware without the endpoint
 *  answers 404 (FirmwareEndpointMissingError); 401 session expired. */
export async function requestFirmwareExtBleName(
  baseUrl: string,
  name: string,
  fetchFn: FetchFn = fetch,
): Promise<ExtBleNameResult> {
  const trimmed = name.trim().slice(0, 8);
  const body = await extBleJson(baseUrl, '/ble/ext/name', {
    method: 'POST',
    body: JSON.stringify({ name: trimmed }),
  }, fetchFn);
  return {
    ok: body.ok === true,
    name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null,
    role: body.role === 'mother' || body.role === 'slave' ? body.role : null,
    collector: typeof body.collector === 'boolean' ? body.collector : null,
  };
}

export async function requestFirmwareExtBleRole(
  baseUrl: string,
  role: ExtBleSatelliteRole,
  name?: string,
  fetchFn: FetchFn = fetch,
): Promise<{ ok: boolean; role: ExtBleSatelliteRole | null; name: string | null; collector: boolean | null }> {
  const trimmed = name?.trim().slice(0, 8);
  const body = await extBleJson(baseUrl, '/ble/ext/role', {
    method: 'POST',
    body: JSON.stringify(trimmed ? { role, name: trimmed } : { role }),
  }, fetchFn);
  return {
    ok: body.ok === true,
    role: body.role === 'mother' || body.role === 'slave' ? body.role : null,
    name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null,
    collector: typeof body.collector === 'boolean' ? body.collector : null,
  };
}

/* ---- Satellite Wi-Fi (AP) settings ----
 *  GET /api/v1/system/ap reports the current AP name and whether a
 *  password is set; POST /api/v1/system/ap changes them and the
 *  satellite reboots (restarting:true), dropping the current Wi-Fi
 *  connection. Rejoin through the new Wi-Fi name, then log in to the
 *  dashboard again (address stays 192.168.4.1). The password must be
 *  at least 8 characters and must differ from the dashboard login
 *  password (letters/digits mix does not matter); when that rule is
 *  broken Wi-Fi still works but the HTTP API stays off, so the
 *  dashboard cannot log in. Omitting the password keeps the current
 *  one. Validation failures answer 400, old firmware 404. */
export interface ApSettings {
  /** Current AP Wi-Fi name (SSID). */
  ssid: string;
  /** Where the settings came from ("nvs" saved / "default"); null
   *  when not reported. Unknown strings pass through as-is. */
  source: string | null;
  /** Whether an AP password is set; null when not reported. The
   *  password itself is never returned. */
  passwordSet: boolean | null;
}

/** GET /api/v1/system/ap — current satellite Wi-Fi (AP) settings.
 *  Throws FirmwareEndpointMissingError on 404 (old firmware) and
 *  FirmwareSessionExpiredError on 401. */
export async function fetchFirmwareApSettings(baseUrl: string, fetchFn: FetchFn = fetch): Promise<ApSettings> {
  const body = await extBleJson(baseUrl, '/system/ap', { method: 'GET' }, fetchFn, '와이파이 설정');
  if (typeof body.ssid !== 'string' || !body.ssid.trim()) {
    throw new Error('와이파이 설정 응답이 올바르지 않습니다.');
  }
  return {
    ssid: body.ssid.trim(),
    source: typeof body.source === 'string' && body.source.trim() ? body.source.trim() : null,
    passwordSet: typeof body.password_set === 'boolean' ? body.password_set : null,
  };
}

export interface ApSettingsResult {
  ok: boolean;
  /** AP Wi-Fi name after the change; null when not reported. */
  ssid: string | null;
  /** True when the satellite is rebooting to apply the settings. */
  restarting: boolean;
}

/** POST /api/v1/system/ap {"ssid": "...", "password"?} — change the
 *  satellite Wi-Fi name and optionally its password. An omitted or
 *  empty password keeps the current one (the field is left out of
 *  the body entirely); a given password is sent as typed. Answers
 *  {ok, ssid, restarting:true} and the satellite reboots. Validation
 *  failures answer 400 (FirmwareHttpError with the firmware detail),
 *  old firmware 404 (FirmwareEndpointMissingError), 401 session
 *  expired. */
export async function requestFirmwareApSettings(
  baseUrl: string,
  ssid: string,
  password?: string,
  fetchFn: FetchFn = fetch,
): Promise<ApSettingsResult> {
  const body = await extBleJson(baseUrl, '/system/ap', {
    method: 'POST',
    body: JSON.stringify(password ? { ssid: ssid.trim(), password } : { ssid: ssid.trim() }),
  }, fetchFn, '와이파이 설정');
  return {
    ok: body.ok === true,
    ssid: typeof body.ssid === 'string' && body.ssid.trim() ? body.ssid.trim() : null,
    restarting: body.restarting === true,
  };
}

/* ---- Safe / low-power mode ----
 *  POST /api/v1/system/safe-mode {"enabled": bool} ->
 *  {"ok":true,"safe_mode":bool} (dashboard session). In safe mode the
 *  firmware turns every LED off except the red status LED double-
 *  blinking fast once a second, disables the distance sensor and the
 *  colour sensor (its LED included), blocks camera capture
 *  (409 safe_mode), and sends only minimal info every 2 s: CdS
 *  values, all power (battery voltage/level, solar, load), temperature,
 *  RTC/uptime and the 3-axis geomagnetic field. Attitude in safe mode
 *  is geomagnetic only — no roll/pitch/yaw, gyro or accelerometer. The live state also rides raw telemetry
 *  field 152 (safeMode; null on old 151/149-field firmware). Old
 *  firmware answers 404 -> FirmwareEndpointMissingError, so the
 *  settings card can say "펌웨어 미지원" instead of failing silently. */
export interface SafeModeResult { ok: boolean; safeMode: boolean }
export async function requestFirmwareSafeMode(baseUrl: string, enabled: boolean, fetchFn: FetchFn = fetch): Promise<SafeModeResult> {
  const res = await firmwareFetch(baseUrl, '/system/safe-mode', {
    method: 'POST',
    headers: { ...sessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/system/safe-mode');
  if (!res.ok) {
    let detail = '';
    try { const body = (await res.json()) as { error?: unknown }; if (typeof body.error === 'string') detail = ` (${body.error})`; } catch { /* keep the HTTP status only */ }
    throw new FirmwareHttpError(res.status, `안전 모드 요청 실패 (HTTP ${res.status}${detail})`);
  }
  let body: Record<string, unknown> = {};
  try { const parsed: unknown = await res.json(); if (isRecord(parsed)) body = parsed; } catch { /* 아래 검사에서 실패 처리 */ }
  if (typeof body.safe_mode !== 'boolean') throw new Error('안전 모드 응답이 올바르지 않습니다.');
  return { ok: body.ok === true, safeMode: body.safe_mode };
}

/** 안전 모드 중 촬영 거부: 펌웨어가 GET /api/v1/photo를 409
 *  safe_mode로 거부했습니다. 일반 촬영 실패와 구분해 화면에
 *  안전 모드 안내로 표시합니다. */
export class SafeModeCaptureError extends Error {
  status = 409;
  code = 'safe_mode';
  constructor() {
    super('안전 모드 중이라 촬영할 수 없습니다. 시스템 설정에서 안전 모드를 끄세요.');
    this.name = 'SafeModeCaptureError';
  }
}

export function isSafeModeCaptureError(e: unknown): boolean {
  return e instanceof SafeModeCaptureError ||
    (e instanceof Error && e.name === 'SafeModeCaptureError');
}

/** 촬영 토큰 소진: 펌웨어가 GET /api/v1/photo를 403
 *  camera_tokens_exhausted로 거부했습니다. 일반 촬영 실패와 구분해
 *  화면에 토큰 소진으로 표시합니다. */
export class CameraTokensExhaustedError extends Error {
  status = 403;
  code = 'camera_tokens_exhausted';
  constructor() {
    super('촬영 토큰이 모두 소진됐습니다. 토큰 재부여 버튼을 눌러 다시 채워 주세요.');
    this.name = 'CameraTokensExhaustedError';
  }
}

/** POST /api/v1/camera/tokens/refill — 촬영 토큰을 전체 개수(10개)로
 *  다시 채웁니다. 위성 재시작은 필요 없습니다. 구 펌웨어는 404를
 *  돌려주므로 FirmwareEndpointMissingError로 구분합니다. */
export interface CameraTokenRefillResult { remaining: number; total: number }
export async function requestFirmwareCameraTokenRefill(baseUrl: string, fetchFn: FetchFn = fetch): Promise<CameraTokenRefillResult> {
  const res = await firmwareFetch(baseUrl, '/camera/tokens/refill', {
    method: 'POST',
    headers: { ...sessionHeaders(), 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/camera/tokens/refill');
  if (!res.ok) throw new FirmwareHttpError(res.status, `토큰 재부여 요청 실패 (HTTP ${res.status})`);
  let body: Record<string, unknown> = {};
  try { const parsed: unknown = await res.json(); if (isRecord(parsed)) body = parsed; } catch { /* 아래 기본값 검사에서 실패 처리 */ }
  const remaining = num(body.camera_tokens_remaining);
  const total = num(body.camera_tokens_total);
  if (remaining === null || total === null) throw new Error('토큰 재부여 응답에 토큰 개수가 없습니다.');
  return { remaining, total };
}

export function isCameraTokensExhaustedError(e: unknown): boolean {
  return e instanceof CameraTokensExhaustedError ||
    (e instanceof Error && e.name === 'CameraTokensExhaustedError');
}

/** GET /api/v1/photo — a single JPEG still. Validates content type and
 *  size, like the firmware's own self-probe (JPEG, at most 160 KB there;
 *  this client allows up to 2 MB). Throws on 401, on 403
 *  camera_tokens_exhausted (CameraTokensExhaustedError, tokens spent),
 *  on 409 safe_mode (SafeModeCaptureError, safe/low-power mode) and on
 *  503 (camera not ready). */
export async function fetchFirmwarePhoto(baseUrl: string, fetchFn: FetchFn = fetch): Promise<Blob> {
  const res = await firmwareFetch(baseUrl, '/photo', {
    headers: sessionHeaders(),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 403) {
    // 본문은 JSON {"error":"camera_tokens_exhausted"}일 수도, 평문일
    // 수도 있어 원문에서 코드 문자열만 확인합니다. 코드가 없는 403은
    // 토큰 소진으로 단정하지 않고 일반 실패로 둡니다.
    let body = '';
    try { body = await res.text(); } catch { /* 상태 코드만으로 판단 */ }
    if (body.includes('camera_tokens_exhausted')) throw new CameraTokensExhaustedError();
    throw new FirmwareHttpError(res.status, `사진 요청 실패 (HTTP ${res.status})`);
  }
  if (res.status === 409) {
    // 안전 모드 중 촬영은 409 {"error":"safe_mode"}로 거부됩니다.
    // 코드가 없는 409는 안전 모드로 단정하지 않고 일반 실패로 둡니다.
    let body = '';
    try { body = await res.text(); } catch { /* 상태 코드만으로 판단 */ }
    if (body.includes('safe_mode')) throw new SafeModeCaptureError();
    throw new FirmwareHttpError(res.status, `사진 요청 실패 (HTTP ${res.status})`);
  }
  if (!res.ok) throw new FirmwareHttpError(res.status, `사진 요청 실패 (HTTP ${res.status})`);
  const type = res.headers.get('content-type') ?? '';
  if (!type.startsWith('image/jpeg')) throw new Error('JPEG 응답이 아닙니다.');
  const blob = await res.blob();
  if (!blob.size || blob.size > FIRMWARE_PHOTO_MAX_BYTES) throw new Error('사진 크기가 올바르지 않습니다.');
  return blob;
}

/* ---- Colour LED endpoints (PCB RGB LED is NOT an on/off switch) ----
 *  D7/D8 on the schematic are driven automatically by the firmware from the
 *  colour sensor (1 s cycle) via the LP5569, which gives per-channel 8-bit
 *  PWM for colour mixing and brightness. These endpoints only run the
 *  built-in test/calibration:
 *  led-test cycles red → green → blue → off (~2 s each); white starts a
 *  white-card calibration; led-white previews/saves the white balance
 *  (green/blue channels, red fixed at 255). There is no endpoint that
 *  turns the PCB RGB LED on or off on demand (the ESP32 built-in flash
 *  LED GPIO4 is separate: POST /api/v1/led/builtin, see
 *  requestFirmwareBuiltinLed). The TCA9536 status LEDs are
 *  on/off only and are also firmware-driven (red = camera error, green =
 *  AP client, blue = AP ready).
 *  Exception: the colour-sensor module illumination LED (LED_CTL, GPIO15,
 *  J10-4 -> J18-5) IS switchable — POST /api/v1/color/led-ctl with
 *  {"on": true/false}; see requestFirmwareLedCtl below. It is the only
 *  LED the dashboard can switch, and only to light the colour sensor for
 *  measurement (default on; polarity per LED_CTL_ACTIVE_HIGH, unverified
 *  on hardware). */
export async function requestFirmwareLedTest(baseUrl: string, fetchFn: FetchFn = fetch): Promise<void> {
  const res = await firmwareFetch(baseUrl, '/color/led-test', { method: 'POST', headers: sessionHeaders(), signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS) }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (!res.ok) throw new FirmwareHttpError(res.status, `LED 원색 테스트 요청 실패 (HTTP ${res.status})`);
}
export async function requestFirmwareWhiteCalibration(baseUrl: string, fetchFn: FetchFn = fetch): Promise<number> {
  const res = await firmwareFetch(baseUrl, '/color/white', { method: 'POST', headers: sessionHeaders(), signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS) }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (res.status === 404) throw new FirmwareEndpointMissingError('/api/v1/color/white');
  if (!res.ok) throw new FirmwareHttpError(res.status, `흰색 보정 요청 실패 (HTTP ${res.status}${await calibErrorDetail(res)})`);
  const body = (await res.json()) as { request_id?: unknown };
  if (!Number.isSafeInteger(body.request_id) || (body.request_id as number) < 1) throw new Error('보정 요청 ID가 올바르지 않습니다.');
  return body.request_id as number;
}
export async function saveFirmwareLedWhite(baseUrl: string, green: number, blue: number, action: 'preview' | 'save', fetchFn: FetchFn = fetch): Promise<void> {
  const res = await firmwareFetch(baseUrl, `/color/led-white?action=${action}&g=${green}&b=${blue}`, { method: 'POST', headers: sessionHeaders(), signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS) }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (!res.ok) throw new FirmwareHttpError(res.status, `LED 흰색 밝기 요청 실패 (HTTP ${res.status})`);
}

export interface LedCtlResult { ledCtl: string; gpio: number; }

/** POST /api/v1/color/led-ctl — switch the TYE-CS001 module illumination
 *  LED (LED_CTL, GPIO15, schematic Sheets 2-3: J10-4 -> J18-5) on or off.
 *  The firmware drives GPIO15 after boot (default on) and reports the
 *  state in telemetry as optical_status.led_ctl ("on" / "off"). This is
 *  the only LED the dashboard can switch: the TCA9536 status LEDs and the
 *  LP5569 RGB LEDs (D7/D8) are firmware-driven only. The firmware accepts
 *  JSON {"on": true/false} (a ?on=0/1 query form works too); this client
 *  sends JSON. Response: {"led_ctl": "on"|"off", "gpio": 15}. Auth: the
 *  dashboard session (same as /api/v1/color/*). Errors: 401 session
 *  expired, 503 led_ctl_unavailable, 400 invalid_led_ctl. NOTE: the
 *  active level follows LED_CTL_ACTIVE_HIGH in BoardConfig.h, still an
 *  unverified assumption — if the LED behaves inverted on hardware, the
 *  firmware flag (not the dashboard) must be flipped. */
export async function requestFirmwareLedCtl(baseUrl: string, on: boolean, fetchFn: FetchFn = fetch): Promise<LedCtlResult> {
  const res = await firmwareFetch(baseUrl, '/color/led-ctl', {
    method: 'POST',
    headers: { ...sessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ on }),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (!res.ok) {
    let detail = '';
    try { const body = (await res.json()) as { error?: unknown }; if (typeof body.error === 'string') detail = ` (${body.error})`; } catch { /* keep the HTTP status only */ }
    throw new FirmwareHttpError(res.status, `조명 LED 요청 실패 (HTTP ${res.status}${detail})`);
  }
  const body = (await res.json()) as { led_ctl?: unknown; gpio?: unknown };
  if (body.led_ctl !== 'on' && body.led_ctl !== 'off') throw new Error('조명 LED 응답이 올바르지 않습니다.');
  return { ledCtl: body.led_ctl, gpio: Number.isSafeInteger(body.gpio) ? (body.gpio as number) : 15 };
}

export interface RtcSyncResult { epoch: number; localTime: string; }

/** POST /api/v1/rtc — write the DS3231 clock from a Unix epoch (seconds).
 *  The dashboard sends the browser's current time
 *  (Math.floor(Date.now() / 1000)). The firmware converts the epoch with
 *  gmtime (UTC) and stores that UTC wall clock in the DS3231 as BCD, clears
 *  the OSF flag and sets rtc.clock_synced=true in telemetry, so the RTC
 *  time the dashboard then shows is UTC, not the browser's local wall
 *  clock. Valid epoch range is 2026-01-01 .. 2099-12-31 (the DS3231 year
 *  range). A query form (?epoch=<seconds>) is accepted by the firmware as
 *  well; this client sends JSON {"epoch": <seconds>}. Auth: the dashboard
 *  session (same as /api/v1/color/*). Errors: 401 session expired,
 *  503 rtc_unavailable (DS3231 not found), 400 invalid_epoch /
 *  epoch_out_of_range, 500 rtc_write_failed. */
export async function syncFirmwareRtc(baseUrl: string, epochSeconds: number, fetchFn: FetchFn = fetch): Promise<RtcSyncResult> {
  const res = await firmwareFetch(baseUrl, '/rtc', {
    method: 'POST',
    headers: { ...sessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ epoch: epochSeconds }),
    signal: AbortSignal.timeout(FIRMWARE_TELEMETRY_TIMEOUT_MS),
  }, fetchFn);
  if (res.status === 401) throw new FirmwareSessionExpiredError();
  if (!res.ok) {
    let detail = '';
    try { const body = (await res.json()) as { error?: unknown }; if (typeof body.error === 'string') detail = ` (${body.error})`; } catch { /* keep the HTTP status only */ }
    throw new FirmwareHttpError(res.status, `RTC 동기화 실패 (HTTP ${res.status}${detail})`);
  }
  const body = (await res.json()) as { epoch?: unknown; local_time?: unknown };
  if (!Number.isSafeInteger(body.epoch) || typeof body.local_time !== 'string') throw new Error('RTC 응답이 올바르지 않습니다.');
  return { epoch: body.epoch as number, localTime: body.local_time };
}


/* ---------------- Raw -> 내부 모델 어댑터 ----------------
 * 와이어 형식은 Raw 숫자열로 바뀌었지만 내부 데이터 모델(V1Sample ->
 * Satellite)은 그대로 둡니다. 이 함수가 Raw `T` 줄을 기존 내부 형태로
 * 옮기고, 코드표 숫자를 기존 상태 문자열로 되돌립니다. Raw에 없는 값
 * (VLOP 카운터, I2C 응답 목록 등)은 비워 두어 화면이 "N/A"로 표시합니다 —
 * 없는 값을 지어내지 않습니다. 새 값(솔라 측정, 충전 상태, 단자 전압
 * 추정, ESP32 내장 LED, IMU 상세, BLE 브리지)은 power/optical_status/
 * imu_detail 등 확장 키로 실어 v1Satellite가 모델 확장 필드에 넣습니다. */
const pad2 = (n: number) => String(n).padStart(2, '0');

export function rawTelemetryToV1Sample(raw: RawTelemetry): V1Sample {
  const r = raw;
  // IMU identity on the raw line: the 152-field T line carries no
  // model field (firmware JSON imu.model is the named source), but
  // the agreed raw contract is that an MPU6500 leaves every
  // geomagnetic field blank while accel/gyro report normally. So an
  // IMU reporting ok with accel+gyro present and all mag fields
  // blank is the 6-axis part; any mag value present is the 9-axis
  // MPU9250. While the IMU is not answering the model stays null
  // (unknown) and hold-last-value keeps the last identified model.
  const magPresent = [...r.imu.magCountsRaw, ...r.imu.magUtCorr].some((v) => v !== null)
    || r.imu.magFieldUt !== null;
  const imuReporting = r.system.imuStatusCode === 0
    && r.imu.accelGRaw.every((v) => v !== null)
    && r.imu.gyroDpsRaw.every((v) => v !== null);
  const imuIdentity: ImuIdentity = magPresent
    ? { model: 'MPU9250', hasMagnetometer: true, whoAmI: null }
    : imuReporting
      ? { model: 'MPU6500', hasMagnetometer: false, whoAmI: null }
      : { model: null, hasMagnetometer: null, whoAmI: null };
  const rtcTime = [r.rtc.year, r.rtc.month, r.rtc.day, r.rtc.hour, r.rtc.minute, r.rtc.second]
    .every((v) => v !== null)
    ? `${r.rtc.year}-${pad2(r.rtc.month!)}-${pad2(r.rtc.day!)}T${pad2(r.rtc.hour!)}:${pad2(r.rtc.minute!)}:${pad2(r.rtc.second!)}`
    : null;
  const peers = r.peers
    .map((peer, i) => ({ peer, i }))
    .filter(({ peer }) => peer.rssiDbm !== null || peer.ageMs !== null || peer.temperatureC !== null)
    .map(({ peer, i }) => ({
      // Raw 피어 슬롯에는 이름/주소가 없습니다. 슬롯 번호로만 구분합니다.
      address: '',
      name: `상대 위성 ${i + 1}`,
      connected: peer.ageMs !== null && peer.ageMs < 3000,
      rssi_at_scan: peer.rssiDbm ?? 0,
      age_ms: peer.ageMs ?? undefined,
      telemetry: {
        sequence: 0,
        temperature_c: peer.temperatureC ?? undefined,
        humidity_pct: peer.humidityPct ?? undefined,
        pressure_hpa: peer.pressureHpa ?? undefined,
        battery_v: peer.voltageV ?? undefined,
        distance_mm: peer.distanceMm ?? undefined,
        rgb: vec3Numbers(peer.rgb) ?? undefined,
        camera_ready: peer.cameraReady ?? undefined,
      },
    }));
  return {
    schema: 'mira.cam-v1.sample',
    sequence: r.sequence,
    uptime_ms: r.uptimeMs,
    ap_ready: r.system.apReady === true,
    ap_clients: r.system.apClients,
    camera_ready: r.system.cameraReady === true,
    camera_enabled: r.system.cameraEnabled !== false,
    camera_model: r.system.cameraModelCode === 2640 ? 'OV2640'
      : r.system.cameraModelCode === 3660 ? 'OV3660' : null,
    // 촬영 토큰 (T 150–151). 구 펌웨어 149칸은 null(값 없음).
    camera_tokens_remaining: r.cameraTokens.remaining,
    camera_tokens_total: r.cameraTokens.total,
    // 안전/저전력 모드 (T 152). 구 펌웨어(151·149칸)는 null(값 없음).
    safe_mode: r.safeMode,
    sensor_bus_ready: r.system.sensorBusReady,
    sensor_bus_status: codeName(SENSOR_BUS_STATUS_BY_CODE, r.system.sensorBusStatusCode),
    i2c_ack_count: r.system.i2cAckCount,
    imu_status: codeName(IMU_STATUS_BY_CODE, r.system.imuStatusCode),
    environment: {
      temperature_c: r.environment.temperatureC,
      humidity_pct: r.environment.humidityPct,
      pressure_hpa: r.environment.pressureHpa,
      // 습도 칸이 비어 있으면 BMP280, 습도 값이 있으면 BME280으로 인식
      sensor: r.environment.temperatureC !== null && r.environment.pressureHpa !== null
        ? (r.environment.humidityPct === null ? 'BMP280' : 'BME280') : null,
    },
    imu: {
      model: imuIdentity.model,
      has_magnetometer: imuIdentity.hasMagnetometer,
      accel_g: vec3Numbers(r.imu.accelGRaw) ?? undefined,
      gyro_dps: vec3Numbers(r.imu.gyroDpsRaw) ?? undefined,
      gyro_dps_corr: vec3Numbers(r.imu.gyroDpsCorr) ?? undefined,
      mag_counts: vec3Numbers(r.imu.magCountsRaw) ?? undefined,
      quat_xyzw: quatNumbers(r.imu.quatXyzw) ?? undefined,
      ahrs: {
        filter: imuIdentity.hasMagnetometer === false ? 'fusion-6axis'
          : imuIdentity.hasMagnetometer === true ? 'fusion-9axis' : 'fusion',
        rate_hz: r.imu.fusionRateHz,
        mag_calibrated: r.imu.calibFlags !== null && (r.imu.calibFlags & 4) !== 0,
        still: r.imu.still === true,
        ready: r.imu.ahrsReady === true,
      },
    },
    imu_detail: {
      accel_g_corr: vec3Numbers(r.imu.accelGCorr),
      mag_ut_corr: vec3Numbers(r.imu.magUtCorr),
      mag_counts: vec3Numbers(r.imu.magCountsRaw),
      chip_temp_c: r.imu.chipTempC,
      mag_field_ut: r.imu.magFieldUt,
      calib_flags: r.imu.calibFlags,
      accel_rejected: r.imu.accelRejected,
      mag_rejected: r.imu.magRejected,
    },
    rtc: {
      status: codeName(RTC_STATUS_BY_CODE, r.rtc.statusCode) ?? 'unknown',
      local_time: rtcTime,
      clock_synced: r.rtc.clockSynced === true,
      temp_c: r.rtc.tempC,
    },
    power: {
      battery_v: r.power.batteryRailV,
      level_voltage_est_pct: r.power.batteryLevelEstPct,
      load_a: r.power.loadA,
      load_w: r.power.loadW,
      main_shunt_mv: r.power.mainShuntMv,
      main_ina_type: r.power.mainInaType,
      solar_v: r.power.solarV,
      solar_a: r.power.solarA,
      solar_w: r.power.solarW,
      solar_shunt_mv: r.power.solarShuntMv,
      solar_ina_type: r.power.solarInaType,
      terminal_v_est: r.power.batteryTerminalVEst,
      charge_state_code: r.power.chargeStateCode,
    },
    cds_v: [...r.cdsV],
    front_distance_mm: r.distance.validMm,
    front_distance_raw_mm: r.distance.rawMm,
    color: {
      clear: r.color.clear, red: r.color.red, green: r.color.green, blue: r.color.blue,
      gain: r.color.gain,
      integration_ms: r.color.integrationMs,
      saturated: r.color.saturated === true,
      name: codeName(COLOR_NAME_BY_CODE, r.color.nameCode),
      preview_rgb: vec3Numbers(r.color.previewRgb) ?? undefined,
      white_calibrated: r.color.whiteCalibrated === true,
      chip_id: r.color.chipId,
      model: r.color.chipId === 68 ? 'TCS34725' : r.color.chipId === 77 ? 'TCS34727' : null,
      signal_level_pct: r.color.signalLevelPct,
      near_saturation: r.color.nearSaturation,
      led_on_during_sample: r.color.ledOnDuringSample,
    },
    optical_status: {
      tcs34725: codeName(TCS_STATUS_BY_CODE, r.optical.tcsStatusCode),
      rgb_led: codeName(RGB_LED_BY_CODE, r.optical.rgbLedCode),
      rgb_led_pwm: vec3Numbers(r.optical.rgbLedPwm) ?? undefined,
      rgb_led_mode: codeName(RGB_MODE_BY_CODE, r.optical.rgbModeCode),
      rgb_led_manual_rgb: vec3Numbers(r.optical.manualRgb) ?? undefined,
      rgb_led_blank_for_sample: r.optical.blankForSample,
      led_ctl: r.optical.ledCtl === null ? null : r.optical.ledCtl ? 'on' : 'off',
      led_ctl_gpio: 15,
      builtin_led: r.optical.builtinLed,
      distance: codeName(DISTANCE_STATUS_BY_CODE, r.distance.statusCode),
      tx: {
        active: r.optical.txActive === true,
        result: codeName(TX_RESULT_BY_CODE, r.optical.txResultCode),
        symbols_sent: r.optical.symbolsSent,
        total: r.optical.symbolsTotal,
        symbol_ms: r.optical.symbolMs,
      },
    },
    white_calibration: {
      status: codeName(WHITE_STATUS_BY_CODE, r.whiteCalibration.statusCode) ?? 'unknown',
      request_id: r.whiteCalibration.requestId,
      collected: r.whiteCalibration.collected,
      target: r.whiteCalibration.target,
      stored: r.whiteCalibration.stored,
      applied: r.whiteCalibration.applied,
      white_rgb: vec3Numbers(r.whiteCalibration.whiteRgb),
    },
    led_white_balance: r.whiteCalibration.ledWhiteG !== null && r.whiteCalibration.ledWhiteB !== null
      ? { green: r.whiteCalibration.ledWhiteG, blue: r.whiteCalibration.ledWhiteB }
      : undefined,
    status_led: {
      status: 'ok',
      red: r.statusLed.red ?? undefined,
      green: r.statusLed.green ?? undefined,
      blue: r.statusLed.blue ?? undefined,
    },
    satellite_ble: {
      // 외장 모듈(BoT-nLE523) 상태. Raw T줄에는 모듈 이름이 없습니다 —
      // 광고 이름(위성 이름)은 GET /api/v1/ble/ext/status의 name으로만
      // 오므로 여기서는 비워 두고 지어내지 않습니다.
      ready: r.system.extBleReady === true,
      name: null,
      collector: r.system.extBleCollector === true,
      peer_count: r.system.peerCount,
      peers,
    },
    ble_bridge: { rx_bytes: r.bleBridge.rxBytes, connected_pin: r.bleBridge.connectedPin },
  };
}

/* ---------------- Telemetry mapping (mirrors firmware dashboard v1.js) ---------------- */

function makeReading<T>(value: T, valid: boolean, receivedAt: number, sequence: number, id: string): Reading<T> {
  return { value, valid, measuredAt: receivedAt, receivedAt, sequence, satelliteId: id };
}

/** Map one firmware sample to the dashboard Satellite model.
 *  Returns null when the sample is not a mira.cam-v1.sample frame.
 *  Attitude stays null here: the firmware sends raw IMU only, and
 *  useMissionSystem computes roll/pitch/yaw locally from accel/gyro/mag
 *  (see computeSensorAttitude). Spectrum stays null: this firmware sends
 *  no spectrum data. */
export function v1Satellite(raw: unknown, receivedAt: number): Satellite | null {
  if (!isRecord(raw) || raw.schema !== 'mira.cam-v1.sample') return null;
  const sequence = raw.sequence;
  const uptimeMs = raw.uptime_ms;
  if (!Number.isSafeInteger(sequence) || (sequence as number) < 1 || !Number.isSafeInteger(uptimeMs) || (uptimeMs as number) < 0) return null;
  const seq = sequence as number;
  const uptime = uptimeMs as number;
  const ble = isRecord(raw.satellite_ble) ? raw.satellite_ble : undefined;
  // The raw T line carries no satellite name (the ext-module advertised
  // name comes from /api/v1/ble/ext/status), so fall back to a generic
  // label instead of inventing a specific name.
  const id = str(ble?.name) ?? 'MIRA 위성';
  const sat: Satellite = {
    id, role: 'A', firmware: 'ESP32-CAM V1.0', uptimeMs: uptime, sequence: seq,
    measuredAt: receivedAt, receivedAt, clockSynced: false, valid: true,
    attitude: null, cds: null, distance: null, spectrum: null, battery: null, environment: null,
    camera: { state: raw.camera_ready === true ? 'idle' : 'error' }, missionStage: '미보고',
  };
  const env = isRecord(raw.environment) ? raw.environment : undefined;
  const temp = num(env?.temperature_c), pressure = num(env?.pressure_hpa), humidity = num(env?.humidity_pct);
  if (temp !== null && pressure !== null) {
    sat.environment = makeReading({ temperature: temp, humidity, pressure, sensor: humidity === null ? 'BMP280' : 'BME280' }, true, receivedAt, seq, id);
  }
  const power = isRecord(raw.power) ? raw.power : undefined;
  // battery_v is the INA load-rail voltage (kill switch + shunt downstream),
  // not the BAT+ terminal voltage. Caution: the schematic lists INA219 for
  // U6/U7 but the firmware reads INA226 — with an INA219 fitted these
  // fields may not appear at all (see the header comment).
  const voltage = num(power?.battery_v);
  if (voltage !== null) {
    // 측정값: 레일 전압·부하 전류/전력·솔라 전압/전류/전력·션트 전압.
    // 추정값: 잔량 %(LiPo 곡선), 단자 전압, 충전 상태 코드.
    sat.battery = makeReading({
      voltage, percent: num(power?.level_voltage_est_pct), loadCurrent: num(power?.load_a),
      loadPowerW: num(power?.load_w),
      solarVoltage: num(power?.solar_v), solarCurrent: num(power?.solar_a),
      solarPowerW: num(power?.solar_w),
      terminalVoltageEst: num(power?.terminal_v_est),
      chargeStateCode: num(power?.charge_state_code),
      mainInaType: num(power?.main_ina_type), solarInaType: num(power?.solar_ina_type),
      mainShuntMv: num(power?.main_shunt_mv), solarShuntMv: num(power?.solar_shunt_mv),
    }, true, receivedAt, seq, id);
  }
  const optical = isRecord(raw.optical_status) ? raw.optical_status : undefined;
  const distMm = num(raw.front_distance_mm);
  if (distMm !== null && distMm >= 0) {
    sat.distance = makeReading(distMm / 1000, optical?.distance === 'ok', receivedAt, seq, id);
  }
  const cdsRaw = raw.cds_v;
  if (Array.isArray(cdsRaw) && cdsRaw.length === 4) {
    const volts = cdsRaw.map((v) => (finite(v) ? (v as number) : null));
    sat.cdsVolts = volts; // raw channel order [CdS1, CdS2, CdS3, CdS4]
    if (volts.every((v): v is number => v !== null)) {
      // ADS1115 ±4.096 V range: relative brightness 0–100 (not lux).
      // Channel order is NOT opposite-face pairs: the firmware sends
      // CdS1..4 = ADS1115 AIN0..3 (schematic J13/J14/J17/J16), and the
      // sensors sit around the cube in that numbering — CdS1 +X,
      // CdS2 +Y, CdS3 -X, CdS4 -Y (3D model notch positions; the
      // schematic itself does not label faces, so this still wants a
      // real-device check: cover one face and watch which channel
      // drops). The dashboard's cds value is face order [+X,-X,+Y,-Y]
      // everywhere downstream (axes, chart, sun azimuth), so reorder
      // here, once: [+X=CdS1, -X=CdS3, +Y=CdS2, -Y=CdS4]. Before this,
      // CdS2 (+Y) was shown as -X and CdS3 (-X) as +Y.
      const pct = volts.map((v) => Math.max(0, Math.min(100, (v / 4.096) * 100)));
      sat.cds = makeReading([pct[0], pct[2], pct[1], pct[3]], true, receivedAt, seq, id);
    }
  }
  const color = isRecord(raw.color) ? raw.color : undefined;
  // VLOP meta (manual §12): config/counters/last_rgbc are present even
  // when there is no fresh RGBC (TX paused, LED test, sensor down).
  if (color) {
    const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);
    sat.vlop = {
      gain: num(color.gain), integrationMs: num(color.integration_ms),
      gainCode: num(color.gain_code), integrationCycles: num(color.integration_cycles),
      atime: num(color.atime), saturationLimit: num(color.saturation_limit),
      configApplied: bool(color.config_applied), configPersisted: bool(color.config_persisted),
      configAppliedUptimeMs: num(color.config_applied_uptime_ms),
      samplesValid: num(color.samples_valid), samplesInvalid: num(color.samples_invalid),
      samplesSaturated: num(color.samples_saturated), i2cErrors: num(color.i2c_errors),
      lastRgbc: numArray(color.last_rgbc, 4), lastSampleUptimeMs: num(color.last_sample_uptime_ms),
      lastAttemptUptimeMs: num(color.last_attempt_uptime_ms),
      chipId: Number.isInteger(color.chip_id) ? (color.chip_id as number) : null,
      model: str(color.model),
    };
  }
  const red = color?.red, green = color?.green, blue = color?.blue, clear = color?.clear;
  if ([red, green, blue, clear].every((v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 65535)) {
    const preview = Array.isArray(color?.preview_rgb) && (color?.preview_rgb as unknown[]).length === 3 &&
      (color?.preview_rgb as unknown[]).every((v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 255)
      ? (color?.preview_rgb as number[]) : null;
    sat.color = makeReading({
      red: red as number, green: green as number, blue: blue as number, clear: clear as number,
      previewRgb: preview, name: str(color?.name), gain: num(color?.gain), integrationMs: num(color?.integration_ms),
      saturated: color?.saturated === true, whiteCalibrated: color?.white_calibrated === true,
      model: str(color?.model), chipId: Number.isInteger(color?.chip_id) ? (color?.chip_id as number) : null,
      // VLOP extension fields (manual §12; absent on old firmware).
      gainCode: num(color?.gain_code), integrationCycles: num(color?.integration_cycles),
      atime: num(color?.atime), saturationLimit: num(color?.saturation_limit),
      signalLevelPct: num(color?.signal_level_pct), clearPerMs: num(color?.clear_per_ms),
      normalizedClear: num(color?.normalized_clear),
      nearSaturation: typeof color?.near_saturation === 'boolean' ? color.near_saturation : null,
      saturatedChannels: Array.isArray(color?.saturated_channels)
        ? (color.saturated_channels as unknown[]).filter((v): v is string => typeof v === 'string') : null,
      configApplied: typeof color?.config_applied === 'boolean' ? color.config_applied : null,
      configPersisted: typeof color?.config_persisted === 'boolean' ? color.config_persisted : null,
      configAppliedUptimeMs: num(color?.config_applied_uptime_ms),
      samplesValid: num(color?.samples_valid), samplesInvalid: num(color?.samples_invalid),
      samplesSaturated: num(color?.samples_saturated), i2cErrors: num(color?.i2c_errors),
      lastRgbc: numArray(color?.last_rgbc, 4),
      lastSampleUptimeMs: num(color?.last_sample_uptime_ms),
      lastAttemptUptimeMs: num(color?.last_attempt_uptime_ms),
      ledOnDuringSample: typeof color?.led_on_during_sample === 'boolean' ? color.led_on_during_sample : null,
    }, true, receivedAt, seq, id);
  }
  const imu = isRecord(raw.imu) ? raw.imu : undefined;
  const accel = numArray(imu?.accel_g, 3), gyro = numArray(imu?.gyro_dps, 3), mag = numArray(imu?.mag_counts, 3);
  if (accel || gyro || numArray(imu?.quat_xyzw, 4)) {
    sat.imu = { accelG: accel ?? [], gyroDps: gyro ?? [], magCounts: mag };
    // Filtered attitude (firmware AHRS, Mahony 9-axis @ 100 Hz): the
    // quaternion is [x, y, z, w], sensor/body frame. A norm far from 1
    // is rejected here; a non-unit quaternion never reaches the viewer.
    // gyro_dps_corr is the bias-corrected gyro the dead reckoning in
    // the 3D smoother integrates — the raw gyro still carries the
    // uncorrected bias and must not be used for that.
    const quat = numArray(imu?.quat_xyzw, 4);
    if (quat) {
      const norm = Math.hypot(...quat);
      if (norm > 0.5 && norm < 2) sat.imu.quatXyzw = [quat[0] / norm, quat[1] / norm, quat[2] / norm, quat[3] / norm];
    }
    const gyroCorr = numArray(imu?.gyro_dps_corr, 3);
    if (gyroCorr) sat.imu.gyroDpsCorr = gyroCorr;
    const ahrs = isRecord(imu?.ahrs) ? imu.ahrs : undefined;
    if (ahrs) {
      sat.ahrs = {
        filter: str(ahrs.filter), rateHz: num(ahrs.rate_hz), kp: num(ahrs.kp), ki: num(ahrs.ki),
        gyroBiasDps: numArray(ahrs.gyro_bias_dps, 3), accelBiasG: numArray(ahrs.accel_bias_g, 3),
        magOffsetCounts: numArray(ahrs.mag_offset_counts, 3),
        magCalibrated: ahrs.mag_calibrated === true, still: ahrs.still === true, ready: ahrs.ready === true,
      };
    }
  }
  const rtc = isRecord(raw.rtc) ? raw.rtc : undefined;
  if (rtc) {
    sat.rtc = { status: str(rtc.status) ?? 'unknown', localTime: str(rtc.local_time) };
    if (rtc.clock_synced === true) sat.clockSynced = true;
  }
  if (optical) {
    const tx = isRecord(optical.tx) ? optical.tx : undefined;
    sat.opticalStatus = {
      rgbLed: str(optical.rgb_led), tcs34725: str(optical.tcs34725), distance: str(optical.distance),
      ledCtl: str(optical.led_ctl), ledCtlGpio: Number.isInteger(optical.led_ctl_gpio) ? (optical.led_ctl_gpio as number) : null,
      rgbLedPwm: numArray(optical.rgb_led_pwm, 3),
      rgbLedMode: str(optical.rgb_led_mode),
      rgbLedManualRgb: numArray(optical.rgb_led_manual_rgb, 3),
      rgbLedBlankForSample: typeof optical.rgb_led_blank_for_sample === 'boolean' ? optical.rgb_led_blank_for_sample : null,
      tx: tx ? {
        active: tx.active === true, result: str(tx.result),
        symbolsSent: num(tx.symbols_sent), total: num(tx.total), symbolMs: num(tx.symbol_ms),
        startedUptimeMs: num(tx.started_uptime_ms), lastDurationMs: num(tx.last_duration_ms),
      } : null,
    };
  }
  const white = isRecord(raw.white_calibration) ? raw.white_calibration : undefined;
  if (white) sat.whiteCalibration = {
    status: str(white.status) ?? 'unknown',
    requestId: Number.isSafeInteger(white.request_id) ? (white.request_id as number) : null,
    collected: num(white.collected), target: num(white.target),
    stored: typeof white.stored === 'boolean' ? white.stored : null,
    applied: typeof white.applied === 'boolean' ? white.applied : null,
    whiteRgb: numArray(white.white_rgb, 3),
  };
  // Raw 확장 값: ESP32 내장 LED(T 90), IMU 상세, RTC 칩 온도, I2C 응답
  // 개수(T 122, 목록 아님), 외장 모듈 브리지(T 148–149).
  sat.builtinLed = typeof optical?.builtin_led === 'boolean' ? optical.builtin_led : null;
  const imuDetail = isRecord(raw.imu_detail) ? raw.imu_detail : undefined;
  if (imuDetail) {
    sat.imuDetail = {
      accelGCorr: numArray(imuDetail.accel_g_corr, 3),
      magUtCorr: numArray(imuDetail.mag_ut_corr, 3),
      magCounts: numArray(imuDetail.mag_counts, 3),
      chipTempC: num(imuDetail.chip_temp_c),
      magFieldUt: num(imuDetail.mag_field_ut),
      calibFlags: num(imuDetail.calib_flags),
      accelRejected: typeof imuDetail.accel_rejected === 'boolean' ? imuDetail.accel_rejected : null,
      magRejected: typeof imuDetail.mag_rejected === 'boolean' ? imuDetail.mag_rejected : null,
    };
  }
  sat.rtcTempC = rtc ? num(rtc.temp_c) : null;
  sat.i2cAckCount = num(raw.i2c_ack_count);
  const bridge = isRecord(raw.ble_bridge) ? raw.ble_bridge : undefined;
  if (bridge) sat.bleBridge = {
    rxBytes: num(bridge.rx_bytes),
    connectedPin: typeof bridge.connected_pin === 'boolean' ? bridge.connected_pin : null,
  };
  const ledWhite = isRecord(raw.led_white_balance) ? raw.led_white_balance : undefined;
  if (ledWhite && Number.isInteger(ledWhite.green) && Number.isInteger(ledWhite.blue)) {
    sat.ledWhiteBalance = { green: ledWhite.green as number, blue: ledWhite.blue as number };
  }
  sat.cameraModel = str(raw.camera_model);
  // 촬영 토큰: 0 이상의 정수만 인정합니다. 구 펌웨어 샘플에는 필드가
  // 없어 null(값 없음)이 되고, 화면은 동그라미 없이 기존 동작을 유지합니다.
  const tokenCount = (v: unknown) =>
    Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null;
  sat.cameraTokens = {
    remaining: tokenCount(raw.camera_tokens_remaining),
    total: tokenCount(raw.camera_tokens_total),
  };
  sat.safeMode = typeof raw.safe_mode === 'boolean' ? raw.safe_mode : null;
  sat.temperatureC = num(env?.temperature_c);
  sat.cameraReady = raw.camera_ready === true;
  sat.cameraEnabled = raw.camera_enabled !== false;
  sat.sensorBusReady = typeof raw.sensor_bus_ready === 'boolean' ? raw.sensor_bus_ready : null;
  sat.sensorBusStatus = str(raw.sensor_bus_status);
  sat.sensorBusAck = Array.isArray(raw.sensor_bus_ack)
    ? [...new Set((raw.sensor_bus_ack as unknown[]).filter((n): n is number => Number.isInteger(n) && (n as number) >= 8 && (n as number) <= 119))] : null;
  // IMU status: prefer the firmware's per-sample imu_status (patched
  // firmware retries the MPU init every 3 s). wrong_id / init_failed /
  // read_failed all mean the chip could not be initialised or read;
  // not_started (init not run yet) is unknown. With old firmware (no
  // imu_status) derive it: IMU payload present -> ok; 0x69 (105) missing
  // from sensor_bus_ack -> the chip never answered; 105 present but no
  // imu payload -> init failed; no ack list at all -> unknown.
  const rawImuStatus = str(raw.imu_status);
  if (rawImuStatus === 'ok') sat.imuStatus = 'ok';
  else if (rawImuStatus === 'no_ack') sat.imuStatus = 'no_ack';
  else if (rawImuStatus === 'wrong_id' || rawImuStatus === 'init_failed' || rawImuStatus === 'read_failed') sat.imuStatus = 'init_failed';
  else if (rawImuStatus === 'not_started' || rawImuStatus === null) {
    if (accel && gyro) sat.imuStatus = 'ok';
    else if (!sat.sensorBusAck) sat.imuStatus = null;
    else if (!sat.sensorBusAck.includes(105)) sat.imuStatus = 'no_ack';
    else sat.imuStatus = 'init_failed';
  } else sat.imuStatus = null;
  const imuIdentity = parseImuIdentity(imu);
  sat.imuModel = imuIdentity.model;
  sat.imuHasMagnetometer = imuIdentity.hasMagnetometer;
  sat.imuWhoAmI = imuIdentity.whoAmI;
  sat.apClients = Number.isInteger(raw.ap_clients) && (raw.ap_clients as number) >= 0 ? (raw.ap_clients as number) : null;
  const statusLed = isRecord(raw.status_led) ? raw.status_led : undefined;
  if (statusLed) {
    sat.statusLed = {
      status: str(statusLed.status) ?? 'unknown',
      red: typeof statusLed.red === 'boolean' ? statusLed.red : undefined,
      green: typeof statusLed.green === 'boolean' ? statusLed.green : undefined,
      blue: typeof statusLed.blue === 'boolean' ? statusLed.blue : undefined,
    };
  }
  sat.distanceRawMm = num(raw.front_distance_raw_mm);
  if (ble) {
    const peers = Array.isArray(ble.peers) ? (ble.peers as unknown[]).filter(isRecord).map((p) => ({
      address: str(p.address) ?? '', name: str(p.name) ?? '상대 위성', connected: p.connected === true,
      rssi_at_scan: finite(p.rssi_at_scan) ? (p.rssi_at_scan as number) : 0,
      age_ms: finite(p.age_ms) ? (p.age_ms as number) : undefined,
      telemetry: isRecord(p.telemetry) ? {
        sequence: finite(p.telemetry.sequence) ? (p.telemetry.sequence as number) : 0,
        temperature_c: num(p.telemetry.temperature_c) ?? undefined,
        humidity_pct: num(p.telemetry.humidity_pct) ?? undefined,
        pressure_hpa: num(p.telemetry.pressure_hpa) ?? undefined,
        battery_v: num(p.telemetry.battery_v) ?? undefined,
        distance_mm: num(p.telemetry.distance_mm) ?? undefined,
        rgb: numArray(p.telemetry.rgb, 3) ?? undefined,
        camera_ready: typeof p.telemetry.camera_ready === 'boolean' ? p.telemetry.camera_ready : undefined,
      } : undefined,
    })) : [];
    sat.satelliteBle = {
      ready: ble.ready === true || ble.enabled === true,
      name: str(ble.name),
      collector: ble.collector === true,
      peerCount: num(ble.peer_count),
      peers,
    };
  }
  return sat;
}

/** Map one BLE peer (from satellite_ble.peers, read-only telemetry) to a
 *  Satellite B. Peers carry no attitude, CdS or spectrum — those stay null.
 *  Returns null when the peer has no usable telemetry. */
export function v1PeerSatellite(raw: unknown, peer: V1Peer, receivedAt: number): Satellite | null {
  if (!isRecord(raw) || !peer.telemetry) return null;
  const t = peer.telemetry;
  const ageMs = peer.age_ms ?? Infinity;
  const fresh = peer.connected && ageMs < 3000;
  const measuredAt = receivedAt - (Number.isFinite(ageMs) ? ageMs : 0);
  const seq = t.sequence;
  const sat: Satellite = {
    id: peer.name, role: 'B', firmware: 'ESP32-CAM V1.0 (외장 모듈)', uptimeMs: 0, sequence: seq,
    measuredAt, receivedAt, clockSynced: false, valid: fresh,
    attitude: null, cds: null, distance: null, spectrum: null, battery: null, environment: null,
    camera: { state: t.camera_ready === true ? 'idle' : 'error' }, missionStage: '미보고',
    peerAddress: peer.address,
  };
  if (t.temperature_c !== undefined && t.pressure_hpa !== undefined) {
    sat.environment = makeReading({ temperature: t.temperature_c, humidity: t.humidity_pct ?? null, pressure: t.pressure_hpa, sensor: t.humidity_pct == null ? 'BMP280' : 'BME280' }, fresh, measuredAt, seq, peer.name);
  }
  if (t.battery_v !== undefined) {
    sat.battery = makeReading({ voltage: t.battery_v, percent: null }, fresh, measuredAt, seq, peer.name);
  }
  if (t.distance_mm !== undefined && t.distance_mm >= 0) {
    sat.distance = makeReading(t.distance_mm / 1000, fresh, measuredAt, seq, peer.name);
  }
  // Peer optical data is an RGB preview only (no Clear/gain/integration),
  // so it must not pose as a full TCS34725 reading.
  sat.peerRgb = t.rgb && t.rgb.length === 3 ? [...t.rgb] : null;
  return sat;
}

/** Network status from a v1 sample. The satellite runs an AP only
 *  (no STA IP is reported by this firmware). */
export function v1Network(raw: unknown, receivedAt: number): Network | null {
  if (!isRecord(raw)) return null;
  return {
    staIp: null,
    apActive: raw.ap_ready === true,
    apClients: Number.isInteger(raw.ap_clients) && (raw.ap_clients as number) >= 0 ? (raw.ap_clients as number) : 0,
    reportedAt: receivedAt,
  };
}
