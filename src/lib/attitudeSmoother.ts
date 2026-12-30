/** Smooth 3D attitude for the fast attitude stream.
 *
 *  Why this exists: copying each new target quaternion straight onto
 *  the model makes it jump at the sample rate and stand still between
 *  samples — a staircase that reads as stutter. The raw protocol polls
 *  GET /api/v1/attitude every 50 ms (20 Hz) from the 100 Hz Fusion
 *  filter, and the viewer reads the latest frame directly from a ref
 *  every render frame (no 100 ms engine tick in between), so targets
 *  arrive at render rate — but the motion between samples, and the
 *  ~15–30 ms age of each frame (compute + HTTP), still has to be
 *  synthesised on screen. That is what the mechanisms below do.
 *
 *  What this does (two mechanisms, in this order):
 *
 *  0. Prediction (dead reckoning on arrival). Each raw `A` frame
 *     carries its firmware compute time (uptime_ms) and corrected gyro.
 *     The hook estimates the frame's age on arrival from the clock
 *     offset (min of receivedAt - uptimeMs) and the viewer extrapolates
 *     the target by gyro x age (capped at 60 ms, predictQuat) before
 *     handing it to the smoother, so the model aims at where the
 *     satellite is *now*, not where it was when the frame was computed.
 *
 *  1. Sample-to-sample interpolation. When a new target arrives, the
 *     displayed quaternion slerps from where the model is *now* to the
 *     new target over 80% of the measured sample interval (clamped to
 *     16–160 ms: ~40 ms at the 50 ms attitude poll, longer on the
 *     200 ms telemetry fallback), eased with a smoothstep so motion
 *     starts and ends with zero velocity instead of kicking at each
 *     sample boundary. Motion starts the moment a sample arrives — no
 *     added dead time — and finishes just before the next sample is
 *     due, so the model is (almost) never holding still.
 *
 *  2. Gyro dead reckoning between samples. The firmware sends the
 *     bias-corrected gyro rates (imu.gyro_dps_corr, deg/s, body frame)
 *     with every attitude frame. Once an interpolation has finished and
 *     the next sample has not arrived yet, the displayed quaternion keeps
 *     integrating the last gyro reading, so the model keeps turning along
 *     its measured angular velocity instead of freezing for the last
 *     ~40 ms of the interval (or longer when a sample is late). Integration is body-frame
 *     right-multiplication (q *= dq), which is the same operation in the
 *     viewer's world frame because the body-to-world map is a constant
 *     conjugation. It is capped at 250 ms past the last sample and gated
 *     by a 2 deg/s deadband, so gyro noise at rest integrates nothing and
 *     a lost sample can never run the model away.
 *
 *  Drift: prediction/dead reckoning can only drift while they run
 *  (60 ms prediction cap, 250 ms between-sample cap; a few deg/s of
 *  residual bias moves the model well under 1 deg). It is corrected,
 *  never snapped: the next interpolation starts from the dead-reckoned
 *  displayed quaternion, so the correction is spread over the move.
 *  The only snap is a jump of more than 45 deg in one sample
 *  (attitude-zero reset, model swap, first sample), where interpolating
 *  would swing the model through a wrong arc. No strong smoothing or
 *  deadband hides real drift: the still-hold is gated by the firmware's
 *  own still detector and micro-steps always converge.
 *
 *  Pure TypeScript, no three.js dependency, so the behaviour is unit
 *  tested in scripts/check-attitude.mjs. Quaternions are [x, y, z, w]
 *  tuples, the same order as model.ts Quaternion.
 */

export type QuaternionTuple = [number, number, number, number];

