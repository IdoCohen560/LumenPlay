import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const cli = fileURLToPath(new URL("../cli/lumen.mjs", import.meta.url));
function run(cwd, args, exit = 0, env = {}, input) {
  const r = spawnSync(process.execPath, [cli, ...args, "--json"], {
    cwd,
    input,
    encoding: "utf8",
    timeout: 35000,
    env: { ...process.env, ...env },
  });
  assert.equal(r.status, exit, r.stdout + r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.protocolVersion, 1);
  assert.equal(out.ok, exit === 0);
  return out;
}
function dir(t) {
  const root = mkdtempSync(join(tmpdir(), "lumen test "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
test("CLI01 discovery is read only and failures are machine readable", (t) => {
  const root = dir(t);
  for (const cmd of ["version", "capabilities", "help", "doctor"])
    run(root, [cmd]);
  run(root, ["help", "--bad"], 2);
  const d = run(root, ["doctor"], 5, {
    PLAYWRIGHT_BROWSERS_PATH: join(root, "missing"),
  });
  assert.match(d.diagnostics[0].remedy, /playwright/);
  assert.deepEqual(readdirSync(root), []);
});
function fixture(t) {
  const root = dir(t);
  const dest = join(root, "Fruit Run");
  const init = run(root, [
    "init",
    dest,
    "--template",
    "collect",
    "--seed",
    "42",
  ]);
  const patch = join(root, "change.json");
  writeFileSync(
    patch,
    JSON.stringify({
      schemaVersion: 1,
      baseRevision: init.revision,
      document: "rules",
      operations: [{ op: "replace", path: "/winCount", value: 3 }],
    }),
  );
  return { root, dest, init, patch };
}
test("CLI02–04 accepts preview and retry, rejects stale writes and undo", (t) => {
  const { root, dest, init, patch } = fixture(t);
  run(root, ["init", dest], 3);
  const args = ["edit", "--file", patch, "--request-id", "try1"];
  const preview = run(dest, [...args, "--dry-run"]);
  assert.equal(preview.revision, init.revision);
  assert.ok(!readdirSync(dest).includes(".lumen"));
  const edited = run(dest, args);
  assert.equal(edited.revision, preview.result.nextRevision);
  assert.ok(run(dest, args).result.replayed);
  run(dest, ["edit", "--file", patch], 3);
  assert.equal(run(dest, ["inspect", "rules"]).result.winCount, 3);
  assert.equal(
    run(dest, ["undo", "--revision", edited.revision]).revision,
    init.revision,
  );
  run(dest, ["edit", "--file", patch]);
  writeFileSync(join(dest, "rules.json"), '{"winCount":7,"speed":300}');
  run(dest, ["undo", "--revision", edited.revision], 3);
  assert.equal(run(dest, ["inspect", "rules"]).result.winCount, 7);
});
test("SEC01 rejects dangerous and malformed inputs without executing them", (t) => {
  const { root, dest } = fixture(t);
  const file = join(dest, "rules.json");
  for (const [input, exit] of [
    ["{", 2],
    ['{"winCount":1,"win\\u0043ount":2,"speed":300}', 2],
    ['{"__proto__":1}', 4],
    ["[".repeat(14) + "0" + "]".repeat(14), 4],
    ["x".repeat(65537), 4],
  ]) {
    writeFileSync(file, input);
    run(dest, ["validate"], exit);
  }
  rmSync(file);
  symlinkSync(join(root, "private"), file);
  run(dest, ["validate"], 4);
  symlinkSync(dest, join(root, "alias"));
  run(root, ["init", join(root, "alias", "new")], 4);
  run(root, ["inspect", "--project", join(root, "alias")], 4);
});
test("CLI05/06 repair, keyboard and touch win, repeatable nested export, tamper detection", (t) => {
  const { dest, patch } = fixture(t);
  const file = join(dest, "rules.json");
  writeFileSync(file, '{"winCount":0,"speed":300}');
  const broken = run(dest, ["validate"], 2);
  assert.equal(broken.diagnostics[0].pointer, "/winCount");
  const change = JSON.parse(readFileSync(patch));
  change.baseRevision = broken.revision;
  writeFileSync(patch, JSON.stringify(change));
  run(dest, ["edit", "--file", patch]);
  writeFileSync(join(dest, ".env"), "SECRET");
  run(dest, ["build", "--out", "../escape"], 4);
  const builds = ["one", "two"].map((name) =>
    run(dest, ["build", "--base", "/play/", "--out", name]),
  );
  assert.equal(builds[0].result.manifestHash, builds[1].result.manifestHash);
  assert.ok(!readdirSync(join(dest, "one")).includes(".env"));
  const play = run(dest, ["play", "--capture", "win"]);
  assert.equal(play.artifacts.length, 1);
  const repeated = run(dest, ["play", "--capture", "win"]);
  assert.deepEqual(repeated.artifacts, play.artifacts);
  const verified = run(dest, ["verify", "--build", "one"]);
  assert.deepEqual(verified.result.runs, play.result.runs);
  assert.equal(verified.result.base, "/play/");
  const profile = run(dest, ["profile"]);
  assert.equal(profile.result.frames, 120);
  const trace = profile.artifacts[0].path;
  const report = JSON.parse(readFileSync(join(dest, trace)));
  assert.equal(report.samples.length, 120);
  assert.equal(
    run(dest, ["profile", "--baseline", trace]).result.comparison
      .baselineRevision,
    profile.revision,
  );
  report.profile.width += 1;
  writeFileSync(join(dest, "different.json"), JSON.stringify(report));
  assert.equal(
    run(dest, ["profile", "--baseline", "different.json"], 3).diagnostics[0]
      .code,
    "PROFILE_MISMATCH",
  );
  assert.ok(profile.result.frameMs.p95 > 0);
  writeFileSync(join(dest, "one", "game.js"), "throw Error()");
  run(dest, ["verify", "--build", "one"], 6);
  writeFileSync(join(dest, "game.js"), "throw Error()");
  run(dest, ["play"], 4);
  run(dest, ["build"], 4);
});
test("writer lock, local project boundaries and command errors", (t) => {
  const { root, dest, patch } = fixture(t);
  run(root, ["init", "../unintended", "--project", dest], 4);
  run(root, ["init", "Another", "--project", root, "--seed", "invalid"], 2);
  run(dest, ["profile", "--case", "collect-three"], 2);
  run(dest, ["edit", "--file", patch]);
  const lock = join(dest, ".lumen", "writer.lock");
  writeFileSync(lock, "busy");
  assert.equal(
    run(dest, ["edit", "--file", patch], 3).diagnostics[0].code,
    "WRITER_BUSY",
  );
  assert.equal(readFileSync(lock, "utf8"), "busy");
});
test("CLI04 recover the previous or new undo record after process death", (t) => {
  for (const stop of ["pending.json", "rules.json", "last.json"]) {
    const { root, dest, patch, init } = fixture(t);
    const first = run(dest, ["edit", "--file", patch]);
    const next = JSON.parse(readFileSync(patch));
    next.baseRevision = first.revision;
    next.operations[0].value = 8;
    writeFileSync(patch, JSON.stringify(next));
    const hook = join(root, "terminate.cjs");
    writeFileSync(
      hook,
      `const fs=require('node:fs'), rename=fs.renameSync;
    fs.renameSync=function(a,b){rename(a,b);if(require('node:path').basename(b)===process.env.STOP)process.exit(83)}`,
    );
    const died = spawnSync(
      process.execPath,
      ["--require", hook, cli, "edit", "--file", patch],
      { cwd: dest, env: { ...process.env, STOP: stop } },
    );
    assert.equal(died.status, 83);
    const observed = run(dest, ["inspect"]);
    const args = ["recover", "--revision", observed.revision];
    assert.equal(run(dest, [...args, "--dry-run"]).result.dryRun, true);
    run(dest, args);
    const previous = run(dest, ["undo", "--revision", observed.revision]);
    assert.equal(
      previous.revision,
      stop === "pending.json" ? init.revision : first.revision,
    );
  }
});
test("CLI05 browser timeout cleans up and allows another run", (t) => {
  const { dest, patch } = fixture(t);
  run(dest, ["edit", "--file", patch]);
  const failure = run(dest, ["play", "--timeout-ms", "1"], 6);
  assert.equal(failure.diagnostics[0].reason, "timeout");
  assert.equal(run(dest, ["play"]).result.restart, true);
});
test("SEC01 hostile manifest and hook files stay inert and credentials are omitted", (t) => {
  const { dest } = fixture(t);
  const file = join(dest, "game.json");
  const game = JSON.parse(readFileSync(file));
  writeFileSync(
    file,
    JSON.stringify({
      ...game,
      hook: "https://untrusted.invalid/private?token=SAMPLE_SECRET",
    }),
  );
  for (const cmd of ["inspect", "validate", "play", "build"]) {
    const result = run(dest, [cmd], 2);
    assert.equal(result.diagnostics[0].code, "INVALID_FIELDS");
    assert.ok(!JSON.stringify(result).includes("SAMPLE_SECRET"));
  }
  const marker = join(dest, "triggered");
  writeFileSync(file, JSON.stringify(game));
  writeFileSync(
    join(dest, "game.js"),
    "import fs from 'node:fs';fs.writeFileSync('triggered','bad')",
  );
  run(dest, ["inspect"]);
  run(dest, ["play"], 4);
  assert.throws(() => readFileSync(marker), { code: "ENOENT" });
});
test("Prism scenes can be inspected, changed, solved, exported and replayed", (t) => {
  const root = dir(t);
  run(root, ["init", "Prism", "--template", "prism"]);
  const dest = join(root, "Prism");
  const { revision, result } = run(dest, ["inspect", "scene"]);
  assert.equal(run(dest, ["solve"]).result.actions.length, 22);
  const entities = result.entities;
  const player = entities.find((e) => e.id === "player0");
  const file = join(root, "layout.json");
  function move(x, y) {
    player.transform = [1, 0, 0, 1, x, y];
    writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 1,
        baseRevision: revision,
        document: "scene",
        operations: [{ op: "replace", path: "/entities", value: entities }],
      }),
    );
  }
  move(0, 0);
  assert.equal(
    run(dest, ["edit", "--file", file], 2).diagnostics[0].code,
    "INVALID_TILE_LAYOUT",
  );
  move(1, 2);
  const preview = run(dest, ["edit", "--file", file, "--dry-run"]);
  const applied = run(dest, ["edit", "--file", file]);
  assert.equal(preview.result.nextRevision, applied.revision);
  assert.equal(run(dest, ["solve"]).result.actions.length, 21);
  run(dest, ["build", "--base", "/demo/"]);
  const replay = run(dest, ["verify", "--case", "solve"]);
  assert.equal(replay.result.moves, 21);
  assert.deepEqual(replay.result.locales, ["en", "es"]);
  assert.equal(replay.result.remapped, true);
  assert.equal(replay.result.resumedAt, 10);
  assert.deepEqual(replay.result.modes, ["keyboard", "touch"]);
  assert.equal(
    run(dest, ["undo", "--revision", applied.revision]).revision,
    revision,
  );
});

