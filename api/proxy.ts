// api/proxy.ts
import type { VercelRequest, VercelResponse } from "@vercel/node";

// 매우 간단한 host 검증: http://IP(:port) 또는 https://... 형태만 허용
const isValidHost = (h: string) =>
  /^https?:\/\/\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?$/.test(h);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const host = ((req.query.host as string) || "").trim();
  const path = ((req.query.path as string) || "").trim();
  // path 는 data, capture, flash_on, uno_led_on, export_csv 등

  if (!host || !path || !isValidHost(host)) {
    return res.status(400).send("Invalid host or path");
  }

  // 원본 쿼리 스트링에서 host/path 파라미터 제거
  const originalQs = req
    .url!.split("?")[1]
    ?.replace(/(&?host=[^&]*)|(&?path=[^&]*)/g, "")
    .replace(/^&/, "");
  const url =
    `${host.replace(/\/$/, "")}/${path}` + (originalQs ? `?${originalQs}` : "");

  // ESP32 로 보낼 헤더 (Basic Auth etc)
  const headers: Record<string, string> = {};
  if (req.headers.authorization) {
    headers["Authorization"] = req.headers.authorization;
  }

  // ESP32 에 요청
  const upstream = await fetch(url, {
    method: req.method,
    headers,
  });

  // 상태 코드 그대로 전달
  res.status(upstream.status);
  // 주요 응답 헤더만 전달 (content-type, cache-control 등)
  upstream.headers.forEach((v, k) => {
    if (/^(content-|cache-control)/i.test(k)) {
      res.setHeader(k, v);
    }
  });

  // 바이트 단위로 바디 전달
  const buf = await upstream.arrayBuffer();
  res.send(Buffer.from(buf));
}
