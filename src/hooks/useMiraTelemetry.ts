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

const hasTelemetryPayload = (payload: unknown): payload is Record<string, unknown> => {
  if (!payload || typeof payload !== "object") return false;
  const item = payload as Record<string, unknown>;
  return ["ax", "ay", "az", "gx", "gy", "gz"].some((key) => key in item);
};

const stringifyValue = (value: unknown, fallback = "") => {
  if (value == null) return fallback;
  return String(value);
};

const stringifyFiniteValue = (value: unknown, fallback = "0") => {
  if (value == null) return fallback;
  const next = Number(value);
  return Number.isFinite(next) ? String(value) : fallback;
};

const normalizeTelemetryFrame = (
  payload: Record<string, unknown>,
  previous?: MiraTelemetryFrame | null,
): MiraTelemetryFrame => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    year: stringifyValue(payload.year, previous?.year ?? String(now.getFullYear())),
    month: stringifyValue(payload.month, previous?.month ?? pad(now.getMonth() + 1)),
    day: stringifyValue(payload.day, previous?.day ?? pad(now.getDate())),
    hour: stringifyValue(payload.hour, previous?.hour ?? pad(now.getHours())),
    minute: stringifyValue(payload.minute, previous?.minute ?? pad(now.getMinutes())),
    second: stringifyValue(payload.second, previous?.second ?? pad(now.getSeconds())),
    ax: stringifyFiniteValue(payload.ax, previous?.ax ?? "0"),
    ay: stringifyFiniteValue(payload.ay, previous?.ay ?? "0"),
    az: stringifyFiniteValue(payload.az, previous?.az ?? "0"),
    gx: stringifyFiniteValue(payload.gx, previous?.gx ?? "0"),
    gy: stringifyFiniteValue(payload.gy, previous?.gy ?? "0"),
    gz: stringifyFiniteValue(payload.gz, previous?.gz ?? "0"),
    roll: stringifyFiniteValue(payload.roll, previous?.roll ?? "0"),
    pitch: stringifyFiniteValue(payload.pitch, previous?.pitch ?? "0"),
    yaw: stringifyFiniteValue(payload.yaw, previous?.yaw ?? "0"),
    mx: stringifyFiniteValue(payload.mx, previous?.mx ?? "0"),
    my: stringifyFiniteValue(payload.my, previous?.my ?? "0"),
    mz: stringifyFiniteValue(payload.mz, previous?.mz ?? "0"),
    temp: stringifyFiniteValue(payload.temp, previous?.temp ?? "0"),
    pressure: stringifyFiniteValue(payload.pressure, previous?.pressure ?? "0"),
    altitude: stringifyFiniteValue(payload.altitude, previous?.altitude ?? "0"),
    humidity: stringifyFiniteValue(payload.humidity, previous?.humidity ?? "0"),
    battRaw: stringifyFiniteValue(payload.battRaw, previous?.battRaw ?? "0"),
    lightRaw: stringifyFiniteValue(payload.lightRaw, previous?.lightRaw ?? "0"),
    calStatus: stringifyValue(payload.calStatus, previous?.calStatus ?? "NORMAL"),
    last_satellite_message: stringifyValue(
      payload.last_satellite_message,
      previous?.last_satellite_message,
    ),
    telemetry_age_ms:
      typeof payload.telemetry_age_ms === "number"
        ? payload.telemetry_age_ms
        : previous?.telemetry_age_ms,
    capture_tokens:
      typeof payload.capture_tokens === "number"
        ? payload.capture_tokens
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

  const acceptTelemetry = (payload: Record<string, unknown>) => {
    setTelemetry((previous) => {
      const next = normalizeTelemetryFrame(payload, previous);
      telemetryRef.current = next;
      return next;
    });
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
    if (isMaster) {
      const masterTelemetry = createMasterTelemetry();
      telemetryRef.current = masterTelemetry;
      setTelemetry(masterTelemetry);
      setConnectionState("LIVE");
      setHealth((previous) => ({
        ...(previous ?? {}),
        telemetry_age_ms: 0,
        last_satellite_message: "MASTER",
        calStatus: "NORMAL",
      }));
    }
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
        setHealth((previous) => ({
          ...(previous ?? {}),
          ...json,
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
    health,
    connectionState,
    lastMessage,
  };
}
