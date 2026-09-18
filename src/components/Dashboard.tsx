import { useCallback, useEffect, useState, useRef, useMemo } from "react";
import type { FC, ReactNode } from "react";
import { computeSensorAttitude } from "../lib/sensorAttitude";
import type { Attitude as AbsoluteAttitude } from "../lib/attitude";
import MissionConsole from "./MissionConsole";
import Logo from "../assets/MIRA symbol W.png";
import MiraLogo from "../assets/mira-launchpad.png";
import MiraPIC from "../assets/mira-pic.png";
import { Canvas } from "@react-three/fiber";
import OrientationCube from "./OrientationCube";
import styled, { css, keyframes } from "styled-components";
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
  FiRotateCcw,
} from "react-icons/fi";
import { FaInstagram } from "react-icons/fa";
import ThemeToggle from "./ThemeToggle";
import { useMiraTheme } from "../theme";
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
import {
  lerpAngleDeg,
  normalizeAngle180,
  toFiniteNumber,
  type Attitude,
} from "../lib/attitude";
import {
  useMiraTelemetry,
  type CalibrationStatus,
  type MiraTelemetryFrame,
  type TelemetryConnectionState,
} from "../hooks/useMiraTelemetry";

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
type Tone = "ok" | "warn" | "danger" | "accent";
type SeriesSpec =
  | [key: string, color: string]
  | [key: string, color: string, label: string];
interface DashboardProps {
  demoMode?: boolean;
  onDisconnect?: () => void;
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
  battRaw: number;
  lightRaw: number;
  voltage: number;
  batteryPct: number;
}
type RawData = MiraTelemetryFrame;
interface RPY {
  time: number;
  roll: number;
  pitch: number;
  yaw: number;
}

// let prevRoll = 0,
//   prevPitch = 0,
//   prevYaw = 0;

// const MED_N = 5;
// const EMA_A = 0.15;
// const DEAD_BAND = 0.4;

/* ---------------- Background Motion ---------------- */
const driftA = keyframes`
  0%   { transform: translate3d(-4%, -3%, 0) scale(1); }
  25%  { transform: translate3d(3%, -1%, 0) scale(1.04); }
  50%  { transform: translate3d(6%, 3%, 0) scale(1.08); }
  75%  { transform: translate3d(-2%, 4%, 0) scale(1.03); }
  100% { transform: translate3d(-4%, -3%, 0) scale(1); }
`;

const driftB = keyframes`
  0%   { transform: translate3d(6%, 2%, 0) scale(1.08); }
  25%  { transform: translate3d(2%, -4%, 0) scale(1.02); }
  50%  { transform: translate3d(-4%, -2%, 0) scale(1.06); }
  75%  { transform: translate3d(-1%, 4%, 0) scale(1.1); }
  100% { transform: translate3d(6%, 2%, 0) scale(1.08); }
`;

const breathe = keyframes`
  0%   { opacity: 0.22; }
  50%  { opacity: 0.36; }
  100% { opacity: 0.22; }
`;

const shimmer = keyframes`
  0%   { opacity: 0.18; }
  50%  { opacity: 0.28; }
  100% { opacity: 0.18; }
`;

/* ---------------- Shared Glass ---------------- */
const glass = css`
  position: relative;
  overflow: hidden;
  backdrop-filter: blur(24px) saturate(150%);
  -webkit-backdrop-filter: blur(24px) saturate(150%);
  background: var(--glass-bg);
  border: 1px solid var(--glass-border);
  box-shadow: var(--glass-shadow);

  &::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
    background: var(--glass-sheen);
  }
`;

const panelInset = css`
  background: var(--panel-inset-bg);
  border: 1px solid var(--panel-border);
  box-shadow: var(--panel-shadow);
  backdrop-filter: blur(18px) saturate(135%);
  -webkit-backdrop-filter: blur(18px) saturate(135%);
`;

/* ---------------- App Shell ---------------- */
const AppShell = styled.div`
  --bg: #050608;
  --bg-soft: rgba(10, 13, 18, 0.72);
  --panel: rgba(16, 20, 28, 0.34);
  --panel-2: rgba(16, 20, 28, 0.24);
  --text: #e8eef6;
  --muted: #9ab0c2;
  --accent: #fff77a;
  --accentEdge: #fffba9;
  --grid: rgba(255, 255, 255, 0);
  --glass-bg: linear-gradient(
      180deg,
      rgba(139, 139, 139, 0.065) 0%,
      rgba(255, 255, 255, 0.045) 100%
    ),
    linear-gradient(
      180deg,
      rgba(18, 20, 28, 0.72) 0%,
      rgba(10, 12, 18, 0.58) 100%
    );
  --glass-border: rgba(255, 255, 255, 0.1);
  --glass-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08),
    inset 0 -1px 0 rgba(255, 255, 255, 0.02),
    0 18px 40px rgba(0, 0, 0, 0.26), 0 6px 18px rgba(0, 0, 0, 0.2);
  --glass-sheen: linear-gradient(
    180deg,
    rgba(255, 255, 255, 0.09) 0%,
    rgba(255, 255, 255, 0.025) 24%,
    transparent 50%,
    rgba(255, 255, 255, 0.015) 100%
  );
  --panel-inset-bg: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.05) 0%,
      rgba(255, 255, 255, 0.018) 100%
    ),
    rgba(7, 9, 13, 0.32);
  --panel-border: rgba(255, 255, 255, 0.08);
  --panel-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05),
    0 8px 24px rgba(0, 0, 0, 0.14);
  --card-border: rgba(255, 255, 255, 0.08);
  --card-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04),
    0 10px 30px rgba(0, 0, 0, 0.18);
  --button-neutral-bg: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.08) 0%,
      rgba(255, 255, 255, 0.03) 100%
    ),
    rgba(12, 15, 20, 0.44);
  --nav-neutral-bg: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.08) 0%,
      rgba(255, 255, 255, 0.03) 100%
    ),
    rgba(12, 15, 20, 0.42);
  --neutral-border: rgba(255, 255, 255, 0.08);
  --muted-surface: rgba(255, 255, 255, 0.06);
  --tooltip-bg: linear-gradient(
    180deg,
    rgba(20, 24, 32, 0.92),
    rgba(12, 15, 20, 0.86)
  );
  --tooltip-border: rgba(255, 255, 255, 0.1);
  --tooltip-text: #eef3fb;
  --chart-grid: rgba(255, 255, 255, 0.07);
  --chart-axis: rgba(255, 255, 255, 0.08);
  --chart-tick: rgba(212, 222, 236, 0.66);
  --chart-legend: #d5dfec;
  --theme-toggle-bg: var(--button-neutral-bg);
  --theme-toggle-border: var(--neutral-border);
  --theme-toggle-hover-border: rgba(255, 255, 255, 0.22);
  --theme-toggle-text: var(--text);
  --theme-toggle-shadow: 0 8px 22px rgba(0, 0, 0, 0.16);

  display: grid;
  grid-template-columns: 192px minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  height: 100dvh;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  background:
    radial-gradient(
      900px 600px at 56% 40%,
      rgba(242, 72, 34, 0.07),
      transparent 36%
    ),
    radial-gradient(
      900px 600px at 42% 58%,
      rgba(0, 112, 243, 0.07),
      transparent 36%
    ),
    radial-gradient(
      circle at 50% 48%,
      rgba(18, 20, 28, 0.95) 0%,
      rgba(7, 8, 12, 0.98) 42%,
      rgba(2, 3, 5, 1) 78%
    ),
    linear-gradient(180deg, #050608 0%, #030406 100%);
  color: var(--text);
  font-family:
    ui-sans-serif,
    system-ui,
    -apple-system,
    Segoe UI,
    Roboto,
    "Noto Sans KR",
    "Helvetica Neue",
    Arial,
    "Noto Sans",
    sans-serif;

  html[data-theme="light"] & {
    --bg: #c9d7e5;
    --bg-soft: rgba(238, 244, 250, 0.76);
    --panel: rgba(255, 255, 255, 0.66);
    --panel-2: rgba(244, 248, 253, 0.74);
    --text: #172232;
    --muted: #5d6f86;
    --accent: #e26722;
    --accentEdge: #0c6fca;
    --grid: rgba(28, 40, 58, 0.035);
    --glass-bg: linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.84) 0%,
        rgba(232, 240, 248, 0.68) 100%
      ),
      rgba(235, 243, 250, 0.62);
    --glass-border: rgba(24, 34, 49, 0.1);
    --glass-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.84),
      0 18px 42px rgba(24, 34, 49, 0.1), 0 6px 18px rgba(24, 34, 49, 0.055);
    --glass-sheen: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.72) 0%,
      rgba(255, 255, 255, 0.2) 24%,
      transparent 52%,
      rgba(12, 23, 38, 0.012) 100%
    );
    --panel-inset-bg: linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.72) 0%,
        rgba(239, 245, 252, 0.58) 100%
      ),
      rgba(255, 255, 255, 0.52);
    --panel-border: rgba(24, 34, 49, 0.09);
    --panel-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.78),
      0 8px 24px rgba(24, 34, 49, 0.06);
    --card-border: rgba(24, 34, 49, 0.1);
    --card-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.78),
      0 14px 34px rgba(24, 34, 49, 0.075);
    --button-neutral-bg: linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.82) 0%,
        rgba(221, 232, 242, 0.66) 100%
      ),
      rgba(236, 244, 251, 0.62);
    --nav-neutral-bg: linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.78) 0%,
        rgba(221, 232, 242, 0.62) 100%
      ),
      rgba(236, 244, 251, 0.5);
    --neutral-border: rgba(24, 34, 49, 0.1);
    --muted-surface: rgba(24, 34, 49, 0.055);
    --tooltip-bg: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.96),
      rgba(239, 245, 252, 0.92)
    );
    --tooltip-border: rgba(24, 34, 49, 0.12);
    --tooltip-text: #172232;
    --chart-grid: rgba(24, 34, 49, 0.18);
    --chart-axis: rgba(24, 34, 49, 0.28);
    --chart-tick: rgba(36, 50, 68, 0.82);
    --chart-legend: #33445b;
    --theme-toggle-bg: var(--button-neutral-bg);
    --theme-toggle-border: var(--neutral-border);
    --theme-toggle-hover-border: rgba(24, 34, 49, 0.24);
    --theme-toggle-text: var(--text);
    --theme-toggle-bg: linear-gradient(
        180deg,
        rgba(232, 240, 248, 0.74),
        rgba(209, 222, 236, 0.54)
      ),
      rgba(211, 225, 238, 0.46);
    --theme-toggle-border: rgba(54, 70, 91, 0.12);
    --theme-toggle-shadow: 0 4px 12px rgba(42, 58, 78, 0.05);
    background:
      radial-gradient(
        900px 600px at 56% 40%,
        rgba(242, 72, 34, 0.08),
        transparent 36%
      ),
      radial-gradient(
        900px 600px at 42% 58%,
        rgba(0, 112, 243, 0.08),
        transparent 36%
      ),
      radial-gradient(
        circle at 50% 48%,
        rgba(202, 216, 230, 0.95) 0%,
        rgba(202, 216, 230, 0.96) 44%,
        rgba(194, 209, 224, 1) 80%
      ),
      linear-gradient(180deg, #cbd9e6 0%, #c4d2e0 100%);
  }

  @media (min-width: 1800px) {
    grid-template-columns: 220px minmax(0, 1fr);
  }

  @media (max-width: 1100px) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto 1fr;
    height: auto;
    min-height: 100dvh;
    overflow: auto;
  }
`;

const DashboardBackdrop = styled.div`
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  z-index: 0;
`;

const BaseDark = styled.div`
  position: absolute;
  inset: 0;
  background:
    radial-gradient(
      circle at 50% 48%,
      rgba(18, 20, 28, 0.95) 0%,
      rgba(7, 8, 12, 0.98) 42%,
      rgba(2, 3, 5, 1) 78%
    ),
    linear-gradient(180deg, #050608 0%, #030406 100%);

  html[data-theme="light"] & {
    background:
      radial-gradient(
        circle at 50% 48%,
        rgba(202, 216, 230, 0.95) 0%,
        rgba(202, 216, 230, 0.96) 44%,
        rgba(194, 209, 224, 1) 80%
      ),
      linear-gradient(180deg, #cbd9e6 0%, #c4d2e0 100%);
  }
`;

const GlowOne = styled.div`
  position: absolute;
  inset: -14%;
  background: radial-gradient(
    circle at 56% 44%,
    rgba(242, 72, 34, 0.11) 0%,
    rgba(242, 72, 34, 0.045) 16%,
    transparent 34%
  );
  filter: blur(82px);
  mix-blend-mode: screen;
  animation:
    ${driftA} 34s ease-in-out infinite,
    ${breathe} 10s ease-in-out infinite;

  html[data-theme="light"] & {
    background: radial-gradient(
      circle at 56% 44%,
      rgba(242, 72, 34, 0.16) 0%,
      rgba(242, 72, 34, 0.065) 16%,
      transparent 34%
    );
    mix-blend-mode: multiply;
  }
`;

