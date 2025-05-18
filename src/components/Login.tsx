// src/components/SplashLogin.tsx
import { useState, useEffect } from "react";
import type { FC } from "react";
import styled, { css } from "styled-components";
import Logo from "../assets/Logo_w.png";

export type Creds = {
  baseUrl: string;
  user: string;
  pass: string;
};

interface LoginProps {
  onLogin: (creds: Creds) => void;
}

// ── 전체 화면 컨테이너 ──
const FullScreen = styled.div`
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background: #000;
  display: flex;
  align-items: center;
  justify-content: center;
`;

// ── 스플래시 이미지 ──
const SplashImage = styled.img<{ fadeOut: boolean }>`
  width: 120px;
  opacity: ${({ fadeOut }) => (fadeOut ? 0 : 1)};
  transition: opacity 0.5s ease;
`;

// ── 로그인 폼 래퍼 ──
const Wrapper = styled.div`
  width: 90%;
  max-width: 400px;
  padding: 2rem 1.5rem;
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
  display: flex;
  flex-direction: column;
  align-items: center;
`;

// ── 타이틀 ──
const Title = styled.h2`
  color: #fff;
  margin-bottom: 1.5rem;
  font-size: 1.75rem;
  text-align: center;
`;

// ── 입력 필드 ──
const Input = styled.input`
  width: 80%;
  padding: 0.75rem;
  margin-bottom: 0.8rem;
  border-radius: 4px;
  border: 1px solid #555;
  background: transparent;
  color: #fff;
  font-size: 0.8rem;
  outline: none;
  transition: border-color 0.2s ease, background 0.2s ease;

  &:hover,
  &:focus {
    border-color: #f4fb8d;
  }
`;

// ── 버튼 ──
const Button = styled.button<{ disabled?: boolean }>`
  width: 70%;
  padding: 0.75rem;
  margin-top: 0.5rem;
  border-radius: 4px;
  font-size: 0.7rem;
  font-weight: bold;
  border: 1px solid #fff;
  color: #fff;
  cursor: pointer;
  transition: all 0.2s ease;
  outline: none;

  ${({ disabled }) =>
    disabled
      ? css`
          opacity: 0.5;
          cursor: not-allowed;
        `
      : css`
          &:hover {
            border-color: #f4fb8d;
          }
        `}
`;

export const LoginForm: FC<LoginProps> = ({ onLogin }) => {
  const [baseUrl, setBaseUrl] = useState<string>("");
  const [user, setUser] = useState<string>("");
  const [pass, setPass] = useState<string>("");

  const isDisabled = !baseUrl.trim() || !user.trim() || !pass.trim();

  return (
    <Wrapper>
      <Title>MIRA-Launchpad</Title>
      <Input
        placeholder="IP or API URL"
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.currentTarget.value)}
      />
      <Input
        placeholder="Satellite ID"
        value={user}
        onChange={(e) => setUser(e.currentTarget.value)}
      />
      <Input
        type="password"
        placeholder="Satellite Password"
        value={pass}
        onChange={(e) => setPass(e.currentTarget.value)}
      />
      <Button
        disabled={isDisabled}
        onClick={() => !isDisabled && onLogin({ baseUrl, user, pass })}
      >
        Connect
      </Button>
    </Wrapper>
  );
};

export const SplashLogin: FC<LoginProps> = ({ onLogin }) => {
  const [showSplash, setShowSplash] = useState(true);
  const [fadeOut, setFadeOut] = useState(false);

  useEffect(() => {
    // 1.5초 후 페이드 아웃 시작 → 2초 후 로그인 폼 노출
    const fadeTimer = setTimeout(() => setFadeOut(true), 1500);
    const hideTimer = setTimeout(() => setShowSplash(false), 2000);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, []);

  return (
    <FullScreen>
      {showSplash ? (
        <SplashImage src={Logo} alt="Logo" fadeOut={fadeOut} />
      ) : (
        <LoginForm onLogin={onLogin} />
      )}
    </FullScreen>
  );
};

export default SplashLogin;
