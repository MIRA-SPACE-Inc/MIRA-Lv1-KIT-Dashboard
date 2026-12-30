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

/** Firmware filtered quaternion, [x, y, z, w] as published in
 *  imu.quat_xyzw. Validated and normalised: a non-finite component, a
 *  wrong length, or a norm far from 1 (a corrupt / half-written sample)
 *  is rejected so the dashboard falls back to computeSensorAttitude
 *  instead of rendering a garbage orientation. */
export const normalizeFirmwareQuat = (
  q: readonly number[] | null | undefined,
): [number, number, number, number] | null => {
  if (!q || q.length !== 4 || q.some((v) => !Number.isFinite(v))) return null;
  const norm = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!(norm > 0.5) || !(norm < 2)) return null;
  return [q[0] / norm, q[1] / norm, q[2] / norm, q[3] / norm];
};

/** Roll/pitch/yaw (deg) from a normalised [x, y, z, w] quaternion —
 *  the same R = Rz(yaw)·Ry(pitch)·Rx(roll) convention as
 *  model.ts quaternionRPY, duplicated here so this module stays
 *  importable by the check-attitude harness without a model.ts import. */
export const rpyFromQuaternion = (
  q: readonly [number, number, number, number],
): AbsoluteAttitude => {
  const [x, y, z, w] = q;
  return {
    roll: (Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) * RAD_TO_DEG),
    pitch: (Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))) * RAD_TO_DEG),
    yaw: normalizeAngle180(
      Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * RAD_TO_DEG,
    ),
  };
};

export type LiveImuInput = {
  accelG?: readonly number[] | null;
  gyroDps?: readonly number[] | null;
  magCounts?: readonly number[] | null;
  quatXyzw?: readonly number[] | null;
};

/** Resolve one live attitude sample. The firmware AHRS quaternion
 *  (Mahony 9-axis, 100 Hz, bias-corrected) wins whenever it validates;
 *  otherwise the dashboard computes roll/pitch/yaw from the raw
 *  accel/gyro/mag exactly as before. The caller keeps the quaternion
 *  on the attitude value so the 3D viewer and the common-zero logic
 *  render from it directly, and the slerp smoother still interpolates
 *  between samples — the firmware quaternion changes the *target*, not
 *  the smoothing, so PR #16 behaviour is preserved. */
export const resolveLiveAttitude = (
  imu: LiveImuInput | null | undefined,
  previous: AbsoluteAttitude,
  dtSec: number,
  magCalibrated = false,
): {
  value: AbsoluteAttitude & {
    quaternion?: [number, number, number, number];
    calibrated: boolean;
    source: "firmware" | "dashboard";
  };
} | null => {
  if (!imu) return null;
  const quat = normalizeFirmwareQuat(imu.quatXyzw);
  if (quat) {
    return {
      value: { ...rpyFromQuaternion(quat), quaternion: quat, calibrated: magCalibrated, source: "firmware" },
    };
  }
  const accel = imu.accelG;
  const mag = imu.magCounts;
  if (!accel || accel.length !== 3) return null;
  const rpy = computeSensorAttitude(
    {
      ax: accel[0],
      ay: accel[1],
      az: accel[2],
      gz: imu.gyroDps?.[2] ?? null,
      mx: mag?.[0] ?? null,
      my: mag?.[1] ?? null,
      mz: mag?.[2] ?? null,
      dtSec,
    },
    previous,
  );
  if (!rpy) return null;
  return {
    value: { ...rpy, calibrated: false, source: "dashboard" },
  };
};