const GlowTwo = styled.div`
  position: absolute;
  inset: -16%;
  background: radial-gradient(
    circle at 44% 56%,
    rgba(76, 141, 255, 0.11) 0%,
    rgba(76, 141, 255, 0.045) 16%,
    transparent 34%
  );
  filter: blur(88px);
  mix-blend-mode: screen;
  animation:
    ${driftB} 42s ease-in-out infinite,
    ${breathe} 14s ease-in-out infinite;

  html[data-theme="light"] & {
    background: radial-gradient(
      circle at 44% 56%,
      rgba(0, 112, 243, 0.14) 0%,
      rgba(0, 112, 243, 0.058) 16%,
      transparent 34%
    );
    mix-blend-mode: multiply;
  }
`;

const GlowThree = styled.div`
  position: absolute;
  inset: -10%;
  background: radial-gradient(
    circle at 50% 50%,
    rgba(255, 255, 255, 0.028) 0%,
    rgba(255, 255, 255, 0.01) 12%,
    transparent 30%
  );
  filter: blur(110px);
  mix-blend-mode: screen;
  animation: ${shimmer} 12s ease-in-out infinite;

  html[data-theme="light"] & {
    opacity: 0;
  }
`;

const GridLayer = styled.div`
  position: absolute;
  inset: 0;
  opacity: 0.3;
  background-image:
    repeating-linear-gradient(
      to right,
      rgba(255, 255, 255, 0.08) 0,
      rgba(255, 255, 255, 0.08) 1px,
      transparent 1px,
      transparent 110px
    ),
    repeating-linear-gradient(
      to bottom,
      rgba(255, 255, 255, 0.08) 0,
      rgba(255, 255, 255, 0.08) 1px,
      transparent 1px,
      transparent 110px
    );

  html[data-theme="light"] & {
    opacity: 0.42;
    background-image:
      repeating-linear-gradient(
        to right,
        rgba(24, 34, 49, 0.1) 0,
        rgba(24, 34, 49, 0.1) 1px,
        transparent 1px,
        transparent 110px
      ),
      repeating-linear-gradient(
        to bottom,
        rgba(24, 34, 49, 0.1) 0,
        rgba(24, 34, 49, 0.1) 1px,
        transparent 1px,
        transparent 110px
      );
  }
`;

const GridLayerFine = styled.div`
  position: absolute;
  inset: 0;
  opacity: 0.22;
  background-image:
    repeating-linear-gradient(
      to right,
      rgba(255, 255, 255, 0.05) 0,
      rgba(255, 255, 255, 0.05) 1px,
      transparent 1px,
      transparent 12px
    ),
    repeating-linear-gradient(
      to bottom,
      rgba(255, 255, 255, 0.05) 0,
      rgba(255, 255, 255, 0.05) 1px,
      transparent 1px,
      transparent 12px
    );

  html[data-theme="light"] & {
    opacity: 0.28;
    background-image:
      repeating-linear-gradient(
        to right,
        rgba(24, 34, 49, 0.055) 0,
        rgba(24, 34, 49, 0.055) 1px,
        transparent 1px,
        transparent 12px
      ),
      repeating-linear-gradient(
        to bottom,
        rgba(24, 34, 49, 0.055) 0,
        rgba(24, 34, 49, 0.055) 1px,
        transparent 1px,
        transparent 12px
      );
  }
`;

const CenterBloom = styled.div`
  position: absolute;
  inset: 0;
  background:
    radial-gradient(
      circle at 50% 50%,
      rgba(255, 255, 255, 0.02) 0%,
      rgba(255, 255, 255, 0.006) 10%,
      transparent 24%
    ),
    radial-gradient(
      circle at 56% 44%,
      rgba(242, 72, 34, 0.07) 0%,
      transparent 22%
    ),
    radial-gradient(
      circle at 44% 56%,
      rgba(76, 141, 255, 0.07) 0%,
      transparent 22%
    );
  mix-blend-mode: screen;

  html[data-theme="light"] & {
    background: none;
  }
`;

const NoiseLayer = styled.div`
  position: absolute;
  inset: 0;
  opacity: 0.024;
  background-image: radial-gradient(
    rgba(255, 255, 255, 0.5) 0.45px,
    transparent 0.45px
  );
  background-size: 4px 4px;
  mix-blend-mode: soft-light;

  html[data-theme="light"] & {
    opacity: 0.038;
    background-image: radial-gradient(
      rgba(24, 34, 49, 0.55) 0.45px,
      transparent 0.45px
    );
    mix-blend-mode: multiply;
  }
`;

const Vignette = styled.div`
  position: absolute;
  inset: 0;
  background: radial-gradient(
    circle at center,
    transparent 0%,
    transparent 18%,
    rgba(0, 0, 0, 0.16) 42%,
    rgba(0, 0, 0, 0.42) 72%,
    rgba(0, 0, 0, 0.84) 100%
  );

  html[data-theme="light"] & {
    background: radial-gradient(
      circle at center,
      transparent 0%,
      transparent 30%,
      rgba(105, 122, 145, 0.1) 70%,
      rgba(105, 122, 145, 0.2) 100%
    );
  }
`;

/* ---------------- Header / Sidebar / Main ---------------- */
const Header = styled.header`
  ${glass};
  z-index: 3;
  grid-column: 1 / span 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 68px;
  margin: 14px 14px 0;
  padding: 0 18px;
  border-radius: 24px;

  html[data-theme="light"] & {
    background: rgba(202, 216, 230, 0.18);
    border-color: rgba(61, 78, 101, 0.08);
    box-shadow: none;
    backdrop-filter: blur(10px) saturate(112%);
    -webkit-backdrop-filter: blur(10px) saturate(112%);

    &::before {
      opacity: 0;
    }
  }

  @media (max-width: 1100px) {
    grid-column: 1;
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
    padding: 14px 16px;
    min-height: auto;
  }

  @media (max-width: 560px) {
    margin: 8px 8px 0;
    padding: 12px;
    border-radius: 18px;
  }
`;

const Brand = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;

  & img {
    height: 30px;
    width: auto;
    filter: drop-shadow(0 0 18px rgba(255, 255, 255, 0.08));

    html[data-theme="light"] & {
      filter: drop-shadow(0 10px 20px rgba(24, 34, 49, 0.08)) invert(1);
    }
  }

  & h1 {
    margin: 0;
    font-size: 11px;
    letter-spacing: 0.16em;
    color: var(--muted);
    white-space: normal;
    overflow-wrap: anywhere;
  }

  & h1 strong {
    color: var(--text);
    font-size: 18px;
    letter-spacing: 0.04em;
    font-weight: 700;
  }

  @media (max-width: 560px) {
    gap: 10px;

    & img {
      height: 26px;
    }

    & h1 {
      font-size: 9.5px;
      letter-spacing: 0.1em;
    }

    & h1 strong {
      display: block;
      font-size: 15px;
      line-height: 1.15;
    }
  }
`;

const StatusBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
  min-width: 0;

  @media (max-width: 1100px) {
    justify-content: flex-start;
  }

  @media (max-width: 560px) {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;

    & > button:first-child {
      justify-self: start;
    }
  }

  @media (max-width: 380px) {
    grid-template-columns: 1fr;
  }
`;

const CalibrationBanner = styled.div`
  position: fixed;
  top: 92px;
  left: 260px;
  right: 14px;
  z-index: 5;
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  border-radius: 16px;
  color: #ffe6bd;
  background:
    linear-gradient(180deg, rgba(255, 184, 107, 0.13), rgba(255, 184, 107, 0.06)),
    rgba(8, 10, 14, 0.76);
  border: 1px solid rgba(255, 184, 107, 0.2);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
  box-shadow: 0 16px 38px rgba(0, 0, 0, 0.24);
  font-size: 12px;
  font-weight: 650;
  letter-spacing: 0.02em;

  @media (max-width: 1100px) {
    left: 14px;
    top: auto;
    bottom: 14px;
    right: 14px;
    min-height: auto;
    padding: 12px 14px;
  }

  html[data-theme="light"] & {
    color: #7a510d;
    background:
      linear-gradient(
        180deg,
        rgba(255, 184, 107, 0.22),
        rgba(255, 184, 107, 0.1)
      ),
      rgba(255, 255, 255, 0.78);
    border-color: rgba(154, 103, 14, 0.18);
    box-shadow: 0 16px 38px rgba(24, 34, 49, 0.08);
  }
`;

const Pill = styled.div<{
  tone?: "ok" | "warn" | "danger" | "accent";
  fixedW?: number;
}>`
  ${panelInset};
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 36px;
  padding: 0 12px;
  border-radius: 999px;
  white-space: nowrap;
  width: ${({ fixedW }) => (fixedW ? `${fixedW}px` : "auto")};
  max-width: 100%;
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: ${({ tone }) =>
    tone === "ok"
      ? "#cbf7dc"
      : tone === "warn"
        ? "#ffe0b8"
        : tone === "danger"
          ? "#ffb8c2"
          : "var(--text)"};

  html[data-theme="light"] & {
    color: ${({ tone }) =>
      tone === "ok"
        ? "#136b39"
        : tone === "warn"
          ? "#8a5409"
          : tone === "danger"
            ? "#9d2435"
            : "var(--text)"};
    background:
      linear-gradient(
        180deg,
        rgba(232, 240, 248, 0.72),
        rgba(209, 222, 236, 0.52)
      ),
      rgba(211, 225, 238, 0.48);
    border-color: rgba(54, 70, 91, 0.12);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.52),
      0 4px 12px rgba(42, 58, 78, 0.05);

    &::before {
      opacity: 0.18;
    }
  }

  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.05),
    0 8px 22px rgba(0, 0, 0, 0.16),
    ${({ tone }) =>
      tone === "ok"
        ? "0 0 0 1px rgba(126,231,135,.12)"
        : tone === "warn"
          ? "0 0 0 1px rgba(255,184,107,.12)"
          : tone === "danger"
            ? "0 0 0 1px rgba(255,107,107,.12)"
            : "0 0 0 1px rgba(255,255,255,.05)"};

  overflow: hidden;
  text-overflow: ellipsis;

  @media (max-width: 560px) {
    width: 100%;
    min-height: 34px;
    padding: 0 10px;
    font-size: 9.5px;
  }
`;

const Sidebar = styled.aside`
  grid-row: 2;
  background: transparent;
  border-right: none;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: center;
  padding: 12px 10px;
  min-height: 0;
  overflow: auto;

  @media (max-width: 1100px) {
    grid-row: 2;
    margin: 14px;
    padding: 0;
    overflow: visible;
  }

  @media (max-width: 560px) {
    margin: 8px;
  }
`;

const SideTop = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;

  @media (max-width: 1100px) {
    display: grid;
    grid-template-columns: minmax(160px, 220px) minmax(0, 1fr);
    align-items: stretch;
  }

  @media (max-width: 720px) {
    grid-template-columns: 1fr;
  }
`;

const MissionLogoWrap = styled.div`
  ${panelInset};
  width: 100%;
  box-sizing: border-box;
  min-height: 92px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 22px;
  padding: 8px;
  margin: 0;

  img {
    width: 170px;
    max-width: 82%;
    height: auto;
    object-fit: contain;
    filter: drop-shadow(0 0 18px rgba(255, 255, 255, 0.06));

    html[data-theme="light"] & {
      filter: drop-shadow(0 10px 22px rgba(24, 34, 49, 0.08));
    }
  }

  @media (max-width: 1100px) {
    min-height: 78px;
  }

  @media (max-width: 560px) {
    min-height: 64px;
    border-radius: 18px;

    img {
      width: 150px;
    }
  }
`;

const Nav = styled.nav`
  width: 100%;
  display: grid;
  gap: 8px;

  @media (max-width: 1100px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  @media (max-width: 720px) {
    grid-template-columns: 1fr;
  }
`;

const NavBtn = styled.button<{ active?: boolean }>`
  ${glass};
  width: 100%;
  box-sizing: border-box;
  min-height: 46px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 14px;
  border-radius: 16px;
  color: var(--text);
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
  transition:
    transform 0.18s ease,
    filter 0.18s ease,
    border-color 0.18s ease,
    background 0.18s ease;

  background: ${({ active }) =>
    active
      ? `
      linear-gradient(
        180deg,
        rgba(255,255,255,0.16) 0%,
        rgba(255,255,255,0.08) 100%
      ),
      linear-gradient(
        135deg,
        rgba(76,141,255,0.18) 0%,
        rgba(242,72,34,0.1) 100%
      )
    `
      : `
      var(--nav-neutral-bg)
    `};

  border-color: ${({ active }) =>
    active ? "rgba(76,141,255,0.24)" : "var(--neutral-border)"};

  &:hover {
    transform: translateY(-1px);
    filter: brightness(1.04);
  }

  &:active {
    transform: translateY(0);
  }

  @media (max-width: 560px) {
    min-height: 42px;
    padding: 0 12px;
    border-radius: 14px;
    font-size: 12px;
  }
`;

const Main = styled.main`
  grid-row: 2;
  display: flex;
  flex-direction: column;
  background:
    repeating-linear-gradient(
      0deg,
      transparent,
      transparent 28px,
      var(--grid) 29px,
      transparent 30px
    ),
    transparent;
  padding: 12px;
  min-height: 0;
  overflow: auto;

  & > * {
    width: 100%;
    margin-inline: auto;
    flex: 1;
    min-height: 0;
  }

  @media (max-width: 1100px) {
    grid-row: 3;
    margin: 0 14px 14px;
    padding: 0;
    overflow: visible;
  }

  @media (max-width: 560px) {
    margin: 0 8px 8px;
  }
`;

const Card = styled.section<{ span?: number }>`
  /* background:
    linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.045),
      rgba(255, 255, 255, 0.012)
    ),
    rgba(14, 18, 24, 0.28); */
  border: 1px solid var(--card-border);
  /* backdrop-filter: blur(16px) saturate(130%); */
  /* -webkit-backdrop-filter: blur(16px) saturate(130%); */
  border-radius: 18px;
  padding: 10px;
  position: relative;
  grid-column: span ${(p) => p.span || 1};
  box-shadow: var(--card-shadow);
  min-height: 0;

  @media (max-width: 1500px), (max-height: 860px) {
    grid-column: span 1;
  }

  @media (max-width: 560px) {
    padding: 8px;
    border-radius: 16px;
  }
`;

const CardTitle = styled.h3`
  margin: 0 0 14px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--muted);
