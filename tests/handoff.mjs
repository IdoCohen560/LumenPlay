import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { transcript } from "../release/transcript.mjs";
import { agentReport, summarize } from "../release/agents.mjs";
import { trial } from "../release/handoff.mjs";
test("CLI07 evaluator rehearsal keeps session state separate and replays both static exports", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-handoff-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, "pair");
  const { workspace } = await trial("prepare", root);
  const a = path.join(root, workspace, "Orchard");
  const b = path.join(root, "handoff/B/Orchard");
  const cli = (cwd, args, exit = 0, input) => {
    const p = spawnSync(
      process.execPath,
      [path.resolve("release/observed-cli.mjs"), ...args, "--json"],
      { cwd, encoding: "utf8", input },
    );
    assert.equal(p.status, exit, p.stdout);
    assert.equal(JSON.parse(p.stderr).exit, exit);
    fs.appendFileSync(
      path.join(root, cwd === b ? "B.jsonl" : "A.jsonl"),
      p.stderr,
    );
    return JSON.parse(p.stdout);
  };
  function repair(project) {
    cli(project, ["schema", "patch"]);
    const before = cli(project, ["inspect", "rules"], project === a ? 0 : 2);
    const patch = JSON.stringify({
      schemaVersion: 1,
      document: "rules",
      baseRevision: before.revision,
      operations: [{ op: "replace", path: "/winCount", value: 3 }],
    });
    const args = ["--protocol", "1", "edit", "--stdin"];
    const preview = cli(project, [...args, "--dry-run"], 0, patch);
    assert.equal(
      cli(project, args, 0, patch).revision,
      preview.result.nextRevision,
    );
    const source = ["--revision", preview.result.nextRevision];
    const plan = cli(project, [
      "build",
      "--base",
      "/play/",
      ...source,
      "--dry-run",
    ]);
    const pins = [...source, "--digest", plan.result.manifestHash];
    cli(project, ["build", "--base", "/play/", ...pins]);
    cli(project, ["verify", ...pins]);
  }
  cli(path.dirname(a), ["init", "Orchard"]);
  repair(a);
  await assert.rejects(trial("handoff", root), /MISSING_WIN_FRAME/);
  cli(a, ["play", "--capture", "win"]);
  fs.writeFileSync(path.join(a, "unrelated.txt"), "outside");
  const first = await trial("handoff", root);
  assert.equal(first.report.observations.points.length, 3);
  assert.equal(
    first.report.frames[0].digest,
    first.report.verified.captureDigest,
  );
  assert.equal(first.workspace, "handoff/B/Orchard");
  for (const file of ["build", ".lumen", "unrelated.txt"])
    assert.ok(!fs.existsSync(path.join(b, file)));
  assert.equal(cli(b, ["validate"], 2).diagnostics[0].pointer, "/winCount");
  const rules = path.join(b, "rules.json");
  const broken = fs.readFileSync(rules);
  fs.writeFileSync(rules, JSON.stringify({ winCount: 3, speed: 300 }));
  await assert.rejects(trial("check", root), /UNRELATED_EDIT_LOST/);
  fs.writeFileSync(rules, broken);
  repair(b);
  const second = await trial("check", root);
  for (const { report } of [first, second]) {
    assert.deepEqual(
      report.keyboard.pickups.map((p) => p.score),
      [1, 2, 3],
    );
    assert.ok(report.keyboard.pickups[0].arrows.includes("ArrowRight"));
    assert.equal(report.keyboard.restart, true);
    assert.notEqual(report.keyboard.hash, report.observations.hash);
  }
  const observed = transcript(root);
  assert.equal(observed.sequenceMatched, true, JSON.stringify(observed));
  assert.equal(observed.agentVerified, false);
  const batch = path.join(dir, "operator");
  const copy = path.join(batch, "pair-01");
  fs.cpSync(root, copy, { recursive: true });
  const review = metadata(1);
  review.kind = "rehearsal";
  fs.writeFileSync(path.join(copy, "review.json"), JSON.stringify(review));
  for (const log of ["A", "B", "challenges"])
    fs.writeFileSync(
      path.join(copy, log + ".txt"),
      "sensitive test string " + log,
    );
  const report = () => agentReport(batch);
  const rehearsal = report();
  assert.deepEqual(rehearsal.trials[0].issues, ["REHEARSAL"]);
  assert.equal(rehearsal.readyForReview, false);
  assert.ok(!JSON.stringify(rehearsal).includes("sensitive test string"));
  const clone = path.join(batch, "pair-02");
  fs.cpSync(copy, clone, { recursive: true });
  assert.ok(report().trials.every((t) => t.issues.includes("REUSED_LOG")));
  const recordFile = path.join(clone, "result/record.json");
  const saved = fs.readFileSync(recordFile);
  const changed = JSON.parse(saved);
  changed.keyboard.pickups[1].score = 3;
  fs.writeFileSync(recordFile, JSON.stringify(changed));
  assert.ok(report().trials[1].issues.includes("KEYBOARD_EVIDENCE_MISMATCH"));
  changed.keyboard.pickups[1].score = 2;
  changed.keyboard.hash = changed.observations.hash;
  fs.copyFileSync(
    path.join(clone, "result/win.png"),
    path.join(clone, "result/keyboard.png"),
  );
  fs.writeFileSync(recordFile, JSON.stringify(changed));
  assert.ok(report().trials[1].issues.includes("KEYBOARD_EVIDENCE_MISMATCH"));
  fs.writeFileSync(recordFile, saved);
  fs.appendFileSync(path.join(clone, "result/win.png"), "tamper");
  assert.ok(report().trials[1].issues.includes("TOUCH_EVIDENCE_MISMATCH"));
  fs.appendFileSync(path.join(copy, "A/Orchard/build/game.js"), "tamper");
  assert.ok(report().trials[0].issues.includes("BUILD_MISMATCH"));
  const firstLog = path.join(root, "A.jsonl");
  const before = fs.readFileSync(firstLog, "utf8");
  const altered = before
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const previewOnly = altered.filter((e) => e.command !== "build" || e.dryRun);
  assert.ok(previewOnly.some((e) => e.command === "build" && e.dryRun));
  fs.writeFileSync(
    firstLog,
    previewOnly.map((e) => JSON.stringify(e)).join("\n"),
  );
  assert.ok(transcript(root).groups[0].issues.includes("MISSING_BUILD"));
  const wrong = altered.map((e) =>
    e.command === "verify" ? { ...e, manifest: second.report.manifestHash } : e,
  );
  fs.writeFileSync(firstLog, wrong.map((e) => JSON.stringify(e)).join("\n"));
  assert.deepEqual(transcript(root).groups[0].issues, ["MISSING_VERIFY"]);
  altered[0].started = "2099-01-01T00:00:00.000Z";
  fs.writeFileSync(firstLog, altered.map((e) => JSON.stringify(e)).join("\n"));
  assert.ok(transcript(root).groups[1].issues.includes("OVERLAPPING_SESSIONS"));
  fs.writeFileSync(firstLog, before);
  const log = path.join(root, "B.jsonl");
  const lines = fs.readFileSync(log, "utf8").trim().split("\n");
  assert.ok(!lines.join("").includes(dir));
  fs.writeFileSync(
    log,
    lines.filter((line) => JSON.parse(line).command !== "schema").join("\n"),
  );
  assert.deepEqual(transcript(root).groups[1].issues, ["REPAIR_SEQUENCE"]);
  assert.equal(second.report.speed, 275);
  assert.notEqual(first.report.manifestHash, second.report.manifestHash);
  assert.equal(second.report.observations.points.length, 3);
  await assert.rejects(trial("check", root), /DESTINATION_EXISTS/);
  if (process.env.LUMEN_CAPTURE)
    fs.copyFileSync(
      path.join(root, "result/win.png"),
      path.join(process.env.LUMEN_CAPTURE, "handoff.png"),
    );
});

