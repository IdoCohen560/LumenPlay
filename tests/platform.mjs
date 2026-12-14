import { frozenFrame } from "../cli/review.mjs";
import { hash } from "../cli/common.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { platformer } from "../dist/platform.js";
import { preview, platform } from "../cli/platform.mjs";
const opts = {
  file: "recipes/bellrise.json",
  routes: "recipes/bellrise-routes.json",
};
const load = (file) => JSON.parse(fs.readFileSync(file));
const level = (rows) => platformer({ speed: 24, jump: 54, rows });
const idle = { direction: 0, jump: false },
  right = { direction: 1, jump: false };
test("Platforms handle low ceilings, one-way ledges, short hops, late and buffered jumps", () => {
  function climb(ledge, hold) {
    const game = level([
      "........",
      "........",
      "........",
      "........",
      ledge,
      ".S....E.",
      "########",
    ]);
    let top = Infinity;
    for (let i = 0; i < 65; i++) {
      game.step({ ...idle, jump: i < hold });
      top = Math.min(top, game.state().y);
    }
    return [top, game.state().y];
  }
  assert.deepEqual(climb("###.....", 50), [5 + 204 / 256, 6]);
  assert.equal(climb("===.....", 50)[1], 4);
  assert.equal(climb("===.....", 1)[1], 6);
  const game = level([
    "........",
    "........",
    "........",
    ".S....E.",
    "##...###",
  ]);
  while (game.state().grounded) game.step(right);
  assert.deepEqual(game.step({ ...right, jump: true }), ["jump"]);
  const buffered = level([
    "........",
    "........",
    "........",
    ".S....E.",
    "########",
  ]);
  buffered.step({ ...idle, jump: true });
  while (buffered.state().dy < 0.15) buffered.step({ ...idle, jump: true });
  buffered.step(idle);
  const events = [];
  for (let i = 0; i < 10; i++)
    events.push(...buffered.step({ ...idle, jump: true }));
  assert.deepEqual(events, ["land", "jump"]);
});
test("Falling retains a collected bell and restores the latest checkpoint", () => {
  const game = level([".........", ".........", ".S*C.!.E.", "#########"]);
  const events = [];
  for (let i = 0; i < 50; i++) {
    const signals = game.step(right);
    events.push(...signals);
    if (signals.includes("fall")) break;
  }
  assert.deepEqual(events, ["bell", "checkpoint", "fall"]);
  assert.equal(game.state().x, 3.5);
  assert.equal(game.state().collected, 1);
  assert.equal(game.hasBell(2, 2), false);
  assert.equal(game.state().falls, 1);
  assert.throws(
    () => game.step({ direction: 3, jump: false }),
    /INVALID_PLATFORM_INPUT/,
  );
});
test("Level and route errors identify broken maps, partial wins and excessive work", () => {
  const recipe = load(opts.file),
    inputs = load(opts.routes);
  assert.deepEqual(
    preview(recipe, inputs, true).map((l) => [
      l.state.collected,
      l.state.falls,
    ]),
    [
      [3, 0],
      [4, 0],
      [5, 0],
    ],
  );
  const short = structuredClone(inputs);
  short.routes[0].length = 1;
  assert.equal(preview(recipe, short)[0].state.won, false);
  assert.throws(
    () => preview(recipe, short, true),
    (e) => e.diagnostic.pointer === "/routes/0" && e.exit === 6,
  );
  short.routes[0] = Array(61).fill({ ...idle, ticks: 300 });
  assert.throws(() => preview(recipe, short), /PLATFORM_TICK_LIMIT/);
  short.routes.pop();
  assert.throws(() => preview(recipe, short), /ROUTE_COUNT/);
  inputs.routes[0].push({ ...idle, ticks: 1 });
  assert.throws(() => preview(recipe, inputs), /AFTER_FINISH/);
  recipe.levels[0].rows[10] = ".".repeat(24);
  assert.throws(() => preview(recipe), /INVALID_PLATFORM_ENDPOINTS/);
  recipe.levels[0].rows[10] = "bad";
  assert.throws(() => preview(recipe), /INVALID_RECIPE/);
  assert.throws(
    () => level(["......", "..C...", "S....E", "######"]),
    /UNSUPPORTED_CHECKPOINT/,
  );
});
test("Platform export replays simultaneous touch and keyboard inputs, restarts, and refuses modified sites", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-platform-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const before = await platform(root, { ...opts, "dry-run": true });
  assert.deepEqual(fs.readdirSync(root), []);
  const built = await platform(root, { ...opts, out: "site" });
  assert.deepEqual(before.levels, built.levels);
  const verify = () => platform(root, { ...opts, build: "site" });
  const result = await verify();
  assert.deepEqual(result.verification, [
    { mode: "keyboard", levels: 3, restart: true },
    { mode: "touch", levels: 3, restart: true },
  ]);
  const script = path.join(root, "site/game.js");
  assert.doesNotMatch(
    fs.readFileSync(script, "utf8"),
    /readGame|window.advance/,
  );
  fs.appendFileSync(script, "throw Error()");
  await assert.rejects(verify(), /BUILD_MISMATCH/);
  await assert.rejects(
    platform(root, { ...opts, out: "../outside" }),
    /INVALID_OUTPUT/,
  );
});

