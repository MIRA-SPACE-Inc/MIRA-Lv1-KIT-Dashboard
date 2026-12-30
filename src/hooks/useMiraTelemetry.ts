import { computeSensorAttitude } from "../lib/sensorAttitude";
import {
  AttitudeSequenceGate,
  MagFieldMonitor,
  type AttitudeTransport,
} from "../lib/attitudeStream";
import { toFiniteNumber } from "../lib/attitude";
import { shouldDisconnect } from "../lib/connectionHysteresis";
import { observePressure, resetAltitudeBaseline } from "../lib/altitude";
import { useEffect, useRef, useState } from "react";
import {
  ATTITUDE_POLL_MS,
  TELEMETRY_POLL_MS,
  SAFE_MODE_TELEMETRY_POLL_MS,
  RAW_LINE_DISPLAY_MS,
  fetchFirmwareAttitude,
  fetchFirmwareTelemetry,
  FirmwareEndpointMissingError,
  FirmwareSessionExpiredError,
  type AttitudeSample,
  type V1Sample,
} from "../mission/firmware";

export type { AttitudeTransport } from "../lib/attitudeStream";

export type TelemetryConnectionState =
  | "CONNECTING"
  | "LIVE"
  | "DISCONNECTED";

export type CalibrationStatus =
  | "NORMAL"
  | "CAL_GYRO"
  | "CAL_ACCEL"
  | "CAL_MAG"
  | "CAL_FULL"
  | string;

export interface MiraTelemetryFrame {
  year?: string;
  month?: string;
  day?: string;
  hour?: string;
  minute?: string;
  second?: string;
  ax: string;
  ay: string;
  az: string;
  gx: string;
  gy: string;
  gz: string;
  roll?: string;
  pitch?: string;
  yaw?: string;
  mx: string;
  my: string;
  mz: string;
  temp: string;
  pressure: string;
  altitude: string;
  humidity: string;
  battRaw: string;
  lightRaw: string;
  calStatus?: CalibrationStatus;
  last_satellite_message?: string;
  telemetry_age_ms?: number;
  capture_tokens?: number;
  /** Raw 텔레메트리 값 (내부 모델로 옮긴 뒤의 형태). */
  batteryV?: string;
  batteryPct?: string;
  loadA?: string;
  lightPct?: string;
  distanceM?: string;
  rtcStatus?: string;
  rtcLocalTime?: string;
  rtcClockSynced?: boolean;
  /** Raw 전원 확장: 충전 상태 코드(추정), 솔라 측정값, 단자 전압 추정,
   *  ESP32 내장 LED 상태(T 90). */
  chargeStateCode?: number;
  solarV?: string;
  solarA?: string;
  batteryTerminalVEst?: string;
  builtinLed?: boolean;
}

export interface MiraHealthData {
  ap_active?: boolean;
  ap_clients?: number;
  receivedAt?: number;
  wifi_status?: string;
  wifi_connected?: boolean;
  ip?: string;
  capture_tokens?: number;
  telemetry_age_ms?: number;
  last_satellite_message?: string;
  last_telemetry_size?: number;
  device_id?: string;
  cfg_device_id?: string;
  calStatus?: CalibrationStatus;
}

export type MiraTelemetrySample = {
  time: number;
  frame: MiraTelemetryFrame;
};

/** One fast attitude frame from GET /api/v1/attitude (raw `A` line,
 *  Fusion 100 Hz, polled every 50 ms). quat is [x, y, z, w]; sequence
 *  counts AHRS steps, not telemetry samples. receivedAt is the browser
 *  clock when the frame arrived; ageMs is the estimated frame age on
 *  arrival (receivedAt - firmware compute time, clock offset removed)
 *  and drives gyro prediction in the viewer. */
export interface AttitudeFrame {
  quat: [number, number, number, number];
  gyroDpsCorr: [number, number, number] | null;
  accelGCorr: [number, number, number] | null;
  magUtCorr: [number, number, number] | null;
  sequence: number;
  uptimeMs: number;
  receivedAt: number;
  ageMs: number;
  still: boolean;
  magCalibrated: boolean;
  fusionRateHz: number | null;
  calibFlags: number | null;
}

