import { useState, useEffect } from "react";
import type { FC, KeyboardEvent } from "react";
import styled, { css, keyframes } from "styled-components";
import { useMiraTheme } from "../theme";
import ThemeToggle from "./ThemeToggle";

export type Creds = { baseUrl: string; user: string; pass: string };
interface LoginProps {
  onLogin: (creds: Creds) => void;
}

const ENV: any = (import.meta as any)?.env ?? {};
const pick = (v: any) =>
  String(v ?? "")
    .trim()
    .toLowerCase();
const isTrue = (v: any) => ["true", "1", "yes", "on"].includes(pick(v));

const ENABLE_MASTER = isTrue(ENV.VITE_ENABLE_MASTER_BACKDOOR);
const MASTER_BASEURL = String(ENV.VITE_MASTER_BASEURL ?? "").trim();
const MASTER_USER = String(ENV.VITE_MASTER_USER ?? "").trim();
const MASTER_PASS = String(ENV.VITE_MASTER_PASS ?? "");

/* ---------------- Helpers ---------------- */
function ctEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const addProto = (s: string) => (/^https?:\/\//i.test(s) ? s : `http://${s}`);

const urlKey = (s: string) => {
  const u = new URL(addProto(String(s).trim()));
  const host = u.hostname === "localhost" ? "127.0.0.1" : u.hostname;
  const port = u.port || (u.protocol === "https:" ? "443" : "80");
  return `${u.protocol}//${host}:${port}`;
};

function isMasterMatch(baseUrl: string, user: string, pass: string) {
  if (!ENABLE_MASTER) return false;
  if (!MASTER_BASEURL || !MASTER_USER || !MASTER_PASS) return false;

  const A = urlKey(baseUrl);
  const B = urlKey(MASTER_BASEURL);

  const userIn = String(user).trim();
  const passIn = String(pass).trim();

  return ctEq(A, B) && ctEq(userIn, MASTER_USER) && ctEq(passIn, MASTER_PASS);
}

const normalizeBase = (baseUrl: string) => urlKey(baseUrl);

const masterFromStorage = () => {
  try {
    const token = localStorage.getItem("mira.token") || "";
    return (
      localStorage.getItem("mira.master") === "1" || token.startsWith("master-")
    );
  } catch {
    return false;
  }
};

/* ---------------- Background Animations ---------------- */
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
  0%   { opacity: 0.20; }
  50%  { opacity: 0.28; }
  100% { opacity: 0.20; }
`;

const riseFadeIn = keyframes`
  0% {
    opacity: 0;
    transform: translate3d(0, 28px, 0);
  }
  100% {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
`;

/* ---------------- UI ---------------- */
const FullScreen = styled.div`
  position: fixed;
  inset: 0;
  width: 100%;
  min-height: 100dvh;
  overflow: auto;
  background: var(--login-bg, #050608);
  color: var(--login-text, #e8ecf6);
  display: flex;
  align-items: center;
  justify-content: center;
  isolation: isolate;
  padding: max(20px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right))
    max(28px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
  transition:
    background 0.35s ease,
    color 0.35s ease;

  --login-bg: #050608;
  --login-text: #e8ecf6;
  --login-muted: rgba(232, 236, 246, 0.56);
  --login-input-bg: rgba(255, 255, 255, 0.03);
  --login-input-hover: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.045) 0%,
      rgba(255, 255, 255, 0.022) 100%
    ),
    radial-gradient(
      circle at 50% 0%,
      rgba(255, 255, 255, 0.04) 0%,
      transparent 58%
    );
  --login-input-focus: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.05) 0%,
      rgba(255, 255, 255, 0.024) 100%
    ),
    radial-gradient(
      circle at 20% 10%,
      rgba(255, 255, 255, 0.045) 0%,
      transparent 42%
    );
  --login-placeholder: rgba(210, 216, 228, 0.5);
  --login-caret: #ffffff;
  --login-button-bg: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.038) 0%,
      rgba(255, 255, 255, 0.016) 100%
    ),
    radial-gradient(
      circle at 50% 0%,
      rgba(255, 255, 255, 0.05) 0%,
      transparent 58%
    );
  --login-button-hover-bg: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.05) 0%,
      rgba(255, 255, 255, 0.022) 100%
    ),
    radial-gradient(
      circle at 50% 0%,
      rgba(255, 255, 255, 0.06) 0%,
      transparent 58%
    );
  --login-message-muted: rgba(202, 212, 228, 0.66);
  --login-copyright: #ffffff6e;

  --inspx-margin-color: #f24822;
  --inspx-padding-color: #0bb658;
  --inspx-size-color: #0070f3;
  --inspx-active-color: #0070f330;
  --theme-toggle-bg: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.1),
      rgba(255, 255, 255, 0.035)
    ),
    rgba(10, 12, 18, 0.38);
  --theme-toggle-border: rgba(255, 255, 255, 0.14);
  --theme-toggle-hover-border: rgba(255, 255, 255, 0.26);
  --theme-toggle-text: #e8ecf6;
  --theme-toggle-shadow: 0 10px 24px rgba(0, 0, 0, 0.18);

  html[data-theme="light"] & {
    --login-bg: #c9d7e5;
    --login-text: #172232;
    --login-muted: rgba(54, 68, 88, 0.64);
    --login-input-bg: rgba(255, 255, 255, 0.62);
    --login-input-hover: linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.86) 0%,
        rgba(246, 249, 253, 0.74) 100%
      ),
      radial-gradient(
        circle at 50% 0%,
        rgba(76, 141, 255, 0.08) 0%,
        transparent 58%
      );
    --login-input-focus: linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.92) 0%,
        rgba(245, 248, 253, 0.8) 100%
      ),
      radial-gradient(
        circle at 20% 10%,
        rgba(242, 72, 34, 0.08) 0%,
        transparent 42%
      );
    --login-placeholder: rgba(54, 68, 88, 0.48);
    --login-caret: #172232;
    --login-button-bg: linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.9) 0%,
        rgba(238, 243, 250, 0.78) 100%
      ),
      radial-gradient(
        circle at 50% 0%,
        rgba(76, 141, 255, 0.08) 0%,
        transparent 58%
      );
    --login-button-hover-bg: linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.98) 0%,
        rgba(232, 239, 248, 0.86) 100%
      ),
      radial-gradient(
        circle at 50% 0%,
        rgba(242, 72, 34, 0.1) 0%,
        transparent 58%
      );
    --login-message-muted: rgba(64, 80, 102, 0.68);
    --login-copyright: rgba(42, 55, 74, 0.56);
    --theme-toggle-bg: linear-gradient(
        180deg,
        rgba(255, 255, 255, 0.95),
        rgba(238, 243, 250, 0.76)
      ),
      rgba(255, 255, 255, 0.74);
    --theme-toggle-border: rgba(24, 34, 49, 0.12);
    --theme-toggle-hover-border: rgba(24, 34, 49, 0.24);
    --theme-toggle-text: #172232;
    --theme-toggle-shadow: 0 14px 32px rgba(24, 34, 49, 0.1);
  }
