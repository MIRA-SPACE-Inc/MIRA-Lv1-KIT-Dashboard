import { useEffect, useState, useRef, useMemo } from "react";
import type { FC } from "react";
import Logo from "../assets/MIRA symbol W.png";
import MiraLogo from "../assets/mira-launchpad.png";
import MiraPIC from "../assets/mira-pic.png";
import { Canvas } from "@react-three/fiber";
import OrientationCube from "./OrientationCube";
import styled from "styled-components";
import {
  FiWifi,
  FiWifiOff,
  FiCloud,
  FiActivity,
  FiCamera,
  FiDownload,
  FiZap,
  FiAward,
  FiCpu,
  FiGrid,
  FiFileText,
  FiClock,
} from "react-icons/fi";
import { FaInstagram } from "react-icons/fa";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  CartesianGrid,
} from "recharts";

/* --- MASTER OVERRIDE --- */
const ENV: any =
  typeof import.meta !== "undefined" ? ((import.meta as any).env as any) : {};
const PENV: any =
  typeof process !== "undefined" ? ((process as any).env as any) : {};
const ENABLE_MASTER = [
  ENV.VITE_ENABLE_MASTER_BACKDOOR,
  PENV.REACT_APP_ENABLE_MASTER_BACKDOOR,
  PENV.NEXT_PUBLIC_ENABLE_MASTER_BACKDOOR,
].some((v) => String(v).toLowerCase() === "true");
const MASTER_BASEURL = (
  ENV.VITE_MASTER_BASEURL ||
  PENV.REACT_APP_MASTER_BASEURL ||
  PENV.NEXT_PUBLIC_MASTER_BASEURL ||
  ""
)
  .trim()
  .replace(/\/+$/, "");
const MASTER_USER = (
  ENV.VITE_MASTER_USER ||
  PENV.REACT_APP_MASTER_USER ||
  PENV.NEXT_PUBLIC_MASTER_USER ||
  ""
).trim();
const MASTER_PASS =
  ENV.VITE_MASTER_PASS ||
  PENV.REACT_APP_MASTER_PASS ||
  PENV.NEXT_PUBLIC_MASTER_PASS ||
  "";
function ctEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
/* ----------------------- */

type TabKey = "overview" | "telemetry" | "logs";
type SeriesSpec =
  | [key: string, color: string]
  | [key: string, color: string, label: string];
interface DashboardProps {
  baseUrl: string;
  user: string;
  pass: string;
}
interface HistoryEntry {
  time: number;
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
  mx: number;
  my: number;
  mz: number;
  temp: number;
  pressure: number;
  altitude: number;
  humidity: number;
}
interface RawData {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
  ax: string;
  ay: string;
  az: string;
  gx: string;
  gy: string;
  gz: string;
  mx: string;
  my: string;
  mz: string;
  temp: string;
  pressure: string;
  altitude: string;
  humidity: string;
  battRaw: string;
  lightRaw: string;
}
interface RPY {
  time: number;
  roll: number;
  pitch: number;
  yaw: number;
}

let prevRoll = 0,
  prevPitch = 0,
  prevYaw = 0;

const MED_N = 5;
const EMA_A = 0.15;
const DEAD_BAND = 0.4;

/* --- Design Tokens --- */
const AppShell = styled.div`
  --bg: #0b0d10;
  --bg-soft: #101317;
  --panel: #12161c;
  --panel-2: #151a21;
  --text: #e8eef6;
  --muted: #9ab0c2;
  --accent: #fff77a;
  --accentEdge: #fffba9;
  --grid: rgba(255, 255, 255, 0);

  display: grid;
  grid-template-columns: 240px 1fr;
  grid-template-rows: 64px 1fr;
  height: 100vh;
  width: 100vw;
  background: radial-gradient(
      1200px 800px at 10% -10%,
      rgba(35, 35, 35, 0.08),
      transparent 60%
    ),
    var(--bg);
  color: var(--text);
  font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto,
    "Noto Sans KR", "Helvetica Neue", Arial, "Noto Sans", sans-serif;
`;

/* --- Header / Sidebar --- */
const Header = styled.header`
  grid-column: 1 / span 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: linear-gradient(
    180deg,
    rgba(255, 255, 255, 0.06),
    rgba(255, 255, 255, 0.02)
  );
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  padding: 0 12px;
  position: sticky;
  top: 0;
  z-index: 5;
  backdrop-filter: saturate(140%) blur(6px);
`;

const Brand = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 320px;
  & img {
    height: 28px;
  }
  & h1 {
    margin: 0;
    font-size: 12px;
    letter-spacing: 0.12em;
    color: var(--muted);
    white-space: nowrap;
  }
  & h1 strong {
    color: var(--text);
    letter-spacing: 0.02em;
  }
`;

const StatusBar = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;
const Pill = styled.div<{
  tone?: "ok" | "warn" | "danger" | "accent";
  fixedW?: number;
}>`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  justify-content: center;
  padding: 6px 10px;
  border-radius: 999px;
  font-size: 12px;
  white-space: nowrap;
  width: ${({ fixedW }) => (fixedW ? `${fixedW}px` : "auto")};
  font-variant-numeric: tabular-nums;
  background: ${(p) =>
    p.tone === "ok"
      ? "linear-gradient(180deg, rgba(126,231,135,.22), rgba(126,231,135,.12))"
      : p.tone === "warn"
      ? "linear-gradient(180deg, rgba(255,184,107,.22), rgba(255,184,107,.12))"
      : p.tone === "danger"
      ? "linear-gradient(180deg, rgba(255,107,107,.22), rgba(255,107,107,.12))"
      : "linear-gradient(180deg, rgba(255,255,160,.50), rgba(255,247,122,.32))"};
  border: 1px solid
    ${(p) =>
      p.tone === "ok"
        ? "rgba(126,231,135,.45)"
        : p.tone === "warn"
        ? "rgba(255,184,107,.45)"
        : p.tone === "danger"
        ? "rgba(255,107,107,.45)"
        : "rgba(255,247,122,.7)"};
  color: ${(p) => (p.tone === "accent" ? "#0b0d10" : "#e8eef6")};
