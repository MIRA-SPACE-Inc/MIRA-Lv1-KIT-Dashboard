import { useEffect, useState } from "react";
import type { FC } from "react";

interface DashboardProps {
  baseUrl: string;
  user: string;
  pass: string;
}

const Dashboard: FC<DashboardProps> = ({ baseUrl, user, pass }) => {
  const [data, setData] = useState<any>(null);
  const [imageSrc, setImageSrc] = useState<string>("");

  // Ensure protocol on baseUrl
  const apiBase = baseUrl.match(/^https?:\/\//)
    ? baseUrl.replace(/\/$/, "")
    : `http://${baseUrl}`;

  const authHeader = "Basic " + btoa(`${user}:${pass}`);
  const isDev = import.meta.env.DEV;

  // Unified fetch: dev → direct, prod → proxy
  const proxyFetch = async (
    path: string,
    timestamp = false
  ): Promise<Response> => {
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
      method: "GET",
      headers: { Authorization: authHeader },
      cache: "no-store",
    });
  };

  // Poll sensor data every second
  useEffect(() => {
    const fetchData = async (): Promise<void> => {
      try {
        const res = await proxyFetch("data", true);
        if (res.ok) {
          setData(await res.json());
        } else {
          console.error("proxyFetch data failed:", res.status);
        }
      } catch (e) {
        console.error("fetchData error:", e);
      }
    };
    fetchData();
    const id = window.setInterval(fetchData, 1000);
    return () => clearInterval(id);
  }, [apiBase, authHeader]);

  // Capture image
  const capture = async (): Promise<void> => {
    try {
      const res = await proxyFetch("capture");
      if (res.ok) {
        const blob = await res.blob();
        setImageSrc(URL.createObjectURL(blob));
      } else {
        console.error("capture failed:", res.status);
      }
    } catch (e) {
      console.error("capture error:", e);
    }
  };

  // Download displayed image
  const downloadPhoto = (): void => {
    if (!imageSrc) {
      void capture().then(() => downloadPhoto());
      return;
    }
    const a = document.createElement("a");
    a.href = imageSrc;
    a.download = "capture.jpg";
    document.body.append(a);
    a.click();
    a.remove();
  };

  // Download CSV
  const downloadCSV = async (): Promise<void> => {
    try {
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
        URL.revokeObjectURL(url);
      } else {
        console.error("export_csv failed:", res.status);
      }
    } catch (e) {
      console.error("downloadCSV error:", e);
    }
  };

  // Control endpoints
  const control = async (path: string): Promise<void> => {
    try {
      const res = await proxyFetch(path);
      if (!res.ok) console.error(`${path} failed:`, res.status);
    } catch (e) {
      console.error(`${path} error:`, e);
    }
  };

  return (
    <div style={{ padding: "1rem" }}>
      <h2>Dashboard</h2>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button
          onClick={(): void => {
            void control("flash_on");
          }}
        >
          Flash On
        </button>
        <button
          onClick={(): void => {
            void control("flash_off");
          }}
        >
          Flash Off
        </button>
        <button
          onClick={(): void => {
            void control("uno_led_on");
          }}
        >
          UNO LED On
        </button>
        <button
          onClick={(): void => {
            void control("uno_led_off");
          }}
        >
          UNO LED Off
        </button>
        <button
          onClick={(): void => {
            void capture();
          }}
        >
          Capture
        </button>
        <button
          onClick={(): void => {
            downloadPhoto();
          }}
        >
          Download Photo
        </button>
        <button
          onClick={(): void => {
            void downloadCSV();
          }}
        >
          Download CSV
        </button>
      </div>
      {imageSrc && (
        <div style={{ marginTop: "1rem" }}>
          <img src={imageSrc} alt="capture" style={{ maxWidth: "100%" }} />
        </div>
      )}
      <pre
        style={{ marginTop: "1rem", background: "#f5f5f5", padding: "1rem" }}
      >
        {JSON.stringify(data, null, 2)}
      </pre>
    </div>
  );
};

export default Dashboard;
