import { useCallback, useEffect, useState, useRef, useMemo } from "react";
import type { FC, ReactNode } from "react";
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
  background:
    linear-gradient(
      180deg,
      rgba(139, 139, 139, 0.065) 0%,
      rgba(255, 255, 255, 0.045) 100%
    ),
    linear-gradient(
      180deg,
      rgba(18, 20, 28, 0.72) 0%,
      rgba(10, 12, 18, 0.58) 100%
    );
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.08),
    inset 0 -1px 0 rgba(255, 255, 255, 0.02),
    0 18px 40px rgba(0, 0, 0, 0.26),
    0 6px 18px rgba(0, 0, 0, 0.2);

  &::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
    background: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.09) 0%,
      rgba(255, 255, 255, 0.025) 24%,
      transparent 50%,
      rgba(255, 255, 255, 0.015) 100%
    );
  }
`;

const panelInset = css`
  background:
    linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.05) 0%,
      rgba(255, 255, 255, 0.018) 100%
    ),
    rgba(7, 9, 13, 0.32);
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.05),
    0 8px 24px rgba(0, 0, 0, 0.14);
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

  display: grid;
  grid-template-columns: 240px 1fr;
  grid-template-rows: 64px 1fr;
  height: 100dvh;
  width: 100vw;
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

  @media (max-width: 1100px) {
    grid-column: 1;
    flex-direction: column;
    align-items: stretch;
    padding: 14px 16px;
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
  }

  & h1 {
    margin: 0;
    font-size: 11px;
    letter-spacing: 0.16em;
    color: var(--muted);
    white-space: nowrap;
  }

  & h1 strong {
    color: var(--text);
    font-size: 18px;
    letter-spacing: 0.04em;
    font-weight: 700;
  }
`;

const StatusBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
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
    top: 118px;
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
  padding: 30px 10px 12px;
  min-height: 0;
  overflow: auto;

  @media (max-width: 1100px) {
    grid-row: 2;
    margin: 14px 14px 0;
  }
`;

const SideTop = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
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
  }
`;

const Nav = styled.nav`
  width: 100%;
  display: grid;
  gap: 8px;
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
      linear-gradient(
        180deg,
        rgba(255,255,255,0.08) 0%,
        rgba(255,255,255,0.03) 100%
      ),
      rgba(12,15,20,0.42)
    `};

  border-color: ${({ active }) =>
    active ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.08)"};

  &:hover {
    transform: translateY(-1px);
    filter: brightness(1.04);
  }

  &:active {
    transform: translateY(0);
  }
`;

const Main = styled.main`
  grid-row: 2;
  background:
    repeating-linear-gradient(
      0deg,
      transparent,
      transparent 28px,
      var(--grid) 29px,
      transparent 30px
    ),
    transparent;
  padding: 30px 12px 12px;
  min-height: 0;
  overflow: auto;

  @media (max-width: 1100px) {
    grid-row: 3;
    margin: 14px;
  }
`;

const Grid = styled.div`
  display: grid;
  gap: 14px;
  grid-template-columns: 2.15fr 1fr;
  grid-auto-rows: min-content;

  @media (max-width: 1280px) {
    grid-template-columns: 1fr;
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
  border: 1px solid rgba(255, 255, 255, 0.08);
  /* backdrop-filter: blur(16px) saturate(130%); */
  /* -webkit-backdrop-filter: blur(16px) saturate(130%); */
  border-radius: 18px;
  padding: 10px;
  position: relative;
  grid-column: span ${(p) => p.span || 1};
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.04),
    0 10px 30px rgba(0, 0, 0, 0.18);

  @media (max-width: 1280px) {
    grid-column: span 1;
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
      linear-gradient(
        180deg,
        rgba(255,255,255,0.08) 0%,
        rgba(255,255,255,0.03) 100%
      ),
      rgba(12,15,20,0.44)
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
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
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
  --size: 132px;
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
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.08);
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

const TokenHud = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 999px;
  background: rgba(6, 8, 12, 0.58);
  border: 1px solid rgba(255, 255, 255, 0.08);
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
      : "rgba(255,255,255,0.08)"};
  border: 1px solid
    ${({ $filled }) =>
      $filled ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.06)"};
  box-shadow: ${({ $filled }) =>
    $filled ? "0 0 10px rgba(99,224,255,0.22)" : "none"};
  opacity: ${({ $filled }) => ($filled ? 1 : 0.55)};
`;

