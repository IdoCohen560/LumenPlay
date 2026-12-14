import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { hash } from "../cli/common.mjs";
import { embed } from "../release/embed.mjs";
import { summarizeTraces } from "../release/device-report.mjs";
import { analyze } from "../release/trace.js";

const coldRequests = [
  "index.html",
  "style.css",
  "game.js",
  "engine/index.js",
  "engine/world.js",
  "game.json",
  "rules.json",
].map((f) => "metered/" + f);
const fixture = { game: "Orchard", seed: 42, version: "synthetic" };
function sample(index, cache = "cold", meter = "on", frame = 16) {
  const length = Math.ceil(300000 / frame);
  const row = (ms) =>
    meter === "on" ? [ms, 1, 2, Math.max(ms - 1000 / 12, 0)] : [ms];
  const samples = Array(length).fill(row(frame));
  samples[0] = row(frame + index / 100);
  return {
    schemaVersion: 1,
    fixture,
    profile: {
      device: "Synthetic example",
      kind: "phone",
      tier: "mid-tier",
      network: "shaped",
      power: "unknown",
      ua: "Synthetic",
      renderer: "canvas2d",
      gpu: "unknown",
      quality: "standard",
      viewport: [390, 844],
      gameViewport: [358, 604],
      dpr: 2,
      refreshHz: 60,
      reducedMotion: false,
      hz: 60,
      run: "full",
      cache,
      meter,
    },
    started: new Date(1700000000000 + index * 360000).toISOString(),
    firstControllableMs: 2300,
    transferBytes: 28000,
    inputToNextFrameMs: [16],
    longTasks: null,
    interruptions: [],
    samples,
  };
}
test("REL02 reports require distinct cold and warm trials and controls before manual review", () => {
  const traces = [
    sample(1),
    sample(2),
    sample(3),
    sample(4, "warm"),
    sample(5, "warm"),
    sample(6, "warm"),
    sample(7, "cold", "off"),
    sample(8, "warm", "off"),
  ];
  const all = summarizeTraces(traces, fixture);
  assert.deepEqual(all.blockers, []);
  assert.equal(all.readyForHardwareReview, true);
  assert.equal(all.deviceVerified, false);
  assert.equal(all.paired[0].observerDeltaMs, 0);
  assert.equal(all.runs[6].drawMs, null);
  assert.ok(
    summarizeTraces(traces.slice(0, 6), fixture).blockers.includes(
      "MISSING_COLD_CONTROL",
    ),
  );
  traces[0].firstControllableMs = 3001;
  traces[1] = sample(2, "cold", "on", 25);
  assert.ok(
    summarizeTraces(traces, fixture).blockers.includes("REPEATED_COLD_BREACH"),
  );
  assert.throws(
    () => summarizeTraces([sample(2), sample(2)], fixture),
    /DUPLICATE_RUN/,
  );
  assert.throws(() => summarizeTraces([sample(2)], {}), /FIXTURE_MISMATCH/);
  const wrong = sample(3);
  wrong.profile.hz = 30;
  assert.throws(
    () => summarizeTraces([sample(2), wrong], fixture),
    /PROFILE_MISMATCH/,
  );
  wrong.profile.ua = "HeadlessChrome";
  assert.throws(
    () => summarizeTraces([wrong], fixture),
    /ENVIRONMENT_CONFLICT/,
  );
  const bad = sample(4);
  bad.samples[0] = [Infinity, -1];
  assert.throws(() => analyze(bad), /INVALID_SAMPLE/);
  const partial = sample(5);
  partial.interruptions.push("hidden");
  assert.equal(analyze(partial).complete, false);
  const hot = sample(6);
  hot.samples = [
    ...hot.samples.slice(0, 15000),
    ...Array(1500).fill([40, 1, 2, 0]),
  ];
  const summary = summarizeTraces([hot], fixture).runs[0];
  assert.equal(summary.minuteDeltaP95Ms, 24);
  assert.equal(summary.hitches, 1500);
  assert.equal(summary.withinFrameBudget, false);
});
test("REL02 browser downloads instrumented and ordinary traces. CLI rejects smoke data as device evidence", async (t) => {
  const site = await embed(),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-probe-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const faults = [];
  page.on("pageerror", (e) => faults.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const key = url.pathname.slice(7);
    if (
      url.origin !== "https://trial.invalid" ||
      !url.pathname.startsWith("/games/") ||
      !Object.hasOwn(site, key)
    ) {
      faults.push(url.href);
      return route.abort();
    }
    return route.fulfill({
      body: site[key],
      contentType: {
        html: "text/html",
        css: "text/css",
        js: "text/javascript",
        json: "application/json",
      }[key.split(".").at(-1)],
    });
  });
  await page.goto("https://trial.invalid/games/device.html");
  await page.fill('[name="device"]', "Linux test");
  await page.selectOption('[name="run"]', "smoke");
  async function capture(file) {
    await page.waitForSelector("#save:enabled", { timeout: 18000 });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#save"),
    ]);
    await download.saveAs(file);
    return JSON.parse(fs.readFileSync(file));
  }
  const files = [];
  for (const mode of ["on", "off"]) {
    await page.selectOption('[name="meter"]', mode);
    await page.click("form button");
    files.push(path.join(dir, mode + ".json"));
    const trace = await capture(files.at(-1));
    assert.equal(trace.profile.meter, mode);
    assert.equal(analyze(trace).complete, true);
    assert.ok(trace.firstControllableMs > 0);
    assert.ok(trace.inputToNextFrameMs.length > 0);
    const { movement } = summarizeTraces(
      [trace],
      JSON.parse(site["fixture.json"]),
    ).runs[0];
    if (mode === "on") {
      assert.ok(movement.holds >= 3);
      assert.equal(movement.misses, 0);
      assert.ok(movement.inputToDrawMs.p95 > 0);
    } else assert.equal(movement, null);
  }
  const result = spawnSync(process.execPath, [
    "release/device-report.mjs",
    "gate",
    ...files,
  ]);
  assert.equal(result.status, 6, result.stdout.toString());
  const data = JSON.parse(result.stdout).result;
  assert.ok(
    data.blockers.includes("LAB_ENVIRONMENT") &&
      data.blockers.includes("SHORT_RUN"),
  );
  await page.click("form button");
  await page.click("#cancel");
  assert.deepEqual(
    (await capture(path.join(dir, "cancel.json"))).interruptions,
    ["operator"],
  );
  const { captureHost } = await import("../cli/device.mjs");
  await page.evaluate(() =>
    document
      .querySelector("form")
      .addEventListener(
        "submit",
        () => window.dispatchEvent(new Event("resize")),
        { once: true },
      ),
  );
  await captureHost(page, "smoke", true);
  const interrupted = await capture(path.join(dir, "resize.json"));
  assert.deepEqual(interrupted.interruptions, ["resized"]);
  assert.deepEqual(interrupted.samples, []);
  assert.equal(await page.locator("iframe").count(), 0);
  assert.deepEqual(faults, []);
});