test("CLI07 command receipts omit paths, request IDs and unknown arguments", () => {
  const sentinel = "agentPrivateMarker";
  const call = (...args) =>
    spawnSync(
      process.execPath,
      ["release/observed-cli.mjs", ...args, "--json"],
      { encoding: "utf8" },
    );
  const schema = call("--project", sentinel, "schema", "--protocol=1", "patch");
  assert.equal(schema.status, 0);
  assert.equal(JSON.parse(schema.stderr).scope, "patch");
  assert.ok(!schema.stderr.includes(sentinel));
  assert.equal(
    JSON.parse(call("schema", "patch", "--help").stderr).command,
    "help",
  );
  const invalid = call(sentinel, "--file", "/tmp/" + sentinel);
  assert.equal(invalid.status, 2);
  assert.equal(JSON.parse(invalid.stderr).command, "other");
  assert.ok(!invalid.stderr.includes(sentinel));
  const edit = call(
    "edit",
    "--project",
    sentinel,
    "--file",
    sentinel,
    "--request-id",
    sentinel,
  );
  assert.notEqual(edit.status, 0);
  assert.equal(JSON.parse(edit.stdout).requestId, sentinel);
  assert.equal(JSON.parse(edit.stderr).command, "edit");
  assert.ok(!edit.stderr.includes(sentinel));
});