export const IDENTITY_QUAT: QuaternionTuple = [0, 0, 0, 1];
/** Smoothing rate for micro-steps, in 1/s (18 since 2026-12-12,
 *  lowered from 30 because the model visibly trembled at rest — see
 *  below). Small target changes (at most ATTITUDE_MICRO_STEP_DEG) do
 *  not start a fixed 100 ms smoothstep move; instead the displayed
 *  quaternion converges on the target exponentially with
 *  alpha = 1 - exp(-18 * dt) per rendered frame. At 60 FPS that is
 *  alpha ~= 0.26/frame, a time constant of ~55 ms: fast enough that a
 *  slow real rotation is tracked step by step, slow enough that
 *  single-sample Mahony noise at rest is visibly damped. Nothing is
 *  discarded — every micro-step is converged to, so a slow rotation
 *  can never be swallowed the way a deadband would swallow it.
 *
 *  How to re-tune by measurement (see the protocol manual §3.5.2):
 *  leave the satellite still for 10 min and watch the 3D model — if
 *  it visibly trembles, lower the value in steps of 5 (20 is calmer,
 *  15 slower still); if a slow hand rotation lags behind the real
 *  motion, raise it in steps of 5 (40 is snappier). Do not go below
 *  10 (lag becomes obvious) or above 60 (the smoothing stops doing
 *  anything). This constant is the only smoothing knob: there is no
 *  deadband on the displayed attitude. */
export const ATTITUDE_SMOOTHING = 18;
/** Target changes up to this size use exponential settle at
 *  ATTITUDE_SMOOTHING instead of a fixed-window slerp. Larger moves
 *  keep the smoothstep interpolation below. */
export const ATTITUDE_MICRO_STEP_DEG = 3;
/** While the firmware reports still, a target change up to this size
 *  is held, not followed: the AHRS itself decided the satellite is
 *  not moving, so the residual is filter noise, not motion. This is
 *  NOT a dashboard deadband — the freeze is gated by the firmware's
 *  own still detector, and any change above this size still moves the
 *  model (so a stale still flag can never freeze a real rotation). */
export const ATTITUDE_STILL_HOLD_DEG = 0.5;
/** Fallback sample interval before two samples have been seen. The live
 *  viewer passes ATTITUDE_POLL_MS (50 ms) explicitly, so this default
 *  only matters for the first target and for the check-attitude harness. */
export const ATTITUDE_SAMPLE_MS = 200;
/** Fraction of the measured sample interval spent interpolating. */
export const ATTITUDE_INTERP_FRACTION = 0.8;
export const ATTITUDE_INTERP_MIN_MS = 16;
export const ATTITUDE_INTERP_MAX_MS = 160;
/** Prediction cap: extrapolate a frame by gyro x age at most this far.
 *  Frame age is normally 15–30 ms; the cap stops a delayed response
 *  from flinging the model ahead of reality. */
export const ATTITUDE_PREDICT_MAX_MS = 60;
/** Dead reckoning stops this long after the last sample arrived. */
export const ATTITUDE_DEAD_RECKON_MS = 250;
/** Gyro rates below this are treated as noise at rest. */
export const ATTITUDE_GYRO_DEADBAND_DPS = 2;
/** A single-sample jump larger than this snaps instead of interpolating. */
export const ATTITUDE_SNAP_DEG = 45;

export const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

export const quatNormalize = (q: QuaternionTuple): QuaternionTuple => {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!(n > 0) || !Number.isFinite(n)) return [...IDENTITY_QUAT];
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
};

export const quatDot = (a: QuaternionTuple, b: QuaternionTuple): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

/** Shortest-path angle between two orientations, in degrees. q and -q
 *  are the same orientation, so the angle is 0 for a sign flip. */
export const quatAngleDeg = (a: QuaternionTuple, b: QuaternionTuple): number => {
  const d = clamp(Math.abs(quatDot(quatNormalize(a), quatNormalize(b))), -1, 1);
  return (2 * Math.acos(d) * 180) / Math.PI;
};

/** Hamilton product a (x) b: the rotation that applies b first, then a
 *  (same order as model.ts multiplyQuaternion). */
