/** Fast attitude stream ordering and health.
 *
 *  Pure TypeScript, no DOM / three.js dependency, so the behaviour is
 *  unit tested in scripts/check-attitude.mjs.
 *
 *  Raw 프로토콜: GET /api/v1/attitude `A,...` 한 줄을 50 ms마다 조회합니다
 *  (파싱·검증은 src/lib/rawProtocol.ts + mission/firmware.ts). WebSocket은
 *  펌웨어에 없으므로 시도하지 않습니다 — 예전의 WS 먼저 시도(최대 2초
 *  지연)는 첫 자세를 늦추기만 했습니다.
 *
 *  Sequence rules (AttitudeSequenceGate): the AHRS step sequence is
 *  the only ordering signal — wall-clock arrival order is meaningless
 *  because a late HTTP response can overtake an earlier one. A frame
 *  is applied only when its sequence is strictly newer than the last
 *  applied one. An equal sequence is the firmware mutex-busy resend of
 *  the previous line (duplicate), a smaller sequence with a
 *  non-regressed uptime is a reversed / stale frame, and both are
 *  dropped; gyro dead reckoning in the viewer covers the gap. The one
 *  exception is a firmware restart: the sequence resets to ~0 AND
 *  uptime_ms falls back, so a smaller sequence is accepted when
 *  uptime_ms regressed by more than 1 s — that is a new boot, not an
 *  old frame.
 */

export type AttitudeTransport =
  | "polling"
  | "telemetry-fallback"
  | "waiting";

/** Ordering gate for attitude frames. See the module header for the
 *  rules: strictly-newer sequences apply; duplicates and reversed
 *  frames are dropped; a sequence reset together with an uptime
 *  regression of over 1 s is a firmware restart and is accepted. */
export class AttitudeSequenceGate {
  private lastSeq: number | null = null;
  private lastUptimeMs: number | null = null;

  accept(
    sequence: number,
    uptimeMs: number,
  ): "ok" | "duplicate" | "reversed" | "restart" {
    if (this.lastSeq === null || this.lastUptimeMs === null) {
      this.lastSeq = sequence;
      this.lastUptimeMs = uptimeMs;
      return "ok";
    }
    if (sequence === this.lastSeq) return "duplicate";
    if (sequence < this.lastSeq) {
      if (uptimeMs < this.lastUptimeMs - 1000) {
        this.lastSeq = sequence;
        this.lastUptimeMs = uptimeMs;
        return "restart";
      }
      return "reversed";
    }
    this.lastSeq = sequence;
    this.lastUptimeMs = uptimeMs;
    return "ok";
  }

  reset(): void {
    this.lastSeq = null;
    this.lastUptimeMs = null;
  }
}

/** Magnetic-interference monitor for the AK8963 (inside the MPU9250).
 *
 *  The magnetometer reports raw counts, and its absolute norm depends
 *  on the local field and the hard-iron offset, so there is no fixed
 *  "correct" value to compare against. Instead the monitor learns a
 *  baseline norm from the first samples (slow 1 %/sample tracking, so
 *  a genuine relocation adapts over ~1 min) and warns when the live
 *  norm deviates by more than ±30–40 % from that baseline — the
 *  signature of a magnet, motor, speaker or steel object moving next
 *  to the satellite. The warning is advisory only: it never changes
 *  the attitude, it only tells the user why yaw may be wrong. The
 *  first 10 samples establish the baseline and never warn.
 *
 *  Feed it the 200 ms telemetry mag counts. Units are raw AK8963 counts. */
export class MagFieldMonitor {
  private baseline: number | null = null;
  private samples = 0;

  check(mag: readonly [number, number, number]): {
    norm: number;
    ratio: number | null;
    interference: boolean;
  } {
    const norm = Math.hypot(mag[0], mag[1], mag[2]);
    if (!(norm > 0) || !Number.isFinite(norm))
      return { norm, ratio: null, interference: false };
    this.samples += 1;
    if (this.baseline === null) {
      this.baseline = norm;
      return { norm, ratio: 1, interference: false };
    }
    const ratio = norm / this.baseline;
    this.baseline += (norm - this.baseline) * 0.01;
    const interference =
      this.samples >= 10 && (ratio < 0.7 || ratio > 1.4);
    return { norm, ratio, interference };
  }

  reset(): void {
    this.baseline = null;
    this.samples = 0;
  }
}