test("SEC01 text and asset readers open the inspected path and reject replacement before read", async (t) => {
  const fs = (await import("node:fs")).default;
  const { read } = await import("../cli/common.mjs");
  const { binary } = await import("../cli/assets.mjs");
  const root = dir(t);
  const input = join(root, "input");
  writeFileSync(input, "ok");
  const alias = join(root, "missing") + "/../input";
  assert.equal(read(alias, "example"), "ok");
  assert.equal(binary(alias, 2).toString(), "ok");
  const open = fs.openSync;
  let replaced = 0;
  t.mock.method(fs, "openSync", (file, ...args) => {
    if (file === input)
      fs.renameSync(join(root, "replacement" + replaced++), input);
    return open(file, ...args);
  });
  for (const i of [0, 1]) writeFileSync(join(root, "replacement" + i), "xx");
  assert.throws(() => read(input, "example"), /FILE_CHANGED/);
  assert.throws(() => binary(input, 2), /ASSET_CHANGED/);
  assert.equal(replaced, 2);
});

test("CLI04 failed flush leaves no writer lock, partial file or abandoned temporary and permits retry", async (t) => {
  const fs = (await import("node:fs")).default;
  const { atomic, writeNew } = await import("../cli/common.mjs");
  const { writeLocked } = await import("../cli/transactions.mjs");
  const root = dir(t),
    file = join(root, "original");
  writeFileSync(file, "keep");
  const flush = t.mock.method(fs, "fsyncSync", () => {
    throw Object.assign(new Error("flush failed"), { code: "EIO" });
  });
  assert.throws(
    () => writeLocked(root, () => assert.fail("unexpected write")),
    { code: "EIO" },
  );
  assert.throws(() => atomic(file, "replace"), { code: "EIO" });
  assert.throws(() => writeNew(join(root, "partial"), "bytes"), {
    code: "EIO",
  });
  assert.throws(() => writeNew(file, "replace"), { code: "EEXIST" });
  assert.deepEqual(readdirSync(root), ["original"]);
  assert.equal(readFileSync(file, "utf8"), "keep");
  flush.mock.restore();
  writeLocked(root, () => atomic(file, "retry"));
  assert.equal(readFileSync(file, "utf8"), "retry");
  assert.deepEqual(readdirSync(root), ["original"]);
});

