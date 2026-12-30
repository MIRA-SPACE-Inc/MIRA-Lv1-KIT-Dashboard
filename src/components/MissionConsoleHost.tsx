// Telemetry wiring that used to live in Dashboard.tsx.
//
// Dashboard.tsx rendered MissionConsole whenever the `?legacy` query param
// was absent (the default path) and only rendered the old dashboard UI with
// `?legacy`. With the legacy UI deleted, this host keeps exactly the wiring
// that fed MissionConsole (useMiraTelemetry, capture /
// LED / RTC / calibration / export handlers) and renders it unconditionally.
// No legacy-only code (styled dashboard, recharts, 3D cube, tab/key shortcuts)
// is carried over.
import { useCallback, useEffect, useState, useRef } from "react";
import { computeSensorAttitude, normalizeFirmwareQuat, rpyFromQuaternion } from "../lib/sensorAttitude";
import type { Attitude as AbsoluteAttitude } from "../lib/attitude";
import MissionConsole from "./MissionConsole";
import MiraPIC from "../assets/mira-pic.png";
import {
  normalizeAngle180,
  toFiniteNumber,
  type Attitude,
} from "../lib/attitude";
import {
  useMiraTelemetry,
  type CalibrationStatus,
} from "../hooks/useMiraTelemetry";
import { fetchFirmwarePhoto, requestFirmwareCameraTokenRefill, requestFirmwareLedCtl, requestFirmwareBuiltinLed, syncFirmwareRtc, requestFirmwareGyroCalibration, requestFirmwareAccelCalibration, requestFirmwareMagCalibration, requestFirmwareWhiteCalibration, requestFirmwareWhiteReset, requestFirmwareTofCalibration, requestFirmwareCdsCalibration, fetchFirmwareCalibStatus, FIRMWARE_CALIBRATION_SUPPORTED, type CalibStatus, type CalibrationRequest } from "../mission/firmware";

/** The V1 firmware has no endpoint for these actions, so in live mode they
 *  fail with this message instead of calling a dead URL. */
const UNSUPPORTED =
  "펌웨어 미지원: 이 펌웨어에는 해당 명령 엔드포인트가 없습니다.";

const ENV: any =
  typeof import.meta !== "undefined" ? ((import.meta as any).env as any) : {};

interface MissionConsoleHostProps {
  onDisconnect?: () => void;
  baseUrl: string;
  user: string;
  pass: string;
}