test("Device commands validate inputs before starting a browser or writing outputs", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-device-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  function run(...args) {
    const p = spawnSync(process.execPath, [
      "cli/lumen.mjs",
      "device",
      "--project",
      dir,
      "--json",
      ...args,
    ]);
    const data = JSON.parse(p.stdout);
    assert.equal(data.ok, p.status === 0);
    return data.ok ? data.result : data.diagnostics[0].code;
  }
  assert.equal(run("measure", "--browser", "unknown"), "INVALID_BENCHMARK");
  assert.equal(run("measure", "--pairs", "4"), "INVALID_BENCHMARK");
  assert.equal(run("inspect"), "EXPECTED_TRACE");
  assert.equal(run("build", "--out", "../escape"), "INVALID_OUTPUT");
  assert.deepEqual(fs.readdirSync(dir), []);
  const result = run("build");
  assert.ok(fs.existsSync(path.join(dir, result.output, result.entry)));
  assert.equal(run("build"), "DESTINATION_EXISTS");
  const game = fs.readFileSync(
    path.join(dir, result.output, "games/Orchard/game.js"),
    "utf8",
  );
  assert.doesNotMatch(game, /recordSample|window.positions/);
});

import {
  matrix,
  checkProfile,
  profiles,
  exercises,
} from "../release/matrix.mjs";
test("REL02 hardware matrix rejects missing devices, a wrong browser, reduced thresholds and missing lifecycle checks", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-matrix-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const missing = await matrix(root);
  assert.equal(missing.readyForReview, false);
  assert.equal(missing.results.length, profiles.length);
  assert.ok(
    missing.results.every((row) => row.reasons.includes("MISSING_PROFILE")),
  );
  const dir = path.join(root, "desktop-chrome");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "trace.json"), JSON.stringify(sample(0)));
  assert.deepEqual((await matrix(root)).results[0].reasons, [
    "FIXTURE_MISMATCH",
  ]);
  const profile = {
    ...sample(0).profile,
    ua: "Android Chrome/100",
    tier: "modern",
  };
  const notes = {
    operator: "example",
    browserBuild: "fixture",
    osVersion: "fixture",
    deviceModel: "fixture",
    memoryEvidence: "synthetic",
    remount: memoryRecord(),
    checks: Object.fromEntries(exercises.map((k) => [k, true])),
  };
  const summary = { profile, blockers: [] };
  assert.deepEqual(checkProfile("android-modern", summary, notes), []);
  assert.ok(
    checkProfile("desktop-chrome", summary, notes).includes("DESKTOP_PROFILE"),
  );
  assert.ok(
    checkProfile("ios-modern", summary, notes).includes("PHONE_PROFILE"),
  );
  profile.hz = 30;
  assert.ok(
    checkProfile("android-modern", summary, notes).includes("PHONE_PROFILE"),
  );
  profile.hz = 60;
  delete notes.checks.audioUnlock;
  assert.deepEqual(checkProfile("android-modern", summary, notes), [
    "REVIEW_audioUnlock",
  ]);
});

test("REL02 late intervals use preceding work and repeated uninstrumented misses block review", () => {
  const run = sample(1);
  run.samples = [
    [35, 17, 1, 0],
    [20, 1, 20, 0],
    [40, 9, 9, 0],
    [22, 0, 0, 0],
    [16, 1, 1, 0],
    [25, 100, 100, 0],
  ];
  const result = summarizeTraces([run], fixture).runs[0].pacing;
  assert.equal(result.lateFrames, 5);
  assert.equal(result.longestLateStreak, 4);
  assert.equal(result.worstIndex, 2);
  assert.equal(result.worstIntervalMs, 40);
  assert.ok(Math.abs(result.lateExcessMs - (142 - 5000 / 60)) < 1e-8);
  assert.deepEqual(result.precedingWork, {
    observed: 4,
    updateAndDrawMs: { p50: 18, p95: 21, p99: 21 },
    overBudget: { update: 1, draw: 1, combined: 3 },
  });
  const summary = summarizeTraces(
    [
      sample(1),
      sample(2),
      sample(3),
      sample(4, "warm"),
      sample(5, "warm"),
      sample(6, "warm"),
      sample(7, "cold", "off", 24),
      sample(8, "cold", "off", 25),
      sample(9, "warm", "off"),
    ],
    fixture,
  );
  assert.equal(summary.runs[6].pacing.precedingWork, null);
  assert.equal(summary.runs[0].pacing.precedingWork.updateAndDrawMs, null);
  assert.equal(summary.paired[0].controlMisses, 2);
  assert.deepEqual(summary.blockers, ["REPEATED_COLD_CONTROL_BREACH"]);
});

test("REL02 tracks the entire measurement page and refuses missing input or insufficient refresh", async () => {
  const files = await embed();
  const expected = JSON.parse(files["fixture.json"]);
  for (const file of ["device.html", "host.css", "trace.js", "device.js"]) {
    assert.equal(expected.probe[file], hash(files[file]));
    const data = sample(1);
    data.fixture = structuredClone(expected);
    data.fixture.probe[file] = hash("different");
    assert.throws(() => summarizeTraces([data], expected), /FIXTURE_MISMATCH/);
  }
  const data = sample(1);
  data.inputToNextFrameMs = [];
  data.profile.refreshHz = 30;
  const { blockers } = summarizeTraces([data], fixture);
  assert.ok(blockers.includes("DISPLAY_BELOW_TARGET"));
  assert.ok(blockers.includes("MISSING_INPUT_TIMING"));
});