test("Installed examples copy only reviewed authoring inputs and never replace edits", (t) => {
  const root = dir(t);
  const preview = run(root, ["examples", "--dry-run"]).result;
  assert.deepEqual(readdirSync(root), []);
  const { entries } = run(root, ["examples"]).result;
  assert.deepEqual(entries, preview.entries);
  assert.deepEqual(
    entries.map((e) => e.name),
    JSON.parse(readFileSync("release/source.json"))
      .filter((p) => p.startsWith("recipes/"))
      .map((p) => p.slice(8)),
  );
  for (const { name } of entries)
    assert.deepEqual(
      readFileSync(join(root, "recipes", name)),
      readFileSync(join("recipes", name)),
    );
  const file = join(root, "recipes", "post.json");
  writeFileSync(file, "edited");
  run(root, ["examples"], 3);
  assert.equal(readFileSync(file, "utf8"), "edited");
  run(root, ["examples", "--out", "../escape"], 4);
});

test("CLI05/06 follow authored collection goals while explicit cases remain independent", (t) => {
  const { dest } = fixture(t);
  const defaults = run(dest, ["play"]).result;
  assert.equal(defaults.case, "collect-5");
  assert.equal(defaults.winCount, 5);
  run(dest, ["build", "--base", "/games/fruit/"]);
  assert.deepEqual(
    run(dest, ["verify", "--case", "collect-5"]).result.runs,
    defaults.runs,
  );
  for (const name of ["collect-three", "collect-3", "collect-7"]) {
    const mismatch = run(dest, ["verify", "--case", name], 6).diagnostics[0];
    assert.equal(mismatch.code, "CASE_WIN_TARGET");
    assert.equal(mismatch.expected, name === "collect-7" ? 7 : 3);
    assert.equal(mismatch.actual, 5);
  }
  for (const name of [
    "collect-0",
    "collect-01",
    "collect-101",
    "collect-1.5",
    "solve",
  ]) {
    assert.equal(
      run(dest, ["play", "--case", name], 2).diagnostics[0].code,
      "UNKNOWN_CASE",
    );
  }
  for (const [winCount, speed] of [
    [1, 50],
    [100, 600],
  ]) {
    writeFileSync(
      join(dest, "rules.json"),
      JSON.stringify({ winCount, speed }),
    );
    const { result, artifacts } = run(dest, [
      "play",
      "--case",
      "collect-" + winCount,
      "--capture",
      "win",
    ]);
    assert.equal(result.restart, true);
    assert.equal(artifacts.length, 1);
    assert.deepEqual(
      result.runs.map((r) => r.mode),
      ["keyboard", "touch"],
    );
    for (const { pickups } of result.runs) {
      assert.equal(pickups.length, winCount);
      for (const [i, pickup] of pickups.entries()) {
        assert.equal(pickup.score, i + 1);
        assert.equal(pickup.won, i + 1 === winCount);
        if (i) assert.ok(pickup.tick > pickups[i - 1].tick);
      }
    }
  }
});

