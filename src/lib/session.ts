export type Creds = { baseUrl: string; user: string; pass: string };
export type MissionSession = { mode: 'device'; creds: Creds };
const KEY = 'mira.session';
export function readSession(search: string, storage: Pick<Storage, 'getItem'>): MissionSession | null {
  const query = new URLSearchParams(search);
  if (query.has('login')) return null;
  try { const raw=storage.getItem(KEY); if(!raw)return null; const value=JSON.parse(raw); if(value.mode==='device' && typeof value.creds?.baseUrl==='string' && typeof value.creds.user==='string' && typeof value.creds.pass==='string'){ return value; } } catch {}
  return null;
}
export function saveSession(session: MissionSession | null) { try { if(session)sessionStorage.setItem(KEY,JSON.stringify(session));else sessionStorage.removeItem(KEY); } catch {} }
const LAST_BASE_URL_KEY = 'mira.lastBaseUrl';
/** Last successfully connected device address, kept in localStorage so the
 *  login screen can find the satellite again without typing an address.
 *  No default IP is assumed here: 192.168.4.1 in the docs is only an example
 *  of an AP address, so an empty string means "no remembered address yet".
 *  Only the address is remembered, never the password. */
export function readLastBaseUrl(storage?: Pick<Storage, 'getItem'>): string {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    const raw = (store?.getItem(LAST_BASE_URL_KEY) ?? '').trim();
    if (!raw) return '';
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
    if (!url.hostname) return '';
    return raw;
  } catch { return ''; }
}
export function saveLastBaseUrl(baseUrl: string, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    const raw = String(baseUrl ?? '').trim();
    if (!raw || !store) return;
    new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
    store.setItem(LAST_BASE_URL_KEY, raw);
  } catch {}
}
export function sessionUrl(href: string) {
 const url=new URL(href); ['tab'].forEach(key=>url.searchParams.delete(key));
 return url.pathname+url.search+url.hash;
}

/* ---------------- Firmware HTTP API (ESP32-CAM V1.0) ---------------- */
/** Vite dev proxy target host (VITE_MIRA_TARGET, default 192.168.4.1).
 *  The firmware sends no CORS headers, so the browser cannot call the
 *  satellite directly from another origin. In `npm run dev` the Vite proxy
 *  forwards same-origin `/api/v1/*` requests to the satellite, which also
 *  lets the session cookie (Path=/api/v1/) work. */