const joinCSV = (arr: (string | number)[][]) =>
  arr
    .map((r) =>
      r
        .map((v) =>
          typeof v === "string" && /[,"\n]/.test(v)
            ? `"${v.replace(/"/g, '""')}"`
            : v,
        )
        .join(","),
    )
    .join("\n");
const pad2 = (n: number) => String(n).padStart(2, "0");

/** One-line calibration status for the attitude page. Only fixed
 *  strings are used (no embedded counts), so the i18n catalogs can
 *  translate every value; per-sensor detail comes from the
 *  CalibStatus object itself. */
const calTextOf = (s: CalibStatus): string => {
  if (s.job !== 0 || s.status === "running") return "보정 진행 중…";
  if (s.status === "failed_moved") return "움직임이 감지됐습니다";
  if (s.status === "failed_range") return "측정 범위 오류";
  if (s.status === "mag_collecting" || s.mag.collecting) return "자기계 수집 중";
  if (s.gyro.calibrated && s.accel.calibrated && s.mag.calibrated) return "보정 완료";
  return "대기 중";
};

export default function MissionConsoleHost({ baseUrl, user, pass, onDisconnect }: MissionConsoleHostProps) {

  const attitudeZeroRef = useRef<AbsoluteAttitude>({
    roll: 0,
    pitch: 0,
    yaw: 0,
  });

  const lastAbsoluteAttitudeRef = useRef<AbsoluteAttitude>({
    roll: 0,
    pitch: 0,
    yaw: 0,
  });
  const lastAttitudeSampleMsRef = useRef(Date.now());

  const targetAttitudeRef = useRef<Attitude>({ roll: 0, pitch: 0, yaw: 0 });
  const displayAttitudeRef = useRef<Attitude>({ roll: 0, pitch: 0, yaw: 0 });
  // Last wall-clock time a fast attitude frame arrived. The 200 ms
  // telemetry effect below must not overwrite the target with its older
  // quaternion while the 50 ms stream is live.
  const lastFastAttitudeAtRef = useRef(0);
  const [, setTargetAttitude] = useState<Attitude>({
    roll: 0,
    pitch: 0,
    yaw: 0,
  });
  const [displayAttitude, setDisplayAttitude] = useState<Attitude>({
    roll: 0,
    pitch: 0,
    yaw: 0,
  });
  const [cmdInput, setCmdInput] = useState("");
  const [captureBusy, setCaptureBusy] = useState(false);
  const [rtcBusy, setRtcBusy] = useState(false);
  const [cmdBusy, setCmdBusy] = useState(false);
  const [imageSrc, setImageSrc] = useState("");
  const [ledOn, setLedOn] = useState(false);
  const [unoLedOn] = useState(false);
  const VREF = 3.3,
    BATTERY_FULL = 4.2,
    BATTERY_EMPTY = 3.0,
    VOLTAGE_DIVIDER_RATIO = 2;


  const apiBase = baseUrl.match(/^https?:\/\//)
    ? baseUrl.replace(/\/+$/, "")
    : `http://${baseUrl}`;
  const apiBaseNorm = apiBase.replace(/\/+$/, "");
  const {
    telemetry: data,
    telemetryHistory,
    health,
    connectionState,
    lastMessage: wsLastMessage,
    v1Sample,
    rawLines,
    authExpired,
    attitudeRef,
    attitudeStatus,
    attitudeTransport,
    attitudeRateHz,
    telemetryRateHz,
    magInterference,
    telemetryStale,
  } = useMiraTelemetry({
    apiBase,
    user,
    pass,
  });

  // The firmware session expires after 30 minutes idle (or on restart):
  // the satellite answers 401, so the login screen is shown again.
  useEffect(() => {
    if (authExpired) onDisconnect?.();
  }, [authExpired, onDisconnect]);

  // Capture tokens are reported in raw telemetry T fields 150-151
  // (10 at boot, one spent per successful photo). Old firmware
  // (149 fields) reports none, so fall back to the boot count for
  // the legacy settings display only; the camera page reads the
  // real value (or null) from the satellite model.
  const captureTokens =
    typeof v1Sample?.camera_tokens_remaining === "number"
      ? v1Sample.camera_tokens_remaining
      : 10;
  const calStatus =
    data?.calStatus ?? health?.calStatus ?? ("NORMAL" as CalibrationStatus);
  const deviceId =
    health?.device_id?.trim() ||
    health?.cfg_device_id?.trim() ||
    String(ENV.VITE_CFG_DEVICE_ID ?? "").trim() ||
    "MIRA-Launchpad";

  // Device requests go through the firmware client (src/mission/firmware.ts):
  // session cookie + X-Mira-Client: dashboard, via the Vite dev proxy.
  // The V1 firmware has no /capture, /cmd, /rtc_reset, /token_grant,
  // /flash_on, /flash_off or /uno_led_* endpoint, so those actions throw
  // UNSUPPORTED instead of calling a dead URL.
  const requireSupported = () => {
    throw new Error(UNSUPPORTED);
  };

  /* --- Mission & Event Logs --- */
  const MISSION_MAX = 400;
  // 텔레메트리 보관: 최근 1분만 메모리에 둡니다(브라우저 저장소에는
  // 저장하지 않음). 1분이 지난 줄은 버립니다.
  const [missionLines, setMissionLines] = useState<{time:number;nums:number[]}[]>([]);

  type EventLine = { t: string; time: number; tag: string; msg: string };
  const EVENTS_MAX = 400;
  const [events, setEvents] = useState<EventLine[]>([]);
  const initialEventsPushedRef = useRef(false);
  const lastWsMessageRef = useRef("");

  const pushEvent = (tag: string, msg: string) =>
    setEvents((ls) => {
      const now = Date.now();
      const t = new Date(now).toLocaleTimeString("en-GB", { hour12: false });
      const next = [...ls.filter((e) => e.time > now - 60000), { t, time: now, tag, msg }];
      return next.length > EVENTS_MAX ? next.slice(-EVENTS_MAX) : next;
    });

  useEffect(() => {
    if (initialEventsPushedRef.current) return;
    initialEventsPushedRef.current = true;
    let hostStr = apiBaseNorm;
    try {
      const u = new URL(
        apiBaseNorm.startsWith("http") ? apiBaseNorm : "http://" + apiBaseNorm,
      );
      hostStr = u.host;
    } catch {}
    pushEvent("INFO", `HOST=${hostStr}`);
    pushEvent("INFO", `SAT=${deviceId}`);
    pushEvent("SESSION", "텔레메트리 수신 대기");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBaseNorm, deviceId]);

  useEffect(() => {
    if (!wsLastMessage || wsLastMessage === lastWsMessageRef.current) return;
    lastWsMessageRef.current = wsLastMessage;
    pushEvent("SAT", wsLastMessage);
  }, [wsLastMessage]);

  useEffect(() => {
    pushEvent("LINK", `Connection: ${connectionState}`);
  }, [connectionState]);

  const addMissionLine = (nums: number[]) =>
    setMissionLines((ls) => {
      const now = Date.now();
      const next = [...ls.filter((l) => l.time > now - 60000), { time: now, nums }];
      return next.length > MISSION_MAX ? next.slice(-MISSION_MAX) : next;
    });

  const round = (n: number, d = 3) => (Number.isFinite(n) ? +n.toFixed(d) : n);

  // Fast attitude stream (GET /api/v1/attitude raw `A`, 50 ms): frames
  // land in attitudeRef (no React render at 20 Hz). The rAF loop below
  // reads the ref and publishes displayAttitude for numeric readouts at
  // most every 50 ms; the 3D viewer reads the same ref every render
  // frame.
  useEffect(() => {
    if (!data) return;

    const now = Date.now();
    const ax = toFiniteNumber(data.ax);
    const ay = toFiniteNumber(data.ay);
    const az = toFiniteNumber(data.az);
    const gx = toFiniteNumber(data.gx);
    const gy = toFiniteNumber(data.gy);
    const gz = toFiniteNumber(data.gz);
    const mx = toFiniteNumber(data.mx);
    const my = toFiniteNumber(data.my);
    const mz = toFiniteNumber(data.mz);
    const temp = toFiniteNumber(data.temp);
    const pressure = toFiniteNumber(data.pressure);
    const altitude = toFiniteNumber(data.altitude);
    const humidity = toFiniteNumber(data.humidity);
    const battRaw = toFiniteNumber(data.battRaw);
    const lightRaw = toFiniteNumber(data.lightRaw);
    const dtSec = (now - lastAttitudeSampleMsRef.current) / 1000;
    lastAttitudeSampleMsRef.current = now;
    // Attitude from the 200 ms telemetry frame only when the fast stream
    // is NOT live (old firmware, or the stream stalled over 1 s ago):
    // the telemetry quaternion is the same filter but up to 200 ms older,
    // so applying it over a fresh fast target would step the model
    // backwards. The fast effect above owns the target while live.
    const fastAttitudeLive = Date.now() - lastFastAttitudeAtRef.current < 1000;
    const deviceAttitude = [data.roll, data.pitch, data.yaw].map(toFiniteNumber);
    const absAtt = fastAttitudeLive ? null : deviceAttitude.every(v => v != null) ? { roll: deviceAttitude[0]!, pitch: deviceAttitude[1]!, yaw: deviceAttitude[2]! } : computeSensorAttitude(
      { ax, ay, az, gz, mx, my, mz, dtSec },
      lastAbsoluteAttitudeRef.current,
    );

    if (absAtt) {
      lastAbsoluteAttitudeRef.current = absAtt;
      const nextTarget = {
        roll: normalizeAngle180(absAtt.roll - attitudeZeroRef.current.roll),
        pitch: normalizeAngle180(absAtt.pitch - attitudeZeroRef.current.pitch),
        yaw: normalizeAngle180(absAtt.yaw - attitudeZeroRef.current.yaw),
      };
      targetAttitudeRef.current = nextTarget;
      setTargetAttitude(nextTarget);
    }

    if (
      ax == null ||
      ay == null ||
      az == null ||
      gx == null ||
      gy == null ||
      gz == null ||
      mx == null ||
      my == null ||
      mz == null ||
      temp == null ||
      pressure == null ||
      altitude == null ||
      humidity == null ||
      battRaw == null ||
      lightRaw == null
    ) {
      return;
    }


    const rawVolt = (battRaw / 1023) * VREF;
    // Raw 텔레메트리: 전압은 INA 레일 전압(실측, 단자 전압 아님), 잔량은
    // LiPo 곡선 추정입니다. INA 종류는 자동 판별(219/226)됩니다. ADC
    // 공식은 마스터 백도어의 합성 프레임에만 씁니다.
    const voltVal = data.batteryV != null && data.batteryV !== ""
      ? Number(data.batteryV)
      : rawVolt * VOLTAGE_DIVIDER_RATIO;
    const battPctVal = data.batteryPct != null && data.batteryPct !== ""
      ? Number(data.batteryPct)
      : data.batteryV != null && data.batteryV !== ""
        ? null
        : Math.min(
          100,
          Math.max(
            0,
            ((voltVal - BATTERY_EMPTY) / (BATTERY_FULL - BATTERY_EMPTY)) * 100,
          ),
        );
    const lightPctVal = data.lightPct != null && data.lightPct !== ""
      ? Number(data.lightPct)
      : (1 - lightRaw / 1023) * 100;

    addMissionLine([
      toFiniteNumber(data.year) ?? 0,
      toFiniteNumber(data.month) ?? 0,
      toFiniteNumber(data.day) ?? 0,
      toFiniteNumber(data.hour) ?? 0,
      toFiniteNumber(data.minute) ?? 0,
      toFiniteNumber(data.second) ?? 0,
      ax,
      ay,
      az,
      gx,
      gy,
      gz,
      mx,
      my,
      mz,
      temp,
      pressure,
      altitude,
      humidity,
      battRaw,
      lightRaw,
      round(targetAttitudeRef.current.roll, 2),
      round(targetAttitudeRef.current.pitch, 2),
      round(targetAttitudeRef.current.yaw, 2),
      round(voltVal, 2),
      battPctVal === null ? NaN : Math.round(battPctVal),
      Math.round(lightPctVal),
    ]);

  }, [data]);

  useEffect(() => {
    let frame = 0;
    let lastPublished = { roll: 0, pitch: 0, yaw: 0 };
    let lastPublishAt = 0;
    let lastSeq = -1;
    const tick = () => {
      // Raw 자세 ref에서 최신 프레임을 읽어 목표 자세를 갱신합니다.
      const fast = attitudeRef.current;
      if (fast && fast.sequence !== lastSeq) {
        lastSeq = fast.sequence;
        const quat = normalizeFirmwareQuat(fast.quat);
        if (quat) {
          const absAtt = rpyFromQuaternion(quat);
          lastAbsoluteAttitudeRef.current = absAtt;
          lastAttitudeSampleMsRef.current = Date.now();
          lastFastAttitudeAtRef.current = Date.now();
          targetAttitudeRef.current = {
            roll: normalizeAngle180(absAtt.roll - attitudeZeroRef.current.roll),
            pitch: normalizeAngle180(absAtt.pitch - attitudeZeroRef.current.pitch),
            yaw: normalizeAngle180(absAtt.yaw - attitudeZeroRef.current.yaw),
          };
        }
      }
      const target = targetAttitudeRef.current;
      const now = Date.now();
      // 숫자 표시용 상태는 최대 50 ms마다 발행합니다(3D는 ref를 직접 읽음).
      // Raw target을 그대로 찍으면 마지막 자리 숫자가 미세하게 떨리므로,
      // 표시값만 가볍게 지수 수렴시킵니다(시상수 ~80 ms, 데드밴드 없음 —
      // 모든 움직임에 결국 도달하고 드리프트를 숨기지 않습니다).
      // 45도 넘는 점프(영점 리셋 등)는 즉시 반영합니다.
      if (now - lastPublishAt >= 50) {
        const dt = Math.min((now - lastPublishAt) / 1000, 0.25);
        const alpha = 1 - Math.exp(-12 * dt);
        const shown = { ...lastPublished };
        let changed = false;
        for (const k of ['roll', 'pitch', 'yaw'] as const) {
          const diff = normalizeAngle180(target[k] - shown[k]);
          const next = Math.abs(diff) > 45 ? target[k] : normalizeAngle180(shown[k] + diff * alpha);
          if (next !== shown[k]) changed = true;
          shown[k] = next;
        }
        if (changed) {
          lastPublishAt = now;
          displayAttitudeRef.current = { ...shown };
          lastPublished = { ...shown };
          setDisplayAttitude({ ...shown });
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ESP32 내장 LED (GPIO4 플래시 LED): POST /api/v1/led/builtin.
  // PCB RGB LED D7/D8·상태 LED·색센서 조명(LED_CTL)과 별개입니다.
  // 현재 상태는 Raw 텔레메트리 90번 칸(builtinLed)으로 확인합니다.
  const toggleLed = async () => {
    const optical = v1Sample?.optical_status as Record<string, unknown> | undefined;
    const currentOn = optical?.builtin_led === true;
    const result = await requestFirmwareBuiltinLed(apiBase, !currentOn);
    setLedOn(result.on);
    pushEvent("LED", `ESP32 내장 LED ${result.on ? "켜짐" : "꺼짐"} (GPIO ${result.gpio}) — PCB RGB LED와 별개`);
  };
  const toggleUnoLed = async () => {
    requireSupported();
  };
  const capture = async () => {
    if (captureBusy) {
      pushEvent("CAM", "Capture busy");
      throw new Error("Capture busy");
    }

    setCaptureBusy(true);
    try {
      // GET /api/v1/photo returns one JPEG still and spends one
      // capture token on success. With no tokens left the firmware
      // answers 403 camera_tokens_exhausted, which
      // fetchFirmwarePhoto throws as CameraTokensExhaustedError so
      // the camera page can say so instead of a generic failure.
      // There is no /capture endpoint in this firmware.
      const blob = await fetchFirmwarePhoto(apiBase);
      setImageSrc(previous => { if (previous) URL.revokeObjectURL(previous); return URL.createObjectURL(blob); });
      pushEvent("CAM", "Capture success");
    } catch (e) {
      pushEvent("CAM", `Capture failed (${e instanceof Error ? e.message : String(e)})`);
      throw e instanceof Error ? e : new Error("Capture failed");
    } finally {
      setCaptureBusy(false);
    }
  };

  const toggleLedCtl = async () => {
    // POST /api/v1/color/led-ctl with the opposite of the state the
    // firmware last reported (Raw T 89번 칸, default on). The
    // telemetry poll (200 ms) picks the new state up within ~200 ms.
    const optical = v1Sample?.optical_status as Record<string, unknown> | undefined;
    const currentOn = optical?.led_ctl === "on";
    const result = await requestFirmwareLedCtl(apiBase, !currentOn);
    pushEvent("LED", `LED_CTL ${result.ledCtl} (GPIO ${result.gpio}) — 색상 센서 모듈 조명`);
  };

  const resetRtcToLocalNow = async () => {
    if (rtcBusy) return;
    setRtcBusy(true);
    try {
      // POST /api/v1/rtc with the browser's current Unix epoch (seconds).
      // The firmware stores the UTC wall clock of that epoch in the DS3231
      // and reports rtc.clock_synced=true in telemetry afterwards.
      const result = await syncFirmwareRtc(apiBase, Math.floor(Date.now() / 1000));
      pushEvent("RTC", `RTC SYNC ACK — epoch ${result.epoch}, DS3231 ${result.localTime} (UTC)`);
    } catch (e) {
      pushEvent("RTC", `RTC sync failed (${e instanceof Error ? e.message : String(e)})`);
      throw e instanceof Error ? e : new Error("RTC sync failed");
    } finally {
      setRtcBusy(false);
    }
  };

  const grantTokens = async (count: number) => {
    void count;
    // POST /api/v1/camera/tokens/refill: 토큰을 10개로 다시 채웁니다.
    // 위성 재시작은 필요 없습니다. 새 개수는 200 ms 텔레메트리로
    // 곧 화면에 반영됩니다.
    const r = await requestFirmwareCameraTokenRefill(apiBase);
    pushEvent("CAM", `Token refill ${r.remaining}/${r.total}`);
  };

  const sendCmd = async () => {
    const cmd = cmdInput.trim();
    if (!cmd || cmdBusy) return;
    setCmdBusy(true);
    try {
      requireSupported();
    } finally {
      setCmdBusy(false);
    }
  };

  const sendCalibrationCommand = async (_cmd: string) => {
    if (cmdBusy) return;
    setCmdBusy(true);
    try {
      requireSupported();
    } finally {
      setCmdBusy(false);
    }
  };

  // On-demand sensor calibration (attitude page). The V1 firmware
  // implements POST /api/v1/calib/gyro, /calib/accel (one face per
  // call, six faces total) and /calib/mag (start/save/reset), with
  // GET /api/v1/calib/status reporting the job state (see
  // FIRMWARE_CALIBRATION_SUPPORTED in src/mission/firmware.ts).
  // Gyro/accel jobs run inside the 100 Hz AHRS task and finish a few
  // seconds after the POST, so this handler polls the status until
  // the job reports done/failed. A 404 at runtime (old firmware
  // without /calib/*) disables the buttons instead of failing loudly
  // on every click.
  const [calSupported, setCalSupported] = useState(
    FIRMWARE_CALIBRATION_SUPPORTED,
  );
  const calSupportedRef = useRef(FIRMWARE_CALIBRATION_SUPPORTED);
  const [calibStatus, setCalibStatus] = useState<CalibStatus | null>(null);
  const [calStatusText, setCalStatusText] = useState(
    FIRMWARE_CALIBRATION_SUPPORTED ? "대기 중" : "펌웨어 미지원",
  );
  const [calBusy, setCalBusy] = useState(false);
  /** Refresh GET /api/v1/calib/status. The status text is only
   *  overwritten while it shows a transient value ("대기 중",
   *  "보정 진행 중…", "자기계 수집 중") — the specific "…보정됨"
   *  text set after a finished job stays until the next action. */
  const refreshCalibStatus = useCallback(async (): Promise<CalibStatus | null> => {
    if (!calSupportedRef.current) return null;
    try {
      const s = await fetchFirmwareCalibStatus(apiBase);
      setCalibStatus(s);
      setCalStatusText((prev) =>
        prev === "대기 중" || prev === "보정 진행 중…" || prev === "자기계 수집 중" ? calTextOf(s) : prev,
      );
      return s;
    } catch (e) {
      if (e instanceof Error && e.name === "FirmwareEndpointMissingError") {
        calSupportedRef.current = false;
        setCalSupported(false);
        setCalStatusText("펌웨어 미지원");
      }
      return null;
    }
  }, [apiBase]);
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  /** Poll GET /api/v1/calib/status until the running job ends
   *  (job 0 / a different job id) or the ~15 s budget runs out.
   *  Returns the last status seen (null when even the first poll
   *  failed, e.g. the session expired mid-job). */
  const waitCalibJobDone = async (jobId: number): Promise<CalibStatus | null> => {
    let last: CalibStatus | null = null;
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      try {
        const s = await fetchFirmwareCalibStatus(apiBase);
        last = s;
        setCalibStatus(s);
        if (s.jobId !== jobId || s.job === 0) return s;
      } catch {
        return last;
      }
    }
    return last;
  };
  // Keep the stored (NVS) calibration state visible: fetch once the
  // live session is up and refresh every 5 s, so the attitude page
  // shows gyro/accel/mag progress without a button press. The same
  // low-rate poll carries the IMU identity (calib/status imu.model —
  // the raw T line has no model field, and calib/status answers in
  // safe mode too), which MissionConsole merges into the satellite
  // model for every page. One tiny JSON GET per 5 s; stops itself on
  // a 404 (old firmware) via calSupportedRef.
  useEffect(() => {
    void refreshCalibStatus();
    const timer = setInterval(() => { void refreshCalibStatus(); }, 5000);
    return () => clearInterval(timer);
  }, [refreshCalibStatus]);
  const requestAttitudeCalibration = async (req: CalibrationRequest) => {
    if (calBusy) return;
    // ToF/CdS/white live on their own endpoints, so they stay
    // available even when the AHRS calib status 404s; only the
    // gyro/accel/mag kinds need calSupported.
    if (!calSupported && (req.kind === "gyro" || req.kind === "accel" || req.kind === "mag")) {
      pushEvent("CAL", "펌웨어 미지원: 보정 엔드포인트가 없습니다.");
      return;
    }
    setCalBusy(true);
    try {
      if (req.kind === "gyro") {
        const result = await requestFirmwareGyroCalibration(apiBase);
        setCalStatusText("보정 진행 중…");
        pushEvent("CAL", `자이로 보정 시작 · job ${result.jobId} — 위성을 가만히 두세요`);
        const done = await waitCalibJobDone(result.jobId);
        if (done?.status === "done") {
          setCalStatusText("자이로 보정됨");
          pushEvent("CAL", `자이로 보정 완료 · 바이어스 ${done.gyro.biasDps.map((v) => v.toFixed(2)).join(", ")} °/s`);
        } else if (done?.status === "failed_moved") {
          setCalStatusText("움직임이 감지됐습니다");
          pushEvent("CAL", "자이로 보정 실패 — 움직임 감지, 위성을 가만히 두고 다시 시도해 주세요");
        } else {
          setCalStatusText("보정 실패 — 다시 시도해 주세요");
          pushEvent("CAL", "자이로 보정 상태 확인 실패 — 다시 시도해 주세요");
        }
      } else if (req.kind === "accel") {
        const result = await requestFirmwareAccelCalibration(apiBase, req.face);
        setCalStatusText("보정 진행 중…");
        pushEvent("CAL", `가속도 보정 시작 · ${req.face}면 아래로 · job ${result.jobId} — 위성을 가만히 두세요`);
        const done = await waitCalibJobDone(result.jobId);
        const faces = done ? done.accel.facesDone.filter(Boolean).length : 0;
        if (done?.status === "done") {
          setCalStatusText("가속도 보정됨");
          pushEvent("CAL", `가속도 6면 보정 완료 · 오프셋 ${done.accel.offsetG.map((v) => v.toFixed(3)).join(", ")} g`);
        } else if (done?.status === "face_done") {
          setCalStatusText("대기 중");
          pushEvent("CAL", `가속도 ${req.face}면 저장 · ${faces}/6면 완료`);
        } else if (done?.status === "failed_moved") {
          setCalStatusText("움직임이 감지됐습니다");
          pushEvent("CAL", "가속도 보정 실패 — 움직임 감지, 위성을 가만히 두고 다시 시도해 주세요");
        } else if (done?.status === "failed_range") {
          setCalStatusText("측정 범위 오류");
          pushEvent("CAL", "가속도 보정 실패 — 측정 범위 오류, 면 방향을 확인해 주세요");
        } else {
          setCalStatusText("보정 실패 — 다시 시도해 주세요");
          pushEvent("CAL", "가속도 보정 상태 확인 실패 — 다시 시도해 주세요");
        }
      } else if (req.kind === "white") {
        const requestId = await requestFirmwareWhiteCalibration(apiBase);
        setCalStatusText("흰색 보정 측정 중");
        pushEvent("CAL", `흰색 보정 시작 · 요청 ${requestId} — 흰 종이를 센서 앞에 대세요`);
      } else if (req.kind === "white-reset") {
        await requestFirmwareWhiteReset(apiBase);
        setCalStatusText("대기 중");
        pushEvent("CAL", "흰색 보정 초기화 — 저장된 흰색 기준을 지웠습니다");
      } else if (req.kind === "tof") {
        const result = req.action === "set"
          ? await requestFirmwareTofCalibration(apiBase, "set", req.referenceMm)
          : await requestFirmwareTofCalibration(apiBase, "reset");
        setCalStatusText(req.action === "set" ? "거리센서 보정됨" : "대기 중");
        pushEvent("CAL", req.action === "set"
          ? `거리센서 오프셋 저장 · ${result.offsetMm >= 0 ? "+" : ""}${result.offsetMm} mm (센서 원값 ${result.rawMm ?? "—"} mm)`
          : "거리센서 오프셋 초기화");
        await refreshCalibStatus();
      } else if (req.kind === "cds") {
        const result = await requestFirmwareCdsCalibration(apiBase, req.action);
        setCalStatusText(req.action === "capture" ? "CdS 보정됨" : "대기 중");
        pushEvent("CAL", req.action === "capture"
          ? `CdS 암전류 캡처 · ${result.darkV.map((v) => v.toFixed(3)).join(", ")} V`
          : "CdS 베이스라인 초기화");
        await refreshCalibStatus();
      } else {
        const result = await requestFirmwareMagCalibration(apiBase, req.action);
        if (req.action === "start") {
          setCalStatusText("자기계 수집 중");
          pushEvent("CAL", "자기계 수집 시작 — 위성을 천천히 모든 방향으로 돌려 주세요");
        } else if (req.action === "save") {
          setCalStatusText("자기계 보정됨");
          pushEvent("CAL", `자기계 보정 저장 완료 · 오프셋 ${result.magOffsetCounts?.map((v) => v.toFixed(1)).join(", ") ?? "—"} counts`);
        } else {
          setCalStatusText("대기 중");
          pushEvent("CAL", "자기계 보정 초기화 — 저장된 자기계 보정을 지웠습니다");
        }
        await refreshCalibStatus();
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (e instanceof Error && e.name === "FirmwareEndpointMissingError") {
        // Only the AHRS calib endpoints gate calSupported. A 404
        // from the newer ToF/CdS/white-reset endpoints means old
        // firmware for those sections only; the rest keep working.
        if (req.kind === "gyro" || req.kind === "accel" || req.kind === "mag") {
          calSupportedRef.current = false;
          setCalSupported(false);
          setCalStatusText("펌웨어 미지원");
        } else {
          setCalStatusText("펌웨어 업데이트 필요");
        }
      } else if (message.includes("safe_mode")) {
        setCalStatusText("안전모드 중에는 보정할 수 없습니다");
      } else if (message.includes("tof_no_reading")) {
        setCalStatusText("거리 측정값이 없습니다 — 센서 앞에 물체를 두고 다시 시도해 주세요");
      } else if (message.includes("cds_no_reading")) {
        setCalStatusText("CdS 측정값이 없습니다 — 연결을 확인해 주세요");
      } else if (message.includes("magnetometer_not_present")) {
        // MPU6500 (6-axis): no magnetometer to calibrate — neutral,
        // not a failure. The popup disables the section, this covers
        // a race before the model identity landed.
        setCalStatusText("지자기 없음 (MPU6500) — 자기계 보정 해당 없음");
      } else if (message.includes("mag_span_too_small")) {
        setCalStatusText("자기계 수집이 부족합니다 — 더 돌려 주세요");
      } else if (!(e instanceof Error && e.name === "FirmwareSessionExpiredError")) {
        setCalStatusText("보정 실패 — 다시 시도해 주세요");
      }
      pushEvent("CAL", `보정 실패 (${message})`);
    } finally {
      setCalBusy(false);
    }
  };

  const resetAttitudeZero = () => {
    attitudeZeroRef.current = { ...lastAbsoluteAttitudeRef.current };
    targetAttitudeRef.current = { roll: 0, pitch: 0, yaw: 0 };
    displayAttitudeRef.current = { roll: 0, pitch: 0, yaw: 0 };
    setTargetAttitude({ roll: 0, pitch: 0, yaw: 0 });
    setDisplayAttitude({ roll: 0, pitch: 0, yaw: 0 });
    pushEvent("ATT", "Attitude zero reset");
  };

  const ts = () => {
    const d = new Date();
    return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(
      d.getDate(),
    )}_${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
  };
  const downloadMissionCSV = () => {
    const header = [
      "year",
      "month",
      "day",
      "hour",
      "minute",
      "second",
      "ax",
      "ay",
      "az",
      "gx",
      "gy",
      "gz",
      "mx",
      "my",
      "mz",
      "temp",
      "pressure",
      "altitude",
      "humidity",
      "battRaw",
      "lightRaw",
      "roll",
      "pitch",
      "yaw",
      "volt",
      "battPct",
      "lightPct",
    ];
    const cutoff = Date.now() - 60000;
    const rows = [header as (string | number)[], ...missionLines.filter((l) => l.time > cutoff).map((l) => l.nums)];
    const blob = new Blob([joinCSV(rows)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `mission_log_${ts()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    pushEvent("EXPORT", "Mission Log CSV");
  };
  const downloadEventCSV = () => {
    const rows: (string | number)[][] = [
      ["time", "tag", "message"],
      ...events.filter((e) => e.time > Date.now() - 60000).map((e) => [e.t, e.tag, e.msg]),
    ];
    const blob = new Blob([joinCSV(rows)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `event_log_${ts()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    pushEvent("EXPORT", "Event Log CSV");
  };
  const downloadRotatedImage = async () => {
    const source = imageSrc || MiraPIC;
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("image-load-failed"));
        img.src = source;
      });

      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas-context-missing");

      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(Math.PI);
      ctx.drawImage(
        img,
        -canvas.width / 2,
        -canvas.height / 2,
        canvas.width,
        canvas.height,
      );

      const dataUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `satellite_image_${ts()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      pushEvent("EXPORT", "Rotated image PNG");
    } catch {
      pushEvent("EXPORT", "Image export failed");
    }
  };
  return <MissionConsole
    health={health} onDisconnect={onDisconnect} data={data} samples={telemetryHistory} attitude={displayAttitude} v1={v1Sample} rawLines={rawLines} attitudeRef={attitudeRef} attitudeStatus={attitudeStatus} attitudeTransport={attitudeTransport} attitudeRateHz={attitudeRateHz} telemetryRateHz={telemetryRateHz} magInterference={magInterference} telemetryStale={telemetryStale}
    calSupported={calSupported} calStatus={calibStatus} calStatusText={calStatusText} calBusy={calBusy} requestCalibration={requestAttitudeCalibration}
    zeroOffset={attitudeZeroRef.current} connection={connectionState} device={deviceId} apiBase={apiBase} events={events} image={imageSrc}
    tokens={captureTokens} busy={captureBusy || rtcBusy || cmdBusy} led={ledOn} unoLed={unoLedOn}
    calibration={String(calStatus)} capture={capture} toggleLed={toggleLed} toggleUnoLed={toggleUnoLed}
    zero={resetAttitudeZero} calibrate={sendCalibrationCommand} rtc={resetRtcToLocalNow} toggleLedCtl={toggleLedCtl}
    grant={() => grantTokens(10)} exportMission={downloadMissionCSV} exportEvents={downloadEventCSV}
    exportImage={downloadRotatedImage} command={cmdInput} setCommand={setCmdInput} sendCommand={sendCmd}
  />;
};