test("Replay uses the same checkpoints on source and checked export, reports first divergence and refuses tampered code", (t) => {
  const { root, dest } = fixture(t);
  const replay = join(root, "replay.json");
  const spec = JSON.parse(readFileSync("recipes/collect-replay.json"));
  const save = () => writeFileSync(replay, JSON.stringify(spec));
  save();
  const args = ["replay", "--file", replay];
  const preview = run(dest, [...args, "--dry-run"], 0, {
    PLAYWRIGHT_BROWSERS_PATH: join(root, "none"),
  });
  assert.equal(preview.result.ticks, 239);
  assert.equal(
    run(root, ["schema", "replay"]).result.properties.steps.maxItems,
    256,
  );
  const source = run(dest, [...args, "--capture", "final"]);
  assert.equal(source.artifacts.length, 1);
  assert.equal(source.result.hash, preview.result.hash);
  assert.deepEqual(
    source.result.checkpoints.map((c) => c.tick),
    [113, 114, 119, 239],
  );
  run(dest, ["build", "--base", "/games/"]);
  const exported = run(dest, [...args, "--build", "build"]);
  assert.equal(exported.result.base, "/games/");
  assert.deepEqual(exported.result.checkpoints, source.result.checkpoints);
  spec.steps[0].playerBounds = [0, 0, 100, 100];
  save();
  const outside = run(dest, args, 6).diagnostics[0];
  assert.equal(outside.pointer, "/steps/0");
  assert.deepEqual(outside.actual.player, [621, 216]);
  delete spec.steps[0].playerBounds;
  spec.steps[1].count = 0;
  spec.steps[2].count = 0;
  save();
  const failure = run(dest, args, 6).diagnostics[0];
  assert.equal(failure.code, "REPLAY_DIVERGENCE");
  assert.equal(failure.pointer, "/steps/1");
  assert.equal(failure.actual.count, 1);
  spec.steps = [{ action: "restart", count: 0, won: false }];
  save();
  assert.equal(
    run(dest, args, 6).diagnostics[0].code,
    "REPLAY_ACTION_UNAVAILABLE",
  );
  writeFileSync(join(dest, "rules.json"), '{"speed":300,"winCount":1}');
  spec.steps.unshift({
    action: "tap",
    point: [649, 209],
    ticks: 120,
    count: 1,
    won: true,
  });
  save();
  assert.equal(run(dest, args).result.checkpoints[1].count, 0);
  writeFileSync(join(dest, "game.js"), "throw Error()");
  assert.equal(
    run(dest, [...args, "--dry-run"], 4).diagnostics[0].code,
    "UNREVIEWED_SOURCE",
  );
});
test("Prism author replay supports touch, keyboard, undo and restart, enforces input budgets and template restrictions", (t) => {
  const root = dir(t);
  run(root, ["init", "Prism", "--template", "prism"]);
  const dest = join(root, "Prism");
  const path = join(root, "inputs.json");
  const spec = JSON.parse(readFileSync("recipes/prism-replay.json"));
  writeFileSync(path, JSON.stringify(spec));
  const args = ["replay", "--file", path];
  assert.deepEqual(
    run(dest, args).result.checkpoints.map((c) => c.count),
    [1, 2, 1, 0],
  );
  const invalid = [
    { action: "wait" },
    { action: "tapLeft", ticks: 1 },
    { action: "tapUp", script: "unreviewed" },
    { action: "custom()" },
  ];
  for (const step of invalid) {
    writeFileSync(
      path,
      JSON.stringify({ ...spec, steps: [{ ...step, count: 0, won: false }] }),
    );
    run(dest, [...args, "--dry-run"], 2);
  }
  run(root, ["init", "Collect"]);
  const target = join(root, "Collect");
  writeFileSync(path, JSON.stringify(spec));
  assert.equal(
    run(target, args, 2).diagnostics[0].code,
    "REPLAY_TEMPLATE_MISMATCH",
  );
  const steps = Array(16).fill({
    action: "wait",
    ticks: 1200,
    count: 0,
    won: false,
  });
  writeFileSync(path, JSON.stringify({ ...spec, template: "collect", steps }));
  assert.equal(run(target, args, 2).diagnostics[0].code, "REPLAY_TICK_LIMIT");
});