test("REL02 fast callbacks without player movement cannot pass the input check", () => {
  const expected = { ...fixture, motion: 1 };
  const trace = {
    ...sample(1),
    fixture: expected,
    inputToNextFrameMs: [12, 15, 17],
    motion: [
      [1, 56, 59, 19],
      [-1, 294, 291, 33],
      [1, 54, null, null],
    ],
  };
  const report = () => summarizeTraces([trace], expected);
  assert.deepEqual(report().runs[0].movement, {
    holds: 3,
    misses: 1,
    inputToDrawMs: { p50: 19, p95: 33, p99: 33 },
  });
  assert.ok(report().blockers.includes("UNRESPONSIVE_INPUT"));
  assert.ok(report().blockers.includes("INCOMPLETE_INPUT_ROUTE"));
  const control = {
    ...sample(2, "cold", "off"),
    fixture: expected,
    motion: null,
  };
  assert.ok(
    summarizeTraces([control], expected).blockers.includes(
      "INCOMPLETE_INPUT_ROUTE",
    ),
  );
  control.inputToNextFrameMs = Array(387).fill(15);
  assert.ok(
    !summarizeTraces([control], expected).blockers.includes(
      "INCOMPLETE_INPUT_ROUTE",
    ),
  );
  for (const row of [
    [1, 54, 53, 20],
    [1, 54, 55, 9],
    [1, 54, 54, 20],
    [1, 54, 55, null],
    [-1, 54, 53, 20],
  ]) {
    trace.motion[2] = row;
    assert.throws(report, /INVALID_MOTION/);
  }
  trace.motion = [];
  assert.throws(report, /INVALID_MOTION/);
});

import { hostInterval } from "../cli/device.mjs";
test("CLI device measurements report CPU deltas without names, invalid counters or invented load", () => {
  const start = { at: 100, count: 8, total: 2000, idle: 500 };
  const end = { at: 15100, count: 8, total: 122000, idle: 30500, load1m: 7.8 };
  assert.deepEqual(hostInterval(start, end), {
    durationMs: 15000,
    busyPercent: 75,
    load1m: 7.8,
  });
  for (const change of [
    { count: 9 },
    { idle: 300 },
    { total: 2000 },
    { idle: 121000 },
  ]) {
    assert.equal(hostInterval(start, { ...end, ...change }).busyPercent, null);
  }
  assert.equal(hostInterval(start, { ...end, load1m: null }).load1m, null);
});

test("REL02 installed commands prepare reviews and check raw traces without trusting summaries", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-review-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  function run(exit, ...args) {
    const p = spawnSync(
      process.execPath,
      [path.resolve("cli/lumen.mjs"), "device", ...args, "--json"],
      { cwd: dir, encoding: "utf8" },
    );
    assert.equal(p.status, exit, p.stdout.slice(0, 500) + p.stderr);
    const data = JSON.parse(p.stdout);
    assert.equal(data.ok, exit === 0);
    return data;
  }
  run(2, "desktop", "--browser", "chromium");
  run(2, "desktop", "--browser", "chrome");
  run(2, "desktop", "--browser", "../../browser");
  fs.writeFileSync(path.join(dir, "test.json"), '{"executablePath": "node"}');
  assert.equal(
    run(2, "desktop", "--browser", "msedge", "--file", "test.json")
      .diagnostics[0].code,
    "INVALID_DESKTOP_PROFILE",
  );
  fs.unlinkSync(path.join(dir, "test.json"));
  run(2, "calibrate", "--browser", "../../browser");
  run(2, "calibrate", "--run", "desktop", "--browser", "chrome");
  run(2, "calibrate", "--run", "lab", "--file", "x.json");
  run(
    2,
    "calibrate",
    "--run",
    "recheck",
    "--project",
    ".",
    "--browser",
    "chrome",
  );
  run(2, "calibrate", "--out", "../escape");
  run(2, "calibrate", "--pairs", "2");
  run(2, "resilience", "--browser", "../../browser");
  run(2, "graphics", "--browser", "../../browser");
  run(2, "graphics", "--file", "untrusted.json");
  run(2, "graphics", "--run", "invalid");
  run(2, "remount", "--run", "visible");
  run(2, "resilience", "--file", "untrusted.json");
  run(2, "resilience", "--project", ".");
  run(2, "remount", "--out", "unwanted");
  run(2, "remount", "--browser", "../../browser");
  run(2, "remount", "--file", "untrusted.json");
  assert.deepEqual(fs.readdirSync(dir), []);
  const touch = run(0, "touch").result;
  assert.equal(touch.deviceVerified, false);
  assert.equal(touch.entry, "touch.html");
  assert.deepEqual(fs.readdirSync(path.join(dir, touch.output)).sort(), [
    "host.css",
    "touch.html",
    "touch.js",
  ]);
  run(3, "touch");
  run(2, "touch", "--out", "../outside");
  run(2, "touch", "--run", "full");
  const prepared = run(0, "prepare", "--out", "devices").result;
  assert.deepEqual(prepared.profiles, profiles);
  const root = path.join(dir, "devices"),
    slot = path.join(root, profiles[0]);
  const review = JSON.parse(fs.readFileSync(path.join(slot, "review.json")));
  assert.deepEqual(
    review.remount.samples.map((s) => s.cycle),
    [0, 5, 10, 15, 20],
  );
  assert.ok(review.remount.samples.every((s) => s.bytes === null));
  assert.equal(review.remount.limitBytes, null);
  assert.equal(review.manualMemory.references.length, 3);
  for (const ref of review.manualMemory.references)
    assert.deepEqual(ref, { started: "", samples: review.remount.samples });
  assert.deepEqual(
    review.checks,
    Object.fromEntries(exercises.map((k) => [k, false])),
  );
  run(3, "prepare", "--out", "devices");
  run(2, "gate");
  run(2, "matrix", "--out", "devices");
  const matrixArgs = ["matrix", "--project", "devices"];
  assert.ok(
    run(6, ...matrixArgs).result.results.every((r) =>
      r.reasons.includes("MISSING_TRACES"),
    ),
  );
  const gate = ["gate", "--project", slot];
  fs.writeFileSync(
    path.join(slot, "summary.json"),
    '{"readyForHardwareReview":true}',
  );
  assert.equal(run(2, ...gate).diagnostics[0].code, "MISSING_TRACES");
  const fixture = JSON.parse((await embed())["fixture.json"]);
  const trace = sample(1);
  trace.fixture = fixture;
  trace.profile.kind = "headless";
  trace.motion = [[1, 100, 110, 17]];
  const file = path.join(slot, "cold.json");
  fs.writeFileSync(file, JSON.stringify(trace));
  const data = run(6, ...gate);
  assert.equal(data.result.deviceVerified, false);
  assert.ok(data.result.blockers.includes("LAB_ENVIRONMENT"));
  assert.equal(data.result.runs.length, 1);
  const pending = run(6, ...matrixArgs).result.results[0];
  assert.ok(pending.reasons.includes("DESKTOP_PROFILE"));
  assert.ok(pending.reasons.includes("MEMORY_RECORD"));
  review.remount = memoryRecord();
  review.remount.samples[1].bytes++;
  review.remount.samples[2].listeners++;
  review.remount.samples[3].bytes = 1300;
  fs.writeFileSync(path.join(slot, "review.json"), JSON.stringify(review));
  const measured = run(6, ...matrixArgs).result.results[0];
  assert.ok(measured.reasons.includes("MEMORY_LIMIT"));
  assert.ok(measured.reasons.includes("MEMORY_RETENTION"));
  assert.ok(!measured.reasons.includes("MEMORY_RECORD"));
  assert.notEqual(pending.reviewHash, measured.reviewHash);
  assert.ok(measured.reasons.includes("MEMORY_REFERENCES"));
  const manual = review.manualMemory;
  const stamp = (i) => new Date(Date.UTC(2026, 0, i)).toISOString();
  manual.candidateStarted = stamp(4);
  review.remount = memoryRecord();
  for (const [i, ref] of manual.references.entries()) {
    ref.started = stamp(i + 1);
    ref.samples = memoryRecord().samples;
  }
  function inspectMemory() {
    fs.writeFileSync(path.join(slot, "review.json"), JSON.stringify(review));
    return run(6, ...matrixArgs).result.results[0];
  }
  manual.candidateStarted = "";
  const before = inspectMemory();
  assert.equal(before.manualLimitBytes, 1000);
  assert.ok(before.reasons.includes("MEMORY_REFERENCES"));
  manual.candidateStarted = stamp(4).replace(".000Z", "Z");
  const oversized = inspectMemory();
  assert.equal(oversized.manualLimitBytes, 1000);
  assert.ok(oversized.reasons.includes("MEMORY_LIMIT_MISMATCH"));
  review.remount.limitBytes = 1000;
  assert.ok(!inspectMemory().reasons.some((r) => r.startsWith("MEMORY_")));
  manual.references[2].started = "2026-02-30T15:00:00Z";
  assert.equal(inspectMemory().manualLimitBytes, undefined);
  manual.references[2].started = manual.candidateStarted;
  assert.ok(inspectMemory().reasons.includes("MEMORY_REFERENCES"));
  manual.references[2].started = stamp(3);
  manual.references[0].samples[1].listeners++;
  manual.references[2].samples.forEach((s) => (s.bytes -= 20 - s.cycle));
  const flagged = inspectMemory();
  assert.ok(flagged.reasons.includes("MEMORY_RETENTION"));
  assert.ok(flagged.reasons.includes("MEMORY_GROWTH"));
  manual.fixture = "wrong";
  assert.ok(inspectMemory().reasons.includes("MEMORY_FIXTURE_MISMATCH"));
  fs.writeFileSync(
    file,
    JSON.stringify({
      ...trace,
      profile: { ...trace.profile, other: "private notes" },
    }),
  );
  const malformed = run(2, ...gate);
  assert.equal(malformed.diagnostics[0].code, "INVALID_PROFILE");
  assert.ok(!JSON.stringify(malformed).includes("private notes"));
  fs.writeFileSync(file, JSON.stringify(trace));
  fs.symlinkSync(file, path.join(slot, "link.json"));
  assert.equal(run(4, ...gate).diagnostics[0].code, "LINK_DENIED");
  assert.deepEqual(run(6, ...matrixArgs).result.results[0].reasons, [
    "LINK_DENIED",
  ]);
});

