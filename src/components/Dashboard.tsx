import React, { useEffect, useState } from "react";
import type { FC } from "react";

interface DashboardProps {
  baseUrl: string;
  user: string;
  pass: string;
}

const Dashboard: FC<DashboardProps> = ({ baseUrl, user, pass }) => {
  const [data, setData] = useState<any>(null);
  const [imageSrc, setImageSrc] = useState<string>("");
  const apiBase = baseUrl.match(/^https?:\/\//)
    ? baseUrl.replace(/\/$/, "")
    : `http://${baseUrl}`;

  const authHeader = "Basic " + btoa(`${user}:${pass}`);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const url = `${apiBase}/data?t=${Date.now()}`;
        const res = await fetch(url, {
          headers: { Authorization: authHeader },
          cache: "no-store",
        });
        if (res.ok) setData(await res.json());
      } catch (e) {
        console.error(e);
      }
    };
    fetchData();
    const id = setInterval(fetchData, 1000);
    return () => clearInterval(id);
  }, [apiBase, authHeader]);

  const control = async (path: string) => {
    await fetch(`${apiBase}/${path}`, {
      headers: { Authorization: authHeader },
    });
  };

  const capture = async () => {
    try {
      const res = await fetch(`${apiBase}/capture`, {
        headers: { Authorization: authHeader },
      });
      if (res.ok) {
        const blob = await res.blob();
        setImageSrc(URL.createObjectURL(blob));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const downloadPhoto = async () => {
    if (!imageSrc) await capture();
    const a = document.createElement("a");
    a.href = imageSrc;
    a.download = "capture.jpg";
    document.body.append(a);
    a.click();
    a.remove();
  };

  const downloadCSV = async () => {
    try {
      const res = await fetch(`${apiBase}/export_csv`, {
        headers: { Authorization: authHeader },
      });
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
      }
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div style={{ padding: "1rem" }}>
      <h2>Dashboard</h2>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button onClick={() => control("flash_on")}>Flash On</button>
        <button onClick={() => control("flash_off")}>Flash Off</button>
        <button onClick={() => control("uno_led_on")}>UNO LED On</button>
        <button onClick={() => control("uno_led_off")}>UNO LED Off</button>
        <button onClick={capture}>Capture</button>
        <button onClick={downloadPhoto}>Download Photo</button>
        <button onClick={downloadCSV}>Download CSV</button>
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
