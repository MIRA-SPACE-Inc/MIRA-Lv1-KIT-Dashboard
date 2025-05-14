import { useEffect, useState } from "react";
import type { FC } from "react";
import Logo from "../assets/Logo_w.png";
import MiraLogo from "../assets/mira-launchpad.png";
import MiraPIC from "../assets/mira-pic.png";
import { FaInstagram } from "react-icons/fa";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
} from "recharts";
interface DashboardProps {
  baseUrl: string;
  user: string;
  pass: string;
}

const Dashboard: FC<DashboardProps> = ({ baseUrl, user, pass }) => {
  const [data, setData] = useState<any>(null);
  const [imageSrc, setImageSrc] = useState<string>("");
  const [ledOn, setLedOn] = useState<boolean>(false);
  const [unoLedOn, setUnoLedOn] = useState<boolean>(false);

  // Ensure protocol on baseUrl
  const apiBase = baseUrl.match(/^https?:\/\//)
    ? baseUrl.replace(/\/$/, "")
    : `http://${baseUrl}`;
  const authHeader = "Basic " + btoa(`${user}:${pass}`);
  const isDev = import.meta.env.DEV;

  // Fetch helper
  const proxyFetch = async (path: string, timestamp = false): Promise<any> => {
    let urlStr: string;
    if (isDev) {
      urlStr = `${apiBase}/${path}` + (timestamp ? `?t=${Date.now()}` : "");
    } else {
      const u = new URL("/api/proxy", window.location.origin);
      u.searchParams.set("host", apiBase);
      u.searchParams.set("path", path);
      if (timestamp) u.searchParams.set("t", Date.now().toString());
      urlStr = u.toString();
    }
    return fetch(urlStr, {
      headers: { Authorization: authHeader },
      cache: "no-store",
    });
  };

  // Poll data
  useEffect(() => {
    const fetchData = async () => {
      const res = await proxyFetch("data", true);
      if (res.ok) setData(await res.json());
    };
    fetchData();
    const id = setInterval(fetchData, 1000);
    return () => clearInterval(id);
  }, [apiBase]);

  // ESP32 LED toggle
  const toggleLed = async () => {
    const res = await proxyFetch(ledOn ? "led/off" : "led/on");
    if (res.ok) setLedOn(!ledOn);
  };

  // UNO LED toggle
  const toggleUnoLed = async () => {
    const res = await proxyFetch(unoLedOn ? "uno/led/off" : "uno/led/on");
    if (res.ok) setUnoLedOn(!unoLedOn);
  };

  // Capture image
  const capture = async () => {
    const res = await proxyFetch("capture");
    if (res.ok) setImageSrc(URL.createObjectURL(await res.blob()));
  };

  // Download captured image
  const downloadImage = () => {
    if (!imageSrc) return;
    const a = document.createElement("a");
    a.href = imageSrc;
    a.download = "capture.jpg";
    document.body.append(a);
    a.click();
    a.remove();
  };

  // Download CSV
  const downloadCSV = async () => {
    const res = await proxyFetch("export_csv");
    if (res.ok) {
      const text = await res.text();
      const blob = new Blob([text], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "data.csv";
      document.body.append(a);
      a.click();
      a.remove();
    }
  };

  // Year progress utility
  const getYearProgress = () => {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 1);
    const end = new Date(now.getFullYear() + 1, 0, 1);
    const percent =
      ((now.getTime() - start.getTime()) / (end.getTime() - start.getTime())) *
      100;
    const daysLeft = Math.ceil(
      (end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
    );
    return { percent: percent.toFixed(2), daysLeft };
  };
  const { percent, daysLeft } = getYearProgress();

  // Format current RTC data timestamp
  const formatDateTime = () => {
    if (!data) return "";
    const hr = parseInt(data.hour, 10);
    const ampm = hr >= 12 ? "오후" : "오전";
    const h12 = hr % 12 === 0 ? 12 : hr % 12;
    return `${data.year}. ${data.month}. ${data.day}. - ${ampm} ${h12}:${data.minute}:${data.second}`;
  };
  const displayDateTime = formatDateTime();

  // Chart data helper
  const makeChartData = (keys: string[]) =>
    data
      ? keys.map((key) => ({ name: key, value: parseFloat(data[key]) }))
      : [];

  return (
    <div
      style={{
        display: "flex",
        height: "100vh",
        width: "100vw",
        background: "#333",
      }}
    >
      <aside
        style={{
          width: 250,
          background: "#111",
          color: "#fff",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "1rem",
        }}
      >
        <div style={{ textAlign: "center", width: "100%" }}>
          <img
            src={Logo}
            alt="Logo"
            style={{ width: 200, marginTop: 16, marginBottom: 16 }}
          />
          <h1
            style={{
              fontFamily: "Helvetica, Arial",
              fontSize: 18,
              marginTop: 50,
            }}
          >
            MIRA-LAUNCHPAD
          </h1>
          <h3 style={{ margin: "8px 0 50px" }}>DASHBOARD</h3>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              width: "100%",
            }}
          >
            <button onClick={toggleLed}>
              {ledOn ? "Turn ESP32 LED Off" : "Turn ESP32 LED On"}
            </button>
            <button onClick={toggleUnoLed}>
              {unoLedOn ? "Turn UNO LED Off" : "Turn UNO LED On"}
            </button>
            <button onClick={capture}>Capture</button>
            <button onClick={downloadImage} disabled={!imageSrc}>
              Download Image
            </button>
            <button onClick={downloadCSV}>Download CSV</button>
          </div>
        </div>
        <img src={MiraLogo} alt="mira" style={{ width: "80%" }} />
      </aside>

      <main
        style={{ flex: 1, padding: 16, overflow: "auto", background: "#333" }}
      >
        {/* Top Info */}
        <div
          style={{
            marginBottom: 16,
            padding: 16,
            background: "#444",
            borderRadius: 8,
            color: "#fff",
          }}
        >
          {/* New formatted header */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 0,
            }}
          >
            <div>{displayDateTime}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ display: "block", textAlign: "center" }}>
                <div>
                  Year passed: {percent}% • Days left: {daysLeft}
                </div>

                {/* Progress Bar */}
                <div
                  style={{
                    position: "relative",
                    background: "#666",
                    borderRadius: 4,
                    height: 12,
                    overflow: "hidden",
                    alignItems: "center",
                    marginTop: 5,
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
                <FaInstagram
                  style={{
                    verticalAlign: "middle",
                    marginRight: 4,
                    width: 10,
                    alignItems: "center",
                  }}
                />
                <a
                  href="https://instagram.com/progress_of_years"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: "#fff",
                    textDecoration: "none",
                    textAlign: "center",
                    alignItems: "center",
                    fontSize: 10,
                  }}
                >
                  progress_of_years
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Grid Cards */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gridAutoRows: 200,
            gap: 16,
          }}
        >
          {/* Capture Card */}
          <div
            style={{ background: "#444", borderRadius: 8, overflow: "hidden" }}
          >
            <img
              src={imageSrc || MiraPIC}
              alt="capture"
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          </div>

          {/* Accelerometer */}
          <div style={{ background: "#444", borderRadius: 8, padding: 8 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={makeChartData(["ax", "ay", "az"])}>
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey="value" />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Gyroscope */}
          <div style={{ background: "#444", borderRadius: 8, padding: 8 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={makeChartData(["gx", "gy", "gz"])}>
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey="value" />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Magnetometer */}
          <div style={{ background: "#444", borderRadius: 8, padding: 8 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={makeChartData(["mx", "my", "mz"])}>
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey="value" />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* BME Sensors */}
          <div style={{ background: "#444", borderRadius: 8, padding: 8 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={makeChartData([
                  "temp",
                  "pressure",
                  "altitude",
                  "humidity",
                ])}
              >
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="value" />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Battery */}
          <div
            style={{
              background: "#444",
              borderRadius: 8,
              padding: 16,
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-around",
              color: "#fff",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ fontSize: 48 }}>🔋</div>
              {data && (
                <div>{Math.round((parseInt(data.battRaw) / 1023) * 100)}%</div>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ fontSize: 48 }}>☀️</div>
              {data && <div>{data.lightRaw}</div>}
            </div>
          </div>
        </div>

        {/* Raw Telemetry */}
        <div
          style={{
            marginTop: 16,
            background: "#444",
            borderRadius: 8,
            padding: "10px 10px",
            color: "#fff",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: 16,
              margin: "0 auto",
            }}
          >
            <div>
              <h3 style={{ margin: "0 auto" }}>MPU 9250</h3>
              <pre
                style={{ marginTop: "0" }}
              >{`ax: ${data?.ax}\nay: ${data?.ay}\naz: ${data?.az}\ngx: ${data?.gx}\ngy: ${data?.gy}\ngz: ${data?.gz}`}</pre>
            </div>
            <div>
              <h3 style={{ margin: "0 auto" }}>BME 280</h3>
              <pre
                style={{ marginTop: "0" }}
              >{`temp: ${data?.temp}\npressure: ${data?.pressure}\naltitude: ${data?.altitude}\nhumidity: ${data?.humidity}`}</pre>
            </div>
            <div>
              <h3 style={{ margin: "0 auto" }}>Battery & Light</h3>
              <pre
                style={{ marginTop: "0" }}
              >{`battRaw: ${data?.battRaw}\nlightRaw: ${data?.lightRaw}`}</pre>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Dashboard;