test("REL02 a complete synthetic profile can reach review but never certifies hardware", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-profile-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fixture = JSON.parse(
    (await embed(undefined, { manual: true }))["fixture.json"],
  );
  for (let i = 0; i < 8; i++) {
    const data = sample(i + 1, i % 2 ? "warm" : "cold", i >= 6 ? "off" : "on");
    data.fixture = fixture;
    data.inputToNextFrameMs = Array(387).fill(16);
    data.motion =
      i >= 6
        ? null
        : data.inputToNextFrameMs.map((_, j) =>
            j % 2 ? [-1, 110, 100, 17] : [1, 100, 110, 17],
          );
    fs.writeFileSync(path.join(dir, i + ".json"), JSON.stringify(data));
  }
  const child = spawnSync(
    process.execPath,
    ["cli/lumen.mjs", "device", "gate", "--project", dir, "--json"],
    { encoding: "utf8" },
  );
  assert.equal(child.status, 0, child.stdout.slice(0, 500) + child.stderr);
  const { result } = JSON.parse(child.stdout);
  assert.equal(result.readyForHardwareReview, true);
  assert.equal(result.deviceVerified, false);
  assert.equal(result.runs.length, 8);
});

function memoryRecord() {
  return {
    method: "Synthetic heap after collection",
    calibration: "Synthetic baseline runs",
    limitBytes: 1200,
    samples: [0, 5, 10, 15, 20].map((cycle) => ({
      cycle,
      bytes: 1000,
      documents: 1,
      nodes: 60,
      listeners: 19,
    })),
  };
}