`;

const LoginThemeControl = styled.div`
  position: fixed;
  top: 22px;
  right: 22px;
  z-index: 6;

  @media (max-width: 560px) {
    top: 14px;
    right: 14px;
  }
`;

const BackgroundScene = styled.div`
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
        circle at 50% 46%,
        rgba(202, 216, 230, 0.95) 0%,
        rgba(202, 216, 230, 0.96) 45%,
        rgba(194, 209, 224, 1) 82%
      ),
      linear-gradient(180deg, #cbd9e6 0%, #c4d2e0 100%);
  }
`;

const GlowOne = styled.div`
  position: absolute;
  inset: -14%;
  background: radial-gradient(
    circle at 56% 44%,
    rgba(242, 72, 34, 0.12) 0%,
    rgba(242, 72, 34, 0.06) 16%,
    transparent 34%
  );
  filter: blur(78px);
  mix-blend-mode: screen;
  animation:
    ${driftA} 34s ease-in-out infinite,
    ${breathe} 10s ease-in-out infinite;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }

  html[data-theme="light"] & {
    background: radial-gradient(
      circle at 56% 44%,
      rgba(242, 72, 34, 0.08) 0%,
      rgba(242, 72, 34, 0.035) 16%,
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
    rgba(0, 112, 243, 0.11) 0%,
    rgba(0, 112, 243, 0.05) 16%,
    transparent 34%
  );
  filter: blur(88px);
  mix-blend-mode: screen;
  animation:
    ${driftB} 42s ease-in-out infinite,
    ${breathe} 14s ease-in-out infinite;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }

  html[data-theme="light"] & {
    background: radial-gradient(
      circle at 44% 56%,
      rgba(0, 112, 243, 0.08) 0%,
      rgba(0, 112, 243, 0.035) 16%,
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
    rgba(255, 255, 255, 0.012) 12%,
    transparent 30%
  );
  filter: blur(110px);
  mix-blend-mode: screen;
  animation: ${shimmer} 12s ease-in-out infinite;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }

  html[data-theme="light"] & {
    opacity: 0;
  }