`;

const PanelInset = styled.div`
  ${panelInset};
  border-radius: 20px;
`;

const TerminalBlock = styled(PanelInset)`
  padding: 12px 14px;
  border-radius: 18px;
`;

const Button = styled.button<{
  tone?: "primary" | "ghost";
  align?: "between" | "center";
}>`
  ${glass};
  width: 100%;
  box-sizing: border-box;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 16px;
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text);
  cursor: pointer;
  transition:
    transform 0.18s ease,
    filter 0.18s ease,
    border-color 0.18s ease;

  background: ${({ tone }) =>
    tone === "primary"
      ? `
      linear-gradient(
        180deg,
        rgba(255,255,255,0.18) 0%,
        rgba(255,255,255,0.08) 100%
      ),
      linear-gradient(
        135deg,
        rgba(76,141,255,0.16) 0%,
        rgba(242,72,34,0.08) 100%
      )
    `
      : `
      var(--button-neutral-bg)
    `};

  &:hover {
    transform: translateY(-1px);
    filter: brightness(1.04);
  }

  &:active {
    transform: translateY(0);
  }

  display: flex;
  align-items: center;
  justify-content: ${({ align }) =>
    align === "center" ? "center" : "space-between"};
  gap: 10px;
  text-align: ${({ align }) => (align === "center" ? "center" : "left")};

  @media (max-width: 560px) {
    min-height: 42px;
    padding: 0 12px;
    border-radius: 14px;
    font-size: 12px;
  }
`;

const Kbd = styled.kbd`
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: var(--muted);
  background: var(--muted-surface);
  border: 1px solid var(--neutral-border);
  font-size: 10.5px;
  font-family: inherit;
`;

/* ---------------- Battery / Light ---------------- */
const RingWrap = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;

const Ring = styled.div<{ pct: number }>`
  --size: clamp(104px, 22vw, 132px);
  --thick: 12px;

  width: var(--size);
  height: var(--size);
  border-radius: 50%;
  background:
    radial-gradient(
      farthest-side,
      rgba(0, 0, 0, 0) calc(100% - var(--thick) - 1px),
      rgba(10, 12, 16, 0.84) calc(100% - var(--thick)),
      rgba(10, 12, 16, 0.84) 0
    ),
    conic-gradient(
      rgba(255, 255, 255, 0.94) 0%,
      rgba(76, 141, 255, 0.92) ${(p) => Math.max(3, p.pct) * 0.65}%,
      rgba(242, 72, 34, 0.88) ${(p) => Math.max(3, p.pct)}%,
      rgba(255, 255, 255, 0.09) 0
    );

  display: grid;
  place-items: center;
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.08),
    inset 0 0 28px rgba(255, 255, 255, 0.03),
    0 18px 38px rgba(0, 0, 0, 0.28);
`;

const RingText = styled.div`
  text-align: center;

  & b {
    font-size: 19px;
    letter-spacing: -0.03em;
  }

  & small {
    display: block;
    margin-top: 3px;
    color: var(--muted);
    font-size: 10.5px;
  }
`;

const LightRow = styled.div`
  display: grid;
  grid-template-columns: 20px 1fr 44px;
  gap: 10px;
  align-items: center;
`;

const LightBarOuter = styled.div`
  height: 12px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--muted-surface);
  border: 1px solid var(--neutral-border);
`;

const LightBarInner = styled.div<{ pct: number }>`
  height: 100%;
  width: ${(p) => Math.max(0, Math.min(100, p.pct))}%;
  border-radius: inherit;
  background: linear-gradient(
    90deg,
    rgba(76, 141, 255, 0.85) 0%,
    rgba(199, 223, 255, 0.95) 55%,
    rgba(255, 255, 255, 1) 100%
  );
`;

const VoltageGraph = styled.div`
  ${panelInset};
  margin-top: 14px;
  padding: 12px;
  border-radius: 18px;
  display: grid;
  gap: 8px;
`;

const VoltageGraphHead = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
`;

const VoltageGraphLabel = styled.span`
  font-size: 10.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
`;

const VoltageGraphValue = styled.span`
  font-size: 13px;
  font-weight: 800;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

const VoltageChartFrame = styled.div`
  height: 128px;
  min-height: 0;

  @media (min-width: 1600px) {
    height: 150px;
  }
`;

const PowerInsightGrid = styled.div`
  margin-top: 12px;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;

  @media (max-width: 720px) {
    grid-template-columns: 1fr;
  }
`;

const PowerInsight = styled(PanelInset)<{
  $tone?: Tone;
}>`
  padding: 10px 11px;
  border-radius: 16px;
  min-width: 0;

  ${({ $tone }) =>
    $tone === "danger"
      ? "box-shadow: inset 0 1px 0 rgba(255,255,255,0.05), 0 0 0 1px rgba(255,107,107,0.16);"
      : $tone === "warn"
        ? "box-shadow: inset 0 1px 0 rgba(255,255,255,0.05), 0 0 0 1px rgba(255,184,107,0.16);"
        : $tone === "ok"
          ? "box-shadow: inset 0 1px 0 rgba(255,255,255,0.05), 0 0 0 1px rgba(126,231,135,0.14);"
          : ""}

  html[data-theme="light"] & {
    background:
      linear-gradient(
        180deg,
        rgba(238, 246, 252, 0.78),
        rgba(216, 229, 241, 0.62)
      ),
      rgba(225, 236, 246, 0.7);
    border-color: rgba(54, 70, 91, 0.12);
  }
`;

const PowerInsightLabel = styled.div`
  color: var(--muted);
  font-size: 9.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  margin-bottom: 5px;
`;

const PowerInsightValue = styled.div`
  color: var(--text);
  font-size: 12px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const RiskMeter = styled.div`
  margin-top: 12px;
  display: grid;
  gap: 7px;
`;

const RiskMeterHead = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 10px;
  color: var(--muted);
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
`;

const RiskMeterTrack = styled.div`
  height: 10px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--muted-surface);
  border: 1px solid var(--neutral-border);
`;

const RiskMeterFill = styled.div<{
  pct: number;
  $tone?: Tone;
}>`
  height: 100%;
  width: ${({ pct }) => `${Math.max(0, Math.min(100, pct))}%`};
  border-radius: inherit;
  background: ${({ $tone }) =>
    $tone === "danger"
      ? "linear-gradient(90deg, #ff6b6b, #f24822)"
      : $tone === "warn"
        ? "linear-gradient(90deg, #f28c28, #ffd166)"
        : "linear-gradient(90deg, #63e0ff, #7ef4a5)"};
`;

const TokenHud = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 999px;
  background: var(--panel);
  border: 1px solid var(--neutral-border);
  backdrop-filter: blur(12px) saturate(130%);
  -webkit-backdrop-filter: blur(12px) saturate(130%);
`;

const TokenHudLabel = styled.span`
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--muted);
`;

const TokenHudSlots = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

const TokenHudSlot = styled.span<{ $filled: boolean }>`
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: ${({ $filled }) =>
    $filled
      ? "linear-gradient(180deg, #fff77a 0%, #63e0ff 100%)"
      : "var(--muted-surface)"};
  border: 1px solid
    ${({ $filled }) =>
      $filled ? "rgba(255,255,255,0.18)" : "var(--neutral-border)"};
  box-shadow: ${({ $filled }) =>
    $filled ? "0 0 10px rgba(99,224,255,0.22)" : "none"};
  opacity: ${({ $filled }) => ($filled ? 1 : 0.55)};

  html[data-theme="light"] & {
    background: ${({ $filled }) =>
      $filled
        ? "linear-gradient(180deg, #ffd166 0%, #f28c28 56%, #c85d12 100%)"
        : "linear-gradient(180deg, rgba(87,101,120,0.14), rgba(87,101,120,0.24))"};
    border-color: ${({ $filled }) =>
      $filled ? "rgba(154,80,15,0.42)" : "rgba(58,72,91,0.34)"};
    box-shadow: ${({ $filled }) =>
      $filled
        ? "0 0 0 1px rgba(255,255,255,0.48), 0 0 9px rgba(242,140,40,0.32)"
        : "inset 0 0 0 1px rgba(255,255,255,0.34)"};
    opacity: ${({ $filled }) => ($filled ? 1 : 0.88)};
  }
`;

const GhostPanel = styled.div`
  position: relative;
  overflow: hidden;
  border-radius: 16px;
  background: var(--panel-inset-bg);
  border: 1px solid var(--panel-border);
  backdrop-filter: blur(14px) saturate(125%);
  -webkit-backdrop-filter: blur(14px) saturate(125%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.045),
    0 8px 24px rgba(0, 0, 0, 0.14);

  html[data-theme="light"] & {
    background:
      linear-gradient(
        180deg,
        rgba(238, 244, 250, 0.92),
        rgba(213, 225, 238, 0.82)
      ),
      rgba(218, 230, 242, 0.88);
    border-color: rgba(65, 82, 104, 0.18);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.78),
      inset 0 -1px 0 rgba(89, 107, 130, 0.08),
      0 12px 26px rgba(43, 59, 78, 0.1);
  }
`;

const CubePanel = styled(GhostPanel)`
  height: clamp(260px, 28vh, 420px);
  padding: 6px;

  html[data-theme="light"] & {
    background:
      radial-gradient(
        circle at 50% 42%,
        rgba(244, 249, 254, 0.74),
        rgba(215, 227, 240, 0.82) 52%,
        rgba(193, 209, 225, 0.9) 100%
      );
  }
`;

const AltimeterShell = styled(GhostPanel)`
  height: clamp(260px, 28vh, 420px);
  padding: 10px 8px;
  display: grid;
  grid-template-rows: auto 1fr auto;
  justify-items: center;
`;

const AltimeterTrack = styled.div`
  position: relative;
  width: 18px;
  height: 100%;
  min-height: 132px;
  border-radius: 999px;
  background:
    repeating-linear-gradient(
      to top,
      var(--chart-grid) 0 1px,
      transparent 1px 14px
    ),
    var(--muted-surface);
  border: 1px solid var(--neutral-border);
  overflow: hidden;

  html[data-theme="light"] & {
    background:
      repeating-linear-gradient(
        to top,
        rgba(43, 59, 78, 0.18) 0 1px,
        transparent 1px 14px
      ),
      linear-gradient(
        180deg,
        rgba(236, 243, 250, 0.92),
        rgba(198, 212, 227, 0.88)
      );
    border-color: rgba(53, 69, 90, 0.28);
  }
`;

const AltimeterCenterLine = styled.div`
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  background: var(--chart-axis);
  transform: translateY(-50%);
`;

const AltimeterMarker = styled.div<{ $pct: number }>`
  position: absolute;
  left: 50%;
  top: ${(p) => p.$pct}%;
  width: 26px;
  height: 8px;
  border-radius: 999px;
  transform: translate(-50%, -50%);
  background: linear-gradient(90deg, #fff77a 0%, #63e0ff 52%, #9ec8ff 100%);
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.12),
    0 0 18px rgba(99, 224, 255, 0.28);

  html[data-theme="light"] & {
    background: linear-gradient(90deg, #f28c28 0%, #ffd166 48%, #35b6d8 100%);
    box-shadow:
      0 0 0 1px rgba(53, 69, 90, 0.18),
      0 0 14px rgba(242, 140, 40, 0.22);
  }
`;

const AltimeterReadout = styled.div`
  font-size: 12px;
  font-weight: 800;
  color: var(--text);
  letter-spacing: 0.02em;
`;

const HorizonShell = styled(GhostPanel)`
  height: clamp(260px, 28vh, 420px);
  padding: 10px 12px 12px;
  display: grid;
  grid-template-rows: auto 1fr auto;
  align-items: center;
`;