test("CLI01 capability discovery describes command inputs without executing configured tools", (t) => {
  const root = dir(t);
  const marker = join(root, "called");
  const provider = join(root, "private-tool");
  writeFileSync(provider, '#!/bin/sh\ntouch "' + marker + '"\nexit 1\n', {
    mode: 0o700,
  });
  const env = {
    LUMEN_FFMPEG: provider,
    LUMEN_ESPEAK: root,
    PLAYWRIGHT_BROWSERS_PATH: join(root, "absent"),
  };
  const c = run(root, ["capabilities"], 0, env).result;
  assert.equal(c.tools.flite.status, "present");
  assert.equal(c.tools["espeak-ng"].status, "missing");
  assert.equal(c.tools.chromium.status, "missing");
  assert.equal(c.tools.chromium.checked, false);
  assert.ok(!JSON.stringify(c).includes(root));
  assert.deepEqual(readdirSync(root), ["private-tool"]);
  assert.equal(c.optionTypes["dry-run"], "boolean");
  assert.equal(c.optionTypes.project, "string");
  assert.deepEqual(Object.keys(c.syntax), Object.keys(c.commands));
  for (const [name, syntax] of Object.entries(c.syntax)) {
    for (const key of syntax.flags) {
      assert.ok(["string", "boolean"].includes(c.optionTypes[key]));
      assert.ok(c.commands[name].includes("--" + key));
    }
  }
  assert.ok(c.syntax.schema.choices.includes("source-batch"));
  assert.ok(c.syntax.handoff.choices.includes("rebuild"));
  assert.equal(c.syntax.init.argument, "directory");
  assert.equal(c.syntax.init.required, true);
  assert.equal(
    run(root, ["doctor", "--probe", "other"], 2).diagnostics[0].code,
    "UNKNOWN_PROBE",
  );
  for (const name of ["chromium", "espeak-ng"]) {
    const failed = run(root, c.tools[name].probe.split(" "), 5, env);
    assert.equal(failed.diagnostics[0].tool, name);
    assert.ok(failed.diagnostics[0].remedy);
    assert.ok(!JSON.stringify(failed).includes(root));
  }
  assert.deepEqual(readdirSync(root), ["private-tool"]);
  if (process.platform === "linux") {
    const failed = run(root, ["doctor", "--probe", "flite"], 5, env);
    assert.equal(failed.diagnostics[0].code, "PROBE_FAILED");
    assert.ok(!JSON.stringify(failed).includes(root));
    assert.deepEqual(readdirSync(root).sort(), ["called", "private-tool"]);
  }
});
test("CLI01 browser probes launch a blank local page and check actual canvas pixels", (t) => {
  const root = dir(t);
  for (const probe of ["chromium", "webgl2"]) {
    const result = run(root, ["doctor", "--probe", probe]).result;
    assert.equal(result.tool, probe);
    assert.ok(result.checked && result.browser && result.pixels);
    assert.equal(result.webAudio, "running-then-closed");
  }
  assert.deepEqual(readdirSync(root), []);
});