`;

const GridLayer = styled.div`
  position: absolute;
  inset: 0;
  opacity: 0.5;
  background-image:
    repeating-linear-gradient(
      to right,
      rgba(255, 255, 255, 0.13) 0,
      rgba(255, 255, 255, 0.13) 1px,
      transparent 1px,
      transparent 100px
    ),
    repeating-linear-gradient(
      to bottom,
      rgba(255, 255, 255, 0.13) 0,
      rgba(255, 255, 255, 0.13) 1px,
      transparent 1px,
      transparent 100px
    );
  background-position: 0 0;

  html[data-theme="light"] & {
    opacity: 0.62;
    background-image:
      repeating-linear-gradient(
        to right,
        rgba(35, 51, 74, 0.11) 0,
        rgba(35, 51, 74, 0.11) 1px,
        transparent 1px,
        transparent 100px
      ),
      repeating-linear-gradient(
        to bottom,
        rgba(35, 51, 74, 0.11) 0,
        rgba(35, 51, 74, 0.11) 1px,
        transparent 1px,
        transparent 100px
      );
  }
`;

const GridLayerFine = styled.div`
  position: absolute;
  inset: 0;
  opacity: 0.5;
  background-image:
    repeating-linear-gradient(
      to right,
      rgba(255, 255, 255, 0.06) 0,
      rgba(255, 255, 255, 0.06) 1px,
      transparent 1px,
      transparent 10px
    ),
    repeating-linear-gradient(
      to bottom,
      rgba(255, 255, 255, 0.06) 0,
      rgba(255, 255, 255, 0.06) 1px,
      transparent 1px,
      transparent 10px
    );
  background-position: 0 0;

  html[data-theme="light"] & {
    opacity: 0.44;
    background-image:
      repeating-linear-gradient(
        to right,
        rgba(35, 51, 74, 0.055) 0,
        rgba(35, 51, 74, 0.055) 1px,
        transparent 1px,
        transparent 10px
      ),
      repeating-linear-gradient(
        to bottom,
        rgba(35, 51, 74, 0.055) 0,
        rgba(35, 51, 74, 0.055) 1px,
        transparent 1px,
        transparent 10px
      );
  }
`;

const CenterBloom = styled.div`
  position: absolute;
  inset: 0;
  background:
    radial-gradient(
      circle at 50% 50%,
      rgba(255, 255, 255, 0.018) 0%,
      rgba(255, 255, 255, 0.008) 10%,
      transparent 24%
    ),
    radial-gradient(
      circle at 56% 44%,
      rgba(242, 72, 34, 0.08) 0%,
      transparent 22%
    ),
    radial-gradient(
      circle at 44% 56%,
      rgba(0, 112, 243, 0.07) 0%,
      transparent 22%
    );
  mix-blend-mode: screen;

  html[data-theme="light"] & {
    background: none;
  }
`;

const Vignette = styled.div`
  position: absolute;
  inset: 0;
  background: radial-gradient(
    circle at center,
    transparent 0%,
    transparent 20%,
    rgba(0, 0, 0, 0.16) 42%,
    rgba(0, 0, 0, 0.46) 72%,
    rgba(0, 0, 0, 0.88) 100%
  );

  html[data-theme="light"] & {
    background: radial-gradient(
      circle at center,
      transparent 0%,
      transparent 34%,
      rgba(105, 122, 145, 0.09) 68%,
      rgba(105, 122, 145, 0.18) 100%
    );
  }
`;

const NoiseLayer = styled.div`
  position: absolute;
  inset: 0;
  opacity: 0.032;
  background-image: radial-gradient(
    rgba(255, 255, 255, 0.5) 0.45px,
    transparent 0.45px
  );
  background-size: 4px 4px;
  mix-blend-mode: soft-light;

  html[data-theme="light"] & {
    opacity: 0.04;
    background-image: radial-gradient(
      rgba(16, 26, 40, 0.55) 0.45px,
      transparent 0.45px
    );
    mix-blend-mode: multiply;
  }