const HorizonCircle = styled.div`
  position: relative;
  width: min(100%, 182px);
  aspect-ratio: 1 / 1;
  border-radius: 50%;
  overflow: hidden;
  background: #081018;
  border: 1px solid var(--neutral-border);

  html[data-theme="light"] & {
    background: #d2dfeb;
    border-color: rgba(40, 55, 74, 0.42);
    box-shadow:
      0 0 0 1px rgba(255, 255, 255, 0.5),
      0 12px 28px rgba(43, 59, 78, 0.18);
  }
`;

const HorizonWorld = styled.div<{ $roll: number; $pitch: number }>`
  position: absolute;
  inset: -30%;
  transform: translateY(${(p) => clamp(p.$pitch, -45, 45) * 1.35}px)
    rotate(${(p) => -p.$roll}deg);
  transition: transform 110ms linear;
`;

const HorizonSky = styled.div`
  position: absolute;
  inset: 0 0 50% 0;
  background: linear-gradient(
    180deg,
    rgba(88, 142, 255, 0.68),
    rgba(28, 60, 110, 0.9)
  );

  html[data-theme="light"] & {
    background: linear-gradient(180deg, #2f5f9f 0%, #163b68 100%);
  }
`;

const HorizonGround = styled.div`
  position: absolute;
  inset: 50% 0 0 0;
  background: linear-gradient(
    180deg,
    rgba(140, 94, 60, 0.9),
    rgba(64, 42, 26, 0.96)
  );

  html[data-theme="light"] & {
    background: linear-gradient(180deg, #9a6a43 0%, #684226 100%);
  }
`;

const HorizonLine = styled.div`
  position: absolute;
  left: -20%;
  right: -20%;
  top: 50%;
  height: 2px;
  background: rgba(255, 255, 255, 0.86);
  transform: translateY(-50%);

  html[data-theme="light"] & {
    background: rgba(255, 255, 255, 0.94);
    box-shadow: 0 0 0 1px rgba(34, 44, 58, 0.18);
  }
`;

const HorizonPitchMark = styled.div<{ $y: number; $w?: number }>`
  position: absolute;
  left: 50%;
  top: 50%;
  width: ${(p) => p.$w ?? 64}px;
  height: 1px;
  background: rgba(255, 255, 255, 0.36);
  transform: translate(-50%, ${(p) => p.$y}px);

  html[data-theme="light"] & {
    background: rgba(255, 255, 255, 0.52);
  }
`;

const HorizonMask = styled.div`
  position: absolute;
  inset: 0;
  border-radius: 50%;
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.08),
    inset 0 0 40px rgba(0, 0, 0, 0.16);

  html[data-theme="light"] & {
    box-shadow:
      inset 0 0 0 1px rgba(33, 45, 62, 0.24),
      inset 0 0 34px rgba(0, 0, 0, 0.1);
  }
`;

const HorizonCenter = styled.div`
  position: absolute;
  left: 50%;
  top: 50%;
  width: 58px;
  height: 18px;
  transform: translate(-50%, -50%);
  border-bottom: 2px solid rgba(255, 255, 255, 0.92);
  border-radius: 0 0 10px 10px;

  &::before,
  &::after {
    content: "";
    position: absolute;
    top: 50%;
    width: 18px;
    height: 2px;
    background: rgba(255, 255, 255, 0.92);
    transform: translateY(-50%);
  }

  &::before {
    left: 0;
  }

  &::after {
    right: 0;
  }

  html[data-theme="light"] & {
    border-bottom-color: rgba(255, 255, 255, 0.96);
    filter: drop-shadow(0 1px 1px rgba(21, 30, 42, 0.34));

    &::before,
    &::after {
      background: rgba(255, 255, 255, 0.96);
    }
  }
`;

const HorizonReadoutRow = styled.div`
  width: 100%;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;

  @media (max-width: 420px) {
    grid-template-columns: 1fr;
  }
`;

const HorizonReadout = styled.div`
  ${panelInset};
  border-radius: 14px;
  padding: 8px 10px;
  display: flex;
  gap: 4px;
  min-width: 0;

  html[data-theme="light"] & {
    background:
      linear-gradient(
        180deg,
        rgba(248, 251, 254, 0.92),
        rgba(228, 237, 246, 0.82)
      ),
      rgba(238, 245, 251, 0.86);
    border-color: rgba(52, 69, 91, 0.16);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.86),
      0 6px 14px rgba(43, 59, 78, 0.07);
  }
`;

const HorizonReadoutLabel = styled.span`
  font-size: 10px;
  letter-spacing: 0.12em;
  color: var(--muted);
  text-transform: uppercase;
`;

const HorizonReadoutValue = styled.span`
  font-size: 13px;
  font-weight: 700;
  color: var(--text);
  line-height: 1;
`;

/* ---------------- Side Widgets ---------------- */
const YearCard = styled(PanelInset)`
  width: 100%;
  box-sizing: border-box;
  padding: 12px 10px;
  border-radius: 20px;

  @media (max-width: 1100px) and (min-width: 721px) {
    grid-column: 1 / -1;
  }
`;

const YearRow = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  color: var(--muted);
  min-width: 0;
`;

const ProgressTrack = styled.div`
  position: relative;
  height: 8px;
  margin-top: 8px;
  border-radius: 999px;
  background: var(--muted-surface);
  overflow: hidden;
`;

const ProgressFill = styled.div<{ pct: number }>`
  height: 100%;
  width: ${({ pct }) => pct}%;
  border-radius: inherit;
  background: linear-gradient(
    90deg,
    rgba(76, 141, 255, 0.9) 0%,
    rgba(255, 255, 255, 0.95) 55%,
    rgba(242, 72, 34, 0.85) 100%
  );
`;

/* ---------------- Small metric blocks ---------------- */
const MetricCard = styled(PanelInset)`
  padding: 14px;
  border-radius: 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-width: 0;

  @media (max-width: 560px) {
    padding: 12px;
    align-items: flex-start;
    flex-direction: column;
    gap: 8px;
  }
`;

const MetricHead = styled.div`
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--muted);
  font-size: 11.5px;
  margin-bottom: 0;
  min-width: 0;
`;

const MetricValue = styled.div`
  font-size: clamp(18px, 2.2vw, 22px);
  line-height: 1;
  font-weight: 700;
  letter-spacing: -0.03em;
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const MetricRow = styled(PanelInset)`
  padding: 10px 12px;
  border-radius: 16px;
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  min-width: 0;

  @media (max-width: 420px) {
    align-items: flex-start;
    flex-direction: column;
    gap: 4px;
  }
`;

const MetricRowLabel = styled.span`
  color: var(--muted);
  font-size: 11.5px;
`;

const MetricRowValue = styled.span`
  font-weight: 700;
  min-width: 0;
  overflow-wrap: anywhere;
`;

const ChartFrame = styled(PanelInset)<{ $compact?: boolean; $flush?: boolean }>`
  position: relative;
  height: ${({ $compact }) =>
    $compact ? "100%" : "clamp(208px, 28vh, 280px)"};
  padding: ${({ $flush }) => ($flush ? "0" : "8px 10px 2px")};
  border-radius: 20px;
  ${({ $flush }) =>
    $flush
      ? `
        background: transparent;
        border-color: transparent;
        box-shadow: none;
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
      `
      : ""}

  @media (max-width: 560px) {
    height: ${({ $compact }) => ($compact ? "100%" : "220px")};
    padding: ${({ $flush }) => ($flush ? "0" : "6px 6px 0")};
    border-radius: 16px;
  }
`;

const ChartEmpty = styled.div`
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--muted);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  pointer-events: none;
`;

const PageGrid = styled.div`
  display: grid;
  gap: 14px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: min-content;

  @media (max-width: 1500px), (max-height: 860px) {
    grid-template-columns: 1fr;
  }
`;

// Desktop rows share the available viewport; small screens retain natural scrolling.
const Grid = styled.div`
  display: grid;
  gap: 12px;
  grid-template-columns: minmax(0, 1.35fr) minmax(260px, 0.9fr) minmax(300px, 1fr);
  grid-template-rows: minmax(310px, 1.2fr) minmax(180px, 1fr);
  min-width: 0;

  ${Card} { min-width: 0; background: var(--panel-2); }
  ${CardTitle} { margin-bottom: 8px; color: var(--text); }
  ${Button} { min-height: 34px; padding: 0 8px; font-size: 11px; border-radius: 10px; }

  @media (max-width: 1100px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: auto;
  }
  @media (max-width: 720px) { grid-template-columns: minmax(0, 1fr); }
`;

const OverviewAttitudeCard = styled(Card)`
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto auto;
  gap: 8px;
  ${CardTitle} { margin: 0; }
  @media (max-width: 1100px) { grid-column: 1 / -1; }
`;

const OverviewHeroGrid = styled.div`
  display: grid;
  gap: 8px;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 54px;
  min-height: 0;
  ${CubePanel}, ${HorizonShell}, ${AltimeterShell} { height: 100%; min-height: 0; }
  ${HorizonShell} { padding: 6px; }
  ${HorizonCircle} { width: min(100%, clamp(44px, 8dvh, 140px)); }
  ${HorizonReadoutRow} { gap: 3px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  ${HorizonReadout} { padding: 4px 2px; flex-direction: column; align-items: center; gap: 3px; }
  ${HorizonReadoutLabel} { font-size: 8px; letter-spacing: 0; }
  ${HorizonReadoutValue} { font-size: 9px; }
  ${AltimeterShell} { padding: 6px 2px; }
  ${AltimeterTrack} { min-height: 0; }
  ${AltimeterReadout} { font-size: 10px; }
  @media (max-width: 1100px) { height: 260px; }
`;

const OverviewMetricsRow = styled.div`
  display: grid;
  gap: 8px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  ${MetricCard} { padding: 8px; gap: 4px; border-radius: 10px; }
  ${MetricValue} { font-size: 19px; }
`;

const CalibrationActions = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
`;

const OverviewOpticalCard = styled(Card)`
  grid-column: 1;
  grid-row: 2;
  display: flex;
  flex-direction: column;
  ${TokenHud} { padding: 4px 8px; }
  @media (max-width: 1100px) { grid-column: auto; grid-row: auto; min-height: 280px; }
`;

const OpticalFrame = styled.div`
  flex: 1;
  min-height: 0;
  border-radius: 12px;
  overflow: hidden;
  background: rgba(0,0,0,0.22);
  border: 1px solid var(--panel-border);
  img { display: block; width: 100%; height: 100%; object-fit: contain; }
`;

const OverviewPowerCard = styled(Card)`
  grid-column: 2;
  grid-row: 1 / 3;
  display: flex;
  flex-direction: column;
  ${Ring} { --size: clamp(76px, 10dvh, 116px); --thick: 9px; }
  ${MetricRow} { padding: 7px 8px; gap: 5px; }
  ${MetricRowValue} { font-size: 12px; }
  ${VoltageGraph} { flex: 1; min-height: 100px; grid-template-rows: auto minmax(0, 1fr); padding: 10px; }
  ${VoltageChartFrame} { height: 100%; min-height: 0; }
  ${VoltageGraphLabel} { letter-spacing: .04em; }
  ${PowerInsightGrid} { grid-template-columns: 1fr; gap: 6px; }
  ${PowerInsight} { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 9px; border-radius: 10px; }
  ${PowerInsightLabel} { margin: 0; }
  ${PowerInsightValue} { white-space: normal; text-align: right; }
  @media (max-width: 1100px) { grid-column: auto; grid-row: auto; }
`;

const OverviewStatusCard = styled(Card)`
  grid-column: 3;
  grid-row: 1 / 3;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  && h3 { margin-bottom: 4px; }
  @media (max-width: 1100px) { grid-column: 1 / -1; grid-row: auto; }
`;

const EnvironmentGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  ${MetricCard} { flex-direction: column; align-items: flex-start; padding: 6px 8px; gap: 3px; border-radius: 10px; }
  ${MetricValue} { font-size: 18px; }
`;

const StatusRows = styled.dl`
  margin: 0;
  display: grid;
  gap: 0;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
  > div { display: grid; grid-template-columns: 100px minmax(0, 1fr); gap: 6px; padding: 1.5px 0; border-bottom: 1px solid var(--neutral-border); }
  dt { color: var(--muted); }
  dd { margin: 0; text-align: right; overflow-wrap: anywhere; }
`;

const SensorSnapshot = styled.div`
  padding: 6px;
  border: 1px solid var(--panel-border);
  border-radius: 10px;
  background: var(--panel-inset-bg);
  font-size: 11px;
  line-height: 1.25;
  > div { display: flex; justify-content: space-between; gap: 6px; }
  pre { margin: 6px 0 0; font-size: 10px; white-space: pre-wrap; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
`;

const ExportActions = styled.div`
  margin-top: auto;
  display: grid;
  gap: 5px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
`;

