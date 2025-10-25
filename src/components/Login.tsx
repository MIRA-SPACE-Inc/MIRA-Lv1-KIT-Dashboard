import { useState, useEffect } from "react";
import type { FC, KeyboardEvent } from "react";
import styled, { css } from "styled-components";
import Logo from "../assets/Logo_w.png";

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

/* --- Helpers --- */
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

  // Debug log
  // console.log("[MASTER CHECK]", {
  //   ENABLE_MASTER, A, B, userIn, MASTER_USER,
  //   eq: { url: A === B, user: userIn === MASTER_USER, pass: passIn === MASTER_PASS }
  // });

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

/* --- UI --- */
const FullScreen = styled.div`
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  background: #000;
  display: flex;
  align-items: center;
  justify-content: center;
`;
const SplashImage = styled.img<{ fadeOut?: boolean }>`
  width: 120px;
  opacity: ${({ fadeOut }) => (fadeOut ? 0 : 1)};
  transition: opacity 0.5s ease;
`;
const Wrapper = styled.div`
  width: 90%;
  max-width: 400px;
  padding: 2rem 1.5rem;
  border-radius: 8px;
  background: transparent;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
  display: flex;
  flex-direction: column;
  align-items: center;
`;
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
const Badge = styled.div`
  position: absolute;
  top: 10px;
  right: 12px;
  padding: 4px 8px;
  font-size: 10px;
  border-radius: 999px;
  color: #111;
  background: #ffda79;
  border: 1px solid #222;
  letter-spacing: 0.3px;
`;
const Message = styled.div<{ tone?: "ok" | "error" | "muted" }>`
  margin-top: 8px;
  min-height: 18px;
  font-size: 12px;
  letter-spacing: 0.2px;
  color: ${({ tone }) =>
    tone === "ok" ? "#6ee7b7" : tone === "error" ? "#f87171" : "#9ab0c2"};
  transition: opacity 0.2s ease;
`;
const PostSplashScreen = styled.div<{ show: boolean }>`
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  background: #000;
  opacity: ${({ show }) => (show ? 1 : 0)};
  pointer-events: ${({ show }) => (show ? "auto" : "none")};
  transition: opacity 0.45s ease;
`;
const DotsFixed = styled.span`
  display: inline-block;
  width: 3ch;
  text-align: left;
  white-space: pre;
`;

/* --- Components --- */
export const LoginForm: FC<LoginProps> = ({ onLogin }) => {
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
        }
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
      <Wrapper>
        <CardTitle>MIRA MISSION CONTROL</CardTitle>
        <br />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleConnect();
          }}
          style={{
            width: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
          }}
        >
          <Input
            placeholder="IP or API URL"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.currentTarget.value)}
            onKeyDown={onEnterKey}
          />
          <Input
            placeholder="Satellite ID"
            value={user}
            onChange={(e) => setUser(e.currentTarget.value)}
            onKeyDown={onEnterKey}
          />
          <Input
            type="password"
            placeholder="Satellite Password"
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
              Satellite Connecting<DotsFixed>{".".repeat(dots)}</DotsFixed>
            </Message>
          )}
          {status === "error" && (
            <Message tone="error">
              Connection failed. Please check your information and try again.
            </Message>
          )}
          {status === "success" && (
            <Message tone="ok">{`${user} Connected!`}</Message>
          )}
        </form>

        {isMasterActive && <Badge>MASTER OVERRIDE ENABLED</Badge>}
      </Wrapper>

      <PostSplashScreen show={postSplashShow}>
        <SplashImage src={Logo} alt="Logo" />
      </PostSplashScreen>
    </>
  );
};

const CardTitle = styled.h3`
  margin: 0 0 8px;
  font-size: 12px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
`;
console.log(
  "[ENV SNAPSHOT]",
  "VITE_ENABLE_MASTER_BACKDOOR=",
  String(import.meta.env.VITE_ENABLE_MASTER_BACKDOOR),
  "VITE_MASTER_BASEURL=",
  import.meta.env.VITE_MASTER_BASEURL,
  "VITE_MASTER_USER=",
  import.meta.env.VITE_MASTER_USER,
  "VITE_MASTER_PASS=",
  import.meta.env.VITE_MASTER_PASS ? "***set***" : "(empty)"
);
export const SplashLogin: FC<LoginProps> = ({ onLogin }) => {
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