test("Platform planner solves changed layouts and returns portable deterministic inputs", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-platform-plan-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const options = { file: opts.file, solve: true, "dry-run": true };
  const a = await platform(root, options);
  const b = await platform(root, { ...options, timing: true });
  assert.deepEqual(a.inputs, b.inputs);
  assert.notDeepEqual(a.inputs, load(opts.routes));
  assert.deepEqual(a.levels, preview(load(opts.file), a.inputs, true));
  assert.ok(a.levels.every((l) => l.state.won && !l.state.falls));
  assert.ok(a.search.every((s) => s.expanded <= 750 && s.simulated <= 3000000));
  assert.ok(
    b.timing.every(
      (s) =>
        s.passed + s.failed === s.tested &&
        s.late <= s.failed &&
        s.failures.length <= 16,
    ),
  );
  assert.deepEqual(fs.readdirSync(root), []);
  const file = path.join(root, "mirrored.json");
  const mirrored = load(opts.file);
  for (const l of mirrored.levels) {
    l.rows = l.rows.map((row) => [...row].reverse().join(""));
    l.speed = 26;
  }
  fs.writeFileSync(file, JSON.stringify(mirrored));
  const changed = await platform(root, { ...options, file });
  assert.deepEqual(changed.levels, preview(mirrored, changed.inputs, true));
  assert.notDeepEqual(changed.inputs, a.inputs);
  const pinned = path.join(root, "pinned.json");
  fs.writeFileSync(pinned, JSON.stringify(changed.inputs));
  const replay = await platform(root, {
    file,
    routes: pinned,
    "dry-run": true,
  });
  assert.deepEqual(replay.levels, changed.levels);
  await assert.rejects(
    platform(root, { ...options, routes: pinned }),
    /INVALID_ROUTE_OPTIONS/,
  );
  await assert.rejects(
    platform(root, { file, timing: true }),
    /INVALID_ROUTE_OPTIONS/,
  );
});
test("Search failure includes a replayable partial path and never writes a site", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-platform-block-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const recipe = load(opts.file);
  recipe.levels.length = 1;
  const map = recipe.levels[0];
  map.rows = map.rows.map((row) => row.slice(0, 10) + "#" + row.slice(11));
  const file = path.join(root, "blocked.json");
  fs.writeFileSync(file, JSON.stringify(recipe));
  await assert.rejects(
    platform(root, { file, solve: true, out: "site" }),
    (error) => {
      const d = error.diagnostic;
      assert.equal(error.exit, 6);
      assert.equal(d.code, "PLATFORM_SEARCH_INCOMPLETE");
      assert.equal(d.pointer, "/levels/0");
      assert.ok(d.targets.length > 0 && d.simulated <= 3000000);
      const [partial] = preview(recipe, {
        schemaVersion: 1,
        routes: [d.partial],
      });
      assert.deepEqual(partial.state, d.closest);
      assert.ok(!partial.state.won);
      return true;
    },
  );
  assert.deepEqual(fs.readdirSync(root), ["blocked.json"]);
});
test("Timing probes move one boundary, report late finishes and keep the baseline intact", async () => {
  const result = await platform(".", {
    ...opts,
    timing: true,
    "dry-run": true,
  });
  for (const [index, report] of result.timing.entries()) {
    assert.equal(report.failed, 2);
    assert.equal(report.late, 2);
    assert.deepEqual(
      report.failures.map((f) => f.extra),
      [1, 2],
    );
    assert.ok(report.skipped > 0);
    const first = report.failures[0];
    const boundary = Number(first.pointer.split("/").pop());
    const inputs = load(opts.routes);
    inputs.routes[index][boundary - 1].ticks += first.shift;
    inputs.routes[index][boundary].ticks -= first.shift;
    const end = preview(load(opts.file), inputs)[index];
    assert.equal(end.state.won, false);
    assert.equal(end.ticks, result.levels[index].ticks);
    inputs.routes[index].at(-1).ticks += first.extra;
    assert.ok(preview(load(opts.file), inputs, true)[index].state.won);
  }
  assert.deepEqual(
    result.levels,
    preview(load(opts.file), load(opts.routes), true),
  );
});

