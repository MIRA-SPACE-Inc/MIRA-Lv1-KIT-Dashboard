import { computeSensorAttitude } from "../lib/sensorAttitude";
import { toFiniteNumber } from "../lib/attitude";
import { useEffect, useMemo, useRef, useState } from "react";

export type TelemetryConnectionState =
  | "CONNECTING"
  | "LIVE"
  | "DISCONNECTED"
  | "FALLBACK_HTTP";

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

type MessagePayload = {
  type?: string;
  message?: string;
  last_satellite_message?: string;
};

type UseMiraTelemetryOptions = {
  apiBase: string;
  user: string;
  pass: string;
  isMaster: boolean;
  createMasterTelemetry: () => MiraTelemetryFrame;
};

const WS_CONNECT_TIMEOUT_MS = 2500;
const WS_RECONNECT_MS = 1200;
const HTTP_POLL_MS = 120;
const HEALTH_POLL_MS = 1000;
const HISTORY_LIMIT = 1200;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const valueFrom = (
  source: Record<string, unknown> | undefined,
  ...keys: string[]
) => {
  if (!source) return undefined;
  for (const key of keys) {
    if (key in source) return source[key];
  }
  return undefined;
};

const axisValue = (
  source: Record<string, unknown> | undefined,
  axis: "x" | "y" | "z",
) => valueFrom(source, axis, axis.toUpperCase());

/** Accept legacy flat frames as well as the current nested device contract. */
const flattenTelemetryPayload = (
  payload: Record<string, unknown>,
): Record<string, unknown> => {
  const wrapped = [payload.telemetry, payload.data, payload.payload].find(isRecord) ?? payload;
  const imu = isRecord(wrapped.imu) ? wrapped.imu : undefined;
  const accel = isRecord(imu?.accel) ? imu.accel : isRecord(wrapped.accel) ? wrapped.accel : undefined;
  const gyro = isRecord(imu?.gyro) ? imu.gyro : isRecord(wrapped.gyro) ? wrapped.gyro : undefined;
  const mag = isRecord(imu?.mag) ? imu.mag : isRecord(wrapped.mag) ? wrapped.mag : undefined;
  const env = isRecord(wrapped.env) ? wrapped.env : undefined;
  const power = isRecord(wrapped.power) ? wrapped.power : undefined;
  const att = isRecord(wrapped.att) ? wrapped.att : undefined;

  return {
    ...wrapped,
    ax: valueFrom(wrapped, "ax", "accel_x", "accelX") ?? axisValue(accel, "x"),
    ay: valueFrom(wrapped, "ay", "accel_y", "accelY") ?? axisValue(accel, "y"),
    az: valueFrom(wrapped, "az", "accel_z", "accelZ") ?? axisValue(accel, "z"),
    gx: valueFrom(wrapped, "gx", "gyro_x", "gyroX") ?? axisValue(gyro, "x"),
    gy: valueFrom(wrapped, "gy", "gyro_y", "gyroY") ?? axisValue(gyro, "y"),
    gz: valueFrom(wrapped, "gz", "gyro_z", "gyroZ") ?? axisValue(gyro, "z"),
    mx: valueFrom(wrapped, "mx", "mag_x", "magX") ?? axisValue(mag, "x"),
    my: valueFrom(wrapped, "my", "mag_y", "magY") ?? axisValue(mag, "y"),
    mz: valueFrom(wrapped, "mz", "mag_z", "magZ") ?? axisValue(mag, "z"),
    roll: valueFrom(wrapped, "roll") ?? valueFrom(att, "roll"),
    pitch: valueFrom(wrapped, "pitch") ?? valueFrom(att, "pitch"),
    yaw: valueFrom(wrapped, "yaw") ?? valueFrom(att, "yaw"),
    temp: valueFrom(wrapped, "temp", "temperature") ?? valueFrom(env, "temp_c", "temp"),
    pressure: valueFrom(wrapped, "pressure") ?? valueFrom(env, "press_hpa", "pressure"),
    altitude: valueFrom(wrapped, "altitude") ?? valueFrom(env, "altitude_m", "altitude"),
    humidity: valueFrom(wrapped, "humidity") ?? valueFrom(env, "hum_pct", "humidity"),
    battRaw:
      valueFrom(wrapped, "battRaw", "batt_raw", "batteryRaw") ??
      valueFrom(power, "battRaw", "batt_raw", "battery_raw"),
    lightRaw:
      valueFrom(wrapped, "lightRaw", "light_raw") ??
      valueFrom(power, "lightRaw", "light_raw"),
  };
};

const hasTelemetryPayload = (payload: unknown): payload is Record<string, unknown> => {
  if (!isRecord(payload)) return false;
  const item = flattenTelemetryPayload(payload);
  return [
    "ax",
    "ay",
    "az",
    "gx",
    "gy",
    "gz",
    "mx",
    "my",
    "mz",
    "roll",
    "pitch",
    "yaw",
    "temp",
    "pressure",
    "humidity",
  ].some((key) => item[key] != null);
};