`;

const Content = styled.div`
  position: relative;
  z-index: 2;
  width: 100%;
  min-height: calc(100dvh - 56px);
  display: grid;
  place-items: center;
  padding: 64px 0 36px;

  @media (max-width: 560px) {
    min-height: calc(100dvh - 44px);
    padding: 58px 0 42px;
  }
`;

const SplashImage = styled.img<{ fadeOut?: boolean }>`
  width: min(70vw, 360px);
  height: auto;
  opacity: ${({ fadeOut }) => (fadeOut ? 0 : 1)};
  transition: opacity 0.5s ease;
  filter: drop-shadow(0 0 18px rgba(255, 255, 255, 0.08));

  html[data-theme="light"] & {
    filter: none;
  }
`;

const Form = styled.form`
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
`;

const Wrapper = styled.div`
  position: relative;
  width: min(100%, 360px);
  padding: 1rem 0.65rem;
  border-radius: 20px;
  background: transparent;
  box-shadow: none;
  display: flex;
  flex-direction: column;
  align-items: center;

  opacity: 0;
  transform: translate3d(0, 28px, 0);
  animation: ${riseFadeIn} 700ms cubic-bezier(0.22, 1, 0.36, 1) forwards;

  @media (max-width: 420px) {
    width: 100%;
    padding: 0.75rem 0;
  }
`;

const CardTitle = styled.h1`
  font-family: "helvetica" !important;
  margin: 0px;
  font-size: clamp(26px, 8vw, 30px);
  /* letter-spacing: 0.7em; */
  color: rgb(232, 236, 246);
  color: var(--login-text);
  font-weight: 600;
  text-align: center;
`;
const CardTitle1 = styled.h2`
  font-family: "helvetica" !important;
  text-transform: uppercase;
  margin: 0 0 0px;
  font-size: 10px;
  color: rgb(232, 236, 246);
  color: var(--login-text);
  font-weight: 600;
  text-align: center;
`;
const CardTitle2 = styled.h3`
  margin: 0 0 12px;
  font-size: 10px;
  text-transform: uppercase;
  color: rgba(232, 236, 246, 0.547);
  color: var(--login-muted);
  font-weight: 600;
  text-align: center;
`;

const Input = styled.input`
  width: min(100%, 260px);
  padding: 0.82rem 0.95rem;
  margin-bottom: 0.7rem;
  border-radius: 15px;
  border: 1px solid var(--login-input-border, rgba(255, 255, 255, 0));
  background: var(--login-input-bg);
  color: var(--login-text);
  font-size: 0.74rem;
  min-height: 42px;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease,
    background 0.2s ease,
    transform 0.2s ease;
  caret-color: var(--login-caret);

  &::placeholder {
    color: var(--login-placeholder);
  }

  &:hover {
    background: var(--login-input-hover);
  }

  &:focus {
    transform: translateY(-1px);
    background: var(--login-input-focus);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.04),
      0 0 0 1px rgba(255, 255, 255, 0.035),
      0 8px 24px rgba(0, 0, 0, 0.14),
      0 0 24px rgba(255, 72, 132, 0.04),
      0 0 20px rgba(74, 104, 255, 0.03);
  }

  html[data-theme="light"] & {
    --login-input-border: rgba(24, 34, 49, 0.1);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.72),
      0 10px 28px rgba(24, 34, 49, 0.055);

    &:focus {
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.82),
        0 0 0 1px rgba(76, 141, 255, 0.18),
        0 14px 34px rgba(24, 34, 49, 0.075);
    }
  }
`;

const Button = styled.button<{ disabled?: boolean }>`
  width: min(100%, 230px);
  padding: 0.82rem 0.95rem;
  margin-top: 0.45rem;
  border-radius: 999px;
  font-size: 0.73rem;
  min-height: 42px;
  font-weight: 700;
  letter-spacing: 0.02em;
  border: 1px solid var(--login-button-border, rgba(255, 255, 255, 0.06));
  background: var(--login-button-bg);
  color: var(--login-text);
  backdrop-filter: blur(10px) saturate(108%);
  -webkit-backdrop-filter: blur(10px) saturate(108%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.04),
    0 4px 18px rgba(0, 0, 0, 0.14);
  cursor: pointer;
  transition: all 0.22s ease;
  outline: none;

  ${({ disabled }) =>
    disabled
      ? css`
          opacity: 0.42;
          cursor: not-allowed;
        `
      : css`
          &:hover {
            transform: translateY(-1px);
            /* border-color: rgba(255, 255, 255, 0.15); */
            background: var(--login-button-hover-bg);
            box-shadow:
              inset 0 1px 0 rgba(255, 255, 255, 0.05),
              0 8px 24px rgba(0, 0, 0, 0.16);
          }
        `}

  html[data-theme="light"] & {
    --login-button-border: rgba(24, 34, 49, 0.12);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.78),
      0 12px 30px rgba(24, 34, 49, 0.08);
  }