test("Platform review compares exact viewport and canvas frames without following manifest paths", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-shots-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  await platform(root, { ...opts, out: "site" });
  const settings = {
    ...opts,
    build: "site",
    capture: "recipes/bellrise-shots.json",
    out: "review",
  };
  const spec = path.join(root, "shots.json");
  for (const [at, code] of [
    ["fall", "SHOT_UNREACHABLE"],
    ["0", "DUPLICATE_SHOT"],
    ["99999", "SHOT_UNREACHABLE"],
    ["../x", "INVALID_RECIPE"],
  ]) {
    fs.writeFileSync(
      spec,
      JSON.stringify({
        schemaVersion: 1,
        shots: [
          { level: 1, at: "0" },
          { level: 1, at },
        ],
      }),
    );
    await assert.rejects(
      platform(root, { ...settings, capture: spec }),
      new RegExp(code),
    );
  }
  await assert.rejects(
    platform(root, { ...settings, out: "../x" }),
    /INVALID_CAPTURE_OUTPUT/,
  );
  assert.ok(!fs.existsSync(path.join(root, "review")));
  const response = { artifacts: [] };
  const { capture } = await platform(root, settings, response);
  assert.equal(response.artifacts.length, 11);
  assert.equal(capture.frames.length, 10);
  for (const [i, frame] of capture.frames.entries()) {
    const data = fs.readFileSync(path.join(root, "review", frame.file));
    assert.equal(data.readUInt32BE(16), frame.viewport.width);
    assert.equal(data.readUInt32BE(20), frame.viewport.height);
    if (i >= 5) assert.deepEqual(frame.state, capture.frames[i - 5].state);
  }
  assert.equal(capture.frames[4].state.won, true);
  await assert.rejects(platform(root, settings), /DESTINATION_EXISTS/);
  const baseline = path.join(root, "review", "manifest.json");
  const repeat = await platform(root, { ...settings, out: "repeat", baseline });
  assert.equal(repeat.capture.compared, true);
  const old = load(baseline);
  old.frames[0].file = "../../missing";
  old.frames[0].png = "sha256:" + "0".repeat(64);
  fs.writeFileSync(spec, JSON.stringify(old));
  await assert.rejects(
    platform(root, { ...settings, out: "diff", baseline: spec }),
    (e) => {
      assert.equal(e.exit, 6);
      assert.deepEqual(e.diagnostic.changes, [
        {
          level: 1,
          tick: 0,
          mode: "keyboard",
          viewportChanged: true,
          canvasChanged: false,
        },
      ]);
      return true;
    },
  );
  assert.ok(fs.existsSync(path.join(root, "diff", "manifest.json")));
  old.frames[0].tick = 4;
  fs.writeFileSync(spec, JSON.stringify(old));
  await assert.rejects(
    platform(root, { ...settings, out: "invalid", baseline: spec }),
    /INCOMPATIBLE_BASELINE/,
  );
  assert.ok(!fs.existsSync(path.join(root, "invalid")));
});