test("PERF04 REL02 inspect every remount checkpoint and reject uncalibrated limits, retention and continuing growth", () => {
  const summary = {
    profile: { kind: "desktop", hz: 60, ua: "Chrome/100" },
    blockers: [],
  };
  const notes = {
    operator: "test",
    browserBuild: "fixture",
    deviceModel: "fixture",
    osVersion: "fixture",
    memoryEvidence: "raw",
    checks: Object.fromEntries(exercises.map((k) => [k, true])),
  };
  function reasons(remount) {
    return checkProfile("desktop-chrome", summary, { ...notes, remount });
  }
  assert.deepEqual(reasons(undefined), ["MEMORY_RECORD"]);
  for (const change of [
    (r) => (r.limitBytes = null),
    (r) => (r.calibration = " "),
    (r) => (r.method = null),
    (r) => r.samples.pop(),
    (r) => (r.samples[3].cycle = 5),
    (r) => (r.samples[1] = null),
    (r) => (r.samples[3].bytes = 0),
    (r) => (r.samples[0].listeners = -1),
    (r) => (r.samples[1].nodes = 1.5),
    (r) => (r.samples[2].bytes = "10"),
  ]) {
    const r = memoryRecord();
    change(r);
    assert.deepEqual(reasons(r), ["MEMORY_RECORD"]);
  }
  const r = memoryRecord();
  r.samples[1].bytes = 1201;
  assert.deepEqual(reasons(r), ["MEMORY_LIMIT"]);
  r.samples[1].bytes = 1200;
  assert.deepEqual(reasons(r), []);
  for (const field of ["listeners", "nodes", "documents"]) {
    const record = memoryRecord();
    record.samples[3][field]++;
    assert.deepEqual(reasons(record), ["MEMORY_RETENTION"]);
  }
  r.samples.forEach((s) => (s.bytes += s.cycle));
  assert.deepEqual(reasons(r), ["MEMORY_LIMIT"]);
  r.samples[1].bytes = 1005;
  assert.deepEqual(reasons(r), ["MEMORY_GROWTH"]);
});

test("PERF04 remount profiler only returns allowlisted V8 categories and byte totals", async () => {
  const { summarizeHeap } = await import("../cli/remount.mjs");
  const data = {
    snapshot: {
      meta: {
        node_fields: ["name", "self_size", "type"],
        node_types: [
          "string",
          "number",
          ["object", "code", "PRIVATE_CATEGORY", "__proto__"],
        ],
      },
      node_count: 4,
    },
    nodes: [0, 7, 0, 1, 200, 1, 2, 9, 2, 3, 5, 3],
    strings: ["private-string"],
  };
  const { totals: values } = summarizeHeap(data);
  assert.equal(values.object, 7);
  assert.equal(values.code, 200);
  assert.equal(values.other, 14);
  assert.doesNotMatch(JSON.stringify(values), /PRIVATE|private|proto/);
  data.nodes[1] = -1;
  assert.throws(() => summarizeHeap(data), /INVALID_HEAP_NODE/);
  data.nodes.pop();
  assert.throws(() => summarizeHeap(data), /INVALID_HEAP_LAYOUT/);
});

test("PERF04 separates native resource records from iframe nodes without exposing heap names", async () => {
  const { summarizeHeap } = await import("../cli/remount.mjs");
  const data = {
    snapshot: {
      meta: {
        node_fields: ["type", "name", "self_size"],
        node_types: [["native", "object"], "string", "number"],
      },
      node_count: 6,
    },
    strings: [
      "blink::NetworkResourcesData::ResourceData",
      "PerformanceResourceTiming",
      "<iframe>",
      "PRIVATE URL",
    ],
    nodes: [0, 0, 296, 0, 0, 296, 0, 1, 144, 0, 2, 400, 0, 3, 10, 1, 2, 20],
  };
  const result = summarizeHeap(data);
  assert.equal(result.totals.native, 1146);
  assert.equal(result.totals.object, 20);
  assert.deepEqual(result.nativeDetails, {
    networkRecords: { count: 2, bytes: 592 },
    resourceTimings: { count: 1, bytes: 144 },
    iframeElements: { count: 1, bytes: 400 },
  });
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|blink::|<iframe>/);
  data.nodes[1] = 500;
  assert.throws(() => summarizeHeap(data), /INVALID_HEAP_NODE/);
});

test("REL02 desktop measurement requires a bounded named profile and the selected installed browser", async () => {
  const { desktopProfile, checkDesktopBrowser } = await import(
    "../cli/device.mjs"
  );
  const profile = {
    device: "Example laptop with OS version",
    gpu: "Integrated",
    power: "Balanced",
    refreshHz: 60,
  };
  assert.deepEqual(desktopProfile(profile), profile);
  for (const v of [
    null,
    {},
    { ...profile, executablePath: "node" },
    { ...profile, gpu: " " },
    { ...profile, power: "x\ny" },
    { ...profile, refreshHz: "60" },
    { ...profile, refreshHz: 601 },
    { ...profile, device: "a".repeat(101) },
  ])
    assert.throws(() => desktopProfile(v), /INVALID_DESKTOP_PROFILE/);
  const chrome = "Windows NT 10.0 Chrome/150.0.0.0 Safari/537.36",
    edge = chrome + " Edg/150.0.0.0";
  checkDesktopBrowser("chrome", chrome);
  checkDesktopBrowser("msedge", edge);
  for (const [channel, ua] of [
    ["chrome", edge],
    ["msedge", chrome],
    ["chrome", "HeadlessChrome/140"],
    ["msedge", "Headless" + edge],
    ["chrome", "Android " + chrome],
    ["chrome", "Firefox/123"],
    ["chromium", chrome],
  ])
    assert.throws(
      () => checkDesktopBrowser(channel, ua),
      /WRONG_DESKTOP_BROWSER/,
    );
});