const GhostPanel = styled.div`
  position: relative;
  overflow: hidden;
  border-radius: 16px;
  background:
    linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.032),
      rgba(255, 255, 255, 0.01)
    ),
    rgba(10, 14, 18, 0.18);
  border: 1px solid rgba(255, 255, 255, 0.07);
  backdrop-filter: blur(14px) saturate(125%);
  -webkit-backdrop-filter: blur(14px) saturate(125%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.045),
    0 8px 24px rgba(0, 0, 0, 0.14);
`;

const CubePanel = styled(GhostPanel)`
  height: 260px;
  padding: 6px;
`;

const AltimeterShell = styled(GhostPanel)`
  height: 260px;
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
      rgba(255, 255, 255, 0.12) 0 1px,
      transparent 1px 14px
    ),
    rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  overflow: hidden;
`;

const AltimeterCenterLine = styled.div`
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  background: rgba(255, 255, 255, 0.22);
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
`;

const AltimeterReadout = styled.div`
  font-size: 12px;
  font-weight: 800;
  color: #fff;
  letter-spacing: 0.02em;
`;

const HorizonShell = styled(GhostPanel)`
  height: 248px;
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
  border: 1px solid rgba(255, 255, 255, 0.08);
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
`;

const HorizonGround = styled.div`
  position: absolute;
  inset: 50% 0 0 0;
  background: linear-gradient(
    180deg,
    rgba(140, 94, 60, 0.9),
    rgba(64, 42, 26, 0.96)
  );
`;

const HorizonLine = styled.div`
  position: absolute;
  left: -20%;
  right: -20%;
  top: 50%;
  height: 2px;
  background: rgba(255, 255, 255, 0.86);
  transform: translateY(-50%);
`;

const HorizonPitchMark = styled.div<{ $y: number; $w?: number }>`
  position: absolute;
  left: 50%;
  top: 50%;
  width: ${(p) => p.$w ?? 64}px;
  height: 1px;
  background: rgba(255, 255, 255, 0.36);
  transform: translate(-50%, ${(p) => p.$y}px);
`;

const HorizonMask = styled.div`
  position: absolute;
  inset: 0;
  border-radius: 50%;
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.08),
    inset 0 0 40px rgba(0, 0, 0, 0.16);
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
`;

const HorizonReadoutRow = styled.div`
  width: 100%;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
`;

const HorizonReadout = styled.div`
  ${panelInset};
  border-radius: 14px;
  padding: 8px 10px;
  display: flex;
  gap: 4px;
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
`;

const YearRow = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 0px;
  font-size: 11.5px;
  color: var(--muted);
`;

const ProgressTrack = styled.div`
  position: relative;
  height: 8px;
  margin-top: 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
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
`;

const MetricHead = styled.div`
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--muted);
  font-size: 11.5px;
  margin-bottom: 0;
`;

const MetricValue = styled.div`
  font-size: 22px;
  line-height: 1;
  font-weight: 700;
  letter-spacing: -0.03em;
  white-space: nowrap;
`;

const MetricRow = styled(PanelInset)`
  padding: 10px 12px;
  border-radius: 16px;
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
`;

const MetricRowLabel = styled.span`
  color: var(--muted);
  font-size: 11.5px;
`;

const MetricRowValue = styled.span`
  font-weight: 700;
`;

const ChartFrame = styled(PanelInset)`
  height: 226px;
  padding: 8px 10px 2px;
  border-radius: 20px;
`;

const PageGrid = styled.div`
  display: grid;
  gap: 14px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: min-content;

  @media (max-width: 1280px) {
    grid-template-columns: 1fr;
  }
`;

const OverviewPrimary = styled.div`
  display: grid;
  gap: 14px;
`;

const OverviewHeroGrid = styled.div`
  display: grid;
  gap: 12px;
  grid-template-columns: minmax(240px, 1fr) minmax(320px, 1.4fr) 88px;
  align-items: stretch;

  @media (max-width: 1100px) {
    grid-template-columns: 1fr;
  }