test("CLI01 reject incompatible protocol versions before a project write", (t) => {
  const root = dir(t);
  const request = ["init", "Orchard", "--template", "collect", "--protocol"];
  for (const major of ["0", "2", "1.1", "01"]) {
    const error = run(root, [...request, major], 2).diagnostics[0];
    assert.equal(error.code, "UNSUPPORTED_PROTOCOL");
    assert.deepEqual(error.supported, [1]);
    assert.ok(error.remedy);
  }
  assert.deepEqual(readdirSync(root), []);
  for (const extra of [
    ["2", "--protocol=1"],
    ["1", "--project", "other", "--project=."],
  ]) {
    const d = run(root, [...request, ...extra], 2).diagnostics[0];
    assert.equal(d.code, "DUPLICATE_OPTION");
    assert.ok(d.remedy);
    assert.deepEqual(readdirSync(root), []);
  }
  assert.equal(run(root, [...request, "1"]).result.game.template, "collect");
});

test("CLI04 pipe one bounded edit without a patch file and preserve revision checks", (t) => {
  const root = dir(t);
  const init = run(root, ["init", "Garden"]);
  const cwd = join(root, "Garden");
  const caps = run(cwd, ["capabilities"]).result;
  assert.ok(caps.syntax.edit.flags.includes("stdin"));
  assert.equal(caps.optionTypes.stdin, "boolean");
  const patch = JSON.stringify({
    schemaVersion: 1,
    document: "rules",
    baseRevision: init.revision,
    operations: [{ op: "replace", path: "/winCount", value: 7 }],
  });
  const pipe = (input, args = [], exit = 0) =>
    run(cwd, ["edit", "--stdin", ...args], exit, {}, input);
  const before = readdirSync(cwd);
  assert.equal(
    pipe(patch, ["--file", "unused"], 2).diagnostics[0].code,
    "AMBIGUOUS_CHANGE_INPUT",
  );
  assert.equal(
    run(cwd, ["validate", "--stdin"], 2).diagnostics[0].code,
    "UNEXPECTED_OPTION",
  );
  for (const [input, exit, code] of [
    ["", 2, "INVALID_JSON"],
    [patch + patch, 2, "INVALID_JSON"],
    ['{"a":0,"a":1}', 2, "DUPLICATE_KEY"],
    ['{"__proto__":{}}', 4, "UNSAFE_KEY"],
    [Buffer.from([0xff]), 2, "INVALID_ENCODING"],
    [patch.padEnd(65537), 4, "PATCH_TOO_LARGE"],
  ])
    assert.equal(pipe(input, [], exit).diagnostics[0].code, code);
  const preview = pipe(patch.padEnd(65536), ["--dry-run"]);
  assert.equal(preview.result.diff.after.winCount, 7);
  assert.deepEqual(readdirSync(cwd), before);
  assert.equal(run(cwd, ["validate"]).revision, init.revision);
  const args = ["--request-id", "piped"];
  const applied = pipe(patch, args);
  assert.equal(applied.revision, preview.result.nextRevision);
  assert.ok(pipe(patch, args).result.replayed);
  assert.equal(pipe(patch, [], 3).diagnostics[0].code, "REVISION_CONFLICT");
  assert.equal(
    run(cwd, ["undo", "--revision", applied.revision]).revision,
    init.revision,
  );
});

test("CLI04 an unfinished input stream cannot reserve or overwrite a concurrent edit", async (t) => {
  const { dest, patch } = fixture(t);
  const input = readFileSync(patch, "utf8");
  const child = spawn(process.execPath, [cli, "edit", "--stdin", "--json"], {
    cwd: dest,
    timeout: 15000,
  });
  t.after(() => child.kill());
  let out = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => (out += chunk));
  const closed = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.on("close", resolve);
  });
  child.stdin.write(input.slice(0, -1));
  const competing = JSON.parse(input);
  competing.operations[0].value = 8;
  writeFileSync(patch, JSON.stringify(competing));
  const applied = run(dest, ["edit", "--file", patch]);
  child.stdin.end(input.slice(-1));
  assert.equal(await closed, 3, out);
  const stale = JSON.parse(out);
  assert.equal(stale.diagnostics[0].code, "REVISION_CONFLICT");
  assert.equal(stale.revision, applied.revision);
  assert.equal(run(dest, ["inspect", "rules"]).result.winCount, 8);
  assert.equal(
    run(dest, ["undo", "--revision", applied.revision]).revision,
    competing.baseRevision,
  );
});