export const quatMultiply = (a: QuaternionTuple, b: QuaternionTuple): QuaternionTuple => {
  const [x, y, z, w] = a;
  const [X, Y, Z, W] = b;
  return [
    w * X + x * W + y * Z - z * Y,
    w * Y - x * Z + y * W + z * X,
    w * Z + x * Y - y * X + z * W,
    w * W - x * X - y * Y - z * Z,
  ];
};

export const quatFromAxisAngle = (
  axis: readonly [number, number, number],
  angleRad: number,
): QuaternionTuple => {
  const n = Math.hypot(axis[0], axis[1], axis[2]);
  if (!(n > 0) || angleRad === 0) return [...IDENTITY_QUAT];
  const s = Math.sin(angleRad / 2) / n;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angleRad / 2)];
};

/** Body-frame rotation covered by a constant gyro rate over dtSec.
 *  gyroDps is [gx, gy, gz] in deg/s, sensor/body frame. */
export const quatFromGyroDps = (
  gyroDps: readonly [number, number, number],
  dtSec: number,
): QuaternionTuple => {
  const rate = Math.hypot(gyroDps[0], gyroDps[1], gyroDps[2]);
  if (!(rate > 0) || !(dtSec > 0)) return [...IDENTITY_QUAT];
  return quatFromAxisAngle(gyroDps, (rate * dtSec * Math.PI) / 180);
};

/** Extrapolate a frame's quaternion to "now" along its corrected gyro:
 *  q_now = q_frame (x) dq(gyro, age). ageMs is the estimated frame age
 *  on arrival (compute time -> browser), capped at
 *  ATTITUDE_PREDICT_MAX_MS. Skipped while still (gyro is bias noise at
 *  rest) and below the gyro deadband, so prediction never invents
 *  motion at rest. Body-frame right-multiplication, same as the
 *  between-sample dead reckoning in AttitudeSmoother.update(). */
export const predictQuat = (
  quat: QuaternionTuple,
  gyroDps: readonly [number, number, number] | null,
  ageMs: number,
  still = false,
): QuaternionTuple => {
  if (!gyroDps || still || !(ageMs > 0)) return quatNormalize(quat);
  if (Math.hypot(gyroDps[0], gyroDps[1], gyroDps[2]) <= ATTITUDE_GYRO_DEADBAND_DPS)
    return quatNormalize(quat);
  const dtSec = Math.min(ageMs, ATTITUDE_PREDICT_MAX_MS) / 1000;
  return quatNormalize(quatMultiply(quat, quatFromGyroDps(gyroDps, dtSec)));
};

export const slerpQuat = (
  a: QuaternionTuple,
  b: QuaternionTuple,
  t: number,
): QuaternionTuple => {
  const from = quatNormalize(a);
  let to = quatNormalize(b);
  // Shortest path: flip the target when the dot product is negative.
  if (quatDot(from, to) < 0) to = [-to[0], -to[1], -to[2], -to[3]];
  const dot = clamp(quatDot(from, to), -1, 1);
  if (dot > 0.9995) {
    // Nearly identical: normalised lerp is stable and indistinguishable.
    const out: QuaternionTuple = [
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * t,
      from[2] + (to[2] - from[2]) * t,
      from[3] + (to[3] - from[3]) * t,
    ];
    return quatNormalize(out);
  }
  const theta = Math.acos(dot);
  const sinTheta = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / sinTheta;
  const wb = Math.sin(t * theta) / sinTheta;
  return [
    from[0] * wa + to[0] * wb,
    from[1] * wa + to[1] * wb,
    from[2] * wa + to[2] * wb,
    from[3] * wa + to[3] * wb,
  ];
};

/** Zero velocity at both ends, so the model never kicks at a sample
 *  boundary. At t = 0.5 the progress is exactly 0.5. */
export const smoothstep = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** Frame-by-frame attitude smoother. Feed it each new sample with
 *  updateTarget(), then call update() once per rendered frame and apply
 *  the returned quaternion to the model. */