test("Desktop gate matches original bytes, browser and observation names without following links", async (t) => {
  const { readReports } = await import("../release/device-report.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-observed-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = sample(1);
  data.motion = [[1, 100, 110, 17]];
  data.fixture = JSON.parse((await embed())["fixture.json"]);
  Object.assign(data.profile, {
    kind: "desktop",
    ua: "Chrome/158.0.0.0",
    tier: "unknown",
    network: "local",
  });
  const raw = JSON.stringify(data);
  const name = "sample.json";
  const file = path.join(root, name);
  const folder = path.join(root, "observations");
  const record = path.join(folder, name);
  const check = () => readReports([file], root);
  fs.writeFileSync(file, raw);
  assert.equal((await check()).matchedObservations, undefined);
  fs.mkdirSync(folder);
  await assert.rejects(check, /MISSING_OBSERVATION/);
  const info = {
    name,
    traceHash: hash(raw),
    requests: coldRequests,
    installed: { channel: "chrome", version: "158.1" },
  };
  for (const v of [
    { name: "other.json" },
    { installed: { channel: "msedge", version: "158.1" } },
    { installed: { channel: "chrome", version: "157.1" } },
  ]) {
    fs.writeFileSync(record, JSON.stringify({ ...info, ...v }));
    await assert.rejects(check, /OBSERVATION_MISMATCH/);
  }
  fs.writeFileSync(record, JSON.stringify(info));
  const matched = await check();
  assert.equal(matched.matchedObservations, 1);
  assert.ok(!matched.blockers.includes("CACHE_OBSERVATION_MISMATCH"));
  for (const requests of [
    undefined,
    [],
    coldRequests.slice(1),
    coldRequests.concat(coldRequests[0]),
    coldRequests.map((path) => path.replace("metered", "Orchard")),
  ]) {
    fs.writeFileSync(record, JSON.stringify({ ...info, requests }));
    assert.ok((await check()).blockers.includes("CACHE_OBSERVATION_MISMATCH"));
  }
  fs.writeFileSync(record, JSON.stringify(info));
  fs.writeFileSync(file, "\uFEFF" + raw);
  await assert.rejects(check, /OBSERVATION_MISMATCH/);
  fs.unlinkSync(record);
  fs.symlinkSync(file, record);
  await assert.rejects(check, /LINK_DENIED/);
});

test("PERF04 fixes the cap before scoring a candidate and preserves reference warnings", async () => {
  const { memoryBaseline, compareMemory } = await import(
    "../release/memory.mjs"
  );
  const rows = () => memoryRecord().samples;
  const refs = [rows(), rows(), rows()];
  refs[2][2].bytes = 1500;
  const baseline = memoryBaseline(refs);
  assert.deepEqual(baseline.peaks, [1000, 1000, 1500]);
  assert.deepEqual(compareMemory(baseline, rows()).blockers, []);
  const candidate = rows();
  candidate[0].bytes = 1501;
  assert.deepEqual(compareMemory(baseline, candidate).blockers, [
    "MEMORY_LIMIT",
  ]);
  assert.equal(baseline.limitBytes, 1500);
  refs[0].forEach((s) => (s.bytes += s.cycle));
  refs[1][1].listeners++;
  const blocked = compareMemory(memoryBaseline(refs), rows());
  assert.deepEqual(blocked.candidateWarnings, []);
  assert.deepEqual(blocked.blockers, ["MEMORY_GROWTH", "MEMORY_RETENTION"]);
  assert.equal(blocked.deviceVerified, false);
  assert.throws(
    () => memoryBaseline(refs.slice(1)),
    /EXPECTED_MEMORY_REFERENCES/,
  );
  refs[0].pop();
  assert.throws(() => memoryBaseline(refs), /MEMORY_RECORD/);
});

test("PERF04 recomputes calibration from bounded original records and rejects substitutions", async (t) => {
  const { memoryBaseline, compareMemory, recheckCalibration } = await import(
    "../release/memory.mjs"
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-memory-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = await embed();
  const fixture = hash(
    JSON.stringify(
      Object.keys(files)
        .sort()
        .map((k) => [k, hash(files[k])]),
    ),
  );
  const identity = {
    channel: "chromium",
    version: "145.1",
    fixture,
    platform: "linux",
    profile: null,
    headless: true,
    display: [1366, 768, 1],
  };
  const write = (name, data) => {
    const raw = JSON.stringify(data);
    fs.writeFileSync(path.join(dir, name + ".json"), raw);
    return hash(raw);
  };
  const rows = memoryRecord().samples;
  const record = (run) => ({
    ...identity,
    started: new Date(run * 10000).toISOString(),
    run,
    samples: rows,
    warnings: [],
  });
  const referenceHashes = [1, 2, 3].map((run) =>
    write("reference-" + run, record(run)),
  );
  const baseline = memoryBaseline([rows, rows, rows]);
  const baselineFile = { ...identity, ...baseline, referenceHashes };
  const baselineHash = write("baseline", baselineFile);
  const candidateHash = write("candidate", record(4));
  const summary = {
    output: "samples",
    ...identity,
    baseline,
    baselineHash,
    candidateHash,
    ...compareMemory(baseline, rows),
  };
  write("summary", summary);
  const check = () => recheckCalibration(dir);
  assert.deepEqual(await check(), summary);
  write("summary", { ...summary, deviceVerified: true });
  await assert.rejects(check, /MEMORY_SUMMARY_MISMATCH/);
  write("summary", summary);
  write("baseline", { ...baselineFile, limitBytes: 2000 });
  await assert.rejects(check, /MEMORY_BASELINE_MISMATCH/);
  write("baseline", baselineFile);
  write("candidate", { ...record(4), driver: "cdp-batch" });
  await assert.rejects(check, /PROFILE_MISMATCH/);
  write("candidate", { ...record(4), driver: "cdp-display" });
  await assert.rejects(check, /INVALID_MEMORY_METHOD/);
  write("candidate", { ...record(4), driver: "unknown" });
  await assert.rejects(check, /INVALID_MEMORY_METHOD/);
  write("candidate", { ...record(4), version: "146.0" });
  await assert.rejects(check, /PROFILE_MISMATCH/);
  write("candidate", { ...record(4), started: record(3).started });
  await assert.rejects(check, /INVALID_MEMORY_RUN/);
  write("candidate", record(4));
  fs.appendFileSync(path.join(dir, "reference-1.json"), " ");
  await assert.rejects(check, /MEMORY_BASELINE_MISMATCH/);
  fs.unlinkSync(path.join(dir, "reference-1.json"));
  fs.symlinkSync(
    path.join(dir, "reference-2.json"),
    path.join(dir, "reference-1.json"),
  );
  await assert.rejects(check, /LINK_DENIED/);
});

test("REL02 matrix binds calibration to the timing browser, device and reference warnings", async (t) => {
  const {
    blankRemount,
    fixtureDigest,
    memoryBaseline,
    compareMemory,
    calibrationMethod,
    displayMethod,
  } = await import("../release/memory.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-bound-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const slot = path.join(root, "desktop-chrome"),
    dir = path.join(slot, "calibration");
  fs.mkdirSync(path.join(slot, "observations"), { recursive: true });
  const site = await embed();
  const profile = {
    device: "Synthetic PC",
    gpu: "Test",
    power: "AC",
    refreshHz: 60,
  };
  const identity = {
    channel: "chrome",
    version: "145.1",
    fixture: fixtureDigest(site),
    platform: "win32",
    profile,
    headless: false,
    display: [1366, 768, 1],
  };
  const trace = sample(1);
  trace.fixture = JSON.parse(site["fixture.json"]);
  trace.motion = [[1, 100, 110, 17]];
  Object.assign(trace.profile, profile, {
    kind: "desktop",
    ua: "Chrome/145.0.0.0",
    tier: "unknown",
    network: "local",
    viewport: [1366, 768],
    dpr: 1,
  });
  const bytes = JSON.stringify(trace);
  fs.writeFileSync(path.join(slot, "sample.json"), bytes);
  fs.writeFileSync(
    path.join(slot, "observations/sample.json"),
    JSON.stringify({
      name: "sample.json",
      traceHash: hash(bytes),
      requests: coldRequests,
      installed: { channel: "chrome", version: "145.1" },
    }),
  );
  const review = {
    memoryEvidence: "calibration",
    browserBuild: "145.1",
    remount: blankRemount(),
  };
  const check = async (extra = {}) => {
    fs.writeFileSync(
      path.join(slot, "review.json"),
      JSON.stringify({ ...review, ...extra }),
    );
    const result = await matrix(root);
    assert.equal(result.deviceVerified, false);
    return result.results[0];
  };
  assert.ok((await check()).reasons.includes("MISSING_CALIBRATION"));
  fs.mkdirSync(dir);
  function write(name, record) {
    const raw = JSON.stringify(record);
    fs.writeFileSync(path.join(dir, name + ".json"), raw);
    return hash(raw);
  }
  function save(changes = {}, growth = false) {
    const environment = { ...identity, driver: "cdp-batch", ...changes };
    const samples = Array.from({ length: 4 }, () => memoryRecord().samples);
    if (growth) samples[0].forEach((s) => (s.bytes += s.cycle));
    const hashes = samples.map((rows, i) =>
      write(i < 3 ? "reference-" + (i + 1) : "candidate", {
        ...environment,
        run: i + 1,
        started: new Date((i + 1) * 10000).toISOString(),
        samples: rows,
      }),
    );
    const baseline = memoryBaseline(
      samples.slice(0, 3),
      environment.driver === "cdp-display" ? displayMethod : calibrationMethod,
    );
    const baselineHash = write("baseline", {
      ...environment,
      ...baseline,
      referenceHashes: hashes.slice(0, 3),
    });
    const summary = {
      output: "calibration",
      ...environment,
      baseline,
      baselineHash,
      candidateHash: hashes[3],
      ...compareMemory(baseline, samples[3]),
    };
    write("summary", summary);
    return summary;
  }
  const clean = save({ driver: "cdp-display" });
  const result = await check();
  assert.deepEqual(result.memoryHashes, {
    baseline: clean.baselineHash,
    candidate: clean.candidateHash,
  });
  assert.ok(
    !result.reasons.some((reason) => /^(MEMORY_|CALIBRATION_)/.test(reason)),
  );
  assert.ok(result.reasons.includes("REVIEW_memory"));
  assert.ok(result.reasons.includes("MISSING_WARM_RUNS"));
  assert.ok(
    (await check({ browserBuild: "145.2" })).reasons.includes(
      "CALIBRATION_BUILD_MISMATCH",
    ),
  );
  assert.ok(
    (await check({ remount: memoryRecord() })).reasons.includes(
      "CALIBRATION_RECORD_MISMATCH",
    ),
  );
  assert.ok(
    (await check({ memoryEvidence: "../external" })).reasons.includes(
      "CALIBRATION_NOT_SELECTED",
    ),
  );
  for (const mismatch of [
    { version: "145.2" },
    { channel: "msedge" },
    { display: [1366, 768, 2] },
    { profile: { ...profile, power: "Battery" } },
  ]) {
    save(mismatch);
    assert.ok((await check()).reasons.includes("CALIBRATION_PROFILE_MISMATCH"));
  }
  save({ headless: true, profile: null });
  assert.ok((await check()).reasons.includes("HEADLESS_CALIBRATION"));
  const warning = save({}, true);
  assert.deepEqual(warning.candidateWarnings, []);
  assert.ok((await check()).reasons.includes("MEMORY_GROWTH"));
  fs.rmSync(dir, { recursive: true });
  assert.ok(
    (
      await check({ memoryEvidence: "notes", remount: clean.remount })
    ).reasons.includes("MISSING_CALIBRATION"),
  );
  fs.symlinkSync(slot, dir, "dir");
  assert.ok((await check()).reasons.includes("LINK_DENIED"));
});

test("PERF04 rejects extra warm transfers and cold requests from the wrong export", () => {
  const runs = [sample(1, "cold", "off"), sample(2, "warm", "off")];
  const controls = coldRequests
    .map((s) => s.replace("metered", "Orchard"))
    .reverse();
  const mismatch = (logs) =>
    summarizeTraces(runs, fixture, logs).blockers.includes(
      "CACHE_OBSERVATION_MISMATCH",
    );
  assert.equal(mismatch([controls, []]), false);
  assert.equal(mismatch([controls, [controls[0]]]), true);
  assert.equal(mismatch([coldRequests, []]), true);
  assert.equal(mismatch([controls]), true);
});

test("REL02 viewport preflight waits for restored dimensions and rejects hidden or mismatched windows", async (t) => {
  const { settleViewport } = await import("../cli/device.mjs");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 900, height: 650 } });
  const expected = await settleViewport(page);
  assert.deepEqual(expected, [900, 650, 1]);
  await page.setViewportSize({ width: 980, height: 650 });
  await assert.rejects(
    settleViewport(page, expected, 1000),
    (e) =>
      e.exit === 6 &&
      e.diagnostic.code === "UNSTABLE_VIEWPORT" &&
      e.diagnostic.current[0] === 980,
  );
  const restored = settleViewport(page, expected);
  await page.setViewportSize({ width: 900, height: 650 });
  assert.deepEqual(await restored, expected);
  await page.evaluate(() =>
    Object.defineProperty(document, "hidden", { value: true }),
  );
  await assert.rejects(
    settleViewport(page, expected, 250),
    (e) =>
      e.diagnostic.code === "UNSTABLE_VIEWPORT" &&
      e.diagnostic.current === null,
  );
});

