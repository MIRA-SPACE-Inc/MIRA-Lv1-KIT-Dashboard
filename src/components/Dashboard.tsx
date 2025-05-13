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
  // 프로토콜이 없으면 http:// 자동 추가
  const apiBase = baseUrl.match(/^https?:\/\//)
    ? baseUrl.replace(/\/$/, "")
    : `http://${baseUrl}`;

  const authHeader = "Basic " + btoa(`${user}:${pass}`);

  // 공통 proxy fetch 함수
  const proxyFetch = async (
    path: string,
    timestamp = false
  ): Promise<Response> => {
    const url = new URL("/api/proxy", window.location.origin);
    url.searchParams.set("host", apiBase);
    url.searchParams.set("path", path);
    if (timestamp) url.searchParams.set("t", Date.now().toString());
    return fetch(url.toString(), {
      method: "GET",
      headers: { Authorization: authHeader },
      cache: "no-store",
    });
  };

  // 데이터 주기적 가져오기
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

  // 카메라 캡처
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

  // 사진 다운로드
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

  // CSV 다운로드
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

  // 장치 제어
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
          onClick={() => {
            void control("flash_on");
          }}
        >
          Flash On
        </button>
        <button
          onClick={() => {
            void control("flash_off");
          }}
        >
          Flash Off
        </button>
        <button
          onClick={() => {
            void control("uno_led_on");
          }}
        >
          UNO LED On
        </button>
        <button
          onClick={() => {
            void control("uno_led_off");
          }}
        >
          UNO LED Off
        </button>
        <button
          onClick={() => {
            void capture();
          }}
        >
          Capture
        </button>
        <button
          onClick={() => {
            downloadPhoto();
          }}
        >
          Download Photo
        </button>
        <button
          onClick={() => {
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
