/**
 * ACK/ERR hysteresis for the device-status list, time based.
 *
 * Why this exists: each telemetry sample (200 ms, 5 Hz) replaces the
 * sensor readings wholesale, so a single failed I2C read in one
 * sample used to flip a row to ERR and the next sample flipped it
 * back to ACK — the list blinked even though the sensor was fine.
 * The rule now (2026-12-12): a row turns ERR only after failures
 * have continued for at least 1 second, and returns to ACK after
 * good readings have continued for 200 ms (two consecutive good
 * samples at 5 Hz, as before). A genuinely detached sensor still
 * turns ERR about a second after it stops answering.
 *
 * Observations carry the time they were made (the sample's
 * receivedAt), not the render time, so re-rendering the same sample
 * never advances a pending flip. The first observation of a row
 * decides its state immediately, so startup does not show a fake
 * ERR-then-ACK flap.
 */
export class AckHysteresis {
  private states = new Map<string, { ok: boolean; pendingOk: boolean | null; pendingSince: number }>();

  /** Continuous failure time before ACK -> ERR. */
  private failMs: number;
  /** Continuous good time before ERR -> ACK. */
  private okMs: number;

  constructor(failMs = 1000, okMs = 200) {
    this.failMs = failMs;
    this.okMs = okMs;
  }

  /**
   * Feed one observation made at `observedAt` (ms epoch).
   * `runSince` optionally backdates the start of a run of same-sign
   * observations when the caller knows it began earlier than this
   * observation (see sampleObservation: silence starts at the first
   * missed sample, not when the dashboard notices it).
   */
  update(key: string, ok: boolean, observedAt: number, runSince: number = observedAt): boolean {
    const prev = this.states.get(key);
    if (!prev) {
      this.states.set(key, { ok, pendingOk: null, pendingSince: observedAt });
      return ok;
    }
    if (ok === prev.ok) {
      prev.pendingOk = null;
      return prev.ok;
    }
    if (prev.pendingOk !== ok) {
      prev.pendingOk = ok;
      prev.pendingSince = Math.min(runSince, observedAt);
    }
    const threshold = ok ? this.okMs : this.failMs;
    if (observedAt - prev.pendingSince >= threshold) {
      prev.ok = ok;
      prev.pendingOk = null;
    }
    return prev.ok;
  }
}

/** Full-telemetry sample period: 200 ms (5 Hz). */
export const SAMPLE_PERIOD_MS = 200;
/**
 * How long the newest sample may age before the link counts as
 * silent: three sample periods of grace for poll jitter. Silence
 * itself is backdated to the first missed sample, so ERR still
 * lands 1 s after that missed sample (~1.2 s after the last one
 * received), and a late-but-alive sample inside that window clears
 * the pending ERR before it ever shows.
 */
export const SILENCE_AFTER_MS = 3 * SAMPLE_PERIOD_MS;

export interface SampleObservation {
  /** Effective ok for this observation (false while the link is silent). */
  ok: boolean;
  /** When this observation was made. */
  observedAt: number;
  /** When the current run of same-sign observations began. */
  runSince: number;
}

/**
 * Turn a raw per-sample ok flag into a timed observation.
 *
 * While samples keep arriving this is just the newest sample:
 * ok as reported, observed at its receivedAt. Once the newest
 * sample is older than SILENCE_AFTER_MS the link counts as silent:
 * every row observes a failure, timed from now but with the run
 * backdated to the first missed sample (receivedAt + one period),
 * so a dead link walks the rows to ERR 1 s after samples stopped
 * instead of freezing them on their last ACK. Before the first
 * sample there is nothing to backdate; the raw flag stands.
 */
export function sampleObservation(
  rawOk: boolean,
  receivedAt: number | null | undefined,
  now: number,
): SampleObservation {
  if (receivedAt == null) return { ok: rawOk, observedAt: now, runSince: now };
  if (now - receivedAt <= SILENCE_AFTER_MS) {
    return { ok: rawOk, observedAt: receivedAt, runSince: receivedAt };
  }
  return { ok: false, observedAt: now, runSince: receivedAt + SAMPLE_PERIOD_MS };
}
