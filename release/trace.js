function ensure(ok, reason) {
  if (!ok) throw Error(reason);
}
export function distribution(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  return Object.fromEntries(
    [50, 95, 99].map((p) => [
      "p" + p,
      sorted[Math.ceil((sorted.length * p) / 100) - 1],
    ]),
  );
}
export const duration = (run) =>
  run === "full"
    ? { warmup: 10000, record: 300000 }
    : { warmup: 1000, record: 3000 };
export function analyze(trace) {
  const { profile, samples, interruptions } = trace;
  ensure(
    trace.schemaVersion === 1 &&
      profile &&
      ["full", "smoke"].includes(profile.run) &&
      ["on", "off"].includes(profile.meter) &&
      [30, 60, 120].includes(profile.hz),
    "INVALID_PROFILE",
  );
  ensure(
    Array.isArray(samples) &&
      samples.length > 0 &&
      samples.length <= 120000 &&
      Array.isArray(interruptions),
    "INVALID_TRACE",
  );
  const times = [],
    early = [],
    late = [],
    stalls = [];
  const budget = 1000 / profile.hz;
  const { record } = duration(profile.run);
  let elapsed = 0,
    dropped = 0;
  for (const [i, row] of samples.entries()) {
    ensure(
      Array.isArray(row) &&
        row.length === (profile.meter === "on" ? 4 : 1) &&
        row.every((v) => Number.isFinite(v) && v >= 0 && v <= 600000),
      "INVALID_SAMPLE",
    );
    const [ms] = row;
    if (ms > 2 * budget) stalls.push(i);
    times.push(ms);
    if (elapsed < 60000) early.push(ms);
    elapsed += ms;
    if (elapsed > record - 60000) late.push(ms);
    if (profile.meter === "on") dropped += row[3];
  }
  const frame = distribution(times);
  const complete =
    elapsed >= record &&
    elapsed - times.at(-1) < record &&
    interruptions.length === 0;
  return {
    frames: times.length,
    elapsedMs: elapsed,
    complete,
    frameMs: frame,
    firstMinuteMs: distribution(early),
    lastMinuteMs: distribution(late),
    hitches: stalls.length,
    hitchIndices: stalls,
    updateMs:
      profile.meter === "on" ? distribution(samples.map((r) => r[1])) : null,
    drawMs:
      profile.meter === "on" ? distribution(samples.map((r) => r[2])) : null,
    droppedMs: profile.meter === "on" ? dropped : null,
    withinFrameBudget:
      complete && frame.p95 <= budget * 1.1 && frame.p99 <= budget * 2,
  };
}