/** Mutable holder for the latest attitude frame. The 3D viewer reads
 *  this ref every render frame, so 20 Hz attitude never re-renders the
 *  React tree; numeric readouts use the throttled state copy. */
export type AttitudeFrameRef = { current: AttitudeFrame | null };

/** Fast attitude stream state. 'live' = a new frame within the last
 *  500 ms; 'stale' = no new frame for over 500 ms (the dashboard keeps
 *  showing the last attitude); 'waiting' = no frame yet; 'unsupported'
 *  = old firmware without /api/v1/attitude. */
export type AttitudeStreamStatus = "live" | "stale" | "waiting" | "unsupported";

type UseMiraTelemetryOptions = {
  apiBase: string;
  /** Login credentials. Telemetry itself uses the dashboard session cookie
   *  created at login (POST /api/v1/session), not Basic auth per request. */
  user: string;
  pass: string;
};

/** Telemetry retention: only the last 60 s is kept, in memory only
 *  (never localStorage/sessionStorage/IndexedDB). Samples older than
 *  60 s are dropped; HISTORY_LIMIT is just a safety cap (300 = 60 s
 *  at the 200 ms firmware cadence). */
export const TELEMETRY_RETENTION_MS = 60000;
const HISTORY_LIMIT = 300;

const stringifyFiniteValue = (value: unknown, fallback = "") => {
  if (value == null) return fallback;
  const next = Number(value);
  return Number.isFinite(next) ? String(value) : fallback;
};

/** Normalise one raw-telemetry sample (already adapted to the internal
 *  shape by rawTelemetryToV1Sample) to the flat frame the console
 *  renders. Attitude comes from the fast raw `A` stream; the fallback
 *  here only covers telemetry-only operation. Battery rail voltage /
 *  load current / solar are INA measurements; percent, terminal
 *  voltage and charge state are estimates (see rawProtocol). CdS
 *  arrives in volts (ADS1115 ±4.096 V) and is shown as relative
 *  brightness 0–100, not lux; the CdS-to-face mapping is the firmware
 *  send order — the schematic does not say which CdS is on which face. */