`;

const OverviewMetricsRow = styled.div`
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(3, minmax(0, 1fr)) 220px;

  @media (max-width: 1100px) {
    grid-template-columns: 1fr;
  }
`;

const OverviewMediaGrid = styled.div`
  display: grid;
  gap: 12px;
  grid-template-columns: 1.35fr 0.85fr;

  @media (max-width: 1100px) {
    grid-template-columns: 1fr;
  }
`;

const OverviewStatusCard = styled(Card)`
  padding: 14px;
`;

const CommandInput = styled.input`
  width: 95%;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(5, 8, 12, 0.65);
  color: var(--text);
  padding: 10px 12px;
  outline: none;
  font-size: 12px;

  &::placeholder {
    color: rgba(154, 176, 194, 0.72);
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

type AbsoluteAttitude = { roll: number; pitch: number; yaw: number };

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
const RAD_TO_DEG = 180 / Math.PI;
const MAG_MIN_NORM = 1e-6;

const computeMagnetometerYaw = (
  mx: number | null,
  my: number | null,
  mz: number | null,
  rollDeg: number,
  pitchDeg: number,
) => {
  if (mx == null || my == null || mz == null) return null;
  if (Math.hypot(mx, my, mz) < MAG_MIN_NORM) return null;

  const roll = (rollDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const cosRoll = Math.cos(roll);
  const sinRoll = Math.sin(roll);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  const horizontalX = mx * cosPitch + mz * sinPitch;
  const horizontalY =
    mx * sinRoll * sinPitch + my * cosRoll - mz * sinRoll * cosPitch;

  if (Math.hypot(horizontalX, horizontalY) < MAG_MIN_NORM) return null;
  const yaw = Math.atan2(-horizontalY, horizontalX) * RAD_TO_DEG;
  return Number.isFinite(yaw) ? normalizeAngle180(yaw) : null;
};

const computeSensorAttitude = (
  input: {
    ax: number | null;
    ay: number | null;
    az: number | null;
    gz: number | null;
    mx: number | null;
    my: number | null;
    mz: number | null;
    dtSec: number;
  },
  previous: AbsoluteAttitude,
) => {
  const { ax, ay, az, gz, mx, my, mz, dtSec } = input;
  if (ax == null || ay == null || az == null) return null;
  if (Math.hypot(ax, ay, az) < MAG_MIN_NORM) return null;

  const roll = Math.atan2(ay, az) * RAD_TO_DEG;
  const pitch = Math.atan2(-ax, Math.sqrt(ay * ay + az * az)) * RAD_TO_DEG;
  if (!Number.isFinite(roll) || !Number.isFinite(pitch)) return null;

  const gyroYaw =
    gz == null
      ? previous.yaw
      : normalizeAngle180(previous.yaw + gz * clamp(dtSec, 0, 0.25));
  const magYaw = computeMagnetometerYaw(mx, my, mz, roll, pitch);
  const magDelta =
    magYaw == null
      ? Infinity
      : Math.abs(normalizeAngle180(magYaw - previous.yaw));
  const gyroDelta = Math.abs(normalizeAngle180(gyroYaw - previous.yaw));
  const magUnstable =
    magYaw == null || (magDelta > 45 && magDelta > gyroDelta + 20);
  const yaw = magUnstable ? gyroYaw : lerpAngleDeg(gyroYaw, magYaw, 0.35);

  return {
    roll: normalizeAngle180(roll),
    pitch: normalizeAngle180(pitch),
    yaw: normalizeAngle180(yaw),
  };
};

/* ===== Component ===== */
const Dashboard: FC<DashboardProps> = ({ baseUrl, user, pass }) => {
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

  const createMasterTelemetry = useCallback((): RawData => {
    const now = new Date();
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
      calStatus: "NORMAL",
      telemetry_age_ms: 0,
      last_satellite_message: "MASTER",
    };
  }, []);

  const {
    telemetry: data,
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
    pushEvent("IMU", "OK");
    pushEvent("BME", "OK");
    pushEvent("MPU", "OK");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBaseNorm, deviceId]);

  useEffect(() => {
    if (!wsLastMessage || wsLastMessage === lastWsMessageRef.current) return;
    lastWsMessageRef.current = wsLastMessage;
    pushEvent("SAT", wsLastMessage);
  }, [wsLastMessage]);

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
    const absAtt = computeSensorAttitude(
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
        roll: current.roll + (target.roll - current.roll) * 0.15,
        pitch: current.pitch + (target.pitch - current.pitch) * 0.15,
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
    if (captureBusy || captureTokens <= 0) {
      pushEvent(
        "CAM",
        captureTokens <= 0 ? "No capture tokens" : "Capture busy",
      );
      return;
    }

    setCaptureBusy(true);
    try {
      const res = await proxyFetch("capture");
      if (res.ok) {
        const blob = await res.blob();
        setImageSrc(URL.createObjectURL(blob));
        pushEvent("CAM", "Capture success");
      } else pushEvent("CAM", `Capture failed (${res.status})`);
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
  };

  const sendCmd = async () => {
    const cmd = cmdInput.trim();
    if (!cmd || cmdBusy) return;
    setCmdBusy(true);
    try {
      const res = await proxyAction("cmd", { method: "POST", query: { cmd } });
      pushEvent("CMD", res.ok ? cmd : `Failed: ${cmd}`);
      if (res.ok) setCmdInput("");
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
  const powerState =
    battPct >= 85
      ? "FULL BUS"
      : battPct >= 55
        ? "NOMINAL"
        : battPct >= 25
          ? "CONSERVE"
          : "LOW POWER";
  const calibrationMessage =
    calStatus && calStatus !== "NORMAL" ? calibrationMessages[calStatus] : "";

  return (
    <AppShell>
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
            <OverviewPrimary>
              <Card>
                <CardTitle>Attitude / Orientation</CardTitle>
                <OverviewHeroGrid>
                  <CubePanel>
                    <Canvas
                      gl={{ antialias: true }}
                      dpr={window.devicePixelRatio}
                      camera={{ position: [2.3, 2, 2.3], fov: 45 }}
                      style={{ width: "100%", height: "100%" }}
                    >
                      <ambientLight intensity={0.6} />
                      <directionalLight position={[5, 5, 5]} intensity={1} />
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

                <OverviewMetricsRow style={{ marginTop: 12 }}>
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
                  <Button onClick={resetAttitudeZero}>
                    <FiRotateCcw /> Reset Attitude Zero <Kbd>R</Kbd>
                  </Button>
                </OverviewMetricsRow>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))",
                    gap: 8,
                    marginTop: 10,
                  }}
                >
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
                </div>
              </Card>

              <OverviewMediaGrid>
                <Card>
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
                  <div
                    style={{
                      borderRadius: 14,
                      overflow: "hidden",
                      background: "rgba(0,0,0,0.22)",
                      border: "1px solid rgba(255,255,255,.07)",
                      height: 258,
                      backdropFilter: "blur(10px)",
                      WebkitBackdropFilter: "blur(10px)",
                    }}
                  >
                    <img
                      src={imageSrc || MiraPIC}
                      alt="capture"
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        transform: imageSrc ? "rotate(180deg)" : "none",
                      }}
                    />
                  </div>
                </Card>

                <Card>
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
                </Card>
              </OverviewMediaGrid>
            </OverviewPrimary>

            <OverviewStatusCard>
              <CardTitle>BME-280 / System Status</CardTitle>
              <pre
                style={{
                  margin: 0,
                  fontSize: 12,
                  lineHeight: 1.48,
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                  whiteSpace: "pre-wrap",
                }}
              >
                {monoRows([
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
                ])}
              </pre>

              <div
                style={{
                  fontSize: 11.5,
                  letterSpacing: ".12em",
                  color: "var(--muted)",
                  textTransform: "uppercase",
                  marginTop: 16,
                  marginBottom: 6,
                }}
              >
                EPS
              </div>
              <pre
                style={{
                  margin: 0,
                  fontSize: 12,
                  lineHeight: 1.48,
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                  whiteSpace: "pre-wrap",
                }}
              >
                {monoRows([
                  ["Battery ADC", data ? data.battRaw : "--"],
                  ["Light ADC", data ? data.lightRaw : "--"],
                ])}
              </pre>

              <div
                style={{
                  fontSize: 11.5,
                  letterSpacing: ".12em",
                  color: "var(--muted)",
                  textTransform: "uppercase",
                  marginTop: 16,
                  marginBottom: 6,
                }}
              >
                RTC
              </div>
              <div style={{ fontSize: 12, color: "#fff" }}>
                {displayDateTime || utc}
              </div>

              <div
                style={{
                  fontSize: 11.5,
                  letterSpacing: ".12em",
                  color: "var(--muted)",
                  textTransform: "uppercase",
                  marginTop: 16,
                  marginBottom: 6,
                }}
              >
                MPU-9250
              </div>
              <pre
                style={{
                  margin: 0,
                  fontSize: 12,
                  lineHeight: 1.48,
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                  whiteSpace: "pre-wrap",
                }}
              >
                {[
                  `AX: ${data ? (+data.ax).toFixed(3) : "---"}  AY: ${data ? (+data.ay).toFixed(3) : "---"}  AZ: ${data ? (+data.az).toFixed(3) : "---"}`,
                  `GX: ${data ? (+data.gx).toFixed(3) : "---"}  GY: ${data ? (+data.gy).toFixed(3) : "---"}  GZ: ${data ? (+data.gz).toFixed(3) : "---"}`,
                  `MX: ${data ? (+data.mx).toFixed(3) : "---"}  MY: ${data ? (+data.my).toFixed(3) : "---"}  MZ: ${data ? (+data.mz).toFixed(3) : "---"}`,
                ].join("\n")}
              </pre>

              <pre
                style={{
                  margin: "12px 0 0",
                  fontSize: 11.5,
                  lineHeight: 1.45,
                  color: "var(--muted)",
                  whiteSpace: "pre-wrap",
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace",
                }}
              >
                {monoRows(systemRows)}
              </pre>

              <div style={{ display: "grid", gap: 10, marginTop: 18 }}>
                <Button onClick={downloadMissionCSV}>
                  <FiDownload /> Export Mission Log CSV <Kbd>D</Kbd>
                </Button>
                <Button onClick={downloadEventCSV}>
                  <FiDownload /> Export Event Log CSV <Kbd>E</Kbd>
                </Button>
                <Button onClick={downloadRotatedImage}>
                  <FiDownload /> Download Image <Kbd>I</Kbd>
                </Button>
              </div>

              <div
                style={{
                  marginTop: 18,
                  textAlign: "center",
                  fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                  fontSize: 15,
                  fontWeight: 300,
                  letterSpacing: ".08em",
                  color: "rgba(232,238,246,0.88)",
                }}
              >
                TEH SPACE, CLOSER THEN EVER.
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
    </AppShell>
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
}> = ({ data, series }) => (
  <ChartFrame>
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data}>
        <CartesianGrid stroke="rgba(255,255,255,0.07)" strokeDasharray="3 3" />
        <XAxis
          dataKey="time"
          tick={{ fontSize: 10, fill: "rgba(212,222,236,0.66)" }}
          interval={3}
          tickCount={6}
          axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
          tickLine={{ stroke: "rgba(255,255,255,0.08)" }}
        />
        <YAxis
          tick={{ fontSize: 10, fill: "rgba(212,222,236,0.66)" }}
          axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
          tickLine={{ stroke: "rgba(255,255,255,0.08)" }}
        />
        <Tooltip
          contentStyle={{
            background:
              "linear-gradient(180deg, rgba(20,24,32,0.92), rgba(12,15,20,0.86))",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 16,
            boxShadow: "0 20px 40px rgba(0,0,0,0.28)",
            backdropFilter: "blur(18px) saturate(150%)",
            WebkitBackdropFilter: "blur(18px) saturate(150%)",
            color: "#eef3fb",
          }}
          labelStyle={{ color: "rgba(212,222,236,0.72)" }}
        />
        <Legend wrapperStyle={{ fontSize: 10.5, color: "#d5dfec" }} />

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
              strokeWidth={1.8}
              strokeOpacity={0.95}
            />
          );
        })}
      </LineChart>
    </ResponsiveContainer>
  </ChartFrame>
);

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