const proxyTargetHost=():string=>{try{const target=String(import.meta.env?.VITE_MIRA_TARGET ?? 'http://192.168.4.1');return new URL(/^https?:\/\//i.test(target)?target:`http://${target}`).hostname;}catch{return '192.168.4.1';}};
/** True when the dashboard itself is served locally (Vite dev/preview on
 *  this computer), so firmware calls must go through the Vite proxy
 *  middleware in vite.config.ts: the firmware sends no CORS headers, so
 *  the browser cannot call a satellite IP directly from a localhost
 *  origin. The candidate host rides along as __mira_target and the
 *  proxy strips it before forwarding, so each candidate IP is really
 *  probed (not just the one fixed proxy target). */
const useLocalProxy=():boolean=>{
 try{
  if(import.meta.env?.DEV)return true;
  const host=window.location.hostname.toLowerCase();
  return host==='localhost'||host==='127.0.0.1'||host==='::1'||host==='[::1]';
 }catch{return false;}
};
/** URL for one firmware API path. Returns a same-origin `/api/v1/...` URL
 *  when the device is the Vite proxy target, otherwise the absolute device
 *  URL (direct calls need the dashboard served from the device itself,
 *  because the firmware sends no CORS headers). */
export function firmwareApiUrl(baseUrl: string, path: string): string {
 const p=path.startsWith('/')?path:`/${path}`;
 try {
  const url=new URL(/^https?:\/\//i.test(baseUrl)?baseUrl:`http://${baseUrl}`);
  if(useLocalProxy()){
   const sep=p.includes('?')?'&':'?';
   return `/api/v1${p}${sep}__mira_target=${encodeURIComponent(url.host)}`;
  }
  if(url.hostname===proxyTargetHost())return `/api/v1${p}`;
  return `${url.origin}/api/v1${p}`;
 } catch { return `/api/v1${p}`; }
}
export const FIRMWARE_CLIENT_HEADER='X-Mira-Client';
export const FIRMWARE_CLIENT_ID='dashboard';
export const firmwareBasicAuth=(user:string,pass:string)=>'Basic '+btoa(`${String(user).trim()}:${String(pass).trim()}`);

/* ---------------- Satellite discovery (no address input) ---------------- */
/** How long to wait for the session-check GET of one candidate, in ms. */
export const PROBE_GET_TIMEOUT_MS = 2000;
/** How long to wait for the login POST of one candidate, in ms. The POST
 *  gets its own, longer budget: it used to share the GET's 2s timer, so a
 *  slow GET (e.g. 1.5s) left almost no time for the POST and a correct
 *  password still failed to log in. */
export const PROBE_POST_TIMEOUT_MS = 5000;
/** Kept for compatibility: the GET (session-check) timeout. */
export const PROBE_TIMEOUT_MS = PROBE_GET_TIMEOUT_MS;
/** Why a probe failed. 'credentials' means a satellite answered and
 *  rejected the ID/password (401/403); 'unreachable' means no satellite
 *  answered at all (network error, timeout, CORS, or another HTTP error). */
export type ProbeFailureReason = 'credentials' | 'unreachable';
export type ProbeResult = { ok: true } | { ok: false; reason: ProbeFailureReason };
export type SatelliteSearchResult =
  | { baseUrl: string; reason: null }
  | { baseUrl: null; reason: ProbeFailureReason };
/** Comparison key for a candidate address, so the same satellite written
 *  two ways (http://192.168.4.1:80 vs http://192.168.4.1, trailing slash,
 *  localhost vs 127.0.0.1) is probed only once. */
export function candidateKey(baseUrl: string): string {
  const raw = String(baseUrl ?? '').trim();
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
    const host = url.hostname.toLowerCase() === 'localhost' ? '127.0.0.1' : url.hostname.toLowerCase();
    const port = url.port || (url.protocol === 'https:' ? '443' : '80');
    return `${url.protocol}//${host}:${port}`;
  } catch {
    return raw.replace(/\/+$/, '').toLowerCase();
  }
}
/** Built-in candidate AP addresses, tried after the remembered address.
 *  192.168.4.1 is the ESP32 AP default; the others cover the AP subnet
 *  being moved (e.g. 192.168.3.1) without typing an address. Common
 *  home-router addresses (192.168.0.1 / 192.168.1.1) are deliberately
 *  excluded so login credentials are never probed against a router. */
export const SATELLITE_CANDIDATE_BASE_URLS: string[] = [
  'http://192.168.4.1',
  'http://192.168.3.1',
  'http://192.168.5.1',
  'http://192.168.2.1',
  'http://192.168.10.1',
];
/** Candidate device addresses, tried in order: the last successfully
 *  connected address (localStorage mira.lastBaseUrl) first, then the
 *  built-in AP candidates above. Duplicates are removed after
 *  normalization (see candidateKey), keeping the first spelling.
 *  192.168.1.42 is deliberately NOT a candidate. */
export function satelliteCandidates(): string[] {
  const remembered = readLastBaseUrl();
  const list: string[] = [];
  const seen = new Set<string>();
  for (const candidate of [remembered, ...SATELLITE_CANDIDATE_BASE_URLS]) {
    if (!candidate) continue;
    const key = candidateKey(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(candidate);
  }
  return list;
}
const normalizeProbeBase = (baseUrl: string) => String(baseUrl).trim().replace(/\/+$/, '');
/** One fetch with its own timeout. The request is aborted when the budget
 *  runs out, and the wait is bounded even if the fetch implementation is
 *  slow to honour the abort signal. */
async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error(`probe timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([fetchFn(url, { ...init, signal: ctrl.signal }), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
/** Probe one candidate with the firmware's real session endpoints.
 *  The firmware has no /health endpoint. A GET /api/v1/session answers 204
 *  when a session cookie is already valid; otherwise a POST with the
 *  entered ID/password (HTTP Basic + X-Mira-Client: dashboard) creates one
 *  and answers 204. Either 204 means the satellite answers and the
 *  credentials match. The GET and the POST each get their own timeout
 *  (getTimeoutMs / postTimeoutMs), so a slow GET cannot starve the POST. */
export async function probeBaseUrlDetailed(
  baseUrl: string,
  user: string,
  pass: string,
  getTimeoutMs: number = PROBE_GET_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch,
  postTimeoutMs: number = PROBE_POST_TIMEOUT_MS,
): Promise<ProbeResult> {
  const url = firmwareApiUrl(normalizeProbeBase(baseUrl), '/session');
  let resumed: Response;
  try {
    resumed = await fetchWithTimeout(fetchFn, url, {
      headers: { [FIRMWARE_CLIENT_HEADER]: FIRMWARE_CLIENT_ID },
      credentials: 'include',
      cache: 'no-store',
    }, getTimeoutMs);
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
  if (resumed.ok) return { ok: true };
  // The Vite proxy answers 502 + this header when the candidate IP did
  // not answer at all: skip the login POST so a dead candidate costs
  // one short probe instead of GET + POST timeouts, and credentials
  // are not sent to an address that never responded.
  try {
    if (resumed.status === 502 && resumed.headers?.get?.('x-mira-proxy-unreachable')) {
      return { ok: false, reason: 'unreachable' };
    }
  } catch {}
  let login: Response;
  try {
    login = await fetchWithTimeout(fetchFn, url, {
      method: 'POST',
      headers: {
        [FIRMWARE_CLIENT_HEADER]: FIRMWARE_CLIENT_ID,
        Authorization: firmwareBasicAuth(user, pass),
      },
      credentials: 'include',
      cache: 'no-store',
    }, postTimeoutMs);
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
  if (login.ok) return { ok: true };
  if (login.status === 401 || login.status === 403) return { ok: false, reason: 'credentials' };
  return { ok: false, reason: 'unreachable' };
}
/** Boolean form of probeBaseUrlDetailed, kept for existing callers. */
export async function probeBaseUrl(
  baseUrl: string,
  user: string,
  pass: string,
  timeoutMs: number = PROBE_GET_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch,
  postTimeoutMs: number = PROBE_POST_TIMEOUT_MS,
): Promise<boolean> {
  return (await probeBaseUrlDetailed(baseUrl, user, pass, timeoutMs, fetchFn, postTimeoutMs)).ok;
}
/** Try the candidate addresses in order. Returns the first address that
 *  answers; when none does, the failure reason distinguishes "a satellite
 *  answered but rejected the ID/password" from "no satellite answered",
 *  so the login screen can show the right message. A credentials failure
 *  does not stop the search: a later candidate may be the right satellite. */
export async function findSatellite(
  user: string,
  pass: string,
  getTimeoutMs: number = PROBE_GET_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch,
  postTimeoutMs: number = PROBE_POST_TIMEOUT_MS,
): Promise<SatelliteSearchResult> {
  let sawCredentialsFailure = false;
  for (const candidate of satelliteCandidates()) {
    const result = await probeBaseUrlDetailed(candidate, user, pass, getTimeoutMs, fetchFn, postTimeoutMs);
    if (result.ok) return { baseUrl: candidate, reason: null };
    if (result.reason === 'credentials') sawCredentialsFailure = true;
  }
  return { baseUrl: null, reason: sawCredentialsFailure ? 'credentials' : 'unreachable' };
}
/** Address-only form of findSatellite, kept for existing callers. */
export async function findSatelliteBaseUrl(
  user: string,
  pass: string,
  timeoutMs: number = PROBE_GET_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch,
  postTimeoutMs: number = PROBE_POST_TIMEOUT_MS,
): Promise<string | null> {
  return (await findSatellite(user, pass, timeoutMs, fetchFn, postTimeoutMs)).baseUrl;
}