const DashboardLayout = styled(AppShell)<{ $overview: boolean }>`
  ${({ $overview }) => $overview && css`
    @media (min-width: 1101px) {
      ${Sidebar} { gap: 10px; }
      ${SideTop} { gap: 8px; }
      ${MissionLogoWrap} { min-height: 80px; max-height: 100px; }
      ${MissionLogoWrap} img { width: 90px; }
      ${NavBtn} { min-height: 36px; padding: 8px 10px; }
      ${Sidebar} ${Button} { min-height: 34px; padding: 0 8px; font-size: 11px; }
      ${YearCard} { padding: 8px 10px; }
    }
    @media (min-width: 1101px) and (max-height: 760px) {
      ${MissionLogoWrap} { min-height: 76px; max-height: 76px; }
      ${MissionLogoWrap} img { width: 68px; }
      ${SideTop} { gap: 6px; }
      ${NavBtn} { min-height: 32px; padding-block: 6px; }
    }
  `}
`;

const CommandInput = styled.input`
  width: 100%;
  min-width: 0;
  border-radius: 12px;
  border: 1px solid var(--neutral-border);
  background: var(--panel);
  color: var(--text);
  padding: 10px 12px;
  outline: none;
  font-size: 12px;

  &::placeholder {
    color: var(--muted);
  }
`;
/* --- Utils --- */
function useUTCClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const yyyy = now.getFullYear();
  const mm = pad2(now.getMonth() + 1);
  const dd = pad2(now.getDate());
  const hour = now.getHours();
  const ampm = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${yyyy}.${mm}.${dd} - ${ampm} ${pad2(h12)}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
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
const monoRows = (rows: [string, string][]) => {
  const maxLabel = Math.max(...rows.map(([label]) => label.length));
  return rows
    .map(([label, val]) => `${label.padEnd(maxLabel)} : ${val}`)
    .join("\n");
};

const calibrationMessages: Record<string, string> = {
  CAL_GYRO: "Gyro calibration in progress. Keep the kit still.",
  CAL_ACCEL: "Accelerometer calibration in progress. Keep the kit flat.",
  CAL_MAG: "Magnetometer calibration in progress. Rotate the kit freely.",
  CAL_FULL: "Full calibration in progress.",
};