const stringifyValue = (value: unknown, fallback = "") => {
  if (value == null) return fallback;
  return String(value);
};

const stringifyFiniteValue = (value: unknown, fallback = "") => {
  if (value == null) return fallback;
  const next = Number(value);
  return Number.isFinite(next) ? String(value) : fallback;
};

const normalizeTelemetryFrame = (
  payload: Record<string, unknown>,
  previous?: MiraTelemetryFrame | null,
): MiraTelemetryFrame => {
  const item = flattenTelemetryPayload(payload);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    year: stringifyValue(item.year, previous?.year ?? String(now.getFullYear())),
    month: stringifyValue(item.month, previous?.month ?? pad(now.getMonth() + 1)),
    day: stringifyValue(item.day, previous?.day ?? pad(now.getDate())),
    hour: stringifyValue(item.hour, previous?.hour ?? pad(now.getHours())),
    minute: stringifyValue(item.minute, previous?.minute ?? pad(now.getMinutes())),
    second: stringifyValue(item.second, previous?.second ?? pad(now.getSeconds())),
    ax: stringifyFiniteValue(item.ax, previous?.ax ?? ""),
    ay: stringifyFiniteValue(item.ay, previous?.ay ?? ""),
    az: stringifyFiniteValue(item.az, previous?.az ?? ""),
    gx: stringifyFiniteValue(item.gx, previous?.gx ?? ""),
    gy: stringifyFiniteValue(item.gy, previous?.gy ?? ""),
    gz: stringifyFiniteValue(item.gz, previous?.gz ?? ""),
    roll: item.roll == null ? undefined : stringifyFiniteValue(item.roll, ""),
    pitch: item.pitch == null ? undefined : stringifyFiniteValue(item.pitch, ""),
    yaw: item.yaw == null ? undefined : stringifyFiniteValue(item.yaw, ""),
    mx: stringifyFiniteValue(item.mx, previous?.mx ?? ""),
    my: stringifyFiniteValue(item.my, previous?.my ?? ""),
    mz: stringifyFiniteValue(item.mz, previous?.mz ?? ""),
    temp: stringifyFiniteValue(item.temp, previous?.temp ?? ""),
    pressure: stringifyFiniteValue(item.pressure, previous?.pressure ?? ""),
    altitude: stringifyFiniteValue(item.altitude, previous?.altitude ?? ""),
    humidity: stringifyFiniteValue(item.humidity, previous?.humidity ?? ""),
    battRaw: stringifyFiniteValue(item.battRaw, previous?.battRaw ?? ""),
    lightRaw: stringifyFiniteValue(item.lightRaw, previous?.lightRaw ?? ""),
    calStatus: stringifyValue(item.calStatus, previous?.calStatus ?? "NORMAL"),
    last_satellite_message: stringifyValue(
      item.last_satellite_message,
      previous?.last_satellite_message,
    ),
    telemetry_age_ms:
      typeof item.telemetry_age_ms === "number"
        ? item.telemetry_age_ms
        : previous?.telemetry_age_ms,
    capture_tokens:
      typeof item.capture_tokens === "number"
        ? item.capture_tokens
        : previous?.capture_tokens,
  };
};

const buildWsUrl = (apiBase: string, user: string, pass: string) => {
  const httpUrl = new URL(apiBase);
  httpUrl.protocol = httpUrl.protocol === "https:" ? "wss:" : "ws:";
  httpUrl.pathname = "/ws";
  httpUrl.search = "";
  if (user || pass) {
    httpUrl.username = user;
    httpUrl.password = pass;
  }
  return httpUrl.toString();
};