const normalizeV1Sample = (
  sample: V1Sample,
  previous?: MiraTelemetryFrame | null,
): MiraTelemetryFrame => {
  const record = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v);
  const env = record(sample.environment) ? sample.environment : undefined;
  const imu = record(sample.imu) ? sample.imu : undefined;
  const power = record(sample.power) ? sample.power : undefined;
  const rtc = record(sample.rtc) ? sample.rtc : undefined;
  const accel = Array.isArray(imu?.accel_g) ? (imu.accel_g as unknown[]) : [];
  const gyro = Array.isArray(imu?.gyro_dps) ? (imu.gyro_dps as unknown[]) : [];
  const mag = Array.isArray(imu?.mag_counts) ? (imu.mag_counts as unknown[]) : [];
  const cds = Array.isArray(sample.cds_v) ? (sample.cds_v as unknown[]) : [];
  const cdsVolts = cds.map((v) => (typeof v === "number" ? v : null));
  const brightest = cdsVolts.some((v) => v !== null)
    ? Math.max(...cdsVolts.map((v) => v ?? 0))
    : null;
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const pressure =
    typeof env?.pressure_hpa === "number" ? env.pressure_hpa : null;
  const rtcTime =
    typeof rtc?.local_time === "string" ? rtc.local_time : undefined;
  return {
    year: String(now.getFullYear()),
    month: pad(now.getMonth() + 1),
    day: pad(now.getDate()),
    hour: pad(now.getHours()),
    minute: pad(now.getMinutes()),
    second: pad(now.getSeconds()),
    // IMU fields deliberately have NO previous-frame fallback: when the
    // IMU drops out the values must go blank instead of replaying stale
    // numbers (which made a dead IMU look live while yaw drifted).
    // Temperature / battery / distance fallbacks below are untouched.
    ax: stringifyFiniteValue(accel[0]),
    ay: stringifyFiniteValue(accel[1]),
    az: stringifyFiniteValue(accel[2]),
    gx: stringifyFiniteValue(gyro[0]),
    gy: stringifyFiniteValue(gyro[1]),
    gz: stringifyFiniteValue(gyro[2]),
    mx: stringifyFiniteValue(mag[0]),
    my: stringifyFiniteValue(mag[1]),
    mz: stringifyFiniteValue(mag[2]),
    temp: stringifyFiniteValue(env?.temperature_c, previous?.temp ?? ""),
    pressure: stringifyFiniteValue(env?.pressure_hpa, previous?.pressure ?? ""),
    // Relative altitude: connection-time pressure is 0 m (see
    // lib/altitude). Sea-level reference made desk readings negative
    // on high-pressure days. observePressure runs once per new sample.
    altitude: (() => {
      const relative = observePressure(pressure);
      return relative !== null ? String(relative) : (previous?.altitude ?? "");
    })(),
    humidity: stringifyFiniteValue(env?.humidity_pct, previous?.humidity ?? ""),
    battRaw: stringifyFiniteValue(power?.battery_v, previous?.battRaw ?? ""),
    lightRaw:
      brightest !== null ? String(brightest) : (previous?.lightRaw ?? ""),
    calStatus: previous?.calStatus ?? "NORMAL",
    telemetry_age_ms:
      typeof sample.uptime_ms === "number" ? undefined : previous?.telemetry_age_ms,
    batteryV: stringifyFiniteValue(power?.battery_v, previous?.batteryV ?? ""),
    batteryPct:
      typeof power?.level_voltage_est_pct === "number"
        ? String(power.level_voltage_est_pct)
        : undefined,
    loadA: stringifyFiniteValue(power?.load_a, previous?.loadA ?? ""),
    lightPct:
      brightest !== null
        ? String(Math.max(0, Math.min(100, (brightest / 4.096) * 100)))
        : previous?.lightPct,
    distanceM:
      typeof sample.front_distance_mm === "number"
        ? String(sample.front_distance_mm / 1000)
        : previous?.distanceM,
    rtcStatus:
      typeof rtc?.status === "string" ? rtc.status : previous?.rtcStatus,
    rtcLocalTime: rtcTime ?? previous?.rtcLocalTime,
    rtcClockSynced:
      typeof rtc?.clock_synced === "boolean" ? rtc.clock_synced : previous?.rtcClockSynced,
    chargeStateCode:
      typeof power?.charge_state_code === "number" ? power.charge_state_code : previous?.chargeStateCode,
    solarV: stringifyFiniteValue(power?.solar_v, previous?.solarV ?? ""),
    solarA: stringifyFiniteValue(power?.solar_a, previous?.solarA ?? ""),
    batteryTerminalVEst: stringifyFiniteValue(power?.terminal_v_est, previous?.batteryTerminalVEst ?? ""),
    builtinLed: (() => {
      const optical = record(sample.optical_status) ? sample.optical_status : undefined;
      return typeof optical?.builtin_led === "boolean" ? optical.builtin_led : previous?.builtinLed;
    })(),
  };
};

