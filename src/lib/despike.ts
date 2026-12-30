/** Display despiking for the non-attitude, non-environment sensors.
 *
 *  Why: the firmware publishes one single-shot reading per sensor every
 *  200 ms (CdS = one ADS1115 conversion, TOF10120 = one register read,
 *  INA = one register read; no averaging), and the dashboard plotted
 *  every raw sample as-is. Under mains flicker, Wi-Fi/camera load
 *  bursts and TOF multipath, single samples jump far from their
 *  neighbours, so the distance / CdS / battery graphs and readouts
 *  spiked ("팍팍 튀는") while the BME280 environment graphs stayed
 *  calm (slow physical quantities, sensor-internal filtering).
 *
 *  A median-of-3 removes a one-sample spike completely but follows a
 *  real step after a single sample (200 ms) at full magnitude — it is
 *  outlier rejection, not smoothing: sustained changes are never
 *  shrunk or hidden. Nulls (sensor did not answer) stay null, so gaps
 *  in a chart remain gaps. Attitude keeps its own AHRS/smoother path
 *  and environment values are shown raw; neither uses this module.
 *  Raw history, missions, ACK/ERR and exports keep the untouched
 *  readings — only the displayed series/numbers pass through here. */
export function median3Series(values: (number | null)[]): (number | null)[] {
  return values.map((v, i) => {
    if (v === null || !Number.isFinite(v)) return null;
    const a = values[i - 1], b = values[i + 1];
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return v;
    const sorted = [a, v, b].sort((x, y) => x - y);
    return sorted[1];
  });
}

/** Median of the newest three non-null values (newest first scan).
 *  With fewer than three values the newest one is returned unchanged,
 *  so the first readings after connect show immediately. */
export function recentMedian<T>(items: readonly T[], get: (item: T) => number | null): number | null {
  const vals: number[] = [];
  for (let i = items.length - 1; i >= 0 && vals.length < 3; i--) {
    const v = get(items[i]);
    if (v !== null && Number.isFinite(v)) vals.push(v);
  }
  if (!vals.length) return null;
  if (vals.length < 3) return vals[0];
  return [...vals].sort((x, y) => x - y)[1];
}