const connectionTone = (state: TelemetryConnectionState) => {
  if (state === "LIVE") return "ok";
  if (state === "FALLBACK_HTTP") return "warn";
  return "danger";
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/* ===== Component ===== */
const Dashboard: FC<DashboardProps> = ({ baseUrl, user, pass, demoMode = false, onDisconnect }) => {
  const { theme } = useMiraTheme();
  const isLightTheme = theme === "light";
  const [tab, setTab] = useState<TabKey>(
    () =>
      (new URLSearchParams(window.location.search).get("tab") as TabKey) ||
      "overview",
  );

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

  const [altitudeMeters, setAltitudeMeters] = useState(0);
  const [connected, setConnected] = useState(false);
  const [connectError, setConnectError] = useState(false);
  const targetAttitudeRef = useRef<Attitude>({ roll: 0, pitch: 0, yaw: 0 });
  const displayAttitudeRef = useRef<Attitude>({ roll: 0, pitch: 0, yaw: 0 });
  const [targetAttitude, setTargetAttitude] = useState<Attitude>({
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

  // const gyroBufRef = useRef<[number[], number[], number[]]>([[], [], []]);
  // const gyroEmaRef = useRef<[number, number, number]>([0, 0, 0]);
  // function filtGyro(v: number, axis: 0 | 1 | 2) {
  //   const buf = gyroBufRef.current[axis];
  //   buf.push(v);
  //   if (buf.length > MED_N) buf.shift();

  //   const med = [...buf].sort((a, b) => a - b)[Math.floor(buf.length / 2)];

  //   gyroEmaRef.current[axis] =
  //     EMA_A * med + (1 - EMA_A) * gyroEmaRef.current[axis];

  //   const out =
  //     Math.abs(gyroEmaRef.current[axis]) < DEAD_BAND
  //       ? 0
  //       : gyroEmaRef.current[axis];
  //   return out;
  // }

  const apiBase = baseUrl.match(/^https?:\/\//)
    ? baseUrl.replace(/\/+$/, "")
    : `http://${baseUrl}`;
  const apiBaseNorm = apiBase.replace(/\/+$/, "");
  const qs = new URLSearchParams(window.location.search);
  const masterFromQuery = qs.has("demo") || qs.has("master") || qs.has("bypass");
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
  const isMaster = demoMode || isMasterEnvMatch || masterFromQuery || masterFromStorage;

  const createMasterTelemetry = useCallback((): RawData => {
    const now = new Date();
    const t = now.getTime() / 1000;
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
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
      roll: String(12 + Math.sin(t / 7) * 14),
      pitch: String(-5 + Math.cos(t / 9) * 12),
      yaw: String(36 + Math.sin(t / 15) * 24),
      mx: "0",
      my: "0",
      mz: "0",
      temp: String(24.8 + Math.sin(t / 12) * .7),
      pressure: String(1009.2 + Math.sin(t / 14) * .3),
      altitude: String(34.6 + Math.sin(t / 11) * .8),
      humidity: String(46.2 + Math.cos(t / 15) * 1.3),
      battRaw: String(612 + Math.sin(t / 21) * 2),
      lightRaw: "480",
      calStatus: "NORMAL",
      telemetry_age_ms: 0,
      last_satellite_message: "DEMO · simulation active",
    };
  }, []);

  const {
    telemetry: data,
    telemetryHistory,
    health,
    connectionState,
    lastMessage: wsLastMessage,
  } = useMiraTelemetry({
    apiBase,
    user,
    pass,
    isMaster,
    createMasterTelemetry,
  });

  const utc = useUTCClock();
  const captureTokens = Math.max(0, Math.min(10, health?.capture_tokens ?? 0));
  const telemetryAgeMs = data?.telemetry_age_ms ?? health?.telemetry_age_ms ?? -1;
  const telemetryFresh = telemetryAgeMs >= 0 && telemetryAgeMs < 3000;
  const visualRoll = displayAttitude.roll;
  const visualPitch = displayAttitude.pitch;
  const visualYaw = displayAttitude.yaw;
  const targetRoll = targetAttitude.roll;
  const targetPitch = targetAttitude.pitch;
  const targetYaw = targetAttitude.yaw;
  const calStatus =
    data?.calStatus ?? health?.calStatus ?? ("NORMAL" as CalibrationStatus);
  const deviceId =
    health?.device_id?.trim() ||
    health?.cfg_device_id?.trim() ||
    String(ENV.VITE_CFG_DEVICE_ID ?? "").trim() ||
    "MIRA-Launchpad";
  const hasRtcData = Boolean(
    data?.year &&
    data?.month &&
    data?.day &&
    data?.hour &&
    data?.minute &&
    data?.second,
  );
  const hasImuData = Boolean(
    data &&
    [data.ax, data.ay, data.az, data.gx, data.gy, data.gz].every((v) =>
      Number.isFinite(Number(v)),
    ),
  );
  const hasBmeData = Boolean(
    data &&
    [data.temp, data.pressure, data.altitude, data.humidity].every((v) =>
      Number.isFinite(Number(v)),
    ),
  );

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
          roll: "0",
          pitch: "0",
          yaw: "0",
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
          { status: 200, headers: { "Content-Type": "text/csv" } },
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

  const proxyAction = async (
    path: string,
    options?: {
      method?: "GET" | "POST";
      query?: Record<string, string | number>;
    },
  ) => {
    if (isMaster) return new Response("", { status: 200 });

    const params = new URLSearchParams();
    if (options?.query) {
      Object.entries(options.query).forEach(([k, v]) =>
        params.set(k, String(v)),
      );
    }

    const url = `${apiBase}/${path}${params.size ? `?${params.toString()}` : ""}`;
    return fetch(url, {
      method: options?.method ?? "GET",
      headers: { Authorization: "Basic " + btoa(`${user}:${pass}`) },
      cache: "no-store",
    });
  };

  // battery/light derive when data changes
  useEffect(() => {
    if (!data) return;
    const battRaw = toFiniteNumber(data.battRaw);
    const lightRaw = toFiniteNumber(data.lightRaw);
    if (battRaw == null || lightRaw == null) return;
    const rawVolt = (battRaw / 1023) * VREF;
    const _volt = rawVolt * VOLTAGE_DIVIDER_RATIO;
    let pct = ((_volt - BATTERY_EMPTY) / (BATTERY_FULL - BATTERY_EMPTY)) * 100;
    pct = Math.min(100, Math.max(0, pct));
    setBattPct(pct);
    setVolt(_volt);
    setLightPct((1 - lightRaw / 1023) * 100);
  }, [data]);

  useEffect(() => {
    setConnected(connectionState === "LIVE" || connectionState === "FALLBACK_HTTP");
    setConnectError(connectionState === "DISCONNECTED");
  }, [connectionState]);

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
  const lastWsMessageRef = useRef("");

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
        apiBaseNorm.startsWith("http") ? apiBaseNorm : "http://" + apiBaseNorm,
      );
      hostStr = u.host;
    } catch {}
    pushEvent("INFO", `IP=${hostStr}`);
    pushEvent("INFO", `SAT=${deviceId}`);
    pushEvent("SESSION", isMaster ? "시연 세션 시작 · 실제 장비 연결 없음" : "텔레메트리 수신 대기");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBaseNorm, deviceId]);

  useEffect(() => {
    if (!wsLastMessage || wsLastMessage === lastWsMessageRef.current) return;
    lastWsMessageRef.current = wsLastMessage;
    pushEvent("SAT", wsLastMessage);
  }, [wsLastMessage]);

  useEffect(() => {
    pushEvent("LINK", isMaster ? "시연 텔레메트리 스트림" : `Connection: ${connectionState}`);
  }, [connectionState]);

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
    const deviceAttitude = [data.roll, data.pitch, data.yaw].map(toFiniteNumber);
    const absAtt = deviceAttitude.every(v => v != null) ? { roll: deviceAttitude[0]!, pitch: deviceAttitude[1]!, yaw: deviceAttitude[2]! } : computeSensorAttitude(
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

    setAltitudeMeters(altitude);

    const rawVolt = (battRaw / 1023) * VREF;
    const voltVal = rawVolt * VOLTAGE_DIVIDER_RATIO;
    const battPctVal = Math.min(
      100,
      Math.max(
        0,
        ((voltVal - BATTERY_EMPTY) / (BATTERY_FULL - BATTERY_EMPTY)) * 100,
      ),
    );
    const lightPctVal = (1 - lightRaw / 1023) * 100;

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
      Math.round(battPctVal),
      Math.round(lightPctVal),
    ]);

    setRpyHistory((h) => {
      const next = [
        ...h,
        {
          time: now,
          roll: targetAttitudeRef.current.roll,
          pitch: targetAttitudeRef.current.pitch,
          yaw: targetAttitudeRef.current.yaw,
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
        temp,
        pressure,
        altitude,
        humidity,
        battRaw,
        lightRaw,
        voltage: round(voltVal, 3),
        batteryPct: round(battPctVal, 1),
      };
      const nx = [...h, entry];
      return nx.length > 40 ? nx.slice(-40) : nx;
    });
  }, [data]);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const target = targetAttitudeRef.current;
      const current = displayAttitudeRef.current;
      const next = {
        roll: lerpAngleDeg(current.roll, target.roll, 0.15),
        pitch: lerpAngleDeg(current.pitch, target.pitch, 0.15),
        yaw: lerpAngleDeg(current.yaw, target.yaw, 0.15),
      };
      displayAttitudeRef.current = next;
      setDisplayAttitude(next);
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const toggleLed = async () => {
    const res = await proxyFetch(ledOn ? "flash_off" : "flash_on");
    if (res.ok) {
      setLedOn(!ledOn);
      pushEvent("CMD", "Toggle ESP32 LED");
    } else throw new Error(`LED failed: ${res.status}`);
  };
  const toggleUnoLed = async () => {
    const res = await proxyFetch(unoLedOn ? "uno_led_off" : "uno_led_on");
    if (res.ok) {
      setUnoLedOn(!unoLedOn);
      pushEvent("CMD", "Toggle UNO LED");
    } else throw new Error(`LED failed: ${res.status}`);
  };
  const capture = async () => {
    if (captureBusy || captureTokens <= 0) {
      pushEvent(
        "CAM",
        captureTokens <= 0 ? "No capture tokens" : "Capture busy",
      );
      throw new Error(captureTokens <= 0 ? "No capture tokens" : "Capture busy");
    }

    setCaptureBusy(true);
    try {
      const res = await proxyFetch("capture");
      if (res.ok) {
        const blob = await res.blob();
        setImageSrc(previous => { if (previous) URL.revokeObjectURL(previous); return URL.createObjectURL(blob); });
        pushEvent("CAM", "Capture success");
      } else { pushEvent("CAM", `Capture failed (${res.status})`); throw new Error(`Capture failed: ${res.status}`); }
    } finally {
      setCaptureBusy(false);
    }
  };

  const resetRtcToLocalNow = async () => {
    if (rtcBusy) return;
    setRtcBusy(true);
    try {
      const now = new Date();
      const ts = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}T${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
      const res = await proxyAction("rtc_reset", {
        method: "POST",
        query: { ts },
      });
      pushEvent(
        "RTC",
        res.ok ? "RTC reset requested" : `RTC reset failed (${res.status})`,
      );
      if (!res.ok) throw new Error(`RTC failed: ${res.status}`);
    } finally {
      setRtcBusy(false);
    }
  };

  const grantTokens = async (count: number) => {
    const remaining = Math.max(0, 10 - captureTokens);
    const grantCount = Math.min(count, remaining);
    if (grantCount <= 0) {
      pushEvent("TOKEN", "Capture tokens already full");
      return;
    }
    const res = await proxyAction("token_grant", {
      method: "POST",
      query: { count: grantCount },
    });
    pushEvent(
      "TOKEN",
      res.ok ? `Granted ${grantCount} tokens` : `Grant failed (${res.status})`,
    );
    if (!res.ok) throw new Error(`Token grant failed: ${res.status}`);
  };

  const sendCmd = async () => {
    const cmd = cmdInput.trim();
    if (!cmd || cmdBusy) return;
    setCmdBusy(true);
    try {
      const res = await proxyAction("cmd", { method: "POST", query: { cmd } });
      pushEvent("CMD", res.ok ? cmd : `Failed: ${cmd}`);
      if (res.ok) setCmdInput("");
      else throw new Error(`Command failed: ${res.status}`);
    } finally {
      setCmdBusy(false);
    }
  };

  const sendCalibrationCommand = async (cmd: string) => {
    if (cmdBusy) return;
    setCmdBusy(true);
    try {
      const res = await proxyAction("cmd", { method: "POST", query: { cmd } });
      pushEvent("CMD", res.ok ? cmd : `Failed: ${cmd}`);
      if (!res.ok) throw new Error(`Command failed: ${res.status}`);
    } finally {
      setCmdBusy(false);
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

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    window.history.replaceState({}, "", url);
  }, [tab]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!new URLSearchParams(window.location.search).has("legacy")) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) return;
      if (e.key === "1") setTab("overview");
      if (e.key === "2") setTab("telemetry");
      if (e.key === "3") setTab("logs");
      if (e.key.toLowerCase() === "l") toggleLed();
      if (e.key.toLowerCase() === "u") toggleUnoLed();
      if (e.key.toLowerCase() === "c") capture();
      if (e.key.toLowerCase() === "g") void grantTokens(10);
      if (e.key.toLowerCase() === "i") void downloadRotatedImage();
      if (e.key.toLowerCase() === "d") downloadMissionCSV();
      if (e.key.toLowerCase() === "e") downloadEventCSV();
      if (e.key.toLowerCase() === "r") resetAttitudeZero();
      if (e.key.toLowerCase() === "t") resetRtcToLocalNow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ledOn, unoLedOn, captureTokens, captureBusy, rtcBusy, cmdBusy, cmdInput]);

  const displayDateTime = useMemo(() => {
    if (!hasRtcData || !data) return "";
    const hour = data.hour ?? "0";
    const hr = parseInt(hour, 10);
    const ampm = hr >= 12 ? "PM" : "AM";
    const h12 = hr % 12 === 0 ? 12 : hr % 12;
    return `${data.year}.${data.month}.${data.day} - ${ampm} ${pad2(h12)}:${data.minute}:${data.second}`;
  }, [data, hasRtcData]);
  const powerState =
    battPct >= 85
      ? "FULL BUS"
      : battPct >= 55
        ? "NOMINAL"
        : battPct >= 25
        ? "CONSERVE"
          : "LOW POWER";
  // Charts consume the receiver-owned buffer so a dashboard render cannot drop samples.
  const chartHistory = useMemo<HistoryEntry[]>(() => {
    const value = (raw: unknown) => toFiniteNumber(raw) ?? 0;
    const toHistoryEntry = (time: number, frame: RawData): HistoryEntry => {
      const battRaw = value(frame.battRaw);
      const rawVolt = (battRaw / 1023) * VREF;
      const voltage = rawVolt * VOLTAGE_DIVIDER_RATIO;
      const batteryPct = Math.min(
        100,
        Math.max(
          0,
          ((voltage - BATTERY_EMPTY) / (BATTERY_FULL - BATTERY_EMPTY)) * 100,
        ),
      );

      return {
        time,
        ax: value(frame.ax),
        ay: value(frame.ay),
        az: value(frame.az),
        gx: value(frame.gx),
        gy: value(frame.gy),
        gz: value(frame.gz),
        mx: value(frame.mx),
        my: value(frame.my),
        mz: value(frame.mz),
        temp: value(frame.temp),
        pressure: value(frame.pressure),
        altitude: value(frame.altitude),
        humidity: value(frame.humidity),
        battRaw,
        lightRaw: value(frame.lightRaw),
        voltage,
        batteryPct,
      };
    };

    if (telemetryHistory.length > 0) {
      return telemetryHistory.map(({ time, frame }) => toHistoryEntry(time, frame));
    }

    if (!data) return history;

    return [toHistoryEntry(Date.now(), data)];
  }, [BATTERY_EMPTY, BATTERY_FULL, VREF, data, history, telemetryHistory]);
  const chartAccel = chartHistory.map((d, i) => ({
    time: i,
    ax: d.ax,
    ay: d.ay,
    az: d.az,
  }));
  const chartGyro = chartHistory.map((d, i) => ({
    time: i,
    gx: d.gx,
    gy: d.gy,
    gz: d.gz,
  }));
  const chartMag = chartHistory.map((d, i) => ({
    time: i,
    mx: d.mx,
    my: d.my,
    mz: d.mz,
  }));
  const chartBME = chartHistory.map((d, i) => ({
    time: i,
    temp: d.temp,
    pressureNorm: d.pressure / PRESSURE_BASE_HPA,
    altitude: d.altitude,
    humidity: d.humidity,
  }));
  const chartBatteryPct = chartHistory.map((d, i) => ({
    time: i,
    batteryPct: d.batteryPct,
  }));
  const powerDiagnostics = useMemo(() => {
    const recent = history.slice(-14);
    const latest = recent.at(-1);
    const first = recent[0];
    const enoughData = recent.length >= 6 && first && latest;
    const pctDelta = enoughData ? latest.batteryPct - first.batteryPct : 0;
    const voltDelta = enoughData ? latest.voltage - first.voltage : 0;
    const durationHours =
      enoughData && latest.time > first.time
        ? (latest.time - first.time) / 3600000
        : 0;

    const direction =
      !enoughData
        ? "ESTIMATING"
        : pctDelta > 0.35 || voltDelta > 0.012
          ? "CHARGING"
          : pctDelta < -0.35 || voltDelta < -0.012
            ? "DRAINING"
            : "STABLE";

    const runtime =
      direction === "DRAINING" && durationHours > 0
        ? (() => {
            const pctPerHour = Math.abs(pctDelta) / durationHours;
            if (!Number.isFinite(pctPerHour) || pctPerHour < 0.08) {
              return "ESTIMATING";
            }
            const hours = (latest?.batteryPct ?? battPct) / pctPerHour;
            if (hours >= 48) return ">48 h";
            if (hours >= 1) return `${hours.toFixed(1)} h`;
            return `${Math.max(1, Math.round(hours * 60))} min`;
          })()
        : direction === "CHARGING"
          ? "CHARGING"
          : direction === "STABLE"
            ? "HOLDING"
            : "ESTIMATING";

    const battRawValues = recent.map((d) => d.battRaw);
    const maxRawJump = battRawValues.reduce((max, value, index) => {
      if (index === 0) return max;
      return Math.max(max, Math.abs(value - battRawValues[index - 1]));
    }, 0);
    const latestRaw = latest?.battRaw ?? toFiniteNumber(data?.battRaw) ?? 0;
    const adcHealth =
      latestRaw <= 3 || latestRaw >= 1020
        ? "SATURATED"
        : enoughData && maxRawJump > 140
          ? "NOISY"
          : "NORMAL";

    const riskTone: Tone =
      battPct < 25 || powerState === "LOW POWER"
        ? "danger"
        : battPct < 55 || powerState === "CONSERVE"
          ? "warn"
          : "ok";
    const directionTone: Tone =
      direction === "DRAINING"
        ? "warn"
        : direction === "CHARGING"
          ? "ok"
          : direction === "ESTIMATING"
            ? "accent"
            : "ok";
    const adcTone: Tone =
      adcHealth === "NORMAL"
        ? "ok"
        : adcHealth === "NOISY"
          ? "warn"
          : "danger";

    return {
      direction,
      runtime,
      adcHealth,
      riskTone,
      directionTone,
      adcTone,
    };
  }, [BATTERY_EMPTY, BATTERY_FULL, battPct, data?.battRaw, history, powerState]);
  const latestTelemetryRows = useMemo<[string, string][]>(() => {
    if (!data) {
      return [
        ["RTC", "--"],
        ["Accel", "--"],
        ["Gyro", "--"],
        ["Mag", "--"],
        ["BME", "--"],
        ["ADC", "--"],
      ];
    }

    return [
      [
        "RTC",
        `${data.year}-${data.month}-${data.day} ${data.hour}:${data.minute}:${data.second}`,
      ],
      [
        "Accel",
        `x ${(+data.ax).toFixed(3)}  y ${(+data.ay).toFixed(3)}  z ${(+data.az).toFixed(3)}`,
      ],
      [
        "Gyro",
        `x ${(+data.gx).toFixed(3)}  y ${(+data.gy).toFixed(3)}  z ${(+data.gz).toFixed(3)}`,
      ],
      [
        "Mag",
        `x ${(+data.mx).toFixed(3)}  y ${(+data.my).toFixed(3)}  z ${(+data.mz).toFixed(3)}`,
      ],
      [
        "BME",
        `${(+data.temp).toFixed(1)} C / ${(+data.pressure).toFixed(1)} hPa / ${(+data.altitude).toFixed(1)} m / ${(+data.humidity).toFixed(1)} %`,
      ],
      ["ADC", `batt ${data.battRaw} / light ${data.lightRaw}`],
    ];
  }, [data]);
  const systemRows = useMemo<[string, string][]>(() => {
    return [
      ["Link", connected ? "LOCKED" : connectError ? "FAIL" : "SEARCH"],
      ["WebSocket", connectionState],
      ["SAT", deviceId || "--"],
      ["WiFi", health?.wifi_status || "--"],
      ["WiFi IP", health?.ip || "--"],
      ["Telemetry", telemetryFresh ? "LIVE" : "STALE"],
      ["Telemetry Age", telemetryAgeMs < 0 ? "--" : `${telemetryAgeMs} ms`],
      ["Capture Tokens", String(captureTokens)],
      ["Calibration", calStatus || "--"],
      ["Last Message", wsLastMessage || health?.last_satellite_message || "--"],
      [
        "Payload Bytes",
        health?.last_telemetry_size != null
          ? String(health.last_telemetry_size)
          : "--",
      ],
    ];
  }, [
    captureTokens,
    connectError,
    connected,
    connectionState,
    deviceId,
    health,
    calStatus,
    telemetryAgeMs,
    telemetryFresh,
    wsLastMessage,
  ]);

  const { percent, daysLeft } = useMemo(() => {
    const now = new Date();
    const s = new Date(now.getFullYear(), 0, 1);
    const e = new Date(now.getFullYear() + 1, 0, 1);
    const p =
      ((now.getTime() - s.getTime()) / (e.getTime() - s.getTime())) * 100;
    const d = Math.ceil((e.getTime() - now.getTime()) / 86400000);
    return { percent: p.toFixed(2), daysLeft: d };
  }, []);

  const satLinked = connected || telemetryFresh || hasRtcData;
  const topBarItems: Array<{
    key: string;
    icon: ReactNode;
    tone: "ok" | "warn" | "danger" | "accent";
    label: string;
    fixedW?: number;
  }> = [
    {
      key: "link",
      icon: connected ? <FiWifi /> : <FiWifiOff />,
      tone: connected ? "ok" : connectError ? "danger" : "warn",
      label: connected
        ? "LINK: LOCKED"
        : connectError
          ? "LINK: DISCONNECTED"
          : "LINK: SEARCHING",
    },
    {
      key: "ws",
      icon: <FiActivity />,
      tone: connectionTone(connectionState),
      label: `WS : ${connectionState}`,
    },
    {
      key: "telem",
      icon: <FiActivity />,
      tone: telemetryFresh ? "ok" : "danger",
      label: telemetryFresh ? "TELEM : LIVE" : "TELEM : DISCONNECTED",
    },
    {
      key: "bme",
      icon: <FiCloud />,
      tone: hasBmeData ? "ok" : "danger",
      label: hasBmeData ? "BME : FILTERED" : "BME : DISCONNECTED",
    },
    {
      key: "imu",
      icon: <FiCpu />,
      tone: hasImuData ? "ok" : "danger",
      label: hasImuData ? "IMU : ATTITUDE" : "IMU : DISCONNECTED",
    },
    {
      key: "sat",
      icon: <FiAward />,
      tone: satLinked ? "accent" : "danger",
      label: satLinked ? `SAT : ${deviceId}` : "SAT : DISCONNECTED",
    },
    {
      key: "rtc",
      icon: <FiClock />,
      tone: hasRtcData ? "accent" : "danger",
      label: `RTC : ${hasRtcData ? displayDateTime : "DISCONNECTED"}`,
      fixedW: 260,
    },
  ];

  const commandCatalog: [string, string][] = [
    ["GRANT_TOKENS 10", "Image capture token +10"],
    ["RTC_SET yyyy-mm-ddThh:mm:ss", "Manual RTC sync"],
    ["CAPTURE", "ESP32-CAM still capture"],
    ["FLASH_ON / FLASH_OFF", "ESP32 flash LED control"],
    ["UNO_LED_ON / UNO_LED_OFF", "Payload LED control"],
    ["RESET_ATTITUDE_ZERO", "Use current pose as zero"],
    ["CAL_GYRO", "Gyroscope calibration"],
    ["CAL_ACCEL", "Accelerometer calibration"],
    ["CAL_MAG", "Magnetometer calibration"],
    ["CAL_FULL / CAL_RESET", "Calibration workflow"],
  ];
  const eventTagColor = (tag: string) => {
    if (tag === "SATLOG") return "#d8ff5f";
    if (tag === "INFO") return "#c28fff";
    if (tag === "CMD") return "#7ef4a5";
    if (tag === "CAM") return "#ffe26f";
    if (tag === "EXPORT") return "#ff7d7d";
    return "#d7e7ff";
  };
  const calibrationMessage =
    calStatus && calStatus !== "NORMAL" ? calibrationMessages[calStatus] : "";

  if (!qs.has("legacy")) return <MissionConsole
    health={health} onDisconnect={onDisconnect} data={data} samples={telemetryHistory} attitude={displayAttitude} demo={!!isMaster}
    zeroOffset={attitudeZeroRef.current} connection={connectionState} device={deviceId} events={events} image={imageSrc}
    tokens={captureTokens} busy={captureBusy || rtcBusy || cmdBusy} led={ledOn} unoLed={unoLedOn}
    calibration={String(calStatus)} capture={capture} toggleLed={toggleLed} toggleUnoLed={toggleUnoLed}
    zero={resetAttitudeZero} calibrate={sendCalibrationCommand} rtc={resetRtcToLocalNow}
    grant={() => grantTokens(10)} exportMission={downloadMissionCSV} exportEvents={downloadEventCSV}
    exportImage={downloadRotatedImage} command={cmdInput} setCommand={setCmdInput} sendCommand={sendCmd}
  />;

  return (
    <DashboardLayout $overview={tab === "overview"}>
      <DashboardBackdrop>
        <BaseDark />
        <GlowOne />
        <GlowTwo />
        <GlowThree />
        <GridLayer />
        <GridLayerFine />
        <CenterBloom />
        <NoiseLayer />
        <Vignette />
      </DashboardBackdrop>

      <Header>
        <Brand>
          <img src={Logo} alt="Logo" />
          <h1>
            <strong style={{ fontSize: 18 }}>MIRA-LAUNCHPAD</strong>
            &emsp;MISSION CONTROL
          </h1>
        </Brand>
        <StatusBar>
          <ThemeToggle />
          {topBarItems.map((item) => (
            <Pill
              key={item.key}
              tone={isMaster && item.key === "link" ? "accent" : item.tone}
              fixedW={item.fixedW}
            >
              {isMaster && item.key === "link" ? <FiAward /> : item.icon}
              {isMaster && item.key === "link"
                ? "LINK: MASTER OVERRIDE"
                : item.label}
            </Pill>
          ))}
        </StatusBar>
      </Header>

      {calibrationMessage && (
        <CalibrationBanner>
          <FiCpu />
          <span>{calibrationMessage}</span>
        </CalibrationBanner>
      )}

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
          <YearCard>
            <YearRow>
              <span>Year</span>
              <span>{percent}%</span>
            </YearRow>

            <ProgressTrack>
              <ProgressFill pct={Number(percent)} />
            </ProgressTrack>

            <YearRow style={{ marginTop: 5 }}>
              <span>Days left</span>
              <b style={{ color: "var(--text)" }}>{daysLeft}</b>
            </YearRow>

            <div
              style={{
                marginTop: 5,
                display: "flex",
                alignItems: "center",
                gap: 8,
                color: "var(--muted)",
                fontSize: 11.5,
              }}
            >
              <FaInstagram style={{ opacity: 0.82 }} />
              <a
                href="https://instagram.com/progress_of_years"
                target="_blank"
                rel="noreferrer"
                style={{ color: "var(--text)", textDecoration: "none" }}
              >
                progress_of_years
              </a>
            </div>
          </YearCard>
        </SideTop>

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
              <FiCamera /> Capture{" "}
              {captureTokens > 0 ? `(${captureTokens})` : "(Locked)"}{" "}
              <Kbd>C</Kbd>
            </Button>
            <Button onClick={resetRtcToLocalNow}>
              <FiClock /> RTC Reset Local <Kbd>T</Kbd>
            </Button>
            <Button onClick={() => grantTokens(10)}>
              <FiAward />
              <span style={{ flex: 1, textAlign: "center" }}>
                Grant 10 Tokens
              </span>
              <Kbd>G</Kbd>
            </Button>
          </div>
        </div>
      </Sidebar>

      {/* Main */}
      <Main>
        {/* OVERVIEW */}
        {tab === "overview" && (
          <Grid>
            <OverviewAttitudeCard>
                <CardTitle>Attitude / Orientation</CardTitle>
                <OverviewHeroGrid>
                  <CubePanel>
                    <Canvas
                      gl={{ antialias: true }}
                      dpr={window.devicePixelRatio}
                      camera={{ position: [2.3, 2, 2.3], fov: 45 }}
                      style={{ width: "100%", height: "100%" }}
                    >
                      <ambientLight intensity={isLightTheme ? 0.38 : 0.6} />
                      <directionalLight
                        position={[5, 5, 5]}
                        intensity={isLightTheme ? 0.82 : 1}
                      />
                      <OrientationCube
                        roll={visualRoll}
                        pitch={visualPitch}
                        yaw={visualYaw}
                        espLed={ledOn}
                        unoLed={unoLedOn}
                      />
                    </Canvas>
                  </CubePanel>
                  <HorizonIndicator roll={visualRoll} pitch={visualPitch} />
                  <AltimeterTape altitude={altitudeMeters} max={100} />
                </OverviewHeroGrid>

                <OverviewMetricsRow>
                  <MiniMetric
                    icon={<FiActivity />}
                    label="Roll"
                    value={`${targetRoll.toFixed(1)}°`}
                  />
                  <MiniMetric
                    icon={<FiActivity />}
                    label="Pitch"
                    value={`${targetPitch.toFixed(1)}°`}
                  />
                  <MiniMetric
                    icon={<FiActivity />}
                    label="Yaw"
                    value={`${targetYaw.toFixed(1)}°`}
                  />
                </OverviewMetricsRow>

                <CalibrationActions>
                  <Button onClick={resetAttitudeZero} title="Reset Attitude Zero (R)">
                    <FiRotateCcw /> Zero <Kbd>R</Kbd>
                  </Button>
                  <Button onClick={() => sendCalibrationCommand("CAL_GYRO")}>
                    <FiCpu /> Gyro Cal
                  </Button>
                  <Button onClick={() => sendCalibrationCommand("CAL_ACCEL")}>
                    <FiActivity /> Accel Cal
                  </Button>
                  <Button onClick={() => sendCalibrationCommand("CAL_MAG")}>
                    <FiGrid /> Mag Cal
                  </Button>
                  <Button onClick={() => sendCalibrationCommand("CAL_FULL")}>
                    <FiAward /> Full Cal
                  </Button>
                  <Button onClick={() => sendCalibrationCommand("CAL_RESET")}>
                    <FiRotateCcw /> Reset Cal
                  </Button>
                </CalibrationActions>
              </OverviewAttitudeCard>

                <OverviewOpticalCard>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      marginBottom: 10,
                    }}
                  >
                    <CardTitle style={{ margin: 0 }}>Optical Feed</CardTitle>
                    <TokenHud>
                      <TokenHudLabel>TOKENS :</TokenHudLabel>
                      <TokenHudSlots>
                        {Array.from({ length: 10 }, (_, idx) => (
                          <TokenHudSlot
                            key={idx}
                            $filled={idx < captureTokens}
                            title={idx < captureTokens ? "charged" : "spent"}
                          />
                        ))}
                      </TokenHudSlots>
                    </TokenHud>
                  </div>
                  <OpticalFrame>
                    <img
                      src={imageSrc || MiraPIC}
                      alt="capture"
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "contain",
                        transform: imageSrc ? "rotate(180deg)" : "none",
                      }}
                    />
                  </OpticalFrame>
                </OverviewOpticalCard>

                <OverviewPowerCard>
                  <CardTitle>Power / EPS Status</CardTitle>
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
                      <Metric
                        label="Bus Voltage"
                        value={`${volt.toFixed(2)} V`}
                      />
                      <Metric label="Charge State" value={powerState} />
                    </div>
                  </div>

                  <VoltageGraph>
                    <VoltageGraphHead>
                      <VoltageGraphLabel>
                        Battery State of Charge Trend
                      </VoltageGraphLabel>
                      <VoltageGraphValue>{battPct.toFixed(0)}%</VoltageGraphValue>
                    </VoltageGraphHead>
                    <VoltageChartFrame>
                      <ChartBox
                        data={chartBatteryPct}
                        compact
                        flush
                        series={[
                          ["batteryPct", "#f28c28", "Battery (%)"],
                        ]}
                      />
                    </VoltageChartFrame>
                  </VoltageGraph>

                  <RiskMeter>
                    <RiskMeterHead>
                      <span>Power Mode / Risk State</span>
                      <strong style={{ color: "var(--text)" }}>
                        {powerState}
                      </strong>
                    </RiskMeterHead>
                    <RiskMeterTrack>
                      <RiskMeterFill
                        pct={battPct}
                        $tone={powerDiagnostics.riskTone}
                      />
                    </RiskMeterTrack>
                  </RiskMeter>

                  <PowerInsightGrid>
                    <PowerInsight $tone={powerDiagnostics.directionTone}>
                      <PowerInsightLabel>Direction</PowerInsightLabel>
                      <PowerInsightValue>
                        {powerDiagnostics.direction}
                      </PowerInsightValue>
                    </PowerInsight>
                    <PowerInsight $tone={powerDiagnostics.riskTone}>
                      <PowerInsightLabel>Runtime</PowerInsightLabel>
                      <PowerInsightValue>
                        {powerDiagnostics.runtime}
                      </PowerInsightValue>
                    </PowerInsight>
                    <PowerInsight $tone={powerDiagnostics.adcTone}>
                      <PowerInsightLabel>ADC Health</PowerInsightLabel>
                      <PowerInsightValue>
                        {powerDiagnostics.adcHealth}
                      </PowerInsightValue>
                    </PowerInsight>
                  </PowerInsightGrid>

                  <div style={{ marginTop: 14 }}>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: "var(--muted)",
                        letterSpacing: ".02em",
                        marginBottom: 8,
                      }}
                    >
                      CDS Sensor / Light Bus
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
                  </div>
                </OverviewPowerCard>

            <OverviewStatusCard>
              <CardTitle>BME-280 / System Status</CardTitle>
              <EnvironmentGrid>
                <MiniMetric label="Temperature" value={data ? `${(+data.temp).toFixed(1)} °C` : "--"} />
                <MiniMetric label="Pressure" value={data ? `${(+data.pressure).toFixed(1)} hPa` : "--"} />
                <MiniMetric label="Altitude · sea level" value={data ? `${(+data.altitude).toFixed(1)} m` : "--"} />
                <MiniMetric label="Humidity" value={data ? `${(+data.humidity).toFixed(1)} %` : "--"} />
              </EnvironmentGrid>
              <SensorSnapshot>
                <div><span>EPS · Battery ADC</span><strong>{data?.battRaw ?? "--"}</strong></div>
                <div><span>Light ADC</span><strong>{data?.lightRaw ?? "--"}</strong></div>
                <div><span>RTC</span><span>{displayDateTime || utc}</span></div>
                <pre aria-label="MPU-9250 sensor readings">
                  {[
                    "MPU-9250     X       Y       Z",
                    ...([['A', 'ax', 'ay', 'az'], ['G', 'gx', 'gy', 'gz'], ['M', 'mx', 'my', 'mz']] as const).map(([label, ...axes]) =>
                      `${label}  ${axes.map(axis => data ? (+data[axis]).toFixed(3).padStart(8) : "     ---").join(" ")}`
                    ),
                  ].join("\n")}
                </pre>
              </SensorSnapshot>
              <StatusRows>
                {systemRows.map(([label, value]) => (
                  <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                ))}
              </StatusRows>
              <ExportActions>
                <Button onClick={downloadMissionCSV} title="Export Mission Log CSV (D)"><FiDownload /> Mission <Kbd>D</Kbd></Button>
                <Button onClick={downloadEventCSV} title="Export Event Log CSV (E)"><FiDownload /> Events <Kbd>E</Kbd></Button>
                <Button onClick={downloadRotatedImage} title="Download Image (I)"><FiDownload /> Image <Kbd>I</Kbd></Button>
              </ExportActions>
              <div style={{ textAlign: "center", fontSize: 9, lineHeight: 1.2, letterSpacing: ".08em", color: "var(--muted)" }}>
                THE SPACE, CLOSER THAN EVER.
              </div>
            </OverviewStatusCard>
          </Grid>
        )}

        {/* TELEMETRY */}
        {tab === "telemetry" && (
          <PageGrid>
            <Card>
              <CardTitle>Accelerometer</CardTitle>
              <ChartBox
                data={chartAccel}
                series={[
                  ["ax", "#b8d1ff"],
                  ["ay", "#ffd0b1"],
                  ["az", "#eaf2ff"],
                ]}
              />
            </Card>
            <Card>
              <CardTitle>Gyroscope</CardTitle>
              <ChartBox
                data={chartGyro}
                series={[
                  ["gx", "#9fe4d0"],
                  ["gy", "#b8d1ff"],
                  ["gz", "#ffd0b1"],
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
            <Card>
              <CardTitle>Latest Telemetry Snapshot</CardTitle>
              <TerminalBlock
                style={{
                  maxHeight: 220,
                  overflow: "auto",
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                  fontSize: 12,
                  lineHeight: 1.55,
                  whiteSpace: "pre-wrap",
                }}
              >
                {monoRows(latestTelemetryRows)}
              </TerminalBlock>
            </Card>
            <Card>
              <CardTitle>Link / Device Status</CardTitle>
              <TerminalBlock
                style={{
                  maxHeight: 220,
                  overflow: "auto",
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                  fontSize: 12,
                  lineHeight: 1.55,
                  whiteSpace: "pre-wrap",
                }}
              >
                {monoRows(systemRows)}
              </TerminalBlock>
            </Card>
          </PageGrid>
        )}

        {/* LOGS */}
        {tab === "logs" && (
          <PageGrid>
            <Card>
              <CardTitle>Mission Log</CardTitle>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <Button onClick={downloadMissionCSV}>
                  <FiDownload /> Export Mission Log CSV <Kbd>D</Kbd>
                </Button>
              </div>
              <TerminalBlock
                ref={missionBoxRef}
                style={{
                  maxHeight: 440,
                  overflow: "auto",
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                  fontSize: 9,
                  lineHeight: 1.45,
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
                        gridTemplateColumns: "52px 52px 1fr",
                        gap: 10,
                        alignItems: "baseline",
                        padding: "2px 0",
                      }}
                    >
                      <span
                        style={{ color: "var(--muted)" }}
                      >{`${hh}:${mm}:${ss}`}</span>
                      <span
                        style={{
                          color: eventTagColor("SATLOG"),
                          fontWeight: 700,
                        }}
                      >
                        [SATLOG]
                      </span>
                      <span>{arr.join(" ")}</span>
                    </div>
                  );
                })}
              </TerminalBlock>
            </Card>

            <Card>
              <CardTitle>Event Log</CardTitle>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <Button onClick={downloadEventCSV}>
                  <FiDownload /> Export Event Log CSV <Kbd>E</Kbd>
                </Button>
              </div>
              <TerminalBlock
                ref={eventBoxRef}
                style={{
                  maxHeight: 440,
                  overflow: "auto",
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                  fontSize: 12,
                  lineHeight: 1.5,
                }}
              >
                {events.map((l, i) => (
                  <div
                    key={i}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "70px 96px 1fr",
                      gap: 10,
                      alignItems: "baseline",
                      padding: "3px 0",
                    }}
                  >
                    <span style={{ color: "var(--muted)" }}>{l.t}</span>
                    <span
                      style={{ color: eventTagColor(l.tag), fontWeight: 700 }}
                    >
                      [{l.tag}]
                    </span>
                    <span>{l.msg}</span>
                  </div>
                ))}
              </TerminalBlock>
            </Card>

            <Card>
              <CardTitle>Satellite Command</CardTitle>
              <div style={{ display: "grid", gap: 8 }}>
                <CommandInput
                  value={cmdInput}
                  onChange={(e) => setCmdInput(e.target.value)}
                  placeholder="GRANT_TOKENS 10 / RTC_SET 2026-04-13T20:30:00"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void sendCmd();
                  }}
                />
                <Button onClick={sendCmd}>
                  <FiActivity /> SEND CMD <Kbd>Enter</Kbd>
                </Button>
                <div style={{ fontSize: 11, color: "var(--muted)" }}>
                  Tokens: {captureTokens} · Telemetry age:{" "}
                  {telemetryAgeMs < 0 ? "--" : `${telemetryAgeMs} ms`}
                </div>
              </div>
            </Card>

            <Card>
              <CardTitle>Command Reference</CardTitle>
              <TerminalBlock
                style={{
                  maxHeight: 220,
                  overflow: "auto",
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                  fontSize: 12,
                  lineHeight: 1.55,
                  whiteSpace: "pre-wrap",
                }}
              >
                {monoRows(commandCatalog)}
              </TerminalBlock>
            </Card>
          </PageGrid>
        )}
      </Main>
    </DashboardLayout>
  );
};

