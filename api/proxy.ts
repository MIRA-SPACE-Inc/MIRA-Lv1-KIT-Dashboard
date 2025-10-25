import type { VercelRequest, VercelResponse } from "@vercel/node";

const isValidHost = (h: string) =>
  /^https?:\/\/\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?$/.test(h);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const host = ((req.query.host as string) || "").trim();
  const path = ((req.query.path as string) || "").trim();

  if (!host || !path || !isValidHost(host)) {
    return res.status(400).send("Invalid host or path");
  }

  const originalQs = req
    .url!.split("?")[1]
    ?.replace(/(&?host=[^&]*)|(&?path=[^&]*)/g, "")
    .replace(/^&/, "");
  const url =
    `${host.replace(/\/$/, "")}/${path}` + (originalQs ? `?${originalQs}` : "");

  const headers: Record<string, string> = {};
  if (req.headers.authorization) {
    headers["Authorization"] = req.headers.authorization;
  }

  const upstream = await fetch(url, {
    method: req.method,
    headers,
  });

  res.status(upstream.status);
  upstream.headers.forEach((v, k) => {
    if (/^(content-|cache-control)/i.test(k)) {
      res.setHeader(k, v);
    }
  });

  const buf = await upstream.arrayBuffer();
  res.send(Buffer.from(buf));
}