export class AttitudeSmoother {
  private displayed: QuaternionTuple;
  private from: QuaternionTuple;
  private to: QuaternionTuple;
  private interpStartMs = 0;
  private interpMs = ATTITUDE_INTERP_MIN_MS;
  private interpDone = true;
  /** Exponential-settle mode (micro-steps): converge on `to` at
   *  ATTITUDE_SMOOTHING per second instead of a fixed window. */
  private settle = false;
  private lastStill = false;
  private lastTargetMs: number | null = null;
  private lastGyro: readonly [number, number, number] | null = null;
  private hasTarget = false;

  constructor(initial: QuaternionTuple = IDENTITY_QUAT) {
    this.displayed = quatNormalize(initial);
    this.from = [...this.displayed];
    this.to = [...this.displayed];
  }

  /** Current displayed orientation (a copy). */
  get current(): QuaternionTuple {
    return [...this.displayed];
  }

  /** Interpolation window in ms for the in-flight move (0 when idle). */
  get interpolationMs(): number {
    return this.interpDone ? 0 : this.interpMs;
  }

  /** Register a new sample target. `nowMs` is a monotonic clock in ms
   *  (e.g. the render clock); `sampleIntervalMs` is the expected cadence
   *  and is only used before two samples have been seen. `still` is the
   *  firmware AHRS still flag for this frame: while it is set, target
   *  changes under ATTITUDE_STILL_HOLD_DEG are held (filter noise at
   *  rest), and gyro dead reckoning is paused. */
  updateTarget(
    target: QuaternionTuple,
    gyroDps: readonly [number, number, number] | null,
    nowMs: number,
    sampleIntervalMs: number = ATTITUDE_SAMPLE_MS,
    still = false,
  ): void {
    let next = quatNormalize(target);
    // Same orientation, opposite sign: keep the displayed sign so the
    // slerp does not spin 360 deg for no reason.
    if (this.hasTarget && quatDot(this.displayed, next) < 0) {
      next = [-next[0], -next[1], -next[2], -next[3]];
    }
    const measured =
      this.lastTargetMs == null ? sampleIntervalMs : nowMs - this.lastTargetMs;
    this.lastTargetMs = nowMs;
    this.lastGyro = gyroDps;
    this.lastStill = still;
    if (!this.hasTarget) {
      this.hasTarget = true;
      this.displayed = [...next];
      this.from = [...next];
      this.to = [...next];
      this.interpDone = true;
      this.settle = false;
      return;
    }
    const angle = quatAngleDeg(this.displayed, next);
    if (angle > ATTITUDE_SNAP_DEG) {
      // Zero reset / model swap / teleport: snap, do not swing through.
      this.displayed = [...next];
      this.from = [...next];
      this.to = [...next];
      this.interpDone = true;
      this.settle = false;
      return;
    }
    if (still && angle <= ATTITUDE_STILL_HOLD_DEG) {
      // Firmware says the satellite is still and the target barely
      // moved: hold the displayed orientation. The new target is
      // remembered in `to`, so if the next frame is a real move the
      // smoother starts from the held pose, not from stale noise.
      this.from = [...this.displayed];
      this.to = [...next];
      this.interpDone = true;
      this.settle = false;
      return;
    }
    if (angle <= ATTITUDE_MICRO_STEP_DEG) {
      // Micro-step: converge exponentially at ATTITUDE_SMOOTHING
      // instead of opening a 100 ms smoothstep window for a fraction
      // of a degree. Slow real rotation arrives as a run of such
      // steps and is tracked, never discarded.
      this.from = [...this.displayed];
      this.to = [...next];
      this.interpDone = true;
      this.settle = true;
      return;
    }
    // Interpolate from wherever the model is now — including any
    // dead-reckoned overshoot — so the correction for gyro drift is
    // spread over this move instead of snapping.
    this.from = [...this.displayed];
    this.to = [...next];
    this.interpStartMs = nowMs;
    this.interpMs = clamp(
      ATTITUDE_INTERP_FRACTION * (measured > 0 ? measured : sampleIntervalMs),
      ATTITUDE_INTERP_MIN_MS,
      ATTITUDE_INTERP_MAX_MS,
    );
    this.interpDone = false;
    this.settle = false;
  }

