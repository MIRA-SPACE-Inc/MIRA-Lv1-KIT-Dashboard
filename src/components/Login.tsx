import { useState, useEffect } from "react";
import type { FC } from "react";
import Logo from "../assets/Logo_w.png";

interface LoginProps {
  onLogin: (creds: { baseUrl: string; user: string; pass: string }) => void;
}

// 모바일 최적화된 중앙 배치 로그인 폼
const LoginForm: FC<LoginProps> = ({ onLogin }) => {
  const [baseUrl, setBaseUrl] = useState<string>("");
  const [user, setUser] = useState<string>("");
  const [pass, setPass] = useState<string>("");

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: "90%",
        maxWidth: 400,
        padding: "1rem",
        color: "#fff",
      }}
    >
      <h2 style={{ margin: "0 0 1rem" }}>MIRA-Launchpad</h2>
      {/* <p style={{ margin: "0 0 1rem" }}>
        ESP32의 IP 주소 또는 도메인을 입력하세요.
      </p> */}
      <input
        placeholder="MIRA-Launchpad의 IP 주소 또는 도메인을 입력하세요."
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.target.value)}
        style={{
          width: "100%",
          padding: "0.75rem",
          marginBottom: "0.75rem",
          borderRadius: 4,
          border: "1px solid #555",
          background: "transparent",
          color: "#fff",
        }}
      />
      <input
        placeholder="위성 아이디"
        value={user}
        onChange={(e) => setUser(e.target.value)}
        style={{
          width: "100%",
          padding: "0.75rem",
          marginBottom: "0.75rem",
          borderRadius: 4,
          border: "1px solid #555",
          background: "transparent",
          color: "#fff",
        }}
      />
      <input
        type="password"
        placeholder="위성 비밀번호"
        value={pass}
        onChange={(e) => setPass(e.target.value)}
        style={{
          width: "100%",
          padding: "0.75rem",
          marginBottom: "1rem",
          borderRadius: 4,
          border: "1px solid #555",
          background: "transparent",
          color: "#fff",
        }}
      />
      <button
        onClick={() => onLogin({ baseUrl, user, pass })}
        style={{
          width: "100%",
          padding: "0.75rem",
          border: "1px solid #fff",
          borderRadius: 4,
          background: "transparent",
          color: "#fff",
          fontSize: "1rem",
          cursor: "pointer",
        }}
      >
        Connect
      </button>
    </div>
  );
};

// 스플래시 화면 + 로그인 폼
const SplashLogin: FC<LoginProps> = ({ onLogin }) => {
  const [showSplash, setShowSplash] = useState(true);
  const [fadeOut, setFadeOut] = useState(false);

  useEffect(() => {
    // 2초 후에 페이드 아웃 시작
    const fadeTimer = setTimeout(() => setFadeOut(true), 2000);
    // 2.5초 후에 스플래시 제거
    const hideTimer = setTimeout(() => setShowSplash(false), 2500);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, []);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: "100vw",
        height: "100vh",
        background: "#000",
        margin: 0,
        padding: 0,
      }}
    >
      {showSplash ? (
        <img
          src={Logo}
          alt="Logo"
          style={{
            width: 120,
            height: "auto",
            opacity: fadeOut ? 0 : 1,
            transition: "opacity 0.5s ease",
          }}
        />
      ) : (
        <LoginForm onLogin={onLogin} />
      )}
    </div>
  );
};

export default SplashLogin;
