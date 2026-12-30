export type Attitude = {
  roll: number;
  pitch: number;
  yaw: number;
};

export const normalizeAngle180 = (deg: number) =>
  ((((deg + 180) % 360) + 360) % 360) - 180;

export const lerpAngleDeg = (display: number, target: number, alpha: number) => {
  const delta = normalizeAngle180(target - display);
  return normalizeAngle180(display + delta * alpha);
};

export const toFiniteNumber = (value: unknown) => {
  if (value == null || value === "") return null;
  const next = Number(value);
  return Number.isFinite(next) ? next : null;
};

/** Sun direction from the four CdS faces, in face order
 *  [+X, -X, +Y, -Y] (relative brightness 0–100, not lux). The
 *  firmware channel order CdS1..4 = [+X, +Y, -X, -Y] is reordered to
 *  this face order at ingest (mission/firmware.ts).
 *  Returns the azimuth in degrees, clockwise from +X (east) in the
 *  top-down view where +Y (south) points down: 0 = east, 90 = south,
 *  180 = west, 270 = north. Returns null when there is no usable
 *  direction: no data, too dark (brightest face < 10 %), or too flat
 *  (spread < 8 %-points — the same thresholds the 'sun' mission uses
 *  to call the faces aligned). */
export const sunAzimuthDeg = (cds: readonly number[] | null | undefined): number | null => {
  if (!cds || cds.length !== 4 || cds.some((v) => !Number.isFinite(v))) return null;
  const brightest = Math.max(...cds);
  if (brightest < 10 || brightest - Math.min(...cds) < 8) return null;
  const x = cds[0] - cds[1];
  const y = cds[2] - cds[3];
  if (Math.hypot(x, y) < 1e-9) return null;
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};