test("Soundtrack checks live playback and renders an audible 60 Hz cue sheet using the player", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-audio-review-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  await platform(root, { ...opts, out: "site" });
  const args = { ...opts, build: "site", soundtrack: true, out: "sound" };
  await assert.rejects(
    platform(root, { ...args, build: undefined }),
    /INVALID_CAPTURE_OPTIONS/,
  );
  const result = await platform(root, args);
  const { audio } = result.capture;
  assert.deepEqual(
    audio.playback.map((p) => p.mode),
    ["keyboard", "touch"],
  );
  for (const run of audio.playback)
    assert.ok(
      run.unlock && run.mute && run.suspend && run.resume && run.unmute,
    );
  assert.equal(audio.tracks.length, 3);
  for (const [i, track] of audio.tracks.entries()) {
    const { ticks, cues } = load(path.join(root, "sound", track.sheet));
    const wav = fs.readFileSync(path.join(root, "sound", track.file));
    assert.equal(wav.readUInt32LE(24), 24000);
    assert.equal(ticks, result.levels[i].ticks);
    assert.equal(wav.length, 44 + 800 * (ticks + 60));
    assert.ok(track.peak > 0.05 && track.peak < 1 && track.music > 0);
    assert.equal(cues.at(-1).signal, "finish");
    assert.equal(cues.at(-1).tick, ticks);
    assert.equal(
      cues.filter((c) => c.signal === "bell").length,
      result.levels[i].bells,
    );
    // Check the recorded finish pitch, independently of the cue log.
    let sin = 0,
      cos = 0;
    for (let n = 0; n < 1200; n++) {
      const sample = wav.readInt16LE(44 + ticks * 800 + n * 2) / 32767;
      const angle = (2 * Math.PI * 1046 * n) / 24000;
      sin += sample * Math.sin(angle);
      cos += sample * Math.cos(angle);
    }
    assert.ok(Math.hypot(sin, cos) / 1200 > 0.015);
  }
  const baseline = path.join(root, "sound", "manifest.json");
  const sampleFile = path.join(root, "sound", "level-2.wav");
  const old = load(baseline);
  const wav = fs.readFileSync(sampleFile);
  const changeSample = (n) => {
    wav.writeInt16LE(n, 44);
    fs.writeFileSync(sampleFile, wav);
    old.audio.tracks[1].hash = hash(wav);
    fs.writeFileSync(baseline, JSON.stringify(old));
  };
  changeSample(1);
  const again = await platform(root, { ...args, out: "again", baseline });
  assert.equal(again.capture.compared, true);
  changeSample(3);
  old.audio.tracks[1].cueHash = "sha256:" + "0".repeat(64);
  old.audio.tracks[1].file = "../../outside.wav";
  const changed = path.join(root, "sound", "changed.json");
  fs.writeFileSync(changed, JSON.stringify(old));
  await assert.rejects(
    platform(root, { ...args, out: "diff", baseline: changed }),
    (e) => {
      assert.equal(e.diagnostic.code, "PLATFORM_AUDIO_MISMATCH");
      assert.deepEqual(e.diagnostic.tracks, [
        { level: 2, wavChanged: true, cuesChanged: true, maxDelta: 3 },
      ]);
      return true;
    },
  );
  assert.ok(fs.existsSync(path.join(root, "diff", "level-2.wav")));
  fs.writeFileSync(sampleFile, "corrupt");
  await assert.rejects(
    platform(root, { ...args, out: "broken", baseline }),
    /INCOMPATIBLE_BASELINE/,
  );
  assert.ok(!fs.existsSync(path.join(root, "broken")));
});