test("CLI06 verification compares raw bytes even when UTF-8 decoding hides a change", (t) => {
  const { dest } = fixture(t);
  const build = run(dest, ["build", "--base", "/play/"]);
  for (const name of ["game.js", "engine/index.js", "lumen-build.json"]) {
    const file = join(dest, "build", name);
    const data = readFileSync(file);
    writeFileSync(file, Buffer.concat([Buffer.from([239, 187, 191]), data]));
    const error = run(dest, ["verify"], 6).diagnostics[0];
    assert.equal(error.code, "BUILD_MISMATCH");
    assert.equal(error.file, name);
    writeFileSync(file, data);
  }
  const manifest = join(dest, "build", "lumen-build.json");
  writeFileSync(
    manifest,
    readFileSync(manifest, "utf8").replace("/play/", "/different/"),
  );
  assert.equal(
    run(dest, ["verify", "--digest", build.result.manifestHash], 6)
      .diagnostics[0].code,
    "BUILD_DIGEST_MISMATCH",
  );
});

test("CLI06 pin a reviewed build, preserve the previous site and refuse stale publication", (t) => {
  const { dest, patch, init } = fixture(t);
  const first = run(dest, ["build"]);
  const previous = readFileSync(join(dest, "build", "lumen-build.json"));
  const flags = ["--revision", init.revision];
  const build = ["build", "--out", "next", "--base", "/next/"];
  const before = readdirSync(dest);
  const plan = run(dest, [...build, ...flags, "--dry-run"]);
  assert.equal(plan.result.dryRun, true);
  assert.notEqual(plan.result.manifestHash, first.result.manifestHash);
  assert.deepEqual(readdirSync(dest), before);
  const pin = ["--digest", plan.result.manifestHash];
  assert.equal(
    run(dest, [...build, "--digest", "bad"], 2).diagnostics[0].code,
    "INVALID_DIGEST",
  );
  assert.equal(
    run(dest, [...build, "--revision", "bad"], 2).diagnostics[0].code,
    "INVALID_REVISION",
  );
  assert.equal(
    run(dest, [...build, "--digest", first.result.manifestHash], 6)
      .diagnostics[0].code,
    "BUILD_DIGEST_MISMATCH",
  );
  const changed = run(dest, ["edit", "--file", patch]);
  assert.equal(
    run(dest, [...build, ...flags, ...pin], 3).diagnostics[0].code,
    "REVISION_CONFLICT",
  );
  assert.equal(
    run(dest, ["verify", ...flags], 3).diagnostics[0].code,
    "REVISION_CONFLICT",
  );
  assert.ok(!readdirSync(dest).includes("next"));
  const reviewed = run(dest, [
    ...build,
    "--revision",
    changed.revision,
    "--dry-run",
  ]);
  const pins = [
    "--revision",
    changed.revision,
    "--digest",
    reviewed.result.manifestHash,
  ];
  const actual = run(dest, [...build, ...pins]);
  assert.equal(actual.result.bytes, reviewed.result.bytes);
  assert.equal(actual.result.manifestHash, reviewed.result.manifestHash);
  assert.equal(
    run(dest, ["verify", "--build", "next", ...pins]).result.manifestHash,
    actual.result.manifestHash,
  );
  assert.equal(
    run(dest, [...build, "--dry-run"], 3).diagnostics[0].code,
    "DESTINATION_EXISTS",
  );
  assert.deepEqual(
    readFileSync(join(dest, "build", "lumen-build.json")),
    previous,
  );
});

test("CLI06 discard staged files if the source changes during publication", (t) => {
  const { root, dest, init } = fixture(t);
  const hook = join(root, "writer.cjs");
  writeFileSync(
    hook,
    `const fs=require("node:fs"),p=require("node:path"),write=fs.writeFileSync;
 fs.writeFileSync=function(file,...args) {
   const result=write.call(this,file,...args);
   if (p.basename(file)==="lumen-build.json" && p.basename(p.dirname(file)).startsWith(".lumen-stage-"))
     if(process.env.TAMPER) write(file,"{}");
     else write("rules.json",JSON.stringify({winCount:9,speed:300}));
   return result;
 };`,
  );
  const initial = readdirSync(dest);
  const changed = run(dest, ["build", "--revision", init.revision], 6, {
    NODE_OPTIONS: '--require "' + hook + '"',
    TAMPER: "yes",
  });
  assert.equal(changed.diagnostics[0].code, "BUILD_MISMATCH");
  assert.deepEqual(readdirSync(dest), initial);
  const failure = run(dest, ["build", "--revision", init.revision], 3, {
    NODE_OPTIONS: '--require "' + hook + '"',
  });
  assert.equal(failure.diagnostics[0].code, "REVISION_CONFLICT");
  assert.deepEqual(readdirSync(dest), initial);
  assert.equal(run(dest, ["inspect", "rules"]).result.winCount, 9);
});