/* --- Small presentational --- */
const MiniMetric: FC<{
  icon?: React.ReactNode;
  label: string;
  value: string;
}> = ({ icon, label, value }) => (
  <MetricCard>
    <MetricHead>
      {icon} {label}
    </MetricHead>
    <MetricValue>{value}</MetricValue>
  </MetricCard>
);

const Metric: FC<{ label: string; value: string }> = ({ label, value }) => (
  <MetricRow>
    <MetricRowLabel>{label}</MetricRowLabel>
    <MetricRowValue>{value}</MetricRowValue>
  </MetricRow>
);

const ChartBox: FC<{
  data: any[];
  series: SeriesSpec[];
  compact?: boolean;
  flush?: boolean;
}> = ({ data, series, compact = false, flush = false }) => {
  const { theme } = useMiraTheme();
  const isLight = theme === "light";
  const hasData = data.length > 0;
  const chartGrid = isLight ? "rgba(24,34,49,0.18)" : "rgba(255,255,255,0.07)";
  const chartAxis = isLight ? "rgba(24,34,49,0.28)" : "rgba(255,255,255,0.08)";
  const chartTick = isLight ? "rgba(36,50,68,0.82)" : "rgba(212,222,236,0.66)";
  const tooltipBg = isLight
    ? "linear-gradient(180deg, rgba(255,255,255,0.96), rgba(239,245,252,0.92))"
    : "linear-gradient(180deg, rgba(20,24,32,0.92), rgba(12,15,20,0.86))";

  return (
    <ChartFrame $compact={compact} $flush={flush}>
      {!hasData && <ChartEmpty>Waiting for telemetry</ChartEmpty>}
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={
            flush
              ? { top: 6, right: 4, bottom: 2, left: -28 }
              : { top: 5, right: 5, bottom: 5, left: 5 }
          }
        >
          <CartesianGrid stroke={chartGrid} strokeDasharray="3 3" />
          <XAxis
            dataKey="time"
            tick={{ fontSize: 10, fill: chartTick }}
            interval={3}
            tickCount={6}
            axisLine={{ stroke: chartAxis }}
            tickLine={{ stroke: chartAxis }}
          />
          <YAxis
            // An explicit undefined overrides Recharts' axis width default.
            // Keep it numeric so plot offsets and SVG coordinates stay finite.
            width={flush ? 30 : 60}
            tick={{ fontSize: flush ? 9 : 10, fill: chartTick }}
            axisLine={{ stroke: chartAxis }}
            tickLine={{ stroke: chartAxis }}
          />
          <Tooltip
            contentStyle={{
              background: tooltipBg,
              border: `1px solid ${
                isLight ? "rgba(24,34,49,0.12)" : "rgba(255,255,255,0.1)"
              }`,
              borderRadius: 16,
              boxShadow: isLight
                ? "0 20px 40px rgba(24,34,49,0.1)"
                : "0 20px 40px rgba(0,0,0,0.28)",
              backdropFilter: "blur(18px) saturate(150%)",
              WebkitBackdropFilter: "blur(18px) saturate(150%)",
              color: isLight ? "#172232" : "#eef3fb",
            }}
            labelStyle={{ color: chartTick }}
          />
          {!flush && (
            <Legend
              wrapperStyle={{
                fontSize: 10.5,
                color: isLight ? "#33445b" : "#d5dfec",
              }}
            />
          )}

          {series.map((s, i) => {
            const [k, color, label] = s;
            return (
              <Line
                key={`${k}-${i}`}
                type="linear"
                dataKey={k}
                name={label ?? k}
                stroke={color}
                connectNulls
                dot={{ r: 2.75, strokeWidth: 1.25, stroke: "#0b0e13", fill: color }}
                activeDot={{ r: 3.5, strokeWidth: 0, fill: color }}
                isAnimationActive={false}
                strokeWidth={1.8}
                strokeOpacity={0.95}
              />
            );
          })}
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
};

const AltimeterTape: FC<{ altitude: number; max?: number }> = ({
  altitude,
  max = 300,
}) => {
  const safeAlt = clamp(Number.isFinite(altitude) ? altitude : 0, -max, max);
  const markerPct = clamp(((max - safeAlt) / (max * 2)) * 100, 0, 100);

  return (
    <AltimeterShell>
      <div
        style={{
          fontSize: 10.5,
          color: "var(--muted)",
          letterSpacing: ".14em",
        }}
      >
        ALT
      </div>

      <div
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          display: "grid",
          placeItems: "center",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: 4,
            right: 4,
            fontSize: 10,
            color: "var(--muted)",
          }}
        >
          +{max}
        </div>

        <AltimeterTrack>
          <AltimeterCenterLine />
          <AltimeterMarker $pct={markerPct} />
        </AltimeterTrack>

        <div
          style={{
            position: "absolute",
            top: "50%",
            right: 0,
            fontSize: 10,
            color: "var(--muted)",
            transform: "translateY(-50%)",
          }}
        >
          0
        </div>

        <div
          style={{
            position: "absolute",
            bottom: 4,
            right: 4,
            fontSize: 10,
            color: "var(--muted)",
          }}
        >
          -{max}
        </div>
      </div>

      <AltimeterReadout>{safeAlt.toFixed(1)} m</AltimeterReadout>
    </AltimeterShell>
  );
};

