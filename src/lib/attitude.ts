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