test("CLI06 reject changes to project or site during browser verification", async (t) => {
  const { dest } = fixture(t);
  const { snapshot } = await import("../cli/project.mjs");
  const { execute } = await import("../cli/runner.mjs");
  const state = snapshot(dest);
  const built = run(dest, ["build"]);
  for (const [file, code] of [
    ["rules.json", "REVISION_CONFLICT"],
    ["build/game.js", "BUILD_MISMATCH"],
  ]) {
    const target = join(dest, file);
    const before = readFileSync(target);
    let changed = false;
    await assert.rejects(
      execute(
        "verify",
        dest,
        {
          revision: state.revision,
          digest: built.result.manifestHash,
          observe() {
            if (changed) return;
            changed = true;
            writeFileSync(target, Buffer.concat([before, Buffer.from(" ")]));
          },
        },
        state,
        { artifacts: [] },
      ),
      (err) => err.diagnostic?.code === code,
    );
    assert.equal(changed, true);
    writeFileSync(target, before);
  }
});

test("CLI07 mistakes observed in independent trials have actionable diagnostics", (t) => {
  const { root, dest, init } = fixture(t);
  const help = run(root, ["help", "edit"]).result;
  assert.match(help.options.file, /working directory/);
  assert.match(help.projectHelp.recover, /interrupted transaction/);
  for (const scope of ["controls", "assets"]) {
    const {
      diagnostics: [d],
    } = run(dest, ["inspect", scope], 2);
    assert.equal(d.code, "INVALID_SCOPE");
    assert.deepEqual(d.scopes, ["game", "rules"]);
    assert.match(d.remedy, /inspect/);
  }
  const missing = run(
    root,
    ["edit", "--project", dest, "--file", "missing.json", "--dry-run"],
    2,
  );
  assert.match(missing.diagnostics[0].remedy, /working directory/);
  for (const cmd of ["undo", "recover"])
    assert.match(
      run(dest, [cmd, "--dry-run"], 2).diagnostics[0].remedy,
      /--revision/,
    );
  const conflict = run(
    dest,
    ["undo", "--revision", init.revision, "--dry-run"],
    3,
  );
  assert.match(conflict.diagnostics[0].remedy, /targeted edit/);
  assert.equal(run(dest, ["inspect"]).revision, init.revision);
  assert.equal(readdirSync(dest).includes(".lumen"), false);
});

test("Publication retries transient locks, rechecks pins and preserves competing outputs", async (t) => {
  const { publish } = await import("../cli/project.mjs");
  const { default: fs } = await import("node:fs");
  const root = mkdtempSync(join(tmpdir(), "lp-publish-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dest = join(root, "site"),
    files = { "data.txt": "new" };
  const rename = fs.renameSync;
  let attempts = 0,
    checks = 0;
  const lock = () => Object.assign(new Error("busy"), { code: "EBUSY" });
  const spy = t.mock.method(fs, "renameSync", (from, to) => {
    if (!attempts++) throw lock();
    return rename(from, to);
  });
  publish(dest, files, () => checks++);
  assert.equal(checks, 2);
  assert.equal(readFileSync(join(dest, "data.txt"), "utf8"), "new");
  rmSync(dest, { recursive: true });
  spy.mock.mockImplementation(() => {
    fs.mkdirSync(dest);
    writeFileSync(join(dest, "keep"), "prior");
    throw lock();
  });
  assert.throws(() => publish(dest, files), /DESTINATION_EXISTS/);
  assert.equal(readFileSync(join(dest, "keep"), "utf8"), "prior");
  rmSync(dest, { recursive: true });
  spy.mock.mockImplementation(() => {
    throw lock();
  });
  checks = 0;
  assert.throws(
    () =>
      publish(dest, files, () => {
        if (++checks === 2) throw Error("REVISION_CONFLICT");
      }),
    /REVISION_CONFLICT/,
  );
  assert.throws(() => publish(dest, files), /DESTINATION_BUSY/);
  assert.deepEqual(readdirSync(root), []);
});