const HorizonIndicator: FC<{ roll: number; pitch: number }> = ({
  roll,
  pitch,
}) => {
  const bankDir =
    Math.abs(roll) < 1.5 ? "LEVEL" : roll > 0 ? "STARBOARD" : "PORT";
  const pitchState =
    Math.abs(pitch) < 1.5 ? "NEUTRAL" : pitch > 0 ? "NOSE UP" : "NOSE DOWN";

  return (
    <HorizonShell>
      <div
        style={{
          fontSize: 10.5,
          color: "var(--muted)",
          letterSpacing: ".14em",
          textAlign: "center",
        }}
      >
        HORIZON
      </div>

      <div
        style={{
          width: "100%",
          display: "grid",
          justifyItems: "center",
          gap: 10,
        }}
      >
        <div
          style={{
            width: "100%",
            display: "flex",
            justifyContent: "space-between",
            fontSize: 10.5,
            color: "var(--muted)",
            letterSpacing: ".08em",
          }}
        >
          <span>
            BANK {roll >= 0 ? "+" : ""}
            {roll.toFixed(1)}°
          </span>
          <span>{pitchState}</span>
        </div>

        <HorizonCircle>
          <HorizonWorld $roll={roll} $pitch={pitch}>
            <HorizonSky />
            <HorizonGround />
            <HorizonLine />
            <HorizonPitchMark $y={-34} $w={42} />
            <HorizonPitchMark $y={-18} $w={68} />
            <HorizonPitchMark $y={18} $w={68} />
            <HorizonPitchMark $y={34} $w={42} />
          </HorizonWorld>
          <HorizonMask />
          <HorizonCenter />
        </HorizonCircle>
      </div>

      <HorizonReadoutRow>
        <HorizonReadout>
          <HorizonReadoutLabel>Pitch</HorizonReadoutLabel>
          <HorizonReadoutValue>
            {pitch >= 0 ? "+" : ""}
            {pitch.toFixed(1)}°
          </HorizonReadoutValue>
        </HorizonReadout>
        <HorizonReadout>
          <HorizonReadoutLabel>Bank</HorizonReadoutLabel>
          <HorizonReadoutValue>{bankDir}</HorizonReadoutValue>
        </HorizonReadout>
        <HorizonReadout>
          <HorizonReadoutLabel>Reference</HorizonReadoutLabel>
          <HorizonReadoutValue>Earth</HorizonReadoutValue>
        </HorizonReadout>
      </HorizonReadoutRow>
    </HorizonShell>
  );
};

function lightEmoji(pct: number) {
  if (pct > 66) return "☀️";
  if (pct > 33) return "🌇";
  return "🌙";
}

export default Dashboard;
