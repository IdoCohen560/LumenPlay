import { cpus } from "node:os";
import {
  encode,
  fail,
  hash,
  parse,
  privateDir,
  read,
  requireValue,
} from "./common.mjs";
import path from "node:path";
import fs from "node:fs";

function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return Object.fromEntries(
    [50, 95, 99].map((p) => [
      "p" + p,
      sorted[Math.ceil((sorted.length * p) / 100) - 1],
    ]),
  );
}

const isRoute = (workload) =>
  ["island-route-1", "island-route-2"].includes(workload);
// Route runs stop at the win frame. Idle and hold-right always have 120 samples.
export function summarize(samples, targetHz = 60, workload) {
  requireValue([30, 60, 120].includes(targetHz), "INVALID_TARGET");
  requireValue(
    Array.isArray(samples) &&
      (isRoute(workload)
        ? samples.length >= 1 && samples.length <= 4096
        : samples.length === 120),
    "INVALID_SAMPLE_COUNT",
  );
  for (const sample of samples)
    for (const key of ["elapsedMs", "updateMs", "drawMs", "droppedMs"]) {
      requireValue(
        Number.isFinite(sample?.[key]) &&
          sample[key] >= 0 &&
          sample[key] <= 60000,
        "INVALID_SAMPLE",
      );
    }
  const metric = (key) => distribution(samples.map((s) => s[key]));
  return {
    frames: samples.length,
    frameMs: metric("elapsedMs"),
    updateMs: metric("updateMs"),
    drawSubmissionMs: metric("drawMs"),
    droppedMs: samples.reduce((sum, s) => sum + s.droppedMs, 0),
    hitches: samples.flatMap((s, index) =>
      s.elapsedMs > 2000 / targetHz ? [index] : [],
    ),
  };
}

// Reject partial captures even when their sample count is plausible.
function validateRoute({ route, samples }, expected) {
  requireValue(
    route?.won === true &&
      route.branch === expected.branch &&
      route.finish === expected.finish &&
      Array.isArray(route.legs) &&
      route.legs.length === expected.legs.length,
    "INVALID_ROUTE_TRACE",
  );
  let frame = 0;
  for (const [i, leg] of route.legs.entries()) {
    requireValue(
      leg?.stop === expected.legs[i].stop &&
        leg.firstFrame === frame &&
        Number.isInteger(leg.lastFrame) &&
        leg.lastFrame >= frame &&
        leg.lastFrame < samples.length &&
        Number.isFinite(leg.inputToDrawMs) &&
        leg.inputToDrawMs >= 0 &&
        Number.isFinite(leg.durationMs) &&
        leg.durationMs >= leg.inputToDrawMs,
      "INVALID_ROUTE_TRACE",
    );
    let meters = 0;
    for (; frame <= leg.lastFrame; frame++) {
      const s = samples[frame];
      requireValue(
        s.leg === i && Number.isFinite(s.meters) && s.meters >= 0,
        "INVALID_ROUTE_TRACE",
      );
      meters += s.meters;
    }
    requireValue(
      meters > 0 &&
        Number.isFinite(leg.meters) &&
        Math.abs(meters - leg.meters) < 1e-6,
      "INVALID_ROUTE_TRACE",
    );
  }
  requireValue(frame === samples.length, "INVALID_ROUTE_TRACE");
}

export function compare(baseline, current) {
  // Match execution environment and workload, but permit the code revision to differ.
  requireValue(
    baseline?.schemaVersion === 1 && baseline.profile,
    "INVALID_BASELINE",
  );
  const mismatched = Object.keys(current.profile).filter(
    (key) => baseline.profile[key] !== current.profile[key],
  );
  if (baseline.profile.speech && !current.profile.speech)
    mismatched.push("speech");
  if (mismatched.length) fail(3, "PROFILE_MISMATCH", { mismatched });
  const { targetHz, workload } = current.profile;
  const before = summarize(baseline.samples, targetHz, workload);
  const after = summarize(current.samples, targetHz, workload);
  if (isRoute(workload)) {
    validateRoute(current, current.route);
    validateRoute(baseline, current.route);
  }
  const hitchRateDelta =
    after.hitches.length / after.frames - before.hitches.length / before.frames;
  const p95DeltaMs = after.frameMs.p95 - before.frameMs.p95;
  return {
    baselineRevision: baseline.revision,
    p95DeltaMs,
    hitchRateDelta,
    hitchDelta: after.hitches.length - before.hitches.length,
    regression:
      p95DeltaMs > Math.max(1, before.frameMs.p95 * 0.1) || hitchRateDelta > 0,
  };
}

export function report(
  root,
  measurement,
  snapshot,
  response,
  baseline,
  inputs,
) {
  const { samples, device, ...summary } = measurement;
  const profile = {
    ...device,
    workload: summary.workload,
    platform: process.platform,
    arch: process.arch,
    cpu: cpus()[0]?.model ?? "unknown",
    inputs: inputs ?? hash(encode([snapshot.game.seed, snapshot.rules])),
  };
  const trace = {
    schemaVersion: 1,
    revision: response.revision,
    profile,
    samples,
    ...summary,
  };
  const result = {
    ...summary,
    ...summarize(samples, profile.targetHz, profile.workload),
    profile,
  };
  if (isRoute(profile.workload)) validateRoute(trace, trace.route);
  const limit = isRoute(profile.workload) ? 2 * 1024 * 1024 : 65536;
  if (baseline !== undefined)
    result.comparison = compare(
      parse(read(baseline, "baseline", limit), "baseline"),
      trace,
    );
  if (profile.targetHz !== undefined) {
    const frameMs = 1000 / profile.targetHz;
    result.budget = {
      targetHz: profile.targetHz,
      p95LimitMs: 1.1 * frameMs,
      p99LimitMs: 2 * frameMs,
      withinFrameBudget:
        result.frameMs.p95 <= 1.1 * frameMs &&
        result.frameMs.p99 <= 2 * frameMs,
    };
  }
  const text = encode(trace);
  requireValue(Buffer.byteLength(text) <= limit, "PROFILE_TOO_LARGE");
  const digest = hash(text);
  const filename = "profile-" + digest.slice(7, 31) + ".json";
  const dest = path.join(privateDir(root), filename);
  try {
    fs.writeFileSync(dest, text, { flag: "wx", mode: 0o600 });
  } catch (e) {
    if (e.code !== "EEXIST" || read(dest, filename, limit) !== text)
      fail(4, "ARTIFACT_CONFLICT");
  }
  response.artifacts.push({ path: ".lumen/" + filename, hash: digest });
  return result;
}