export function useMiraTelemetry({
  apiBase,
  user,
  pass,
  isMaster,
  createMasterTelemetry,
}: UseMiraTelemetryOptions) {
  const [telemetry, setTelemetry] = useState<MiraTelemetryFrame | null>(null);
  const [telemetryHistory, setTelemetryHistory] = useState<MiraTelemetrySample[]>([]);
  const [health, setHealth] = useState<MiraHealthData | null>(null);
  const [connectionState, setConnectionState] =
    useState<TelemetryConnectionState>("CONNECTING");
  const [lastMessage, setLastMessage] = useState("");
  const telemetryRef = useRef<MiraTelemetryFrame | null>(null);
  const fallbackHttpRef = useRef(false);

  const authHeader = useMemo(
    () => ({ Authorization: "Basic " + btoa(`${user}:${pass}`) }),
    [pass, user],
  );

  const sampleTimeRef = useRef(Date.now());
  const recordTelemetry = (next: MiraTelemetryFrame) => {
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
      const sample = { time: Date.now(), frame: next };
      const nextHistory = [...previous, sample];
      return nextHistory.length > HISTORY_LIMIT
        ? nextHistory.slice(-HISTORY_LIMIT)
        : nextHistory;
    });
  };

  const acceptTelemetry = (payload: Record<string, unknown>) => {
    recordTelemetry(normalizeTelemetryFrame(payload, telemetryRef.current));
  };

  const acceptMessage = (message: string) => {
    if (!message) return;
    setLastMessage(message);
    setHealth((previous) => ({
      ...(previous ?? {}),
      last_satellite_message: message,
    }));
  };

  useEffect(() => {
    if (!isMaster) return;

    const publishMasterTelemetry = () => {
      const masterTelemetry = createMasterTelemetry();
      recordTelemetry(masterTelemetry);
      setConnectionState("LIVE");
      setHealth((previous) => ({
        ...(previous ?? {}),
        telemetry_age_ms: 0,
        last_satellite_message: "DEMO · simulation active",
        calStatus: "NORMAL",
      }));
    };

    publishMasterTelemetry();
    const timer = window.setInterval(publishMasterTelemetry, HTTP_POLL_MS);
    return () => window.clearInterval(timer);
  }, [createMasterTelemetry, isMaster]);

  useEffect(() => {
    if (isMaster) return;
    let stopped = false;
    let timer: number | null = null;

    const fetchHealth = async () => {
      try {
        const res = await fetch(`${apiBase}/health?t=${Date.now()}`, {
          headers: authHeader,
          cache: "no-store",
        });
        if (!res.ok || stopped) return;
        const json: MiraHealthData = await res.json();
        if (stopped) return;
        setHealth((previous) => ({
          ...(previous ?? {}),
          ...json,
          receivedAt: Date.now(),
          last_satellite_message:
            json.last_satellite_message ?? previous?.last_satellite_message,
          calStatus: json.calStatus ?? previous?.calStatus,
        }));
      } catch {}
    };

    const loop = async () => {
      await fetchHealth();
      if (!stopped) timer = window.setTimeout(loop, HEALTH_POLL_MS);
    };

    void loop();
    return () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [apiBase, authHeader, isMaster]);

  useEffect(() => {
    if (isMaster) return;
    let stopped = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let connectTimeout: number | null = null;
    let httpTimer: number | null = null;

    const startHttpFallback = () => {
      if (fallbackHttpRef.current || stopped) return;
      fallbackHttpRef.current = true;
      setConnectionState("FALLBACK_HTTP");

      const poll = async () => {
        try {
          const res = await fetch(`${apiBase}/data?t=${Date.now()}`, {
            headers: authHeader,
            cache: "no-store",
          });
          if (res.ok && !stopped) {
            const json = await res.json();
            if (stopped) return;
            if (hasTelemetryPayload(json)) acceptTelemetry(json);
            setConnectionState("FALLBACK_HTTP");
          } else if (!stopped) {
            setConnectionState("DISCONNECTED");
          }
        } catch {
          if (!stopped) setConnectionState("DISCONNECTED");
        }
        if (!stopped && fallbackHttpRef.current) {
          httpTimer = window.setTimeout(poll, HTTP_POLL_MS);
        }
      };

      void poll();
    };

    const stopHttpFallback = () => {
      fallbackHttpRef.current = false;
      if (httpTimer !== null) {
        clearTimeout(httpTimer);
        httpTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (stopped) return;
      setConnectionState((state) =>
        state === "FALLBACK_HTTP" ? "FALLBACK_HTTP" : "DISCONNECTED",
      );
      startHttpFallback();
      reconnectTimer = window.setTimeout(connect, WS_RECONNECT_MS);
    };

    const connect = () => {
      if (stopped) return;
      if (!fallbackHttpRef.current) setConnectionState("CONNECTING");

      try {
        ws = new WebSocket(buildWsUrl(apiBase, user, pass));
      } catch {
        scheduleReconnect();
        return;
      }

      connectTimeout = window.setTimeout(() => {
        if (ws?.readyState !== WebSocket.OPEN) {
          ws?.close();
          startHttpFallback();
        }
      }, WS_CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        if (connectTimeout !== null) clearTimeout(connectTimeout);
        stopHttpFallback();
        setConnectionState("LIVE");
      };

      ws.onmessage = (event) => {
        if (stopped) return;
        try {
          const payload = JSON.parse(event.data);
          if (payload?.type === "message") {
            acceptMessage(String((payload as MessagePayload).message ?? ""));
            return;
          }
          if (hasTelemetryPayload(payload)) {
            acceptTelemetry(payload);
            const message = (payload as MessagePayload).last_satellite_message;
            if (message) acceptMessage(String(message));
          }
        } catch {}
      };

      ws.onerror = () => {
        startHttpFallback();
      };

      ws.onclose = () => {
        if (connectTimeout !== null) clearTimeout(connectTimeout);
        if (!stopped) scheduleReconnect();
      };
    };

    connect();

    return () => {
      stopped = true;
      if (connectTimeout !== null) clearTimeout(connectTimeout);
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      if (httpTimer !== null) clearTimeout(httpTimer);
      ws?.close();
      fallbackHttpRef.current = false;
    };
  }, [apiBase, authHeader, isMaster, pass, user]);

  return {
    telemetry,
    telemetryHistory,
    health,
    connectionState,
    lastMessage,
  };
}
