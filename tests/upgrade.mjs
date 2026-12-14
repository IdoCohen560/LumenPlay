import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { create } from "../cli/project.mjs";
import { version } from "../cli/common.mjs";
function run(project, command, args = [], exit = 0) {
  const r = spawnSync(
    process.execPath,
    ["cli/lumen.mjs", command, "--project", project, ...args, "--json"],
    { timeout: 30000 },
  );
  assert.equal(r.status, exit, r.stdout.toString() + r.stderr.toString());
  const data = JSON.parse(r.stdout);
  return exit === 0 ? data.result : data.diagnostics[0].code;
}
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-migrate-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const old = path.join(root, "original");
  fs.cpSync("tests/fixtures/prism-0.1", old, { recursive: true });
  return { root, old };
}
test("REL03 upgrade earlier Prism runtime, verify nested build and restore original inputs", (t) => {
  const { root, old } = fixture(t);
  fs.writeFileSync(path.join(old, "private.txt"), "local only");
  fs.writeFileSync(
    path.join(old, "AGENTS.md"),
    "# Prism game\n\nRun inspect scene, schema scene, solve, play --case solve and verify --build build with the LumenPlay CLI. Board positions use an 8 by 6 grid. Keep local credentials out of project data.\n",
  );

  const args = ["--out", "candidate"];
  const dry = run(old, "upgrade", [...args, "--dry-run"]);
  assert.deepEqual(fs.readdirSync(root), ["original"]);
  assert.equal(dry.from, "0.1.0");
  assert.equal(dry.to, version);
  assert.ok(dry.changed.includes("engine/player.js"));
  const result = run(old, "upgrade", [...args, "--revision", dry.revision]);
  const bundle = path.join(root, "candidate"),
    project = path.join(bundle, "project"),
    backup = path.join(bundle, "backup");
  assert.equal(result.revision, dry.revision);
  assert.ok(!fs.existsSync(path.join(backup, "private.txt")));
  assert.ok(!fs.existsSync(path.join(project, "private.txt")));
  assert.ok(!fs.existsSync(path.join(old, "engine/player.js")));
  assert.equal(run(project, "solve").actions.length, 22);
  run(project, "build", ["--base", "/nested/"]);
  const verified = run(project, "verify", ["--build", "build"]);
  assert.equal(verified.moves, 22);
  assert.equal(verified.base, "/nested/");
  const restore = ["--out", "recovered", "--revision", dry.revision];
  run(backup, "restore", restore);
  for (const name of dry.included) {
    const before = fs.readFileSync(path.join(old, name));
    for (const dir of [backup, path.join(bundle, "recovered")])
      assert.deepEqual(fs.readFileSync(path.join(dir, name)), before);
  }
  assert.equal(run(backup, "restore", restore, 3), "DESTINATION_EXISTS");
  fs.appendFileSync(path.join(backup, "scene.json"), " ");
  assert.equal(
    run(backup, "restore", ["--out", "other", "--revision", dry.revision], 3),
    "REVISION_CONFLICT",
  );
});
test("REL01 reject modified, linked or stale inputs and preserve authored collection rules", (t) => {
  const { old, root } = fixture(t);
  const args = ["--out", "new", "--dry-run"];
  fs.appendFileSync(path.join(old, "game.js"), " ");
  assert.equal(run(old, "upgrade", args, 4), "UNREVIEWED_RUNTIME");
  const collect = path.join(root, "orchard");

  create(collect, 37);
  fs.copyFileSync("demo/style.css", path.join(collect, "style.css"));
  fs.copyFileSync(
    "tests/fixtures/collect-0.1.html",
    path.join(collect, "index.html"),
  );
  const file = path.join(collect, "game.json");
  const game = JSON.parse(fs.readFileSync(file));
  game.engineVersion = "0.1.0";
  fs.copyFileSync(
    "tests/fixtures/collect-0.1.js",
    path.join(collect, "game.js"),
  );
  fs.writeFileSync(file, JSON.stringify(game));
  const dry = run(collect, "upgrade", args);
  const rules = path.join(collect, "rules.json");
  fs.writeFileSync(rules, '{"winCount":4,"speed":255}');
  assert.equal(
    run(collect, "upgrade", ["--out", "new", "--revision", dry.revision], 3),
    "REVISION_CONFLICT",
  );
  const next = run(collect, "upgrade", args);
  run(collect, "upgrade", ["--out", "new", "--revision", next.revision]);
  assert.deepEqual(run(path.join(root, "new/project"), "inspect", ["rules"]), {
    winCount: 4,
    speed: 255,
  });
  fs.unlinkSync(rules);
  fs.symlinkSync(file, rules);
  assert.equal(
    run(collect, "upgrade", ["--out", "other", "--dry-run"], 4),
    "LINK_DENIED",
  );
});
test("REL03 only the reviewed earlier 0.2.0 collection game can migrate within the same version", (t) => {
  const { root } = fixture(t);
  const dir = path.join(root, "Orchard");
  create(dir, 42);
  const args = ["--out", "updated", "--dry-run"];
  assert.equal(run(dir, "upgrade", args, 4), "UNREVIEWED_RUNTIME");
  fs.copyFileSync("demo/style.css", path.join(dir, "style.css"));
  fs.copyFileSync(
    "tests/fixtures/collect-0.1.html",
    path.join(dir, "index.html"),
  );
  const old = fs
    .readFileSync("tests/fixtures/collect-0.1.js", "utf8")
    .replace("function reset()", "function reset(focus = true)")
    .replace(
      "canvas.focus();",
      "if (focus) canvas.focus({ preventScroll: true });",
    )
    .replace("\nreset();", "\nreset(window.top === window);");
  fs.writeFileSync(path.join(dir, "game.js"), old);
  const instructions = path.join(dir, "AGENTS.md");
  fs.writeFileSync(instructions, "local custom instructions");
  assert.equal(run(dir, "upgrade", args, 4), "CUSTOM_GUIDANCE");
  const prior =
    "# Collect game\n\nUse the LumenPlay checkout CLI with this directory as the project root. Run help --json, inspect rules, schema patch and validate. Set winCount to 3 for play --case collect-three. Use edit --file <patch> --dry-run before applying. Then build --base /play/ --out build and verify --build build. Code changes require an independent review and are refused by automated play. Keep .lumen local.\n";
  fs.writeFileSync(instructions, prior);
  const plan = run(dir, "upgrade", args);
  assert.equal(plan.snapshot, "earlyCollect020");
  assert.equal(plan.from, plan.to);
  run(dir, "upgrade", ["--out", "updated", "--revision", plan.revision]);
  assert.equal(
    fs.readFileSync(path.join(root, "updated/backup/AGENTS.md"), "utf8"),
    prior,
  );
  assert.match(
    fs.readFileSync(path.join(root, "updated/project/AGENTS.md"), "utf8"),
    /schema replay/,
  );
  assert.match(
    fs.readFileSync(path.join(root, "updated/project/game.js"), "utf8"),
    /glowing apples/,
  );
});