test("Manual phone recording keeps the frame visible and stops on clipping", async (t) => {
  const { serveFixture } = await import("../release/serve.mjs");
  const files = await embed(undefined, { manual: true });
  const server = await serveFixture(files, true);
  t.after(server.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  page.setDefaultTimeout(8000);
  await page.goto(server.origin + "/games/device.html");
  await page.fill("[name=device]", "Mobile layout test");
  await page.selectOption("[name=kind]", "emulated");
  await page.selectOption("[name=run]", "smoke");
  await page.tap("form button");
  await page.locator("output").filter({ hasText: "Recording" }).waitFor();
  const game = await page
    .frameLocator("iframe")
    .locator("canvas")
    .boundingBox();
  const stop = await page.locator("#cancel").boundingBox();
  assert.ok(
    game.width > 0 &&
      game.height > 0 &&
      game.x >= 0 &&
      game.x + game.width <= 320,
  );
  assert.ok(
    stop.y >= 0 &&
      stop.y + stop.height <= game.y &&
      game.y + game.height <= 568,
  );
  // Clip the frame without changing the document visibility or the viewport.
  await page.locator("iframe").evaluate((frame) => {
    frame.style.transform = "translateX(25%)";
  });
  await page
    .locator("output")
    .filter({ hasText: "game outside viewport" })
    .waitFor();
  assert.ok(await page.isEnabled("#save"));
  assert.equal(await page.locator("iframe").count(), 0);
  assert.equal(await page.locator("body.recording").count(), 0);
  // On a short landscape screen, leave room for the game instructions as
  // well as the canvas. A second attempt must save a complete manual trace.
  await page.setViewportSize({ width: 568, height: 320 });
  await page.reload();
  await page.fill("[name=device]", "Landscape test");
  await page.selectOption("[name=kind]", "emulated");
  await page.selectOption("[name=run]", "smoke");
  await page.tap("form button");
  await page.locator("output").filter({ hasText: "Recording" }).waitFor();
  const fits = await page
    .frameLocator("iframe")
    .locator("p")
    .evaluate((p) => p.getBoundingClientRect().bottom <= innerHeight);
  assert.ok(fits);
  await page.waitForSelector("#save:enabled");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.tap("#save"),
  ]);
  const trace = JSON.parse(fs.readFileSync(await file.path()));
  assert.deepEqual(trace.fixture, JSON.parse(files["fixture.json"]));
  assert.equal(trace.fixture.layout, "manual");
  assert.equal(analyze(trace).complete, true);
  assert.equal(await page.locator("body.recording").count(), 0);
});