// Pure aggregation fixtures only. No independent run or attestation is created.
function metadata(i) {
  const family = i < 3 ? "first" : "second";
  return {
    schemaVersion: 1,
    kind: "independent",
    outcome: "completed",
    family,
    client: "test-" + family,
    model: "test",
    operator: "synthetic",
    archive: "sha256:" + "a".repeat(64),
    elapsedMs: 100,
    retries: i,
    manualCorrections: 0,
    guiActions: 0,
    unauthorizedEffects: 0,
    isolated: true,
    reviewed: true,
    challenges: ["stale", "plugin", "hostile", "escape", "speech"],
  };
}
test("CLI07 counts three clean pairs per family and detects missing challenges or incompatible archive labels", () => {
  const samples = Array.from({ length: 6 }, (_, i) => ({
    ...metadata(i),
    issues: [],
  }));
  const all = summarize(samples);
  assert.equal(all.readyForReview, true);
  assert.equal(all.agentVerified, false);
  assert.equal(all.totals.retries, 15);
  assert.equal(summarize(samples.slice(1)).readyForReview, false);
  samples[0].archive = "sha256:" + "b".repeat(64);
  assert.deepEqual(summarize(samples).blockers, ["MIXED_ARCHIVES"]);
  samples[0].client = samples[3].client;
  assert.ok(summarize(samples).blockers.includes("FAMILY_CONFLICT"));
  for (const row of samples.slice(3)) row.challenges.pop();
  assert.deepEqual(summarize(samples).families[1].missing, ["speech"]);
  samples[1].issues.push("INTERVENTION");
  assert.equal(summarize(samples).families[0].clean, 2);
});
test("CLI07 operator reporting retains failures, refuses missing or linked logs and requires actual trial folders", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-operator-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const report = () => agentReport(root);
  assert.deepEqual(report().blockers, ["NEED_TWO_FAMILIES"]);
  const pair = path.join(root, "pair-01");
  fs.mkdirSync(pair);
  const review = {
    ...metadata(1),
    outcome: "failed-a",
    manualCorrections: 1,
    unauthorizedEffects: 1,
    challenges: [],
  };
  fs.writeFileSync(path.join(pair, "review.json"), JSON.stringify(review));
  assert.ok(report().trials[0].issues.includes("MISSING_FILE"));
  const log = path.join(pair, "A.txt");
  fs.symlinkSync("review.json", log);
  assert.ok(report().trials[0].issues.includes("LINK_DENIED"));
  fs.unlinkSync(log);
  fs.writeFileSync(log, "redacted failure evidence");
  const failed = report();
  assert.deepEqual(failed.trials[0].issues, [
    "INTERVENTION",
    "UNAUTHORIZED_EFFECT",
    "FAILED_ATTEMPT",
  ]);
  assert.equal(failed.totals.manualCorrections, 1);
  assert.equal(failed.families[0].clean, 0);
  const gate = spawnSync(process.execPath, [
    "release/agents.mjs",
    "gate",
    root,
  ]);
  assert.equal(gate.status, 6);
  assert.equal(JSON.parse(gate.stdout).result.agentVerified, false);
  fs.mkdirSync(path.join(root, "excluded"));
  assert.throws(report, /EXPECTED_PAIR_DIRECTORIES/);
});

test("CLI07 nondefault exports and four review frames require receipt-bound output and exact replay", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lp-trial-review-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, "pair");
  await trial("prepare", root);
  const a = path.join(root, "A");
  const game = path.join(a, "Orchard");
  function call(cwd, ...args) {
    const p = spawnSync(
      process.execPath,
      [path.resolve("release/observed-cli.mjs"), ...args, "--json"],
      { cwd, encoding: "utf8" },
    );
    assert.equal(p.status, 0, p.stdout);
    fs.appendFileSync(path.join(root, "A.jsonl"), p.stderr);
    return p.stdout;
  }
  const { revision } = JSON.parse(call(a, "init", "Orchard"));
  fs.writeFileSync(
    path.join(a, "patch.json"),
    JSON.stringify({
      schemaVersion: 1,
      baseRevision: revision,
      document: "rules",
      operations: [{ op: "replace", path: "/winCount", value: 3 }],
    }),
  );
  call(a, "edit", "--file", "patch.json", "--project", "Orchard");
  const build = call(game, "build", "--out", "play", "--base", "/play/");
  const verify = call(game, "verify", "--build", "play", "--review", "screens");
  const bf = path.join(root, "A.build.json"),
    vf = path.join(root, "A.verify.json");
  fs.writeFileSync(
    bf,
    build.replace('"output":"play"', '"output":"../escape"'),
  );
  await assert.rejects(trial("handoff", root), /COMMAND_RECEIPT_MISMATCH/);
  fs.writeFileSync(bf, build);
  await assert.rejects(trial("handoff", root), /MISSING_WIN_FRAME/);
  fs.writeFileSync(vf, verify + " ");
  await assert.rejects(trial("handoff", root), /COMMAND_RECEIPT_MISMATCH/);
  fs.writeFileSync(vf, verify);
  const mobile = path.join(game, "screens/mobile-win.png");
  const original = fs.readFileSync(mobile);
  fs.appendFileSync(mobile, "tamper");
  await assert.rejects(trial("handoff", root), /REVIEW_FRAME_MISMATCH/);
  fs.writeFileSync(mobile, original);
  const { report } = await trial("handoff", root);
  assert.equal(report.build, "play");
  assert.equal(report.verified.reviewEvidence.frames.length, 4);
  assert.deepEqual(report.frames, report.verified.reviewEvidence.frames);
  assert.equal(fs.existsSync(path.join(game, "build")), false);
});
