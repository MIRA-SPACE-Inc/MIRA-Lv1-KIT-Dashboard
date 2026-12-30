/** Time-axis chart segmentation shared by every history graph.
 *
 *  Why: the history charts used to place points by sample INDEX
 *  (x = i / (n - 1)) and filter nulls out before drawing one polyline,
 *  so (a) a burst of fast samples and a long silence took the same
 *  horizontal space — the axis was sample order, not time — and
 *  (b) the line bridged straight across null/outage gaps, inventing
 *  data where the sensor or link had said nothing.
 *
 *  Callers now pass each point's real receive time and map x from
 *  time (see HistoryLines / PointsChart / DistanceChart), and this
 *  helper splits the series into drawable segments: a null or
 *  non-finite value breaks the line, and so does a receive-time gap
 *  longer than maxGapMs (missed samples — e.g. >600 ms for the 200 ms
 *  telemetry cadence, >2.5 s for the 1 s BLE status poll). Segments
 *  shorter than two points are dropped: a lone point has no line to
 *  draw and must not be joined to its neighbours across a gap. */
export interface TimedValue {
  time: number;
  value: number | null;
}

export function chartSegments(
  points: readonly TimedValue[],
  maxGapMs: number,
): { time: number; value: number }[][] {
  const segments: { time: number; value: number }[][] = [];
  let current: { time: number; value: number }[] = [];
  const flush = () => {
    if (current.length > 1) segments.push(current);
    current = [];
  };
  for (const p of points) {
    if (p.value === null || !Number.isFinite(p.value) || !Number.isFinite(p.time)) {
      flush();
      continue;
    }
    const prev = current[current.length - 1];
    if (prev && p.time - prev.time > maxGapMs) flush();
    current.push({ time: p.time, value: p.value });
  }
  flush();
  return segments;
}