  /** Advance one rendered frame. `nowMs` is the same clock as
   *  updateTarget(); `dtSec` is the frame delta in seconds (clamped by
   *  the caller). Returns the quaternion to apply to the model. */
  update(nowMs: number, dtSec: number): QuaternionTuple {
    if (!this.hasTarget) return [...this.displayed];
    if (!this.interpDone) {
      const p = (nowMs - this.interpStartMs) / this.interpMs;
      if (p >= 1) {
        this.displayed = [...this.to];
        this.interpDone = true;
      } else if (p > 0) {
        this.displayed = slerpQuat(this.from, this.to, smoothstep(p));
      } else {
        this.displayed = [...this.from];
      }
      return [...this.displayed];
    }
    if (this.settle) {
      // Micro-step: frame-rate-independent exponential convergence at
      // ATTITUDE_SMOOTHING (1/s), with gyro feedforward. Without the
      // feedforward a steady rotation (e.g. 90 deg/s at the 50 ms poll
      // = 1.8 deg micro-steps) lags by rate x tau (~3 deg), crosses the
      // micro-step threshold, and the catch-up interpolation kicks —
      // visible as uneven steps. So: extrapolate the target to now
      // along the gyro, integrate the displayed pose by the same gyro,
      // and let the exponential term only correct the residual. At
      // rest (still / deadband) this reduces to plain convergence.
      const gyro = this.lastGyro;
      const targetAgeMs =
        this.lastTargetMs == null ? 0 : Math.max(0, nowMs - this.lastTargetMs);
      const targetNow = predictQuat(this.to, gyro, targetAgeMs, this.lastStill);
      const remaining = quatAngleDeg(this.displayed, targetNow);
      if (remaining < 0.01 && targetAgeMs > ATTITUDE_DEAD_RECKON_MS) {
        this.displayed = [...targetNow];
        this.settle = false;
      } else if (dtSec > 0) {
        if (
          gyro &&
          !this.lastStill &&
          Math.hypot(gyro[0], gyro[1], gyro[2]) > ATTITUDE_GYRO_DEADBAND_DPS
        ) {
          this.displayed = quatNormalize(
            quatMultiply(this.displayed, quatFromGyroDps(gyro, dtSec)),
          );
        }
        const alpha = 1 - Math.exp(-ATTITUDE_SMOOTHING * dtSec);
        this.displayed = slerpQuat(this.displayed, targetNow, alpha);
      }
      return [...this.displayed];
    }
    // Between samples: gyro dead reckoning, capped and deadbanded.
    // No new sample yet — keep turning along the last measured rate.
    // Paused while the firmware reports still: at rest the gyro rate
    // is bias noise, and integrating it is exactly the rest drift
    // this change removes.
    const gyro = this.lastGyro;
    const ageMs = this.lastTargetMs == null ? Infinity : nowMs - this.lastTargetMs;
    if (
      gyro &&
      !this.lastStill &&
      ageMs <= ATTITUDE_DEAD_RECKON_MS &&
      dtSec > 0 &&
      Math.hypot(gyro[0], gyro[1], gyro[2]) > ATTITUDE_GYRO_DEADBAND_DPS
    ) {
      this.displayed = quatNormalize(
        quatMultiply(this.displayed, quatFromGyroDps(gyro, dtSec)),
      );
    }
    return [...this.displayed];
  }

  reset(to: QuaternionTuple = IDENTITY_QUAT): void {
    this.displayed = quatNormalize(to);
    this.from = [...this.displayed];
    this.to = [...this.displayed];
    this.interpDone = true;
    this.settle = false;
    this.lastStill = false;
    this.lastTargetMs = null;
    this.lastGyro = null;
    this.hasTarget = false;
  }
}
