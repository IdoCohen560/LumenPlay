// Recompute every result from raw samples. Device labels remain operator assertions.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  read,
  readBytes,
  decode,
  safe,
  parse,
  requireValue,
  hash,
  fail,
} from "../cli/common.mjs";
import { analyze, distribution, duration } from "./trace.js";
import { embed } from "./embed.mjs";
const string = (s) =>
  typeof s === "string" &&
  s.trim() &&
  s.length <= 512 &&
  !/[\x00-\x1f]/.test(s);
const number = (v) => Number.isFinite(v) && v >= 0 && v <= 600000;
const size = (v) =>
  Array.isArray(v) &&
  v.length === 2 &&
  v.every((n) => Number.isInteger(n) && n >= 1 && n <= 32768);
// Profile values are included in CLI reports. Keep arbitrary trace fields out.
const profileFields = new Set([
  "device",
  "power",
  "ua",
  "gpu",
  "kind",
  "tier",
  "cache",
  "network",
  "renderer",
  "quality",
  "reducedMotion",
  "viewport",
  "gameViewport",
  "dpr",
  "refreshHz",
  "meter",
  "run",
  "hz",
]);
function validate(data, fixture) {
  const {
    profile: p,
    started,
    inputToNextFrameMs: input,
    longTasks,
    transferBytes,
    firstControllableMs,
  } = data ?? {};
  requireValue(isDeepStrictEqual(data?.fixture, fixture), "FIXTURE_MISMATCH");
  requireValue(
    p &&
      Object.keys(p).every((key) => profileFields.has(key)) &&
      [p.device, p.power, p.ua, p.gpu].every(string) &&
      ["headless", "emulated", "desktop", "phone"].includes(p.kind) &&
      ["unknown", "mid-tier", "modern", "constrained"].includes(p.tier) &&
      ["cold", "warm", "unknown"].includes(p.cache) &&
      ["local", "shaped", "other"].includes(p.network) &&
      p.renderer === "canvas2d" &&
      p.quality === "standard" &&
      typeof p.reducedMotion === "boolean" &&
      size(p.viewport) &&
      size(p.gameViewport) &&
      number(p.dpr) &&
      p.dpr > 0 &&
      p.dpr <= 20 &&
      (p.refreshHz === null ||
        (Number.isInteger(p.refreshHz) &&
          p.refreshHz >= 1 &&
          p.refreshHz <= 600)),
    "INVALID_PROFILE",
  );
  requireValue(
    string(started) &&
      Number.isFinite(Date.parse(started)) &&
      new Date(started).toISOString() === started &&
      number(firstControllableMs) &&
      (transferBytes === null ||
        (Number.isSafeInteger(transferBytes) && transferBytes >= 0)) &&
      Array.isArray(input) &&
      input.length <= 1024 &&
      input.every(number) &&
      (longTasks === null ||
        (Array.isArray(longTasks) &&
          longTasks.every(
            (e) => Array.isArray(e) && e.length === 2 && e.every(number),
          ))),
    "INVALID_MEASUREMENT",
  );
  if (fixture.motion === 1) {
    const rows = data.motion;
    const x = (v) => Number.isInteger(v) && v >= 16 && v <= 784;
    requireValue(
      p.meter === "off"
        ? rows === null
        : Array.isArray(rows) &&
            rows.length <= input.length &&
            rows.length >= input.length - 1 &&
            rows.every((row, i) => {
              if (!Array.isArray(row) || row.length !== 4) return false;
              const [sign, from, to, ms] = row;
              return (
                sign === (i % 2 ? -1 : 1) &&
                x(from) &&
                (to === null
                  ? ms === null
                  : x(to) &&
                    (to - from) * sign > 0 &&
                    number(ms) &&
                    ms >= input[i])
              );
            }),
      "INVALID_MOTION",
    );
  }
  requireValue(
    !(/headless/i.test(p.ua) && ["desktop", "phone"].includes(p.kind)),
    "ENVIRONMENT_CONFLICT",
  );
}
// RAF timestamps delimit successive callbacks. Update and draw on row i
// happen AFTER its interval, so compare that interval with work on i-1.
function pacing({ samples, profile }) {
  const budget = 1000 / profile.hz;
  const measured = profile.meter === "on";
  let late = 0,
    streak = 0,
    longest = 0,
    excess = 0,
    worst = 0;
  const preceding = [],
    expensive = { update: 0, draw: 0, combined: 0 };
  for (let i = 0; i < samples.length; i++) {
    const interval = samples[i][0];
    if (interval > samples[worst][0]) worst = i;
    if (interval <= budget * 1.1) {
      streak = 0;
      continue;
    }
    late++;
    longest = Math.max(longest, ++streak);
    excess += interval - budget;
    if (measured && i > 0) {
      const [, update, draw] = samples[i - 1];
      preceding.push(update + draw);
      if (update > budget) expensive.update++;
      if (draw > budget) expensive.draw++;
      if (update + draw > budget) expensive.combined++;
    }
  }
  return {
    lateFrames: late,
    longestLateStreak: longest,
    lateExcessMs: excess,
    worstIndex: worst,
    worstIntervalMs: samples[worst][0],
    precedingWork: measured
      ? {
          observed: preceding.length,
          updateAndDrawMs: distribution(preceding),
          overBudget: expensive,
        }
      : null,
  };
}
function measure(data, fixture) {
  validate(data, fixture);
  let result;
  try {
    result = analyze(data);
  } catch (e) {
    fail(2, e.message);
  }
  const { hitchIndices, ...metrics } = result;
  const { profile: p, started, transferBytes, firstControllableMs } = data;
  const coldPhone =
    p.network === "shaped" &&
    p.kind === "phone" &&
    p.tier === "mid-tier" &&
    p.cache === "cold";
  return {
    started,
    cache: p.cache,
    meter: p.meter,
    firstControllableMs,
    transferBytes,
    ...metrics,
    pacing: pacing(data),
    longTasks: data.longTasks?.length ?? null,
    inputs: data.inputToNextFrameMs.length,
    inputToNextFrameMs: distribution(data.inputToNextFrameMs),
    movement:
      fixture.motion === 1 && data.motion
        ? {
            holds: data.motion.length,
            misses: data.motion.filter((row) => row[3] === null).length,
            inputToDrawMs: distribution(
              data.motion.map((row) => row[3]).filter((ms) => ms !== null),
            ),
          }
        : null,
    minuteDeltaP95Ms:
      metrics.lastMinuteMs && metrics.firstMinuteMs && p.run === "full"
        ? metrics.lastMinuteMs.p95 - metrics.firstMinuteMs.p95
        : null,
    coldStartWithinBudget: coldPhone ? firstControllableMs <= 3000 : null,
    firstHitches: hitchIndices.slice(0, 20),
  };
}
// Both collectors use the same seven files. The manual fixture can use
// a fresh URL prefix for each cold/warm pair instead of a new context.
function cacheMatches({ cache, meter }, requests) {
  if (!Array.isArray(requests)) return false;
  if (cache === "warm") return requests.length === 0;
  const folder = meter === "on" ? "metered/" : "Orchard/";
  const required = [
    "index.html",
    "style.css",
    "game.js",
    "engine/index.js",
    "engine/world.js",
    "game.json",
    "rules.json",
  ];
  return (
    cache === "cold" &&
    requests.length === required.length &&
    required.every((name) => requests.includes(folder + name))
  );
}
export function summarizeTraces(traces, fixture, observedRequests) {
  requireValue(
    Array.isArray(traces) && traces.length >= 1 && traces.length <= 24,
    "TRACE_COUNT",
  );
  const seen = new Set(),
    samples = new Set(),
    runs = [];
  let profile;
  for (const data of traces) {
    const report = measure(data, fixture);
    const { cache, meter, ...rest } = data.profile;
    profile ??= rest;
    requireValue(isDeepStrictEqual(rest, profile), "PROFILE_MISMATCH");
    const digest = hash(JSON.stringify(data.samples));
    requireValue(
      !seen.has(data.started) && !samples.has(digest),
      "DUPLICATE_RUN",
    );
    seen.add(data.started);
    samples.add(digest);
    runs.push({ ...report, sampleHash: digest });
  }
  const blockers = [];
  if (
    observedRequests &&
    (observedRequests.length !== runs.length ||
      runs.some((r, i) => !cacheMatches(r, observedRequests[i])))
  )
    blockers.push("CACHE_OBSERVATION_MISMATCH");
  if (!["phone", "desktop"].includes(profile.kind))
    blockers.push("LAB_ENVIRONMENT");
  if (profile.run !== "full") blockers.push("SHORT_RUN");
  if (runs.some((r) => !r.complete)) blockers.push("INCOMPLETE_RUN");
  if (runs.some((r) => r.cache === "unknown")) blockers.push("UNKNOWN_CACHE");
  if (runs.some((r) => !r.inputToNextFrameMs))
    blockers.push("MISSING_INPUT_TIMING");
  if (runs.some((r) => r.movement && (!r.movement.holds || r.movement.misses)))
    blockers.push("UNRESPONSIVE_INPUT");
  if (fixture.motion === 1) {
    const { warmup, record } = duration(profile.run);
    const expected = Math.floor((warmup + record) / 800);
    if (
      runs.some((r) => r.complete && (r.movement?.holds ?? r.inputs) < expected)
    )
      blockers.push("INCOMPLETE_INPUT_ROUTE");
  }
  if (profile.refreshHz !== null && profile.refreshHz < profile.hz)
    blockers.push("DISPLAY_BELOW_TARGET");
  const paired = [];
  for (const cache of ["cold", "warm"]) {
    const usable = runs.filter((r) => r.cache === cache && r.complete);
    const measured = usable.filter((r) => r.meter === "on");
    const controls = usable.filter((r) => r.meter === "off");
    if (measured.length < 3)
      blockers.push("MISSING_" + cache.toUpperCase() + "_RUNS");
    if (!controls.length)
      blockers.push("MISSING_" + cache.toUpperCase() + "_CONTROL");
    const missesIn = (group) =>
      group.filter(
        (r) => !r.withinFrameBudget || r.coldStartWithinBudget === false,
      ).length;
    const misses = missesIn(measured),
      controlMisses = missesIn(controls);
    if (controlMisses >= 2)
      blockers.push("REPEATED_" + cache.toUpperCase() + "_CONTROL_BREACH");
    if (misses >= 2)
      blockers.push("REPEATED_" + cache.toUpperCase() + "_BREACH");
    const median = (rows) =>
      distribution(rows.map((r) => r.frameMs.p95))?.p50 ?? null;
    const on = median(measured),
      off = median(controls);
    paired.push({
      cache,
      measured: measured.length,
      controls: controls.length,
      misses,
      controlMisses,
      medianP95Ms: on,
      controlMedianP95Ms: off,
      observerDeltaMs: on === null || off === null ? null : on - off,
    });
  }
  return {
    fixture,
    profile,
    runs,
    paired,
    blockers,
    readyForHardwareReview: blockers.length === 0,
    deviceVerified: false,
  };
}
// A manual desktop or phone fixture may have server request logs. They lack the
// byte digest and installed browser identity of the automated collector.
export async function readEvidence(paths, directory) {
  requireValue(paths.length > 0 && paths.length <= 24, "TRACE_COUNT");

  const folder = directory && safe(path.join(directory, "observations"));
  const observed = folder && fs.existsSync(folder);
  if (observed)
    requireValue(fs.lstatSync(folder).isDirectory(), "INVALID_OBSERVATIONS");
  const network = directory && safe(path.join(directory, "network"));
  const logged = network && fs.existsSync(network);
  if (logged)
    requireValue(
      !observed && fs.lstatSync(network).isDirectory(),
      "INVALID_NETWORK_LOGS",
    );
  const requests = observed || logged ? [] : undefined;
  let installed;
  let total = 0;
  const traces = paths.map((file) => {
    const raw = readBytes(file, 12 * 1024 * 1024, "trace");
    total += Buffer.byteLength(raw);
    requireValue(total <= 64 * 1024 * 1024, "TOTAL_TRACE_LIMIT");
    const trace = parse(decode(raw, "trace"), "trace");
    if (observed) {
      const name = path.basename(file);
      const source = safe(path.join(folder, name));
      requireValue(fs.existsSync(source), "MISSING_OBSERVATION");
      const observation = parse(read(source, "observation"), "observation");
      const browser = observation?.installed;
      const profile = trace?.profile;
      const channel =
        typeof profile?.ua === "string" && /Edg\//.test(profile.ua)
          ? "msedge"
          : "chrome";
      requireValue(
        observation?.name === name &&
          observation.traceHash === hash(raw) &&
          profile?.kind === "desktop" &&
          typeof profile.ua === "string" &&
          browser?.channel === channel &&
          typeof browser.version === "string" &&
          /^\d+(?:\.\d+){1,3}$/.test(browser.version) &&
          profile.ua.includes(
            (channel === "chrome" ? "Chrome/" : "Edg/") +
              browser.version.split(".")[0] +
              ".",
          ) &&
          (!installed || isDeepStrictEqual(installed, browser)),
        "OBSERVATION_MISMATCH",
      );
      installed = browser;
      requests.push(observation.requests);
    } else if (logged) {
      const name = path.basename(file);
      const source = safe(path.join(network, name));
      requireValue(fs.existsSync(source), "MISSING_NETWORK_LOG");
      const log = parse(read(source, "network"), "network");
      requireValue(
        trace?.fixture?.layout === "manual" &&
          ["desktop", "phone"].includes(trace.profile?.kind) &&
          log?.name === name &&
          log.cache === trace.profile.cache &&
          log.meter === trace.profile.meter,
        "NETWORK_LOG_MISMATCH",
      );
      requests.push(log.requests);
    }
    return trace;
  });
  // Match against the complete trusted fixture for the selected layout.
  // Old phone downloads may have run entirely below the fold.
  const manual = !observed && traces[0]?.fixture?.layout === "manual";
  const fixture = JSON.parse(
    (await embed(undefined, { manual }))["fixture.json"],
  );
  const summary = summarizeTraces(traces, fixture, requests);
  if (!manual && summary.profile.kind === "phone") {
    summary.blockers.push("PHONE_LAYOUT_REQUIRED");
    summary.readyForHardwareReview = false;
  }
  if (logged) summary.checkedRequestLogs = traces.length;
  if (observed) summary.matchedObservations = traces.length;
  return {
    summary,
    browser: installed && {
      channel: installed.channel,
      version: installed.version,
    },
  };
}
export async function readReports(paths, directory) {
  return (await readEvidence(paths, directory)).summary;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const [command, ...files] = process.argv.slice(2);
    requireValue(
      ["inspect", "gate"].includes(command),
      "EXPECTED_INSPECT_OR_GATE",
    );
    const result = await readReports(files);
    const ok = command === "inspect" || result.readyForHardwareReview;
    console.log(JSON.stringify({ ok, result }));
    if (!ok) process.exitCode = 6;
  } catch (e) {
    console.log(
      JSON.stringify({
        ok: false,
        diagnostic: e.diagnostic ?? {
          code: "DEVICE_REPORT_FAILED",
          reason: e.code ?? e.name,
        },
      }),
    );
    process.exitCode = e.exit ?? 1;
  }
}
