import { FC, useState } from "react";

interface LoginProps {
  onLogin: (creds: { baseUrl: string; user: string; pass: string }) => void;
}

const Login: FC<LoginProps> = ({ onLogin }) => {
  // 유저가 직접 ESP32 IP 또는 도메인을 입력
  const [baseUrl, setBaseUrl] = useState<string>("");
  const [user, setUser] = useState<string>("");
  const [pass, setPass] = useState<string>("");

  return (
    <div style={{ maxWidth: 400, margin: "2rem auto" }}>
      <h2>ESP32 Dashboard Login</h2>
      <p>
        ESP32의 IP 주소 또는 도메인을 입력하세요. (예: 172.30.1.77 또는
        http://172.30.1.77)
      </p>
      <input
        placeholder="ESP32 IP or URL"
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.target.value)}
        style={{ width: "100%", padding: "0.5rem", marginBottom: "0.5rem" }}
      />
      <input
        placeholder="User"
        value={user}
        onChange={(e) => setUser(e.target.value)}
        style={{ width: "100%", padding: "0.5rem", marginBottom: "0.5rem" }}
      />
      <input
        type="password"
        placeholder="Password"
        value={pass}
        onChange={(e) => setPass(e.target.value)}
        style={{ width: "100%", padding: "0.5rem", marginBottom: "1rem" }}
      />
      <button
        onClick={() => onLogin({ baseUrl, user, pass })}
        style={{ padding: "0.5rem 1rem" }}
      >
        Connect
      </button>
    </div>
  );
};

export default Login;
