/** Connection-state hysteresis for the 200 ms telemetry poll.
 *
 *  Why: a single failed telemetry request (one Wi-Fi hiccup, one busy
 *  ESP32 mutex) used to flip the whole dashboard to DISCONNECTED
 *  immediately, then back to LIVE on the next poll 200 ms later — the
 *  header and every LIVE badge blinked even though the link was fine.
 *  This matches the ACK/ERR rule (lib/ackHysteresis): a failure must
 *  persist before it is shown.
 *
 *  Rule: DISCONNECTED only when BOTH hold —
 *   - at least DISCONNECT_AFTER_MS (1 s) has passed since the last
 *     successful telemetry response, and
 *   - at least DISCONNECT_AFTER_FAILURES consecutive polls have failed.
 *  At the 200 ms cadence that is ~5 failed polls spanning ~1 s, so one
 *  or two transient failures never drop the state, while a genuinely
 *  dead link still shows DISCONNECTED about a second after it dies.
 *  Before the first success ever (lastOkAt = 0) there is no "last
 *  success" to measure from, so DISCONNECT_AFTER_FAILURES consecutive
 *  failures alone decide (CONNECTING until then).
 *
 *  Session expiry (HTTP 401) is NOT transient and bypasses this: the
 *  caller still goes DISCONNECTED immediately so the user re-logs in.
 *  This only gates the displayed state — polling, stale marking
 *  (telemetryStale after 1 s) and the last values on screen are
 *  unchanged, so nothing about a real outage is hidden. */
export const DISCONNECT_AFTER_MS = 1000;
export const DISCONNECT_AFTER_FAILURES = 3;

export function shouldDisconnect(input: {
  now: number;
  /** Browser time of the last successful telemetry response, 0 = never. */
  lastOkAt: number;
  consecutiveFailures: number;
}): boolean {
  const { now, lastOkAt, consecutiveFailures } = input;
  if (consecutiveFailures < DISCONNECT_AFTER_FAILURES) return false;
  if (lastOkAt === 0) return consecutiveFailures >= 5;
  return now - lastOkAt >= DISCONNECT_AFTER_MS;
}