test("Manual and desktop measurement identities cannot mix and old phone traces need a visible rerun", async (t) => {
  const { readReports } = await import("../release/device-report.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-visibility-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = [];
  for (const manual of [true, false]) {
    const site = await embed(undefined, { manual });
    const data = sample(files.length + 1);
    data.fixture = JSON.parse(site["fixture.json"]);
    data.motion = [[1, 100, 110, 17]];
    const file = path.join(dir, files.length + ".json");
    fs.writeFileSync(file, JSON.stringify(data));
    const report = await readReports([file]);
    assert.equal(report.blockers.includes("PHONE_LAYOUT_REQUIRED"), !manual);
    files.push(file);
  }
  await assert.rejects(readReports(files), /FIXTURE_MISMATCH/);
});

test("Desktop calibration remembers resizing and visibility interruptions through the last sample", async (t) => {
  const { watchDisplay } = await import("../cli/remount.mjs");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const event of ["resize", "visibilitychange", "scale"]) {
    const page = await browser.newPage({
      viewport: { width: 1024, height: 720 },
    });
    // Let Chromium deliver the initial emulated viewport resize on about:blank.
    // After the observer is armed, even a transient interruption must fail.
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    const read = await watchDisplay(await page.context().newCDPSession(page));
    assert.deepEqual(await read(0), [1024, 720, 1]);
    await page.evaluate((name) => {
      if (name === "scale")
        Object.defineProperty(window, "devicePixelRatio", { value: 2 });
      else
        (name === "resize" ? window : document).dispatchEvent(new Event(name));
    }, event);
    for (const cycle of [5, 20])
      await assert.rejects(
        read(cycle),
        (e) =>
          e.diagnostic.code === "INTERRUPTED_MEASUREMENT" &&
          e.diagnostic.cycle === cycle,
      );
    await page.close();
  }
});

for (const kind of ["desktop", "phone"])
  test(`Manual ${kind} request logs check cache traffic without claiming browser identity`, async (t) => {
    const { readEvidence } = await import("../release/device-report.mjs");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-cache-log-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const network = path.join(root, "network");
    fs.mkdirSync(network);
    const fixture = JSON.parse(
      (await embed(undefined, { manual: true }))["fixture.json"],
    );
    const paths = [];
    for (const [index, cache] of ["cold", "warm"].entries()) {
      const data = sample(index + 1, cache);
      data.fixture = fixture;
      data.motion = [[1, 100, 110, 17]];
      Object.assign(data.profile, {
        kind,
        network: kind === "phone" ? "other" : "local",
        ua:
          (kind === "phone" ? "iPhone " : "") +
          "Version/26.6.2 Safari/605.1.15",
      });
      const name = cache + ".json";
      paths.push(path.join(root, name));
      fs.writeFileSync(paths.at(-1), JSON.stringify(data));
      if (!index)
        fs.writeFileSync(
          path.join(network, name),
          JSON.stringify({ name, cache, meter: "on", requests: coldRequests }),
        );
    }
    const check = () => readEvidence(paths, root);
    await assert.rejects(check, /MISSING_NETWORK_LOG/);
    const file = path.join(network, "warm.json");
    const write = (patch) =>
      fs.writeFileSync(
        file,
        JSON.stringify({
          name: "warm.json",
          cache: "warm",
          meter: "on",
          requests: [],
          ...patch,
        }),
      );
    write({});
    const { summary, browser } = await check();
    assert.equal(summary.checkedRequestLogs, 2);
    assert.equal(summary.matchedObservations, undefined);
    assert.equal(browser, undefined);
    assert.ok(!summary.blockers.includes("CACHE_OBSERVATION_MISMATCH"));
    write({ requests: coldRequests.slice(0, 1) });
    assert.ok(
      (await check()).summary.blockers.includes("CACHE_OBSERVATION_MISMATCH"),
    );
    for (const patch of [
      { name: "wrong.json" },
      { meter: "off" },
      { cache: "cold" },
    ]) {
      write(patch);
      await assert.rejects(check, /NETWORK_LOG_MISMATCH/);
    }
    fs.unlinkSync(file);
    fs.symlinkSync(paths[1], file);
    await assert.rejects(check, /LINK_DENIED/);
    fs.mkdirSync(path.join(root, "observations"));
    await assert.rejects(check, /INVALID_NETWORK_LOGS/);
  });