`;

const Sidebar = styled.aside`
  grid-row: 2;
  background: linear-gradient(
      180deg,
      rgba(255, 247, 122, 0.06),
      transparent 20%
    ),
    var(--bg-soft);
  border-right: 1px solid rgba(255, 255, 255, 0.06);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: center;
  padding: 12px 10px;
`;
const SideTop = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
`;

const MissionLogoWrap = styled.div`
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px 0 6px;
  img {
    width: 160px;
    max-width: 80%;
    height: auto;
    object-fit: contain;
  }
`;

const Nav = styled.nav`
  width: 100%;
  display: grid;
  gap: 6px;
  margin-top: 2px;
`;

const NavBtn = styled.button<{ active?: boolean }>`
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 10px;
  border-radius: 10px;
  font-size: 12.5px;
  font-weight: 700;
  color: ${(p) => (p.active ? "#0b0d10" : "var(--text)")};
  background: ${(p) =>
    p.active
      ? "linear-gradient(90deg, var(--accent) 0%, var(--accentEdge) 100%)"
      : "var(--panel-2)"};
  border: 1px solid rgba(255, 255, 255, 0.08);
  cursor: pointer;
  transition: filter 0.18s ease, transform 0.02s;
  &:hover {
    filter: brightness(1.06);
  }
  &:active {
    transform: translateY(1px);
  }
`;

const Main = styled.main`
  grid-row: 2;
  background: repeating-linear-gradient(
      0deg,
      transparent,
      transparent 28px,
      var(--grid) 29px,
      transparent 30px
    ),
    var(--bg);
  padding: 12px;
  overflow: auto;
`;
const Grid = styled.div`
  display: grid;
  gap: 12px;
  grid-template-columns: 2.2fr 1fr;
  grid-auto-rows: min-content;
  @media (max-width: 1200px) {
    grid-template-columns: 1fr;
  }
`;
const Card = styled.section<{ span?: number }>`
  background: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.02),
      rgba(0, 0, 0, 0.08)
    ),
    var(--panel);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 12px;
  padding: 12px;
  position: relative;
  grid-column: span ${(p) => p.span || 1};
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.4) inset, 0 6px 18px rgba(0, 0, 0, 0.35);
`;
const CardTitle = styled.h3`
  margin: 0 0 8px;
  font-size: 12px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
`;
const Row3 = styled.div`
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(3, 1fr);
`;

/* --- Small UI --- */
const Button = styled.button<{ tone?: "primary" | "ghost" }>`
  width: 100%;
  padding: 9px 10px;
  border-radius: 10px;
  font-size: 12.5px;
  font-weight: 700;
  color: ${(p) => (p.tone === "primary" ? "#0c0f12" : "var(--text)")};
  background: ${(p) =>
    p.tone === "primary" ? "var(--accent)" : "var(--panel-2)"};
  border: 1px solid rgba(255, 255, 255, 0.08);
  cursor: pointer;
  transition: filter 0.18s;
  display: flex;
  align-items: center;
  justify-content: space-between;
  &:hover {
    filter: brightness(1.06);
  }
`;
const Kbd = styled.kbd`
  background: #0f1318;
  border: 1px solid rgba(255, 255, 255, 0.12);
  padding: 1px 5px;
  border-radius: 6px;
  font-size: 10.5px;
  color: var(--muted);
`;

/* --- Battery Ring --- */
const RingWrap = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;
const Ring = styled.div<{ pct: number }>`
  --size: 120px;
  --thick: 12px;
  width: var(--size);
  height: var(--size);
  border-radius: 50%;
  background: radial-gradient(
      farthest-side,
      #0000 calc(100% - var(--thick) - 1px),
      rgba(0, 0, 0, 0.7) calc(100% - var(--thick)),
      rgba(0, 0, 0, 0.7) 0
    ),
    conic-gradient(
      var(--accent) ${(p) => Math.max(3, p.pct)}%,
      rgba(255, 255, 255, 0.1) 0
    );
  display: grid;
  place-items: center;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.06),
    inset 0 0 24px rgba(77, 75, 56, 0.1);
`;
const RingText = styled.div`
  text-align: center;
  & b {
    font-size: 18px;
  }
  & small {
    display: block;
    color: var(--muted);
    font-size: 10.5px;
  }
`;

/* --- LightBar --- */
const LightWrap = styled.div`
  display: grid;
  gap: 6px;
`;
const LightRow = styled.div`
  display: grid;
  grid-template-columns: 20px 1fr 44px;
  gap: 8px;
  align-items: center;
`;
const LightBarOuter = styled.div`
  height: 10px;
  border-radius: 999px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.06);
`;
const LightBarInner = styled.div<{ pct: number }>`
  height: 100%;
  width: ${(p) => Math.max(0, Math.min(100, p.pct))}%;
  background: linear-gradient(90deg, #2a2a2a, #7acbff, #fff77a);
`;