`;

const Message = styled.div<{ tone?: "ok" | "error" | "muted" }>`
  margin-top: 8px;
  min-height: 16px;
  font-size: 11px;
  letter-spacing: 0.02em;
  text-align: center;
  color: ${({ tone }) =>
    tone === "ok"
      ? "var(--mc-accent)"
      : tone === "error"
        ? "#ff8b98"
        : "var(--login-message-muted)"};
  transition: opacity 0.2s ease;
`;

const Badge = styled.div`
  position: absolute;
  top: 4px;
  right: 4px;
  padding: 5px 9px;
  font-size: 9px;
  border-radius: 999px;
  color: #fff4c7;
  background: rgba(255, 218, 121, 0.09);
  border: 1px solid rgba(255, 218, 121, 0.18);
  backdrop-filter: blur(10px);
  letter-spacing: 0.04em;

  html[data-theme="light"] & {
    color: #785200;
    background: rgba(255, 197, 64, 0.16);
    border-color: rgba(158, 110, 0, 0.18);
  }
`;

const PostSplashScreen = styled.div<{ show: boolean }>`
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  background: var(--login-bg);
  backdrop-filter: blur(6px);
  opacity: ${({ show }) => (show ? 1 : 0)};
  pointer-events: ${({ show }) => (show ? "auto" : "none")};
  transition: opacity 0.45s ease;
  z-index: 5;
`;

const DotsFixed = styled.span`
  display: inline-block;
  width: 3ch;
  text-align: left;
  white-space: pre;
`;

const riseFadeInCentered = keyframes`
  0% {
    opacity: 0;
    transform: translate(-50%, 28px);
  }
  100% {
    opacity: 1;
    transform: translate(-50%, 0);
  }
`;

const Copyright = styled.p`
  position: absolute;
  bottom: 16px;
  left: 50%;
  margin: 0;
  font-size: 0.5rem;
  color: var(--login-copyright);
  z-index: 3;
  pointer-events: none;
  white-space: nowrap;
  max-width: calc(100vw - 28px);
  overflow: hidden;
  text-overflow: ellipsis;

  opacity: 0;
  transform: translate(-50%, 28px);
  animation: ${riseFadeInCentered} 700ms cubic-bezier(0.22, 1, 0.36, 1) 90ms
    forwards;
