import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

// The ESP32 firmware sends no CORS headers, so the browser cannot call
// the satellite IP directly from the localhost dashboard origin. This
// middleware forwards same-origin /api/v1/* requests to the satellite
// server-side. The dashboard passes the candidate host it is probing
// as __mira_target (see firmwareApiUrl in src/lib/session.ts), so
// auto-discovery can try several AP addresses (192.168.4.1,
// 192.168.3.1, ...) instead of one fixed proxy target. The parameter
// is stripped before forwarding; the session cookie (Path=/api/v1/)
// and the X-Mira-Client header pass through unchanged. Without the
// parameter, VITE_MIRA_TARGET (default http://192.168.4.1) is used.

const DEFAULT_TARGET = process.env.VITE_MIRA_TARGET ?? "http://192.168.4.1";

/** Only private/LAN hosts may be proxied, so the dev server cannot be
 *  turned into an open proxy to arbitrary internet addresses. */
function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local")) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 10 || a === 127) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function resolveTarget(raw: string | null): URL | null {
  try {
    const value = raw && raw.trim() ? raw.trim() : DEFAULT_TARGET;
    const url = new URL(/^https?:\/\//i.test(value) ? value : `http://${value}`);
    if (url.protocol !== "http:") return null;
    if (!isPrivateHost(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

function proxyToSatellite(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (!url.pathname.startsWith("/api/v1/")) {
    next();
    return;
  }
  const target = resolveTarget(url.searchParams.get("__mira_target"));
  url.searchParams.delete("__mira_target");
  if (!target) {
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "invalid_satellite_target" }));
    return;
  }
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      const lower = name.toLowerCase();
      if (lower === "host" || lower === "connection" || lower === "content-length") continue;
      headers[name] = Array.isArray(value) ? value.join(", ") : value;
    }
    if (body.length > 0) headers["content-length"] = String(body.length);
    // A session-check GET is the discovery probe: fail it fast so a
    // dead candidate IP costs ~1.5s, not a long hang. Real requests
    // (photo capture, calibration) get a generous budget.
    const isProbe = req.method === "GET" && url.pathname === "/api/v1/session";
    const upstream = http.request(
      {
        hostname: target.hostname,
        port: target.port ? Number(target.port) : 80,
        path: url.pathname + url.search,
        method: req.method,
        headers,
        timeout: isProbe ? 1500 : 20000,
      },
      (up) => {
        const outHeaders: Record<string, string | string[]> = {};
        for (const [name, value] of Object.entries(up.headers)) {
          if (value === undefined) continue;
          const lower = name.toLowerCase();
          if (lower === "connection" || lower === "transfer-encoding") continue;
          outHeaders[name] = value;
        }
        res.writeHead(up.statusCode ?? 502, outHeaders);
        up.pipe(res);
      },
    );
    let failed = false;
    const fail = () => {
      if (failed) return;
      failed = true;
      upstream.destroy();
      if (!res.headersSent) {
        res.writeHead(502, {
          "content-type": "application/json",
          "x-mira-proxy-unreachable": "1",
        });
        res.end(JSON.stringify({ error: "satellite_unreachable" }));
      } else {
        res.destroy();
      }
    };
    upstream.on("timeout", fail);
    upstream.on("error", fail);
    // Client went away mid-request (e.g. a polling fetch timed out):
    // stop holding the satellite's single HTTP client. (req "close"
    // also fires after a normal body end, so watch the response.)
    res.on("close", () => {
      if (!res.writableFinished) upstream.destroy();
    });
    if (body.length > 0) upstream.write(body);
    upstream.end();
  });
}

function miraSatelliteProxy(): Plugin {
  return {
    name: "mira-satellite-proxy",
    configureServer(server) {
      server.middlewares.use(proxyToSatellite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(proxyToSatellite);
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), miraSatelliteProxy()],
});
