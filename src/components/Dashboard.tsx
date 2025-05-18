import { useEffect, useState, useRef } from "react";
import type { FC } from "react";
import Logo from "../assets/Logo_w.png";
import MiraLogo from "../assets/mira-launchpad.png";
import MiraPIC from "../assets/mira-pic.png";
import { FaInstagram } from "react-icons/fa";
import { Canvas } from "@react-three/fiber";
import OrientationCube from "./OrientationCube";
import styled, { css } from "styled-components";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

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

const ALPHA = 0.98;
let prevRoll = 0;
let prevPitch = 0;
let prevYaw = 0;

const Button = styled.button`
  width: 100%;
  padding: 0.75rem;
  border-radius: 4px;
  font-size: 0.8rem;
  font-weight: bold;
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

const Dashboard: FC<DashboardProps> = ({ baseUrl, user, pass }) => {
  const [connected, setConnected] = useState(false);
  const [overlayText, setOverlayText] = useState("Satellite Connecting…");
  const [showOverlay, setShowOverlay] = useState(true);
  const [connectError, setConnectError] = useState(false);

  const SMOOTH_ALPHA = 0.2;
  const smoothRollRef = useRef(0);
  const smoothPitchRef = useRef(0);
  const smoothYawRef = useRef(0);

  const startTimeRef = useRef(Date.now());
  const [data, setData] = useState<RawData | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [rpyHistory, setRpyHistory] = useState<RPY[]>([]);
  const [imageSrc, setImageSrc] = useState("");
  const [ledOn, setLedOn] = useState(false);
  const [unoLedOn, setUnoLedOn] = useState(false);
  const prevTimeRef = useRef<number>(Date.now());

  // ── 배터리·조도 상태 추가 선언 ──
  const [battPct, setBattPct] = useState<number>(0);
  const [volt, setVolt] = useState<number>(0);
  const [lightPct, setLightPct] = useState<number>(0);

  const VREF = 3.3; // ADC 기준 전압
  const BATTERY_FULL = 4.2; // 배터리 만충전 전압
  const BATTERY_EMPTY = 3.0; // 배터리 방전 마지노선 전압
  const VOLTAGE_DIVIDER_RATIO = 2; // 예: 분압비 2:1 (R1=R2)

  // 이전 배터리 퍼센트 저장용 ref
  const prevBattPctRef = useRef<number | null>(null);

  // 배터리·조도 계산
  useEffect(() => {
    if (!data) return;

    // 1) ADC로 읽힌 전압 (0~VREF)
    const rawVolt = (Number(data.battRaw) / 1023) * VREF;
    // 2) 실제 배터리 전압으로 보정
    const _volt = rawVolt * VOLTAGE_DIVIDER_RATIO;

    // 3) 잔여용량(%)
    let pct = ((_volt - BATTERY_EMPTY) / (BATTERY_FULL - BATTERY_EMPTY)) * 100;
    pct = Math.min(100, Math.max(0, pct));
    setBattPct(pct);
    setVolt(_volt);

    prevBattPctRef.current = pct;

    // 4) 조도 퍼센트 (어두울수록 0, 밝을수록 100)
    const _lightPct = (1 - Number(data.lightRaw) / 1023) * 100;

    // 상태 업데이트
    setVolt(_volt);
    setBattPct(pct);
    setLightPct(_lightPct);
  }, [data]);

  // 조도 이모지 결정
  const getLightEmoji = (pct: number) => {
    if (pct > 66) return "☀️";
    if (pct > 33) return "🌇";
    return "🌙";
  };

  const apiBase = baseUrl.match(/^https?:\/\//)
    ? baseUrl.replace(/\/+$/, "")
    : `http://${baseUrl}`;
  const authHeader = "Basic " + btoa(`${user}:${pass}`);

  const proxyFetch = async (path: string, timestamp = false) => {
    const url = `${apiBase}/${path}${timestamp ? `?t=${Date.now()}` : ""}`;
    return fetch(url, {
      headers: { Authorization: authHeader },
      cache: "no-store",
    });
  };

  useEffect(() => {
    startTimeRef.current = Date.now();
    let stopped = false;

    const fetchData = async () => {
      // 3초 경과 시 연결 실패 처리
      if (
        !connected &&
        !connectError &&
        Date.now() - startTimeRef.current > 3000
      ) {
        setConnectError(true);
        setOverlayText("No Sign \nNo Signal");
        return;
      }

      try {
        const res = await proxyFetch("data", true);
        if (!stopped && res.ok) {
          const json = await res.json();
          if (!connected) {
            setConnected(true);
            setOverlayText(`${user} is Connected!`);
            setTimeout(() => setShowOverlay(false), 2000);
          }

          setData(json);

          const now = Date.now();
          const dt = (now - prevTimeRef.current) / 1000;
          prevTimeRef.current = now;

          const ax = +json.ax,
            ay = +json.ay,
            az = +json.az;
          const rollAcc = Math.atan2(ay, az) * (180 / Math.PI);
          const pitchAcc =
            Math.atan2(-ax, Math.hypot(ay, az)) * (180 / Math.PI);
          prevRoll = ALPHA * (prevRoll + +json.gx * dt) + (1 - ALPHA) * rollAcc;
          prevPitch =
            ALPHA * (prevPitch + +json.gy * dt) + (1 - ALPHA) * pitchAcc;

          const rollRad = (prevRoll * Math.PI) / 180;
          const pitchRad = (prevPitch * Math.PI) / 180;
          const mx = +json.mx,
            my = +json.my,
            mz = +json.mz;
          const Xh = mx * Math.cos(pitchRad) + mz * Math.sin(pitchRad);
          const Yh =
            mx * Math.sin(rollRad) * Math.sin(pitchRad) +
            my * Math.cos(rollRad) -
            mz * Math.sin(rollRad) * Math.cos(pitchRad);
          let heading = Math.atan2(Yh, Xh) * (180 / Math.PI);
          if (heading < 0) heading += 360;
          prevYaw = ALPHA * (prevYaw + +json.gz * dt) + (1 - ALPHA) * heading;

          smoothRollRef.current =
            SMOOTH_ALPHA * smoothRollRef.current +
            (1 - SMOOTH_ALPHA) * prevRoll;
          smoothPitchRef.current =
            SMOOTH_ALPHA * smoothPitchRef.current +
            (1 - SMOOTH_ALPHA) * prevPitch;
          smoothYawRef.current =
            SMOOTH_ALPHA * smoothYawRef.current + (1 - SMOOTH_ALPHA) * prevYaw;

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
            return next.length > 50 ? next.slice(-50) : next;
          });

          setHistory((h) => {
            const entry: HistoryEntry = {
              time: now,
              ax: +json.ax,
              ay: +json.ay,
              az: +json.az,
              gx: +json.gx,
              gy: +json.gy,
              gz: +json.gz,
              mx: +json.mx,
              my: +json.my,
              mz: +json.mz,
              temp: +json.temp,
              pressure: +json.pressure,
              altitude: +json.altitude,
              humidity: +json.humidity,
            };
            const next = [...h, entry];
            return next.length > 20 ? next.slice(-20) : next;
          });
        }
      } catch {
        // ignore
      }
    };
    fetchData();
    const id = setInterval(fetchData, 300);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [apiBase, connected, user, connectError]);

  const toggleLed = async () => {
    try {
      const res = await proxyFetch(ledOn ? "flash_off" : "flash_on");
      if (res.ok) setLedOn(!ledOn);
    } catch (error) {
      console.error("toggleLed 실패:", error);
    }
  };
  const toggleUnoLed = async () => {
    try {
      const res = await proxyFetch(unoLedOn ? "uno_led_off" : "uno_led_on");
      if (res.ok) setUnoLedOn(!unoLedOn);
    } catch (error) {
      console.error("toggleUnoLed 실패:", error);
    }
  };
  const capture = async () => {
    try {
      const res = await proxyFetch("capture");
      if (res.ok) {
        const blob = await res.blob();
        setImageSrc(URL.createObjectURL(blob));
      }
    } catch (error) {
      console.error("capture 실패:", error);
    }
  };
  const downloadImage = () => {
    if (!imageSrc) return;
    const a = document.createElement("a");
    a.href = imageSrc;
    a.download = "capture.jpg";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  const downloadCSV = async () => {
    try {
      const res = await proxyFetch("export_csv");
      if (res.ok) {
        const text = await res.text();
        const blob = new Blob([text], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "data.csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (error) {
      console.error("downloadCSV 실패:", error);
    }
  };

  const getYearProgress = () => {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 1);
    const end = new Date(now.getFullYear() + 1, 0, 1);
    const percent =
      ((now.getTime() - start.getTime()) / (end.getTime() - start.getTime())) *
      100;
    const daysLeft = Math.ceil((end.getTime() - now.getTime()) / 86400000);
    return { percent: percent.toFixed(2), daysLeft };
  };
  const { percent, daysLeft } = getYearProgress();

  const formatDateTime = () => {
    if (!data) return "";
    const hr = parseInt(data.hour, 10);
    const ampm = hr >= 12 ? "PM" : "AM";
    const h12 = hr % 12 === 0 ? 12 : hr % 12;
    return `${data.year}. ${data.month}. ${data.day}. - ${ampm} ${h12}:${data.minute}:${data.second}`;
  };
  const displayDateTime = formatDateTime();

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
    pressure: d.pressure,
    altitude: d.altitude,
    humidity: d.humidity,
  }));

  // overlay
  if (showOverlay) {
    return (
      <div
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: "rgba(0,0,0,0.8)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
          fontSize: 24,
          zIndex: 9999,
          whiteSpace: "pre-wrap",
          textAlign: "center",
        }}
      >
        {overlayText}
        {connectError && (
          <button
            onClick={() => window.location.reload()}
            style={{
              marginTop: 20,
              padding: "0.5rem 1rem",
              fontSize: 18,
              borderRadius: 4,
              // border: "none",
              background: "#0000000",
              border: "1px #f4fb8d solid",
              color: "#fff",
              cursor: "pointer",
            }}
          >
            REFRESH
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        display: "flex",
        height: "100vh",
        width: "100vw",
        background: "#333",
      }}
    >
      {/* 사이드바 */}
      <aside
        style={{
          width: 200,
          background: "#000000",
          color: "#fff",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "1rem",
        }}
      >
        <div style={{ textAlign: "center", width: "100%" }}>
          <img src={Logo} alt="Logo" style={{ width: 200, margin: "16px 0" }} />
          <h1
            style={{
              fontFamily: "Helvetica, Arial",
              fontSize: 18,
              marginTop: 50,
            }}
          >
            MIRA-LAUNCHPAD
          </h1>
          <h3 style={{ margin: "8px 0 50px" }}>대시보드</h3>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              width: "100%",
            }}
          >
            <Button onClick={toggleLed}>
              {ledOn ? "Turn ESP32 LED Off" : "Turn ESP32 LED On"}
            </Button>
            <Button onClick={toggleUnoLed}>
              {unoLedOn ? "Turn UNO LED Off" : "Turn UNO LED On"}
            </Button>
            <Button onClick={capture}>ESP32 CAM Capture</Button>
            <Button onClick={downloadImage} disabled={!imageSrc}>
              Download Image
            </Button>
            <Button onClick={downloadCSV}>Download CSV</Button>
          </div>
        </div>
        <img src={MiraLogo} alt="mira" style={{ width: "80%" }} />
      </aside>
      {/* 메인 컨텐트 */}
      <main
        style={{
          flex: 1,
          padding: 10,
          overflow: "auto",
          background: "#000000",
        }}
      >
        {/* 상단 정보 */}
        <div
          style={{
            marginBottom: 16,
            padding: 16,
            background: "#1a1a1a",
            borderRadius: 8,
            color: "#fff",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-around",
              alignItems: "center",
            }}
          >
            <div
              style={{
                display: "flex",
                textAlign: "center",
                fontSize: 30,
                width: "50%",
              }}
            >
              <h3 style={{ textAlign: "center", fontSize: 15 }}>RTC&emsp;</h3>
              {displayDateTime}
            </div>
            <div style={{ textAlign: "center" }}>
              Year passed: {percent}% • Days left: {daysLeft}
              <div
                style={{
                  position: "relative",
                  background: "#666",
                  borderRadius: 4,
                  height: 12,
                  margin: "5px 0",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${percent}%`,
                    background: "#4caf50",
                    height: "100%",
                  }}
                />
                <span
                  style={{
                    position: "absolute",
                    top: "50%",
                    left: "50%",
                    transform: "translate(-50%, -50%)",
                    fontSize: 12,
                    color: "#fff",
                  }}
                >
                  {percent}%
                </span>
              </div>
              <FaInstagram style={{ verticalAlign: "middle" }} />{" "}
              <a
                href="https://instagram.com/progress_of_years"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "#fff", fontSize: 10 }}
              >
                progress_of_years
              </a>
            </div>
          </div>
        </div>

        {/* 그리드 레이아웃 */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gridAutoRows: 200,
            gap: 16,
          }}
        >
          {/* 이미지 */}
          <div
            style={{
              background: "#1a1a1a",
              borderRadius: 8,
              overflow: "hidden",
            }}
          >
            <img
              src={imageSrc || MiraPIC}
              alt="capture"
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          </div>
          {[
            {
              title: "Accelerometer",
              data: chartAccel,
              keys: ["ax", "ay", "az"],
              colors: ["#e74c3c", "#f1c40f", "#2ecc71"],
            },
            {
              title: "Gyroscope",
              data: chartGyro,
              keys: ["gx", "gy", "gz"],
              colors: ["#e74c3c", "#f1c40f", "#2ecc71"],
            },
            {
              title: "Magnetometer",
              data: chartMag,
              keys: ["mx", "my", "mz"],
              colors: ["#e74c3c", "#f1c40f", "#2ecc71"],
            },
            {
              title: "BME Sensors",
              data: chartBME,
              keys: ["temp", "altitude", "humidity"],
              colors: ["#e74c3c", "#2ecc71", "#ecf0f1"],
            },
          ].map((cfg) => (
            <div
              key={cfg.title}
              style={{
                display: "flex",
                alignItems: "center",
                marginBottom: 0,
                background: "#1a1a1a",
                borderRadius: 12,
                padding: "24px 5px",
                color: "#EEE",
                boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
              }}
            >
              <div
                style={{
                  flex: "0 0 5%",
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "center",
                  width: 0,
                }}
              >
                <span
                  style={{
                    transform: "rotate(-90deg)",
                    transformOrigin: "center",
                    whiteSpace: "nowrap",
                    fontSize: 14,
                  }}
                >
                  {cfg.title}
                </span>
              </div>

              {/* 3) 차트 컨테이너: 나머지 90% */}
              <div style={{ flex: "1 1 95%", marginTop: "10px" }}>
                <ResponsiveContainer width="100%" height={190}>
                  <LineChart data={cfg.data}>
                    <XAxis
                      dataKey="time"
                      tick={{ fontSize: 8, fill: "#989898" }}
                      interval={3}
                      tickCount={6}
                    />
                    <YAxis tick={{ fontSize: 8, fill: "#989898" }} />
                    <Tooltip />
                    <Legend
                      verticalAlign="top"
                      wrapperStyle={{ fontSize: 9, color: "#fff" }}
                    />
                    {cfg.keys.map((k, i) => (
                      <Line
                        key={k}
                        type="monotone"
                        dataKey={k}
                        stroke={cfg.colors[i]}
                        dot={false}
                        isAnimationActive={false}
                        animationDuration={0}
                        name={k.toUpperCase()}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          ))}

          {/* Battery & Light + Mini RPY Chart */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              background: "#1a1a1a",
              borderRadius: 12,
              padding: "16px",
              color: "#EEE",
              boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
              justifyContent: "space-around",
              gap: 16,
            }}
          >
            {/* Mini RPY Chart */}
            <div style={{ flex: "1 1 200px", height: 80 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={rpyHistory}>
                  <XAxis dataKey="time" hide />
                  <YAxis hide domain={["auto", "auto"]} />
                  <Tooltip
                    labelFormatter={() => ""}
                    formatter={(v: number, name: string) => [
                      `${v.toFixed(1)}°`,
                      name,
                    ]}
                    wrapperStyle={{ fontSize: 10 }}
                  />
                  <Legend
                    verticalAlign="top"
                    height={20}
                    wrapperStyle={{ fontSize: 10, color: "#EEE" }}
                  />
                  <Line
                    type="monotone"
                    dataKey="roll"
                    stroke="#e74c3c"
                    dot={false}
                    name="Roll"
                    strokeWidth={1.5}
                  />
                  <Line
                    type="monotone"
                    dataKey="pitch"
                    stroke="#2ecc71"
                    dot={false}
                    name="Pitch"
                    strokeWidth={1.5}
                  />
                  <Line
                    type="monotone"
                    dataKey="yaw"
                    stroke="#f1c40f"
                    dot={false}
                    name="Yaw"
                    strokeWidth={1.5}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div
              style={{
                width: 150,
                height: 150,
                margin: "0 auto 16px",
                borderRadius: 8,
                overflow: "hidden",
              }}
            >
              <Canvas
                gl={{ antialias: false }}
                dpr={window.devicePixelRatio}
                camera={{ position: [2, 2, 2], fov: 45 }}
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
          </div>
        </div>

        {/* Raw Telemetry */}
        <div
          style={{
            marginTop: 15,
            background: "#1a1a1a",
            borderRadius: 8,
            padding: 16,
            color: "#fff",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "2fr 1fr 1fr 1fr",
              gap: 16,
              width: "90%",
              margin: "0 auto",
              alignItems: "start",
            }}
          >
            {/* MPU9250 */}
            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: 14 }}>MPU 9250</h3>
              <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.4 }}>
                {`AX: ${data ? (+data.ax).toFixed(3) : "---"}  AY: ${
                  data ? (+data.ay).toFixed(3) : "---"
                }  AZ: ${data ? (+data.az).toFixed(3) : "---"}`}
              </pre>
              <pre style={{ margin: "4px 0 0", fontSize: 12, lineHeight: 1.4 }}>
                {`GX: ${data ? (+data.gx).toFixed(3) : "---"}  GY: ${
                  data ? (+data.gy).toFixed(3) : "---"
                }  GZ: ${data ? (+data.gz).toFixed(3) : "---"}`}
              </pre>
              <pre style={{ margin: "4px 0 0", fontSize: 12, lineHeight: 1.4 }}>
                {`MX: ${data ? (+data.mx).toFixed(3) : "---"}  MY: ${
                  data ? (+data.my).toFixed(3) : "---"
                }  MZ: ${data ? (+data.mz).toFixed(3) : "---"}`}
              </pre>
            </div>

            {/* BME280 */}
            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: 14 }}>BME 280</h3>
              <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4 }}>
                위성온도: {data ? (+data.temp).toFixed(1) : "--"} °C
              </p>
              <p style={{ margin: "4px 0 0", fontSize: 12, lineHeight: 1.4 }}>
                대기압력: {data ? (+data.pressure).toFixed(1) : "--"} hPa
              </p>
              <p style={{ margin: "4px 0 0", fontSize: 12, lineHeight: 1.4 }}>
                해발고도: {data ? (+data.altitude).toFixed(1) : "--"} m
              </p>
              <p style={{ margin: "4px 0 0", fontSize: 12, lineHeight: 1.4 }}>
                평균습도: {data ? (+data.humidity).toFixed(1) : "--"} %
              </p>
            </div>

            {/* Battery & Light */}
            <div>
              <h3 style={{ margin: "0 0 8px", fontSize: 14 }}>
                Battery & Light
              </h3>
              <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4 }}>
                battRaw: {data?.battRaw ?? "--"}
              </p>
              <p style={{ margin: "4px 0 0", fontSize: 12, lineHeight: 1.4 }}>
                lightRaw: {data?.lightRaw ?? "--"}
              </p>
            </div>

            {/* Icons */}
            <div style={{ display: "flex", justifyContent: "space-around" }}>
              {/* Battery */}
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 24 }}>🔋</div>
                <div
                  style={{
                    fontSize: 16,
                    color: battPct <= 20 ? "red" : "#fff",
                  }}
                >
                  {`${battPct.toFixed(0)}%`}
                </div>
                <div style={{ fontSize: 10, color: "#999" }}>
                  {volt.toFixed(2)} V
                </div>
              </div>

              {/* Light */}
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 24 }}>{getLightEmoji(lightPct)}</div>
                <div style={{ fontSize: 16 }}>{`${lightPct.toFixed(0)}%`}</div>
                <div style={{ fontSize: 10, color: "#999" }}>CDS</div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Dashboard;
