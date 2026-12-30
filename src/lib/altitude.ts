/**
 * Relative altitude from barometric pressure.
 *
 * The old display used the ISA sea-level reference (1013.25 hPa), so on
 * a high-pressure day the satellite sitting on a desk read a constant
 * negative altitude. For a classroom kit the useful number is height
 * relative to where the experiment started, so the reference pressure
 * is the pressure measured when the dashboard connects: that point is
 * 0 m, and the value rises as pressure falls.
 *
 * The baseline is the median of the first 10 valid pressure samples
 * (~2 s at the 200 ms telemetry cadence), so one spiky sample cannot
 * shift the zero point. Until 10 samples arrive the running median is
 * used, which keeps the readout near 0 m while it settles. The
 * baseline then stays fixed for the session (it must NOT follow the
 * 60 s history window, or a long flight would slowly re-zero itself).
 * Reset it explicitly when a new experiment starts somewhere else.
 */

const BASELINE_SAMPLES = 10;
/** Plausible BME280/BMP280 pressure range (hPa); outside = bad sample. */
const MIN_PRESSURE_HPA = 300;
const MAX_PRESSURE_HPA = 1100;

let baselineSamples: number[] = [];
let baselinePressure: number | null = null;

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const isValidPressure = (p: number | null | undefined): p is number =>
  typeof p === "number" &&
  Number.isFinite(p) &&
  p >= MIN_PRESSURE_HPA &&
  p <= MAX_PRESSURE_HPA;

/** ISA altitude difference between two pressures, in metres. Positive
 *  when `pressure` is lower than `reference` (i.e. higher up). */
export const altitudeDeltaM = (pressure: number, reference: number): number =>
  44330 *
  (Math.pow(reference / 1013.25, 0.190284) -
    Math.pow(pressure / 1013.25, 0.190284));

/**
 * Feed one new telemetry pressure sample. Call exactly once per new
 * sample (the telemetry hook does); returns the relative altitude in
 * metres, or null for an invalid pressure.
 */
export const observePressure = (
  pressure: number | null | undefined,
): number | null => {
  if (!isValidPressure(pressure)) return null;
  if (baselineSamples.length < BASELINE_SAMPLES) {
    baselineSamples.push(pressure);
    baselinePressure = median(baselineSamples);
  }
  return altitudeDeltaM(pressure, baselinePressure ?? pressure);
};

/**
 * Relative altitude for an already-recorded pressure (history graphs).
 * Pure: never feeds the baseline. Null until a baseline exists.
 */
export const relativeAltitudeM = (
  pressure: number | null | undefined,
): number | null => {
  if (!isValidPressure(pressure) || baselinePressure === null) return null;
  return altitudeDeltaM(pressure, baselinePressure);
};

export const SEA_LEVEL_PRESSURE_HPA = 1013.25;

/** Sea-level altitude estimate (ISA 1013.25 hPa reference). On a
 *  high-pressure day a desk reads negative — that is weather, not a
 *  sensor fault; the relative mode exists for experiments. */
export const seaLevelAltitudeM = (
  pressure: number | null | undefined,
): number | null => {
  if (!isValidPressure(pressure)) return null;
  return altitudeDeltaM(pressure, SEA_LEVEL_PRESSURE_HPA);
};

export type AltitudeMode = "relative" | "seaLevel";
const MODE_KEY = "mira-altitude-mode";
let altitudeMode: AltitudeMode = (() => {
  try {
    return localStorage.getItem(MODE_KEY) === "seaLevel"
      ? "seaLevel"
      : "relative";
  } catch {
    return "relative";
  }
})();
export const getAltitudeMode = (): AltitudeMode => altitudeMode;
export const setAltitudeMode = (mode: AltitudeMode): void => {
  altitudeMode = mode;
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* storage unavailable: mode still applies this session */
  }
};
/** Altitude in the currently selected reference (relative/sea-level). */
export const altitudeM = (
  pressure: number | null | undefined,
): number | null =>
  altitudeMode === "seaLevel"
    ? seaLevelAltitudeM(pressure)
    : relativeAltitudeM(pressure);

/** Current zero-point pressure (hPa), or null before the first sample. */
export const altitudeBaselinePressure = (): number | null => baselinePressure;

/** True while the first samples are still being collected. */
export const altitudeBaselineSettling = (): boolean =>
  baselineSamples.length < BASELINE_SAMPLES;

/** Start over: the next valid samples define a new 0 m point. */
export const resetAltitudeBaseline = (): void => {
  baselineSamples = [];
  baselinePressure = null;
};