test("Platform checkpoints restore grounded progress and reject corrupt snapshots atomically", () => {
  const rows = [".........", ".........", ".S*C.!.E.", "#########"];
  const game = level(rows);
  for (let i = 0; i < 55 && !game.state().falls; i++) game.step(right);
  const snap = game.saveCheckpoint();
  assert.deepEqual(snap, {
    version: 1,
    checkpoint: 21,
    collected: [20],
    falls: 1,
  });
  const resumed = level(rows);
  resumed.step({ ...right, jump: true });
  resumed.restoreCheckpoint(snap);
  assert.deepEqual(resumed.state(), game.state());
  assert.equal(resumed.hasBell(2, 2), false);
  assert.ok(resumed.step({ ...idle, jump: true }).includes("jump"));
  const before = resumed.state();
  for (const bad of [
    null,
    { ...snap, checkpoint: 23 },
    { ...snap, checkpoint: -1 },
    { ...snap, collected: [20, 20] },
    { ...snap, collected: [22] },
    { ...snap, collected: Array(1) },
    { ...snap, falls: -1 },
    { ...snap, falls: 1.5 },
    { ...snap, version: 2 },
  ]) {
    assert.throws(
      () => resumed.restoreCheckpoint(bad),
      /INVALID_PLATFORM_CHECKPOINT/,
    );
    assert.deepEqual(resumed.state(), before);
  }
  resumed.restoreCheckpoint(level(rows).saveCheckpoint());
  assert.equal(resumed.hasBell(2, 2), true);
});
test("Platform exports opt into local saves and verify checkpoint, retry and level progression", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-resume-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const recipe = load(opts.file),
    file = path.join(root, "level.json");
  const write = () => fs.writeFileSync(file, JSON.stringify(recipe));
  recipe.saveSlot = "hills";
  write();
  const args = { ...opts, file };
  const built = await platform(root, { ...args, out: "site" });
  const verified = await platform(root, { ...args, build: "site" });
  assert.equal(built.progress.slot, "hills");
  assert.equal(verified.progress.digest, built.progress.digest);
  assert.deepEqual(
    verified.progress.checked.map((c) => [c.tick, c.bells, c.nextStage]),
    [
      [127, 1, 1],
      [205, 2, 2],
      [194, 2, 0],
    ],
  );
  assert.deepEqual(verified.progress.checked[0], {
    stage: 0,
    tick: 127,
    bells: 1,
    checkpoint: true,
    retry: true,
    nextStage: 1,
  });
  recipe.title = "New title";
  recipe.levels[0].name = "New chapter";
  write();
  const plan = () => platform(root, { file, "dry-run": true });
  assert.equal((await plan()).progress.digest, built.progress.digest);
  recipe.levels[0].jump++;
  write();
  assert.notEqual((await plan()).progress.digest, built.progress.digest);
  recipe.saveSlot = "../escape";
  write();
  await assert.rejects(plan(), /INVALID_RECIPE/);
});

test("Frozen screenshots require consecutive identical frames and bound retries", async () => {
  const shots = ["old", "new", "new"];
  const page = { screenshot: async () => Buffer.from(shots.shift()) };
  assert.equal((await frozenFrame(page, {})).toString(), "new");
  assert.equal(shots.length, 0);
  shots.push("a", "b", "a", "b", "a");
  await assert.rejects(frozenFrame(page, {}), /UNSTABLE_VIEWPORT/);
  assert.equal(shots.length, 0);
});