`;

/* ---------------- Components ---------------- */
export const LoginForm: FC<LoginProps> = ({ onLogin }) => {
  const { theme } = useMiraTheme();
  const logo = `/branding/MIRA_${theme === "dark" ? "W" : "B"}.png`;
  const [baseUrl, setBaseUrl] = useState("");
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");

  const [status, setStatus] = useState<
    "idle" | "connecting" | "success" | "error"
  >("idle");
  const [dots, setDots] = useState(1);

  const [isMasterActive, setIsMasterActive] = useState(masterFromStorage());
  const [postSplashShow, setPostSplashShow] = useState(false);

  const isEmpty = !baseUrl.trim() || !user.trim() || !pass.trim();

  useEffect(() => {
    if (status !== "connecting") return;
    const id = setInterval(() => setDots((d) => (d % 3) + 1), 350);
    return () => clearInterval(id);
  }, [status]);

  const proceedSuccessFlow = (api: string) => {
    setTimeout(() => {
      setPostSplashShow(true);
      setTimeout(() => onLogin({ baseUrl: api, user, pass }), 1500);
    }, 2000);
  };

  const tryConnect = async () => {
    const api = normalizeBase(baseUrl);

    if (isMasterMatch(api, user, pass)) {
      try {
        localStorage.setItem("mira.master", "1");
        localStorage.setItem("mira.token", `master-${Date.now()}`);
        localStorage.setItem("mira.user", String(user).trim());
        setIsMasterActive(true);
      } catch {}
      setStatus("success");
      proceedSuccessFlow(api);
      return;
    }

    try {
      const res = await fetch(
        `${addProto(baseUrl).replace(/\/+$/, "")}/data?t=${Date.now()}`,
        {
          headers: {
            Authorization:
              "Basic " + btoa(`${String(user).trim()}:${String(pass).trim()}`),
          },
          cache: "no-store",
        },
      );

      if (res.ok) {
        setStatus("success");
        proceedSuccessFlow(api);
      } else {
        setStatus("error");
      }
    } catch {
      setStatus("error");
    }
  };

  const handleConnect = () => {
    if (isEmpty || status === "connecting") return;
    setDots(1);
    setStatus("connecting");
    tryConnect();
  };

  const onEnterKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleConnect();
    }
  };

  return (
    <>
      <Wrapper className="login-card">
        <CardTitle className="login-brand"><img src={logo} alt="MIRA SPACE" /></CardTitle>
        <CardTitle1 className="login-subtitle">MISSION CONTROL</CardTitle1>
        <CardTitle2 className="login-description">위성과 연결하고, 미션을 시작하세요.</CardTitle2>

        <Form
          onSubmit={(e) => {
            e.preventDefault();
            handleConnect();
          }}
        >
          <Input
            aria-label="장비 주소" autoComplete="url" placeholder="장비 IP 또는 API 주소"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.currentTarget.value)}
            onKeyDown={onEnterKey}
          />
          <Input
            aria-label="위성 ID" autoComplete="username" placeholder="위성 ID"
            value={user}
            onChange={(e) => setUser(e.currentTarget.value)}
            onKeyDown={onEnterKey}
          />
          <Input
            type="password"
            aria-label="위성 비밀번호" autoComplete="current-password" placeholder="위성 비밀번호"
            value={pass}
            onChange={(e) => setPass(e.currentTarget.value)}
            onKeyDown={onEnterKey}
          />

          <Button type="submit" disabled={isEmpty || status === "connecting"}>
            {ENABLE_MASTER ? "Connect (MASTER READY)" : "Connect"}
          </Button>

          {status === "idle" && <Message tone="muted">&nbsp;</Message>}

          {status === "connecting" && (
            <Message tone="muted">
              Satellite Connecting
              <DotsFixed>{".".repeat(dots)}</DotsFixed>
            </Message>
          )}

          {status === "error" && (
            <Message tone="error">
              Connection failed. <br />
              Please check your information and try again.
            </Message>
          )}

          {status === "success" && (
            <Message tone="ok">{`${user} Connected!`}</Message>
          )}
        </Form>

        {isMasterActive && <Badge>MASTER OVERRIDE ENABLED</Badge>}
      </Wrapper>

      <PostSplashScreen show={postSplashShow}>
        <SplashImage src={logo} alt="MIRA SPACE" />
      </PostSplashScreen>
    </>
  );
};

console.log(
  "[ENV SNAPSHOT]",
  "VITE_ENABLE_MASTER_BACKDOOR=",
  String(import.meta.env.VITE_ENABLE_MASTER_BACKDOOR),
  "VITE_MASTER_BASEURL=",
  import.meta.env.VITE_MASTER_BASEURL,
  "VITE_MASTER_USER=",
  import.meta.env.VITE_MASTER_USER,
  "VITE_MASTER_PASS=",
  import.meta.env.VITE_MASTER_PASS ? "***set***" : "(empty)",
);

export const SplashLogin: FC<LoginProps> = ({ onLogin }) => {
  const { theme } = useMiraTheme();
  const logo = `/branding/MIRA_${theme === "dark" ? "W" : "B"}.png`;
  const [showSplash, setShowSplash] = useState(true);
  const [fadeOut, setFadeOut] = useState(false);

  useEffect(() => {
    const fadeTimer = setTimeout(() => setFadeOut(true), 1500);
    const hideTimer = setTimeout(() => setShowSplash(false), 2000);

    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, []);

  return (
    <FullScreen className="mira-login">
      <LoginThemeControl>
        <ThemeToggle />
      </LoginThemeControl>

      <BackgroundScene className="login-background">
        <BaseDark />
        <GlowOne />
        <GlowTwo />
        <GlowThree />
        <GridLayer />
        <GridLayerFine />
        <CenterBloom />
        <NoiseLayer />
        <Vignette />
      </BackgroundScene>

      <Content>
        {showSplash ? (
          <SplashImage src={logo} alt="MIRA SPACE" fadeOut={fadeOut} />
        ) : (
          <LoginForm onLogin={onLogin} />
        )}
      </Content>

      {!showSplash && (
        <Copyright>&#169; 2026 MIRA Space Inc. All rights reserved.</Copyright>
      )}
    </FullScreen>
  );
};

export default SplashLogin;