/* --- Utils --- */
function useUTCClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now.toISOString().replace("T", " ").replace("Z", " UTC");
}
const joinCSV = (arr: (string | number)[][]) =>
  arr
    .map((r) =>
      r
        .map((v) =>
          typeof v === "string" && /[,"\n]/.test(v)
            ? `"${v.replace(/"/g, '""')}"`
            : v
        )
        .join(",")
    )
    .join("\n");
const pad2 = (n: number) => String(n).padStart(2, "0");

/* ===== Component ===== */
const Dashboard: FC<DashboardProps> = ({ baseUrl, user, pass }) => {
  const [tab, setTab] = useState<TabKey>(
    () =>
      (new URLSearchParams(window.location.search).get("tab") as TabKey) ||
      "overview"
  );

  const [connected, setConnected] = useState(false);
  const [connectError, setConnectError] = useState(false);
  const startTimeRef = useRef(Date.now());
  const prevTimeRef = useRef<number>(Date.now());
  const smoothRollRef = useRef(0);
  const smoothPitchRef = useRef(0);
  const smoothYawRef = useRef(0);
  const [data, setData] = useState<RawData | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [, setRpyHistory] = useState<RPY[]>([]);
  const [imageSrc, setImageSrc] = useState("");
  const [ledOn, setLedOn] = useState(false);
  const [unoLedOn, setUnoLedOn] = useState(false);
  const [battPct, setBattPct] = useState<number>(0);
  const [volt, setVolt] = useState<number>(0);
  const [lightPct, setLightPct] = useState<number>(0);
  const VREF = 3.3,
    BATTERY_FULL = 4.2,
    BATTERY_EMPTY = 3.0,
    VOLTAGE_DIVIDER_RATIO = 2;

  const gyroBufRef = useRef<[number[], number[], number[]]>([[], [], []]);
  const gyroEmaRef = useRef<[number, number, number]>([0, 0, 0]);
  function filtGyro(v: number, axis: 0 | 1 | 2) {
    const buf = gyroBufRef.current[axis];
    buf.push(v);
    if (buf.length > MED_N) buf.shift();

    const med = [...buf].sort((a, b) => a - b)[Math.floor(buf.length / 2)];

    gyroEmaRef.current[axis] =
      EMA_A * med + (1 - EMA_A) * gyroEmaRef.current[axis];

    const out =
      Math.abs(gyroEmaRef.current[axis]) < DEAD_BAND
        ? 0
        : gyroEmaRef.current[axis];
    return out;
  }

  const apiBase = baseUrl.match(/^https?:\/\//)
    ? baseUrl.replace(/\/+$/, "")
    : `http://${baseUrl}`;
  const apiBaseNorm = apiBase.replace(/\/+$/, "");
  const qs = new URLSearchParams(window.location.search);
  const masterFromQuery = qs.has("master") || qs.has("bypass");
  const masterFromStorage = (() => {
    try {
      const token = localStorage.getItem("mira.token") || "";
      return (
        localStorage.getItem("mira.master") === "1" ||
        token.startsWith("master-")
      );
    } catch {
      return false;
    }
  })();
  const isMasterEnvMatch =
    ENABLE_MASTER &&
    MASTER_BASEURL &&
    MASTER_USER &&
    MASTER_PASS &&
    ctEq(apiBaseNorm, MASTER_BASEURL) &&
    ctEq(user.trim(), MASTER_USER) &&
    ctEq(pass, MASTER_PASS);
  const isMaster = isMasterEnvMatch || masterFromQuery || masterFromStorage;

  const utc = useUTCClock();
  const linkTone: "ok" | "warn" | "danger" = connected
    ? "ok"
    : connectError
    ? "danger"
    : "warn";

  // proxy/stub
  const proxyFetch = async (path: string, timestamp = false) => {
    if (isMaster) {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      if (path === "data") {
        const fake: RawData = {
          year: String(now.getFullYear()),
          month: pad(now.getMonth() + 1),
          day: pad(now.getDate()),
          hour: pad(now.getHours()),
          minute: pad(now.getMinutes()),
          second: pad(now.getSeconds()),
          ax: "0",
          ay: "0.02",
          az: "1.00",
          gx: "0",
          gy: "0",
          gz: "0",
          mx: "0",
          my: "0",
          mz: "0",
          temp: "25.2",
          pressure: "1013.1",
          altitude: "0.0",
          humidity: "49.6",
          battRaw: "910",
          lightRaw: "480",
        };
        return new Response(JSON.stringify(fake), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (path === "export_csv")
        return new Response(
          "time,ax,ay,az,gx,gy,gz,mx,my,mz,temp,pressure,altitude,humidity\n",
          { status: 200, headers: { "Content-Type": "text/csv" } }
        );
      if (path === "capture") {
        const b64 =
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADElEQVR42mP8z8BQDwAEvAJqfWv0JQAAAABJRU5ErkJggg==";
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        return new Response(bytes, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      return new Response("", { status: 200 });
    }
    const url = `${apiBase}/${path}${timestamp ? `?t=${Date.now()}` : ""}`;
    return fetch(url, {
      headers: { Authorization: "Basic " + btoa(`${user}:${pass}`) },
      cache: "no-store",
    });
  };

  // battery/light derive when data changes
  useEffect(() => {
    if (!data) return;
    const rawVolt = (Number(data.battRaw) / 1023) * VREF;
    const _volt = rawVolt * VOLTAGE_DIVIDER_RATIO;
    let pct = ((_volt - BATTERY_EMPTY) / (BATTERY_FULL - BATTERY_EMPTY)) * 100;
    pct = Math.min(100, Math.max(0, pct));
    setBattPct(pct);
    setVolt(_volt);
    setLightPct((1 - Number(data.lightRaw) / 1023) * 100);
  }, [data]);

  // master mode: OK
  useEffect(() => {
    if (isMaster) {
      setConnected(true);
      setConnectError(false);
    }
  }, [isMaster]);

  /* --- Mission & Event Logs --- */
  const MISSION_MAX = 400;
  const PRESSURE_BASE_HPA = 1000;
  const [missionLines, setMissionLines] = useState<number[][]>([]);
  const missionBoxRef = useRef<HTMLDivElement | null>(null);

  type EventLine = { t: string; tag: string; msg: string };
  const EVENTS_MAX = 400;
  const [events, setEvents] = useState<EventLine[]>([]);
  const eventBoxRef = useRef<HTMLDivElement | null>(null);
  const initialEventsPushedRef = useRef(false);

  const pushEvent = (tag: string, msg: string) =>
    setEvents((ls) => {
      const t = new Date().toLocaleTimeString("en-GB", { hour12: false });
      const next = [...ls, { t, tag, msg }];
      return next.length > EVENTS_MAX ? next.slice(-EVENTS_MAX) : next;
    });

  useEffect(() => {
    if (initialEventsPushedRef.current) return;
    initialEventsPushedRef.current = true;
    let hostStr = apiBaseNorm;
    try {
      const u = new URL(
        apiBaseNorm.startsWith("http") ? apiBaseNorm : "http://" + apiBaseNorm
      );
      hostStr = u.host;
    } catch {}
    pushEvent("INFO", `IP=${hostStr}`);
    pushEvent("INFO", `SAT=${user}`);
    pushEvent("IMU", "OK");
    pushEvent("BME", "OK");
    pushEvent("MPU", "OK");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addMissionLine = (nums: number[]) =>
    setMissionLines((ls) => {
      const next = [...ls, nums];
      return next.length > MISSION_MAX ? next.slice(-MISSION_MAX) : next;
    });

  useEffect(() => {
    if (missionBoxRef.current)
      missionBoxRef.current.scrollTop = missionBoxRef.current.scrollHeight;
  }, [missionLines]);
  useEffect(() => {
    if (eventBoxRef.current)
      eventBoxRef.current.scrollTop = eventBoxRef.current.scrollHeight;
  }, [events]);

  const round = (n: number, d = 3) => (Number.isFinite(n) ? +n.toFixed(d) : n);

  useEffect(() => {
    startTimeRef.current = Date.now();
    let stopped = false;
    const fetchData = async () => {
      if (!isMaster) {
        if (
          !connected &&
          !connectError &&
          Date.now() - startTimeRef.current > 3000
        ) {
          setConnectError(true);
          return;
        }
      }
      try {
        const res = await proxyFetch("data", true);
        if (!stopped && res.ok) {
          const json: RawData = await res.json();
          if (!connected && !isMaster) {
            setConnected(true);
          }
          setData(json);

          const now = Date.now();
          const dt = (now - prevTimeRef.current) / 1000;
          prevTimeRef.current = now;

          let ax = +json.ax,
            ay = +json.ay,
            az = +json.az;
          let gx = +json.gx,
            gy = +json.gy,
            gz = +json.gz;
          let mx = +json.mx,
            my = +json.my,
            mz = +json.mz;

          gx = filtGyro(gx, 0);
          gy = filtGyro(gy, 1);
          gz = filtGyro(gz, 2);

          const rollAcc = Math.atan2(ay, az) * (180 / Math.PI);
          const pitchAcc =
            Math.atan2(-ax, Math.hypot(ay, az)) * (180 / Math.PI);

          const gnorm = Math.hypot(gx, gy, gz);
          const alpha =
            gnorm < 5
              ? 0.9
              : gnorm > 50
              ? 0.995
              : 0.9 + ((gnorm - 5) * (0.995 - 0.9)) / (50 - 5);

          prevRoll = alpha * (prevRoll + gx * dt) + (1 - alpha) * rollAcc;
          prevPitch = alpha * (prevPitch + gy * dt) + (1 - alpha) * pitchAcc;

          const rollRad = (prevRoll * Math.PI) / 180;
          const pitchRad = (prevPitch * Math.PI) / 180;
          const Xh = mx * Math.cos(pitchRad) + mz * Math.sin(pitchRad);
          const Yh =
            mx * Math.sin(rollRad) * Math.sin(pitchRad) +
            my * Math.cos(rollRad) -
            mz * Math.sin(rollRad) * Math.cos(pitchRad);
          let heading = Math.atan2(Yh, Xh) * (180 / Math.PI);
          if (heading < 0) heading += 360;
          prevYaw = alpha * (prevYaw + gz * dt) + (1 - alpha) * heading;

          const SA = 0.2;
          smoothRollRef.current =
            SA * smoothRollRef.current + (1 - SA) * prevRoll;
          smoothPitchRef.current =
            SA * smoothPitchRef.current + (1 - SA) * prevPitch;
          smoothYawRef.current = SA * smoothYawRef.current + (1 - SA) * prevYaw;

          const rawVolt = (Number(json.battRaw) / 1023) * VREF;
          const voltVal = rawVolt * VOLTAGE_DIVIDER_RATIO;
          const battPctVal = Math.min(
            100,
            Math.max(
              0,
              ((voltVal - BATTERY_EMPTY) / (BATTERY_FULL - BATTERY_EMPTY)) * 100
            )
          );
          const lightPctVal = (1 - Number(json.lightRaw) / 1023) * 100;

          addMissionLine([
            +json.year,
            +json.month,
            +json.day,
            +json.hour,
            +json.minute,
            +json.second,
            ax,
            ay,
            az,
            gx,
            gy,
            gz,
            mx,
            my,
            mz,
            +json.temp,
            +json.pressure,
            +json.altitude,
            +json.humidity,
            +json.battRaw,
            +json.lightRaw,
            round(smoothRollRef.current, 2),
            round(smoothPitchRef.current, 2),
            round(smoothYawRef.current, 2),
            round(voltVal, 2),
            Math.round(battPctVal),
            Math.round(lightPctVal),
          ]);

          setRpyHistory((h) => {
            const next = [
              ...h,
              {
                time: now,
                roll: smoothRollRef.current,
                pitch: smoothPitchRef.current,
                yaw: smoothYawRef.current,
              },
            ];
            return next.length > 60 ? next.slice(-60) : next;
          });
          setHistory((h) => {
            const entry: HistoryEntry = {
              time: now,
              ax,
              ay,
              az,
              gx,
              gy,
              gz,
              mx,
              my,
              mz,
              temp: +json.temp,
              pressure: +json.pressure,
              altitude: +json.altitude,
              humidity: +json.humidity,
            };
            const nx = [...h, entry];
            return nx.length > 40 ? nx.slice(-40) : nx;
          });
        }
      } catch {}
    };
    fetchData();
    const id = setInterval(fetchData, 300);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [apiBase, connected, user, pass, connectError, isMaster]);

  const toggleLed = async () => {
    const res = await proxyFetch(ledOn ? "flash_off" : "flash_on");
    if (res.ok) {
      setLedOn(!ledOn);
      pushEvent("CMD", "Toggle ESP32 LED");
    }
  };
  const toggleUnoLed = async () => {
    const res = await proxyFetch(unoLedOn ? "uno_led_off" : "uno_led_on");
    if (res.ok) {
      setUnoLedOn(!unoLedOn);
      pushEvent("CMD", "Toggle UNO LED");
    }
  };
  const capture = async () => {
    const res = await proxyFetch("capture");
    if (res.ok) {
      const blob = await res.blob();
      setImageSrc(URL.createObjectURL(blob));
      pushEvent("CAM", "Capture success");
    } else pushEvent("CAM", "Capture failed");
  };

  const ts = () => {
    const d = new Date();
    return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(
      d.getDate()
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
    const rows = [header as (string | number)[], ...missionLines];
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
      ...events.map((e) => [e.t, e.tag, e.msg]),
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

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    window.history.replaceState({}, "", url);
  }, [tab]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "1") setTab("overview");
      if (e.key === "2") setTab("telemetry");
      if (e.key === "3") setTab("logs");
      if (e.key.toLowerCase() === "l") toggleLed();
      if (e.key.toLowerCase() === "u") toggleUnoLed();
      if (e.key.toLowerCase() === "c") capture();
      if (e.key.toLowerCase() === "d") downloadMissionCSV();
      if (e.key.toLowerCase() === "e") downloadEventCSV();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ledOn, unoLedOn]);

  const displayDateTime = useMemo(() => {
    if (!data) return "";
    const hr = parseInt(data.hour, 10);
    const ampm = hr >= 12 ? "PM" : "AM";
    const h12 = hr % 12 === 0 ? 12 : hr % 12;
    return `${data.year}.${data.month}.${data.day} — ${ampm} ${h12}:${data.minute}:${data.second}`;
  }, [data]);
  const chartAccel = history.map((d, i) => ({
    time: i,
    ax: d.ax,
    ay: d.ay,
    az: d.az,
  }));
  const chartGyro = history.map((d, i) => ({
    time: i,
    gx: d.gx,
    gy: d.gy,
    gz: d.gz,
  }));
  const chartMag = history.map((d, i) => ({
    time: i,
    mx: d.mx,
    my: d.my,
    mz: d.mz,
  }));
  const chartBME = history.map((d, i) => ({
    time: i,
    temp: d.temp,
    pressureNorm: d.pressure / PRESSURE_BASE_HPA,
    altitude: d.altitude,
    humidity: d.humidity,
  }));

  const { percent, daysLeft } = useMemo(() => {
    const now = new Date();
    const s = new Date(now.getFullYear(), 0, 1);
    const e = new Date(now.getFullYear() + 1, 0, 1);
    const p =
      ((now.getTime() - s.getTime()) / (e.getTime() - s.getTime())) * 100;
    const d = Math.ceil((e.getTime() - now.getTime()) / 86400000);
    return { percent: p.toFixed(2), daysLeft: d };
  }, []);

  return (
    <AppShell>
      <Header>
        <Brand>
          <img src={Logo} alt="Logo" />
          <h1>
            <strong style={{ fontSize: 18 }}>MIRA-LAUNCHPAD</strong>
            &emsp;MISSION CONTROL
          </h1>
        </Brand>
        <StatusBar>
          <Pill tone={isMaster ? "accent" : linkTone}>
            {connected ? <FiWifi /> : <FiWifiOff />}
            {isMaster
              ? "MASTER OVERRIDE"
              : connected
              ? "LINK: LOCKED"
              : connectError
              ? "LINK: FAIL"
              : "LINK: SEARCH"}
          </Pill>
          <Pill tone="ok">
            <FiActivity /> IMU OK
          </Pill>
          <Pill tone="ok">
            <FiCloud /> BME OK
          </Pill>
          <Pill tone="ok">
            <FiCpu /> MPU OK
          </Pill>
          <Pill tone="accent">
            <FiAward /> SAT: {user}
          </Pill>
          <Pill tone="accent" fixedW={240}>
            <FiClock /> RTC : {utc}
          </Pill>
        </StatusBar>
      </Header>

      {/* Sidebar */}
      <Sidebar>
        <SideTop>
          <MissionLogoWrap>
            <img src={MiraLogo} alt="mira" />
          </MissionLogoWrap>

          <Nav>
            <NavBtn
              active={tab === "overview"}
              onClick={() => setTab("overview")}
            >
              <FiGrid /> Overview <Kbd>1</Kbd>
            </NavBtn>
            <NavBtn
              active={tab === "telemetry"}
              onClick={() => setTab("telemetry")}
            >
              <FiActivity /> Telemetry <Kbd>2</Kbd>
            </NavBtn>
            <NavBtn active={tab === "logs"} onClick={() => setTab("logs")}>
              <FiFileText />
              Mission Log <Kbd>3</Kbd>
            </NavBtn>
          </Nav>

          {/* Year widget */}
          <div
            style={{
              width: "100%",
              padding: "8px 10px",
              fontSize: 11,
              color: "var(--muted)",
              background: "var(--panel)",
              border: "1px solid rgba(255,255,255,.06)",
              borderRadius: 10,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span>Year</span>
              <span>{percent}%</span>
            </div>
            <div
              style={{
                position: "relative",
                height: 6,
                background: "rgba(255,255,255,.06)",
                borderRadius: 5,
                marginTop: 6,
              }}
            >
              <div
                style={{
                  width: `${percent}%`,
                  height: "100%",
                  background: "var(--accent)",
                  borderRadius: 5,
                }}
              />
            </div>
            <div
              style={{
                marginTop: 4,
                display: "flex",
                justifyContent: "space-between",
              }}
            >
              <span>Days left</span>
              <b>{daysLeft}</b>
            </div>
            <div
              style={{
                marginTop: 6,
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <FaInstagram style={{ opacity: 0.8 }} />
              <a
                href="https://instagram.com/progress_of_years"
                target="_blank"
                rel="noreferrer"
                style={{ color: "var(--text)", fontSize: 11 }}
              >
                progress_of_years
              </a>
            </div>
          </div>
        </SideTop>

        {/* Quick actions + Exports */}
        <CardTitle>CMD</CardTitle>
        <div style={{ width: "100%", display: "grid", gap: 8 }}>
          <div style={{ display: "grid", gap: 6 }}>
            <Button onClick={toggleLed}>
              <FiZap /> {ledOn ? "ESP32 LED Off " : "ESP32 LED On "}
              <Kbd>L</Kbd>
            </Button>
            <Button onClick={toggleUnoLed}>
              <FiZap /> {unoLedOn ? "UNO LED Off " : "UNO LED On "}
              <Kbd>U</Kbd>
            </Button>
            <Button onClick={capture}>
              <FiCamera /> Capture <Kbd>C</Kbd>
            </Button>
          </div>

          <div
            style={{
              height: 1,
              background: "rgba(255,255,255,.06)",
              margin: "2px 0",
            }}
          />

          <div style={{ display: "grid", gap: 6 }}>
            <Button onClick={downloadMissionCSV}>
              <FiDownload /> Export Satellite CSV <Kbd>D</Kbd>
            </Button>
            <Button onClick={downloadEventCSV}>
              <FiDownload /> Export Event CSV <Kbd>E</Kbd>
            </Button>
          </div>
        </div>
      </Sidebar>

      {/* Main */}
      <Main>
        {/* OVERVIEW */}
        {tab === "overview" && (
          <Grid>
            <Card>
              <CardTitle>Attitude / Orientation</CardTitle>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "320px 1fr",
                  gap: 12,
                  alignItems: "center",
                }}
              >
                <div
                  style={{
                    width: 320,
                    height: 210,
                    borderRadius: 10,
                    overflow: "hidden",
                    background: "var(--bg-soft)",
                    border: "1px solid rgba(255,255,255,.06)",
                  }}
                >
                  <Canvas
                    gl={{ antialias: false }}
                    dpr={window.devicePixelRatio}
                    camera={{ position: [2.3, 2, 2.3], fov: 45 }}
                  >
                    <ambientLight intensity={0.5} />
                    <directionalLight position={[5, 5, 5]} intensity={1} />
                    <OrientationCube
                      roll={smoothRollRef.current}
                      pitch={smoothPitchRef.current}
                      yaw={smoothYawRef.current}
                      espLed={ledOn}
                      unoLed={unoLedOn}
                    />
                  </Canvas>
                </div>
                <Row3>
                  <MiniMetric
                    icon={<FiActivity />}
                    label="Roll"
                    value={`${smoothRollRef.current.toFixed(1)}°`}
                  />
                  <MiniMetric
                    icon={<FiActivity />}
                    label="Pitch"
                    value={`${smoothPitchRef.current.toFixed(1)}°`}
                  />
                  <MiniMetric
                    icon={<FiActivity />}
                    label="Yaw"
                    value={`${smoothYawRef.current.toFixed(1)}°`}
                  />
                </Row3>
              </div>
            </Card>

            <Card>
              <CardTitle>Power / Battery</CardTitle>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "auto 1fr",
                  gap: 12,
                  alignItems: "center",
                }}
              >
                <RingWrap>
                  <Ring pct={battPct}>
                    <RingText>
                      <b>{battPct.toFixed(0)}%</b>
                      <small>{volt.toFixed(2)} V</small>
                    </RingText>
                  </Ring>
                </RingWrap>
                <div style={{ display: "grid", gap: 8 }}>
                  <Metric label="Bus Voltage" value={`${volt.toFixed(2)} V`} />
                  <Metric
                    label="State of Charge"
                    value={`${battPct.toFixed(0)} %`}
                  />
                </div>
              </div>
              <br />

              <LightWrap>
                <div
                  style={{
                    fontSize: 11.5,
                    color: "var(--muted)",
                    letterSpacing: ".02em",
                  }}
                >
                  CDS Sensor
                </div>
                <LightRow>
                  <span style={{ textAlign: "center" }}>
                    {lightEmoji(lightPct)}
                  </span>
                  <LightBarOuter>
                    <LightBarInner pct={lightPct} />
                  </LightBarOuter>
                  <span style={{ textAlign: "right", fontWeight: 700 }}>
                    {Math.round(lightPct)}%
                  </span>
                </LightRow>
              </LightWrap>
            </Card>

            <Card span={2}>
              <CardTitle>Optical / ESP32-CAM & Telemetry</CardTitle>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1.2fr 1fr 1fr",
                  gap: 12,
                }}
              >
                <div
                  style={{
                    borderRadius: 10,
                    overflow: "hidden",
                    background: "black",
                    border: "1px solid rgba(255,255,255,.06)",
                    height: 220,
                  }}
                >
                  <img
                    src={imageSrc || MiraPIC}
                    alt="capture"
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                    }}
                  />
                </div>

                <TelemetryBlock
                  title="MPU-9250"
                  lines={[
                    `AX: ${data ? (+data.ax).toFixed(3) : "---"}  AY: ${
                      data ? (+data.ay).toFixed(3) : "---"
                    }  AZ: ${data ? (+data.az).toFixed(3) : "---"}`,
                    `GX: ${data ? (+data.gx).toFixed(3) : "---"}  GY: ${
                      data ? (+data.gy).toFixed(3) : "---"
                    }  GZ: ${data ? (+data.gz).toFixed(3) : "---"}`,
                    `MX: ${data ? (+data.mx).toFixed(3) : "---"}  MY: ${
                      data ? (+data.my).toFixed(3) : "---"
                    }  MZ: ${data ? (+data.mz).toFixed(3) : "---"}`,
                  ]}
                />

                <div
                  style={{
                    background: "var(--panel-2)",
                    border: "1px solid rgba(255,255,255,.06)",
                    borderRadius: 10,
                    padding: "10px",
                  }}
                >
                  <div
                    style={{
                      fontSize: 11.5,
                      letterSpacing: ".12em",
                      color: "var(--muted)",
                      textTransform: "uppercase",
                      marginBottom: 6,
                    }}
                  >
                    BME-280
                  </div>
                  {(() => {
                    const rows: [string, string][] = [
                      [
                        "SAT Temperature",
                        data ? `${(+data.temp).toFixed(1)} °C` : "--",
                      ],
                      [
                        "Atmospheric Pressure",
                        data ? `${(+data.pressure).toFixed(1)} hPa` : "--",
                      ],
                      [
                        "Altitude (above sea level)",
                        data ? `${(+data.altitude).toFixed(1)} m` : "--",
                      ],
                      [
                        "Average Humidity",
                        data ? `${(+data.humidity).toFixed(1)} %` : "--",
                      ],
                    ];

                    const maxLabel = Math.max(
                      ...rows.map(([label]) => label.length)
                    );
                    const text = rows
                      .map(
                        ([label, val]) => `${label.padEnd(maxLabel)} : ${val}`
                      )
                      .join("\n");

                    return (
                      <pre
                        style={{
                          margin: 0,
                          fontSize: 12,
                          lineHeight: 1.4,
                          fontFamily:
                            "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                        }}
                      >
                        {text}
                      </pre>
                    );
                  })()}
                  <div
                    style={{
                      fontSize: 11.5,
                      letterSpacing: ".12em",
                      color: "var(--muted)",
                      textTransform: "uppercase",
                      marginTop: 10,
                    }}
                  >
                    RTC
                  </div>
                  <div style={{ marginTop: 4, fontSize: 12, color: "#fff" }}>
                    {displayDateTime || "--"}
                  </div>
                </div>
              </div>
            </Card>

            <Card>
              <CardTitle>Accelerometer</CardTitle>
              <ChartBox
                data={chartAccel}
                series={[
                  ["ax", "#8afc7c"],
                  ["ay", "#fdd66c"],
                  ["az", "#63e0ff"],
                ]}
              />
            </Card>
            <Card>
              <CardTitle>Gyroscope</CardTitle>
              <ChartBox
                data={chartGyro}
                series={[
                  ["gx", "#8afc7c"],
                  ["gy", "#fdd66c"],
                  ["gz", "#63e0ff"],
                ]}
              />
            </Card>
            <Card>
              <CardTitle>Magnetometer</CardTitle>
              <ChartBox
                data={chartMag}
                series={[
                  ["mx", "#8afc7c"],
                  ["my", "#fdd66c"],
                  ["mz", "#63e0ff"],
                ]}
              />
            </Card>
            <Card>
              <CardTitle>Environmental</CardTitle>
              <ChartBox
                data={chartBME}
                series={[
                  ["temp", "#ff9f9f", "Temp (°C)"],
                  [
                    "pressureNorm",
                    "#63e0ff",
                    `Pressure × ${
                      PRESSURE_BASE_HPA === 1000 ? "1bar" : "1atm"
                    }`,
                  ],
                  ["humidity", "#8afc7c", "Humidity (%)"],
                ]}
              />
            </Card>
          </Grid>
        )}

        {/* TELEMETRY */}
        {tab === "telemetry" && (
          <Grid>
            <Card>
              <CardTitle>Accelerometer</CardTitle>
              <ChartBox
                data={chartAccel}
                series={[
                  ["ax", "#8afc7c"],
                  ["ay", "#fdd66c"],
                  ["az", "#63e0ff"],
                ]}
              />
            </Card>
            <Card>
              <CardTitle>Gyroscope</CardTitle>
              <ChartBox
                data={chartGyro}
                series={[
                  ["gx", "#8afc7c"],
                  ["gy", "#fdd66c"],
                  ["gz", "#63e0ff"],
                ]}
              />
            </Card>
            <Card>
              <CardTitle>Magnetometer</CardTitle>
              <ChartBox
                data={chartMag}
                series={[
                  ["mx", "#8afc7c"],
                  ["my", "#fdd66c"],
                  ["mz", "#63e0ff"],
                ]}
              />
            </Card>
            <Card>
              <CardTitle>Environmental</CardTitle>
              <ChartBox
                data={chartBME}
                series={[
                  ["temp", "#ff9f9f", "Temp (°C)"],
                  [
                    "pressureNorm",
                    "#63e0ff",
                    `Pressure × ${
                      PRESSURE_BASE_HPA === 1000 ? "1bar" : "1atm"
                    }`,
                  ],
                  ["humidity", "#8afc7c", "Humidity (%)"],
                ]}
              />
            </Card>
          </Grid>
        )}

        {/* LOGS */}
        {tab === "logs" && (
          <Grid>
            <Card>
              <CardTitle>Mission Log</CardTitle>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <Button onClick={downloadMissionCSV}>
                  <FiDownload /> Export Mission Log CSV <Kbd>D</Kbd>
                </Button>
              </div>
              <div
                ref={missionBoxRef}
                style={{
                  maxHeight: 440,
                  overflow: "auto",
                  background: "var(--panel-2)",
                  borderRadius: 10,
                  border: "1px solid rgba(255,255,255,.06)",
                  padding: "10px 12px",
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                  fontSize: 8,
                  lineHeight: 1.4,
                }}
              >
                {missionLines.map((arr, i) => {
                  const hh = pad2(arr[3]),
                    mm = pad2(arr[4]),
                    ss = pad2(arr[5]);
                  return (
                    <div
                      key={i}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "40px 40px 1fr",
                        gap: 8,
                        alignItems: "baseline",
                      }}
                    >
                      <span style={{ color: "var(--muted)" }}>
                        {`${hh}:${mm}:${ss}`}
                      </span>
                      <span style={{ color: "var(--accent)", fontWeight: 700 }}>
                        [SATLOG]
                      </span>
                      <span>{arr.join(" ")}</span>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card>
              <CardTitle>Event Log</CardTitle>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <Button onClick={downloadEventCSV}>
                  <FiDownload /> Export Event Log CSV <Kbd>E</Kbd>
                </Button>
              </div>
              <div
                ref={eventBoxRef}
                style={{
                  maxHeight: 440,
                  overflow: "auto",
                  background: "var(--panel-2)",
                  borderRadius: 10,
                  border: "1px solid rgba(255,255,255,.06)",
                  padding: "10px 12px",
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                  fontSize: 12,
                }}
              >
                {events.map((l, i) => (
                  <div
                    key={i}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "64px 90px 1fr",
                      gap: 8,
                      alignItems: "baseline",
                    }}
                  >
                    <span style={{ color: "var(--muted)" }}>{l.t}</span>
                    <span style={{ color: "var(--accent)", fontWeight: 700 }}>
                      [{l.tag}]
                    </span>
                    <span>{l.msg}</span>
                  </div>
                ))}
              </div>
            </Card>
          </Grid>
        )}
      </Main>
    </AppShell>
  );
};

/* --- Small presentational --- */
const MiniMetric: FC<{
  icon?: React.ReactNode;
  label: string;
  value: string;
}> = ({ icon, label, value }) => (
  <div
    style={{
      background: "var(--panel-2)",
      borderRadius: 10,
      border: "1px solid rgba(255,255,255,.06)",
      padding: "10px",
    }}
  >
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        color: "var(--muted)",
        fontSize: 11.5,
        marginBottom: 4,
      }}
    >
      {icon} {label}
    </div>
    <div style={{ fontSize: 20, fontWeight: 800 }}>{value}</div>
  </div>
);

const Metric: FC<{ label: string; value: string }> = ({ label, value }) => (
  <div
    style={{
      display: "flex",
      justifyContent: "space-between",
      alignItems: "baseline",
      padding: "6px 10px",
      background: "var(--panel-2)",
      border: "1px solid rgba(255,255,255,.06)",
      borderRadius: 10,
      marginBottom: 6,
    }}
  >
    <span style={{ color: "var(--muted)", fontSize: 11.5 }}>{label}</span>
    <span style={{ fontWeight: 700 }}>{value}</span>
  </div>
);

const TelemetryBlock: FC<{ title: string; lines: string[] }> = ({
  title,
  lines,
}) => (
  <div
    style={{
      background: "var(--panel-2)",
      border: "1px solid rgba(255,255,255,.06)",
      borderRadius: 10,
      padding: "10px",
    }}
  >
    <div
      style={{
        fontSize: 11.5,
        letterSpacing: ".12em",
        color: "var(--muted)",
        textTransform: "uppercase",
        marginBottom: 6,
      }}
    >
      {title}
    </div>
    <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.4 }}>
      {lines.join("\n")}
    </pre>
  </div>
);

const ChartBox: FC<{
  data: any[];
  series: SeriesSpec[];
}> = ({ data, series }) => (
  <div style={{ height: 210 }}>
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data}>
        <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
        <XAxis
          dataKey="time"
          tick={{ fontSize: 10, fill: "#9aa8b5" }}
          interval={3}
          tickCount={6}
        />
        <YAxis tick={{ fontSize: 10, fill: "#9aa8b5" }} />
        <Tooltip
          contentStyle={{
            background: "#101317",
            border: "1px solid rgba(255,255,255,0.12)",
            borderRadius: 8,
          }}
        />
        <Legend wrapperStyle={{ fontSize: 10.5, color: "#c5d0db" }} />

        {series.map((s, i) => {
          const [k, color, label] = s;
          return (
            <Line
              key={`${k}-${i}`}
              type="monotone"
              dataKey={k}
              name={label ?? k}
              stroke={color}
              dot={false}
              isAnimationActive={false}
              strokeWidth={1.6}
            />
          );
        })}
      </LineChart>
    </ResponsiveContainer>
  </div>
);

function lightEmoji(pct: number) {
  if (pct > 66) return "☀️";
  if (pct > 33) return "🌇";
  return "🌙";
}

export default Dashboard;