export function useMiraTelemetry({
  apiBase,
}: UseMiraTelemetryOptions) {
  const [telemetry, setTelemetry] = useState<MiraTelemetryFrame | null>(null);
  const [telemetryHistory, setTelemetryHistory] = useState<MiraTelemetrySample[]>([]);
  const [health, setHealth] = useState<MiraHealthData | null>(null);
  const [connectionState, setConnectionState] =
    useState<TelemetryConnectionState>("CONNECTING");
  const [lastMessage, setLastMessage] = useState("");
  const [v1Sample, setV1Sample] = useState<V1Sample | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  // Fast attitude stream (GET /api/v1/attitude raw `A`, 50 ms) — separate
  // from the 200 ms telemetry loop below. The latest frame lives in
  // attitudeRef (read by the 3D viewer every render frame, no React
  // re-render at 20 Hz); `attitude` state is a throttled copy for
  // numeric readouts. attitudeStatus 'stale' keeps the last frame on
  // screen; telemetryStale marks the 200 ms values.
  const attitudeRef = useRef<AttitudeFrame | null>(null);
  const [attitude, setAttitude] = useState<AttitudeFrame | null>(null);
  const lastAttitudePublishRef = useRef(0);
  // Raw `T` lines for the terminal display: telemetry arrives every
  // 200 ms for graphs/readouts, but the raw line list appends only
  // once a second (RAW_LINE_DISPLAY_MS), like the serial monitor.
  const [rawLines, setRawLines] = useState<{ time: number; line: string }[]>([]);
  const lastRawLineAtRef = useRef(0);
  const [attitudeStatus, setAttitudeStatus] = useState<AttitudeStreamStatus>(
    "waiting",
  );
  const [attitudeTransport, setAttitudeTransport] =
    useState<AttitudeTransport>("waiting");
  // Measured stream rates (Hz, rolling 2 s window, recomputed at most
  // once a second): the attitude rate counts applied AHRS frames, the
  // telemetry rate counts new 200 ms samples (duplicate re-reads do
  // not count). Both are 0 until the first frames arrive.
  const [attitudeRateHz, setAttitudeRateHz] = useState(0);
  const [telemetryRateHz, setTelemetryRateHz] = useState(0);
  // Magnetic interference (AK8963 norm far from its learned baseline):
  // advisory only, it never changes the attitude.
  const [magInterference, setMagInterference] = useState(false);
  const [telemetryStale, setTelemetryStale] = useState(false);
  const lastAttitudeSeqRef = useRef<number | null>(null);
  const lastAttitudeAtRef = useRef(0);
  const lastTelemetryOkAtRef = useRef(0);
  // Consecutive failed telemetry polls, for connection hysteresis:
  // one transient failure must not flip the dashboard to
  // DISCONNECTED (see lib/connectionHysteresis).
  const telemetryFailuresRef = useRef(0);
  const attitudeUnsupportedRef = useRef(false);
  const attitudeArrivalsRef = useRef<number[]>([]);
  const telemetryArrivalsRef = useRef<number[]>([]);
  const lastRateCalcRef = useRef(0);
  const magMonitorRef = useRef(new MagFieldMonitor());
  const magInterferenceRef = useRef(false);
  const telemetryRef = useRef<MiraTelemetryFrame | null>(null);
  // Last firmware sequence already applied. The firmware publishes a new
  // raw `T` line every FIRMWARE_SAMPLE_MS (200 ms) while this hook polls
  // every TELEMETRY_POLL_MS (200 ms), so a poll that lands before the
  // next sample re-reads the same line: skip it so duplicate polls cause
  // no re-render, no history entry and no graph point. The fast attitude
  // stream has its own sequence (AHRS steps) and its own gate below.
  // Clock offset estimate (browser ms - firmware uptime ms), tracked as
  // the minimum observed so frame age = receivedAt - uptimeMs - offset
  // stays a small positive number for gyro prediction.
  const clockOffsetRef = useRef<number | null>(null);
  const lastSequenceRef = useRef<number | null>(null);
  // Safe/low-power mode (raw T field 152): while true the firmware
  // sends minimal info (CdS, power, temperature, RTC/uptime,
  // geomagnetic 3-axis) every 2 s, so telemetry polling
  // slows to 2 s and the 50 ms attitude poll pauses (it only re-checks
  // this flag). Updated by every telemetry fetch; turning safe mode
  // off from system settings is seen on the next 2 s poll, which
  // restores fast polling. Old firmware (no field 152) stays false.
  const safeModeRef = useRef(false);

  const sampleTimeRef = useRef(Date.now());
  const recordTelemetry = (next: MiraTelemetryFrame) => {
    // Magnetic-interference monitor: raw AK8963 counts from this
    // sample. State only changes when the warning flips, so the
    // monitor itself never causes a render per sample.
    const mmx = toFiniteNumber(next.mx);
    const mmy = toFiniteNumber(next.my);
    const mmz = toFiniteNumber(next.mz);
    if (mmx !== null && mmy !== null && mmz !== null) {
      const check = magMonitorRef.current.check([mmx, mmy, mmz]);
      if (check.interference !== magInterferenceRef.current) {
        magInterferenceRef.current = check.interference;
        setMagInterference(check.interference);
      }
    }
    const time = Date.now();
    if (![next.roll, next.pitch, next.yaw].every(v => toFiniteNumber(v) != null)) {
      const previous = telemetryRef.current;
      const fallback = computeSensorAttitude({ax:toFiniteNumber(next.ax),ay:toFiniteNumber(next.ay),az:toFiniteNumber(next.az),gz:toFiniteNumber(next.gz),mx:toFiniteNumber(next.mx),my:toFiniteNumber(next.my),mz:toFiniteNumber(next.mz),dtSec:(time-sampleTimeRef.current)/1000}, {roll:Number(previous?.roll)||0,pitch:Number(previous?.pitch)||0,yaw:Number(previous?.yaw)||0});
      if (fallback) next = {...next,roll:String(fallback.roll),pitch:String(fallback.pitch),yaw:String(fallback.yaw)};
    }
    sampleTimeRef.current = time;
    telemetryRef.current = next;
    setTelemetry(next);
    setTelemetryHistory((previous) => {
      const sample = { time, frame: next };
      const nextHistory = [...previous.filter((s) => s.time > time - TELEMETRY_RETENTION_MS), sample];
      return nextHistory.length > HISTORY_LIMIT
        ? nextHistory.slice(-HISTORY_LIMIT)
        : nextHistory;
    });
  };

  // Retention sweep: even if the stream stalls, telemetry older than
  // 60 s is deleted from memory (nothing is persisted in the browser).
  useEffect(() => {
    const id = window.setInterval(() => {
      const cutoff = Date.now() - TELEMETRY_RETENTION_MS;
      setTelemetryHistory((previous) => previous.some((s) => s.time <= cutoff) ? previous.filter((s) => s.time > cutoff) : previous);
      setRawLines((previous) => previous.some((r) => r.time <= cutoff) ? previous.filter((r) => r.time > cutoff) : previous);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // New connection target = new experiment start: re-zero the relative
  // altitude baseline from the first pressure samples that arrive.
  useEffect(() => {
    resetAltitudeBaseline();
  }, [apiBase]);

  // Full telemetry: raw `T` line every 200 ms (5 Hz), fixed cadence
  // (next poll is scheduled from this poll's start, so HTTP round-trip
  // time does not stretch the period). Graphs/readouts use every new
  // sequence; the raw-line terminal appends at most once a second.
  useEffect(() => {
    let stopped = false;
    let timer: number | null = null;

    const poll = async () => {
      const startedAt = Date.now();
      try {
        const { raw, sample } = await fetchFirmwareTelemetry(apiBase);
        if (stopped) return;
        safeModeRef.current = raw.safeMode === true;
        if (raw.sequence === lastSequenceRef.current) {
          // Same 200 ms sample re-read before the next sequence:
          // nothing new to display. Keep the connection LIVE.
          lastTelemetryOkAtRef.current = Date.now();
          telemetryFailuresRef.current = 0;
          setTelemetryStale(false);
          setConnectionState("LIVE");
        } else {
          lastSequenceRef.current = raw.sequence;
          const receivedAt = Date.now();
          lastTelemetryOkAtRef.current = receivedAt;
          telemetryFailuresRef.current = 0;
          telemetryArrivalsRef.current.push(receivedAt);
          setTelemetryStale(false);
          setV1Sample(sample);
          recordTelemetry(normalizeV1Sample(sample, telemetryRef.current));
          if (receivedAt - lastRawLineAtRef.current >= RAW_LINE_DISPLAY_MS) {
            lastRawLineAtRef.current = receivedAt;
            setRawLines((previous) => [...previous.filter((r) => r.time > receivedAt - TELEMETRY_RETENTION_MS).slice(-59), { time: receivedAt, line: raw.line }]);
          }
          setHealth((previous) => ({
            ...(previous ?? {}),
            ap_active: raw.system.apReady === true,
            ap_clients: raw.system.apClients ?? undefined,
            receivedAt,
            // No device_id: the raw T line carries no satellite name
            // (the ext-module name comes from /api/v1/ble/ext/status),
            // so do not invent one here.
            last_satellite_message: "telemetry active",
            calStatus: "NORMAL",
          }));
          setConnectionState("LIVE");
          setLastMessage("");
        }
      } catch (e) {
        if (stopped) return;
        if (e instanceof FirmwareSessionExpiredError) {
          setAuthExpired(true);
          setConnectionState("DISCONNECTED");
          setLastMessage("세션이 만료됐습니다. 다시 로그인해 주세요.");
          return;
        }
        // Hysteresis: keep showing LIVE (last values stay on screen)
        // until failures persist — 1 s since the last success AND
        // 3+ consecutive failed polls. A single transient failure
        // changes nothing visible; telemetryStale still marks the
        // values stale after 1 s without a success.
        telemetryFailuresRef.current += 1;
        if (
          shouldDisconnect({
            now: Date.now(),
            lastOkAt: lastTelemetryOkAtRef.current,
            consecutiveFailures: telemetryFailuresRef.current,
          })
        ) {
          setConnectionState("DISCONNECTED");
          setLastMessage(e instanceof Error ? e.message : "텔레메트리 수신 실패");
        }
      }
      if (!stopped) {
        const period = safeModeRef.current
          ? SAFE_MODE_TELEMETRY_POLL_MS
          : TELEMETRY_POLL_MS;
        const delay = Math.max(0, startedAt + period - Date.now());
        timer = window.setTimeout(poll, delay);
      }
    };

    void poll();
    return () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase]);

  // Fast attitude stream: raw `A` line every 50 ms (20 Hz), fixed
  // cadence. No WebSocket attempt — the firmware has no WS server and
  // the old try-first dance only delayed the first frame. Frames go to
  // attitudeRef for the viewer; React state is published at most every
  // 100 ms for readouts, so the console tree never re-renders at 20 Hz.
  // A 404 means old firmware without the endpoint: stop this loop and
  // let the 200 ms telemetry quaternion drive attitude instead.
  // Transient failures are silent — the watchdog marks the stream stale
  // and the last attitude stays on screen. Duplicate sequences (the
  // firmware mutex-busy resend) are dropped by the gate; the viewer's
  // gyro dead reckoning covers that gap.
  useEffect(() => {
    let stopped = false;
    let timer: number | null = null;
    const gate = new AttitudeSequenceGate();
    setAttitudeTransport("polling");

    const poll = async () => {
      const startedAt = Date.now();
      if (safeModeRef.current) {
        // Safe mode: attitude is geomagnetic-only in telemetry, so
        // do not fetch the attitude stream — just re-check the flag
        // (telemetry clears it within
        // one 2 s poll after safe mode is turned off).
        timer = window.setTimeout(poll, 1000);
        return;
      }
      try {
        const sample: AttitudeSample | null = await fetchFirmwareAttitude(apiBase);
        if (stopped) return;
        if (sample && sample.quatXyzw) {
          const verdict = gate.accept(sample.sequence, sample.uptimeMs);
          if (verdict === "ok" || verdict === "restart") {
            const receivedAt = Date.now();
            if (verdict === "restart") clockOffsetRef.current = null;
            const offsetSample = receivedAt - sample.uptimeMs;
            if (
              clockOffsetRef.current === null ||
              offsetSample < clockOffsetRef.current ||
              offsetSample - clockOffsetRef.current > 2000
            ) {
              clockOffsetRef.current = offsetSample;
            }
            const ageMs = Math.max(0, offsetSample - clockOffsetRef.current);
            const frame: AttitudeFrame = {
              quat: sample.quatXyzw,
              gyroDpsCorr: sample.gyroDpsCorr,
              accelGCorr: sample.accelGCorr,
              magUtCorr: sample.magUtCorr,
              sequence: sample.sequence,
              uptimeMs: sample.uptimeMs,
              receivedAt,
              ageMs,
              still: sample.still,
              magCalibrated: sample.magCalibrated,
              fusionRateHz: sample.fusionRateHz,
              calibFlags: sample.calibFlags,
            };
            attitudeRef.current = frame;
            lastAttitudeSeqRef.current = sample.sequence;
            lastAttitudeAtRef.current = receivedAt;
            attitudeArrivalsRef.current.push(receivedAt);
            setAttitudeStatus((prev) => (prev === "live" ? prev : "live"));
            if (receivedAt - lastAttitudePublishRef.current >= 100) {
              lastAttitudePublishRef.current = receivedAt;
              setAttitude(frame);
            }
          }
        }
      } catch (e) {
        if (stopped) return;
        if (e instanceof FirmwareSessionExpiredError) {
          setAuthExpired(true);
          setConnectionState("DISCONNECTED");
          setLastMessage("세션이 만료됐습니다. 다시 로그인해 주세요.");
          return;
        }
        if (e instanceof FirmwareEndpointMissingError) {
          attitudeUnsupportedRef.current = true;
          setAttitudeTransport("telemetry-fallback");
          setAttitudeStatus("unsupported");
          return;
        }
        // Transient (timeout, network, corrupt line): keep the last
        // attitude; the watchdog marks the stream stale if it persists.
      }
      if (!stopped) {
        const delay = Math.max(0, startedAt + ATTITUDE_POLL_MS - Date.now());
        timer = window.setTimeout(poll, delay);
      }
    };

    void poll();
    return () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase]);

  // Stream watchdog (250 ms): attitude goes stale when no new AHRS frame
  // has arrived for over 500 ms (10 missed 50 ms polls) — the last
  // attitude stays displayed. Telemetry values go stale when no
  // successful 200 ms poll has arrived for over 1000 ms (5 missed
  // polls) — the pages then show "수신 대기" instead of the last values.
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      attitudeArrivalsRef.current = attitudeArrivalsRef.current.filter(
        (t) => now - t <= 2000,
      );
      telemetryArrivalsRef.current = telemetryArrivalsRef.current.filter(
        (t) => now - t <= 2000,
      );
      if (now - lastRateCalcRef.current >= 1000) {
        lastRateCalcRef.current = now;
        setAttitudeRateHz(attitudeArrivalsRef.current.length / 2);
        setTelemetryRateHz(telemetryArrivalsRef.current.length / 2);
      }
      if (!attitudeUnsupportedRef.current) {
        if (lastAttitudeSeqRef.current === null) {
          setAttitudeStatus((prev) => (prev === "waiting" ? prev : "waiting"));
        } else if (now - lastAttitudeAtRef.current > 500) {
          setAttitudeStatus((prev) => (prev === "stale" ? prev : "stale"));
        } else {
          setAttitudeStatus((prev) => (prev === "live" ? prev : "live"));
        }
      }
      setTelemetryStale(
        lastTelemetryOkAtRef.current !== 0 &&
          now - lastTelemetryOkAtRef.current >
            (safeModeRef.current ? SAFE_MODE_TELEMETRY_POLL_MS + 3000 : 1000),
      );
      // Connection hysteresis, time side: if failed polls are already
      // counted and the 1 s-since-last-success mark passes while a
      // request is still in flight, drop to DISCONNECTED here instead
      // of waiting for that request to fail too. No failures counted
      // (a merely slow poll) never disconnects from the watchdog.
      if (
        telemetryFailuresRef.current > 0 &&
        shouldDisconnect({
          now,
          lastOkAt: lastTelemetryOkAtRef.current,
          consecutiveFailures: telemetryFailuresRef.current,
        })
      ) {
        setConnectionState("DISCONNECTED");
      }
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  return {
    telemetry,
    telemetryHistory,
    health,
    connectionState,
    lastMessage,
    v1Sample,
    rawLines,
    authExpired,
    attitude,
    attitudeRef,
    attitudeStatus,
    attitudeTransport,
    attitudeRateHz,
    telemetryRateHz,
    magInterference,
    telemetryStale,
  };
}
