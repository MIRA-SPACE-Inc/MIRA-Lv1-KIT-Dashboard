import { normalizeAngle180, lerpAngleDeg } from "./attitude";
type AbsoluteAttitude = { roll: number; pitch: number; yaw: number };

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
const RAD_TO_DEG = 180 / Math.PI;
const MAG_MIN_NORM = 1e-6;

const computeMagnetometerYaw = (
  mx: number | null,
  my: number | null,
  mz: number | null,
  rollDeg: number,
  pitchDeg: number,
) => {
  if (mx == null || my == null || mz == null) return null;
  if (Math.hypot(mx, my, mz) < MAG_MIN_NORM) return null;

  const roll = (rollDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const cosRoll = Math.cos(roll);
  const sinRoll = Math.sin(roll);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  const horizontalX = mx * cosPitch + mz * sinPitch;
  const horizontalY =
    mx * sinRoll * sinPitch + my * cosRoll - mz * sinRoll * cosPitch;

  if (Math.hypot(horizontalX, horizontalY) < MAG_MIN_NORM) return null;
  const yaw = Math.atan2(-horizontalY, horizontalX) * RAD_TO_DEG;
  return Number.isFinite(yaw) ? normalizeAngle180(yaw) : null;
};

export const computeSensorAttitude = (
  input: {
    ax: number | null;
    ay: number | null;
    az: number | null;
    gz: number | null;
    mx: number | null;
    my: number | null;
    mz: number | null;
    dtSec: number;
  },
  previous: AbsoluteAttitude,
) => {
  const { ax, ay, az, gz, mx, my, mz, dtSec } = input;
  if (ax == null || ay == null || az == null) return null;
  if (Math.hypot(ax, ay, az) < MAG_MIN_NORM) return null;

  const roll = Math.atan2(ay, az) * RAD_TO_DEG;
  const pitch = Math.atan2(-ax, Math.sqrt(ay * ay + az * az)) * RAD_TO_DEG;
  if (!Number.isFinite(roll) || !Number.isFinite(pitch)) return null;

  const gyroYaw =
    gz == null
      ? previous.yaw
      : normalizeAngle180(previous.yaw + gz * clamp(dtSec, 0, 0.25));
  const magYaw = computeMagnetometerYaw(mx, my, mz, roll, pitch);
  const magDelta =
    magYaw == null
      ? Infinity
      : Math.abs(normalizeAngle180(magYaw - previous.yaw));
  const gyroDelta = Math.abs(normalizeAngle180(gyroYaw - previous.yaw));
  const magUnstable =
    magYaw == null || (magDelta > 45 && magDelta > gyroDelta + 20);
  const yaw = magUnstable ? gyroYaw : lerpAngleDeg(gyroYaw, magYaw, 0.35);

  return {
    roll: normalizeAngle180(roll),
    pitch: normalizeAngle180(pitch),
    yaw: normalizeAngle180(yaw),
  };
};

