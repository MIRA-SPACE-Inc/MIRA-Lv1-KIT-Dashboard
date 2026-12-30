/**
 * 거리센서 page — pure helpers over measured TCS34725 counts.
 *
 * Only what the simplified page shows lives here: signal quality
 * (saturation / low signal) and the ams DN40 lux + CCT computation.
 * Lux/CCT are computed values, never measurements; saturated,
 * low-signal or non-white inputs return null instead of plausible
 * numbers. The TCS34725 is a 4-channel (R/G/B/Clear) colour sensor;
 * nothing beyond those four measured channels is derived here.
 */

export interface Rgbc { red: number; green: number; blue: number; clear: number }
export interface Exposure { gain: number | null; integrationMs: number | null }

export const isValidCounts = (c: Rgbc | null | undefined): c is Rgbc =>
  !!c && [c.red, c.green, c.blue, c.clear].every((v) => Number.isFinite(v) && v >= 0 && v <= 65535);

/**
 * Digital full-scale count for an integration time (datasheet):
 * each 2.4 ms cycle adds 1024 counts of range, capped at 65535.
 * 24 ms -> 10240, 154 ms -> 65535 (cap reached at ~153.6 ms).
 */
export function saturationLimit(integrationMs: number | null | undefined): number | null {
  if (!integrationMs || !Number.isFinite(integrationMs) || integrationMs <= 0) return null;
  const cycles = Math.round(integrationMs / 2.4);
  return Math.min(65535, cycles * 1024);
}

export interface SignalQuality {
  limit: number | null;
  /** Highest channel as % of digital full scale. */
  fullScalePct: number | null;
  saturated: boolean;
  nearSaturation: boolean;
  lowSignal: boolean;
  /** Channels at/above 98 % of full scale. */
  saturatedChannels: string[];
}
export function signalQuality(c: Rgbc, integrationMs: number | null, firmwareSaturated = false): SignalQuality {
  const limit = saturationLimit(integrationMs);
  const entries: [string, number][] = [['R', c.red], ['G', c.green], ['B', c.blue], ['Clear', c.clear]];
  const max = Math.max(c.red, c.green, c.blue, c.clear);
  const satCh = limit ? entries.filter(([, v]) => v >= 0.98 * limit).map(([k]) => k) : [];
  return {
    limit,
    fullScalePct: limit ? (max / limit) * 100 : null,
    saturated: firmwareSaturated || satCh.length > 0,
    nearSaturation: !!limit && max >= 0.85 * limit && satCh.length === 0,
    // Below ~0.5 % of full scale (or <10 counts clear) quantisation and
    // dark noise dominate; DN40 results stop being meaningful.
    lowSignal: c.clear < 10 || (!!limit && c.clear < 0.005 * limit),
    saturatedChannels: satCh,
  };
}

export interface Dn40Result {
  lux: number | null;
  cctK: number | null;
  /** Why CCT is N/A, when it is. */
  cctReason: 'ok' | 'not-white' | 'saturated' | 'low-signal' | 'no-exposure' | 'invalid';
}
/**
 * ams DN40 lux + CCT (computed values).
 * IR = (R+G+B-C)/2; R'=R-IR etc.; CPL = (integration_ms * gain)/60;
 * lux = (0.136 R' + 1.000 G' - 0.444 B') / CPL; CCT = 3810 (B'/R') + 1391.
 * CCT is only meaningful for near-white illuminants; for coloured
 * sources it is reported as N/A (channel-balance heuristic).
 */
export function dn40(c: Rgbc, e: Exposure, opts: { saturated?: boolean } = {}): Dn40Result {
  const ir = Math.max(0, (c.red + c.green + c.blue - c.clear) / 2);
  const rP = Math.max(0, c.red - ir), gP = Math.max(0, c.green - ir), bP = Math.max(0, c.blue - ir);
  if (!isValidCounts(c) || c.clear <= 0) return { lux: null, cctK: null, cctReason: 'invalid' };
  const q = signalQuality(c, e.integrationMs, opts.saturated);
  const maxP = Math.max(rP, gP, bP), minP = Math.min(rP, gP, bP);
  // A white illuminant drives all three compensated channels comparably.
  // Strongly coloured sources (red LED, green leaf) skew the balance >2.5x.
  const looksWhite = minP > 0 && maxP / minP < 2.5;
  if (!e.gain || !e.integrationMs) return { lux: null, cctK: null, cctReason: 'no-exposure' };
  const cpl = (e.integrationMs * e.gain) / 60;
  if (q.saturated) return { lux: null, cctK: null, cctReason: 'saturated' };
  if (q.lowSignal) return { lux: null, cctK: null, cctReason: 'low-signal' };
  const luxRaw = (0.136 * rP + 1.0 * gP - 0.444 * bP) / cpl;
  const lux = luxRaw >= 0 ? luxRaw : null; // negative DN40 lux = model breakdown, not 0 lux
  if (!looksWhite || rP <= 0) return { lux, cctK: null, cctReason: 'not-white' };
  const cct = 3810 * (bP / rP) + 1391;
  if (cct < 1000 || cct > 20000) return { lux, cctK: null, cctReason: 'not-white' };
  return { lux, cctK: cct, cctReason: 'ok' };
}

export interface Chromaticity { r: number; g: number; b: number }
export function chromaticity(c: Rgbc): Chromaticity | null {
  const s = c.red + c.green + c.blue;
  if (!(s > 0)) return null;
  return { r: c.red / s, g: c.green / s, b: c.blue / s };
}
