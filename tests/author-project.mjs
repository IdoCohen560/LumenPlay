import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
const cli = path.resolve("cli/lumen.mjs");
function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp projects "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const run = (args, exit = 0, input) => {
    const r = spawnSync(process.execPath, [cli, ...args, "--json"], {
      cwd: root,
      input,
      encoding: "utf8",
      timeout: 90000,
    });
    assert.equal(
      r.status,
      exit,
      `lumen ${args.join(" ")}\n${r.error?.message ?? ""}${r.stdout}${r.stderr}`,
    );
    const data = JSON.parse(r.stdout);
    assert.equal(data.ok, exit === 0);
    return data;
  };
  return { run, root };
}
test("Every advertised create command runs in an empty parent without examples or prior state", (t) => {
  const { root, run } = workspace(t);
  const templates = run(["templates"]).result;
  const capabilities = run(["capabilities"]).result;
  assert.deepEqual(
    capabilities.templates,
    templates.map((t) => t.id),
  );
  for (const entry of templates) {
    for (const tool of [...entry.checks.verify, ...entry.checks.speech])
      assert.ok(Object.hasOwn(capabilities.tools, tool));
    assert.ok(capabilities.syntax.schema.choices.includes(entry.patchSchema));
    const initialized = run(entry.create.split(" "));
    const inspected = run(entry.inspect.split(" "));
    assert.equal(inspected.result.game.template, entry.id);
    assert.equal(inspected.revision, initialized.revision);
    if (!inspected.result.documents) continue;
    for (const doc of inspected.result.documents) {
      assert.ok(run(["schema", doc.schema]).result.properties);
      assert.ok(
        run(["inspect", doc.scope, "--project", inspected.result.game.name])
          .result,
      );
    }
    const folder = path.join(root, inspected.result.game.name);
    const before = fs.readdirSync(folder);
    assert.ok(run(entry.validate.split(" ")).result.valid);
    assert.deepEqual(fs.readdirSync(folder), before);
    assert.ok(!before.some((f) => f.endsWith(".js")));
    assert.match(
      fs.readFileSync(path.join(folder, "AGENTS.md"), "utf8"),
      /source-patch/,
    );
    const built = run([...entry.build.split(" "), "--base", "/my/site/"]);
    const receipt = JSON.parse(
      fs.readFileSync(path.join(folder, "build/lumen-build.json")),
    );
    assert.equal(receipt.revision, built.revision);
    assert.equal(receipt.base, "/my/site/");
    assert.ok(!Object.hasOwn(receipt.hashes, "AGENTS.md"));
    run(entry.build.split(" "), 3);
  }
  assert.ok(!fs.existsSync(path.join(root, "recipes")));
  run(["init", "Invalid", "--template", "unknown"], 2);
  run(["init", "Invalid", "--template", "turns", "--seed", "7"], 2);
});
test("Recipe edits support dry run, exactly repeated requests, interrupted journal recovery and exact undo", (t) => {
  const { root, run } = workspace(t);
  const init = run(["init", "Hills", "--template", "platform"]);
  const project = (args, exit) => run([...args, "--project", "Hills"], exit);
  const dir = path.join(root, "Hills");
  const patch = {
    schemaVersion: 1,
    baseRevision: init.revision,
    document: "score",
    operations: [{ op: "replace", path: "/patterns/0/bpm", value: 137 }],
  };
  const file = path.join(root, "patch.json");
  const save = () => fs.writeFileSync(file, JSON.stringify(patch));
  save();
  const edit = ["edit", "--file", file, "--request-id", "author-test-01"];
  const before = fs.readFileSync(path.join(dir, "score.json"));
  const preview = project([...edit, "--dry-run"]);
  assert.equal(preview.result.diff[0].after, 137);
  assert.ok(!fs.existsSync(path.join(dir, ".lumen")));
  const applied = project(edit);
  assert.equal(applied.revision, preview.result.nextRevision);
  assert.ok(project(edit).result.replayed);
  fs.renameSync(
    path.join(dir, ".lumen/last.json"),
    path.join(dir, ".lumen/pending.json"),
  );
  const recover = ["recover", "--revision", applied.revision];
  assert.equal(
    project([...recover, "--dry-run"]).result.action,
    "finish-applied",
  );
  assert.equal(project(recover).result.action, "finish-applied");
  patch.operations[0].value = 139;
  save();
  assert.equal(project(edit, 3).diagnostics[0].code, "REQUEST_ID_REUSED");
  assert.equal(
    project(edit.slice(0, 3), 3).diagnostics[0].code,
    "REVISION_CONFLICT",
  );
  assert.equal(
    project(["undo", "--revision", applied.revision]).revision,
    init.revision,
  );
  assert.deepEqual(fs.readFileSync(path.join(dir, "score.json")), before);
  for (const [key, value] of [
    ["/patterns/0/bpm", 900],
    ["/patterns/length", 1],
    ["/patterns/01/bpm", 90],
    ["/__proto__/x", 0],
  ]) {
    patch.operations = [{ op: "replace", path: key, value }];
    save();
    project(edit.slice(0, 3), 2);
    assert.deepEqual(fs.readFileSync(path.join(dir, "score.json")), before);
  }
  fs.writeFileSync(path.join(dir, "game.json"), "{}");
  assert.equal(
    project(["inspect"], 2).diagnostics[0].code,
    "AMBIGUOUS_PROJECT",
  );
});
test("Verification rejects stale edits and unreviewed scripts, then replays the matching export", (t) => {
  const { root, run } = workspace(t);
  run(["init", "Crossing", "--template", "turns"]);
  const project = (args, exit) => run([...args, "--project", "Crossing"], exit);
  const dir = path.join(root, "Crossing");
  fs.writeFileSync(path.join(dir, "custom.js"), "throw Error()");
  const preview = project(["build", "--base", "/nested/", "--dry-run"]);
  const pins = [
    "--revision",
    preview.revision,
    "--digest",
    preview.result.manifestHash,
  ];
  assert.equal(
    project(["build", ...pins], 6).diagnostics[0].code,
    "BUILD_DIGEST_MISMATCH",
  );
  assert.ok(!fs.existsSync(path.join(dir, "build")));
  const build = project(["build", "--base", "/nested/", ...pins]);
  assert.equal(build.result.bytes, preview.result.bytes);
  const source = path.join(dir, "studio.json");
  const text = fs.readFileSync(source, "utf8");
  fs.writeFileSync(source, text + " ");
  assert.equal(
    project(["verify", ...pins], 3).diagnostics[0].code,
    "REVISION_CONFLICT",
  );
  assert.equal(
    project(["build", "--out", "changed", ...pins], 3).diagnostics[0].code,
    "REVISION_CONFLICT",
  );
  assert.ok(!fs.existsSync(path.join(dir, "changed")));
  assert.equal(project(["verify"], 6).diagnostics[0].code, "BUILD_MISMATCH");
  fs.writeFileSync(source, text);
  const extra = path.join(dir, "build", "custom.js");
  assert.ok(!fs.existsSync(extra));
  fs.writeFileSync(extra, "throw Error()");
  assert.equal(
    project(["verify"], 6).diagnostics[0].code,
    "UNEXPECTED_BUILD_FILE",
  );
  fs.unlinkSync(extra);
  const verified = project(["verify", ...pins]);
  assert.equal(verified.result.manifestHash, build.result.manifestHash);
  assert.ok(verified.result.verification.routes.length > 0);
  fs.unlinkSync(source);
  fs.symlinkSync(path.join(dir, "rules.json"), source);
  assert.equal(project(["validate"], 4).diagnostics[0].code, "LINK_DENIED");
});

test("Visual reviews cover desktop and mobile checkpoints of every verified starter", async (t) => {
  const { run, root } = workspace(t);
  const { chromium } = await import("playwright");
  const { hash } = await import("../cli/common.mjs");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  for (const entry of run(["templates"]).result) {
    const { revision } = run(entry.create.split(" "));
    const dir = path.join(root, entry.create.split(" ")[1]);
    const built = run(entry.build.split(" "));
    const reviewed = run(entry.review.split(" "));
    const review = reviewed.result.review;
    const report = JSON.parse(fs.readFileSync(path.join(dir, review.path)));
    assert.equal(report.template, entry.id);
    assert.equal(report.revision, revision);
    assert.equal(report.manifestHash, built.result.manifestHash);
    assert.deepEqual(report.frames, review.frames);
    const expected = {
      studio: ["start", "middle", "end"],
      adventure: ["start", "delivery", "win"],
      turns: ["start", "lose", "win"],
    }[entry.id] ?? ["start", "win"];
    assert.equal(reviewed.artifacts.length, 2 * expected.length + 1);
    for (const a of reviewed.artifacts)
      assert.equal(hash(fs.readFileSync(path.join(dir, a.path))), a.hash);
    for (const layout of ["mobile", "desktop"]) {
      const frames = report.frames.filter((frame) => frame.layout === layout);
      assert.deepEqual(
        frames.map((f) => f.checkpoint).sort(),
        expected.slice().sort(),
      );
      for (const frame of frames) {
        const bytes = fs.readFileSync(path.join(dir, "screens", frame.file));
        assert.equal(frame.hash, hash(bytes));
        assert.equal(bytes.readUInt32BE(16), frame.width);
        assert.equal(bytes.readUInt32BE(20), frame.height);
        assert.equal(frame.overflowX, 0, frame.file);
        if (entry.id === "studio") assert.equal(frame.overflowY, 0);
        if (entry.id === "collect" && frame.checkpoint === "start") {
          // A resized backing store can erase the scene while HUD text still passes.
          const colors = await page.evaluate(
            async (src) => {
              const img = new Image();
              img.src = src;
              await img.decode();
              const c = document.createElement("canvas");
              c.width = c.height = 80;
              const ctx = c.getContext("2d");
              ctx.drawImage(img, 40 - img.width / 2, 40 - img.height / 2);
              return new Set(
                new Uint32Array(ctx.getImageData(0, 0, 80, 80).data.buffer),
              ).size;
            },
            "data:image/png;base64," + bytes.toString("base64"),
          );
          assert.ok(colors > 10, frame.file);
        }
      }
    }
  }
});

test("Review destinations are fresh and failed checks leave no screenshots", (t) => {
  const { run, root } = workspace(t);
  run(["init", "Test"]);
  const project = (args, exit = 0) => run([...args, "--project", "Test"], exit);
  const dest = path.join(root, "Test/screens");
  assert.equal(
    project(["play", "--review", "../x"], 4).diagnostics[0].code,
    "INVALID_OUTPUT",
  );
  project(["play", "--review", "screens", "--capture", "win"], 2);
  project(["play", "--case", "collect-three", "--review", "screens"], 6);
  assert.ok(!fs.existsSync(dest));
  fs.symlinkSync(root, dest);
  project(["play", "--review", "screens"], 4);
  fs.unlinkSync(dest);
  const review = project(["play", "--review", "screens"]);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(dest, "review.json"))).manifestHash,
    null,
  );
  assert.equal(review.result.review.frames.length, 4);
  project(["play", "--review", "screens"], 3);
});

test("A source batch compiles linked dialogue and its binding together and undoes both", (t) => {
  const { root, run } = workspace(t);
  const { revision } = run(["init", "Island", "--template", "adventure"]);
  const project = (args, exit) => run([...args, "--project", "Island"], exit);
  const patch = {
    schemaVersion: 1,
    baseRevision: revision,
    changes: [
      {
        document: "adventure",
        operations: [{ op: "replace", path: "/greeting", value: "arrival" }],
      },
      {
        document: "firefly",
        operations: [0, 1].map((i) => ({
          op: "replace",
          path: "/dialogue/" + i + "/id",
          value: "arrival",
        })),
      },
    ],
  };
  const file = path.join(root, "batch.json"),
    save = (data) => fs.writeFileSync(file, JSON.stringify(data));
  const edit = ["edit", "--file", file, "--request-id", "linked-01"];
  save({ ...patch, changes: [patch.changes[0], patch.changes[0]] });
  assert.equal(project(edit, 2).diagnostics[0].code, "DUPLICATE_DOCUMENT");
  save({
    ...patch,
    changes: [
      patch.changes[0],
      {
        document: "firefly",
        operations: [
          { op: "replace", path: "/dialogue/0/text", value: "Hello" },
        ],
      },
    ],
  });
  project(edit, 2);
  assert.equal(project(["inspect"]).revision, revision);
  save(patch);
  const preview = project([...edit, "--dry-run"]);
  assert.deepEqual(
    preview.result.changes.map((c) => [c.file, c.diff.length]),
    [
      ["adventure.json", 1],
      ["firefly.json", 2],
    ],
  );
  assert.ok(!fs.existsSync(path.join(root, "Island", ".lumen")));
  const piped = [
    "edit",
    "--stdin",
    "--project",
    "Island",
    "--request-id",
    "linked-01",
  ];
  const input = JSON.stringify(patch);
  assert.equal(
    run(piped, 4, input.padEnd(131073)).diagnostics[0].code,
    "PATCH_TOO_LARGE",
  );
  assert.deepEqual(
    run([...piped, "--dry-run"], 0, input.padEnd(131072)).result,
    preview.result,
  );
  const applied = run(piped, 0, input);
  assert.equal(applied.revision, preview.result.nextRevision);
  assert.ok(project(edit).result.replayed);
  assert.equal(project(["inspect", "adventure"]).result.greeting, "arrival");
  assert.equal(
    project(["inspect", "firefly"]).result.dialogue[1].id,
    "arrival",
  );
  assert.equal(
    project(["undo", "--revision", applied.revision]).revision,
    revision,
  );
  assert.equal(project(["inspect"]).revision, revision);
  assert.ok(run(["schema", "source-batch"]).result.properties.changes);
});

test("Batch recovery handles process death at each source rename and preserves unrelated edits", (t) => {
  const { root, run } = workspace(t);
  const hook = path.join(root, "kill.cjs");
  fs.writeFileSync(
    hook,
    `const fs=require("node:fs"),rename=fs.renameSync;
 fs.renameSync=(a,b)=>{rename(a,b);if(require("node:path").basename(b)===process.env.STOP)process.exit(83)};`,
  );
  const dir = path.join(root, "Hills");
  const project = (args, exit) => run([...args, "--project", "Hills"], exit);
  const init = run(["init", "Hills", "--template", "platform"]);
  const file = path.join(root, "patch.json");
  const change = (document, path, value) => ({
    document,
    operations: [{ op: "replace", path, value }],
  });
  fs.writeFileSync(
    file,
    JSON.stringify({
      schemaVersion: 1,
      baseRevision: init.revision,
      ...change("platform", "/title", "Summit"),
    }),
  );
  const edit = ["edit", "--file", file];
  const base = project(edit).revision;
  const patch = {
    schemaVersion: 1,
    baseRevision: base,
    changes: [
      change("platform", "/title", "Cliffs"),
      change("skin", "/scenes/0/sun", "#fedcba"),
      change("score", "/patterns/0/bpm", 137),
    ],
  };
  fs.writeFileSync(file, JSON.stringify(patch));
  const expected = project([...edit, "--dry-run"]).result.nextRevision;
  const crash = (args, stop) => {
    const r = spawnSync(
      process.execPath,
      ["--require", hook, cli, ...args, "--json"],
      { cwd: dir, env: { ...process.env, STOP: stop }, timeout: 10000 },
    );
    assert.equal(r.status, 83, r.stdout.toString());
    return project(["inspect"]).revision;
  };
  const recover = (revision) => ["recover", "--revision", revision];
  for (const stop of ["platform.json", "skin.json"]) {
    const partial = crash(edit, stop);
    assert.notEqual(partial, base);
    assert.notEqual(partial, expected);
    for (const cmd of [
      ["validate"],
      ["build"],
      edit,
      ["handoff", "pack", "--out", "backup"],
    ])
      assert.equal(project(cmd, 3).diagnostics[0].code, "RECOVERY_REQUIRED");
    const journal = path.join(dir, ".lumen/pending.json");
    const saved = fs.readFileSync(journal);
    const tampered = JSON.parse(saved);
    tampered.before[0].scope = "../patch";
    fs.writeFileSync(journal, JSON.stringify(tampered));
    assert.equal(
      project(recover(partial), 2).diagnostics[0].code,
      "INVALID_SCOPE",
    );
    assert.equal(project(["inspect"]).revision, partial);
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), patch);
    fs.writeFileSync(journal, saved);
    const score = path.join(dir, "score.json");
    const bytes = fs.readFileSync(score);
    fs.appendFileSync(score, " ");
    assert.equal(
      project(recover(project(["inspect"]).revision), 3).diagnostics[0].code,
      "RECOVERY_CONFLICT",
    );
    assert.equal(fs.readFileSync(score, "utf8"), bytes.toString() + " ");
    fs.writeFileSync(score, bytes);
    const preview = project([...recover(partial), "--dry-run"]).result;
    assert.equal(preview.action, "rollback-partial");
    assert.deepEqual(
      preview.files,
      stop === "platform.json"
        ? ["platform.json"]
        : ["skin.json", "platform.json"],
    );
    assert.equal(project(["inspect"]).revision, partial);
    assert.equal(project(recover(partial)).revision, base);
    assert.equal(project(["inspect"]).revision, base);
    assert.equal(
      project(["undo", "--revision", base, "--dry-run"]).result.nextRevision,
      init.revision,
    );
  }
  assert.equal(crash(edit, "score.json"), expected);
  assert.equal(project(recover(expected)).result.action, "finish-applied");
  const undo = ["undo", "--revision", expected];
  const interrupted = crash(undo, "skin.json");
  assert.equal(project(recover(interrupted)).revision, expected);
  assert.equal(project(undo).revision, base);
});

test("CLI03 report structural errors across documents and repair the whole project in one previewed edit", (t) => {
  const { run, root } = workspace(t);
  run(["init", "Peaks", "--template", "platform"]);
  const folder = path.join(root, "Peaks");
  const project = (args, exit) => run([...args, "--project", "Peaks"], exit);
  const write = (scope, change) => {
    const file = path.join(folder, scope + ".json"),
      doc = JSON.parse(fs.readFileSync(file));
    change(doc);
    fs.writeFileSync(file, JSON.stringify(doc));
  };
  write("platform", (d) => {
    delete d.levels[0].jump;
    d.levels[1].speed = 99;
  });
  write("skin", (d) => (d.scenes[0].sun = "do not echo secret"));
  write("score", (d) => {
    d.patterns[0].wave = "not-valid";
    d.stray = true;
  });
  const broken = project(["validate"], 2);
  assert.equal(broken.revision, project(["inspect"]).revision);
  assert.equal(broken.diagnostics.length, 5);
  const [jump, speed, sun, wave, extra] = broken.diagnostics;
  assert.equal(jump.pointer, "/levels/0/jump");
  assert.equal(jump.code, "MISSING_FIELD");
  assert.equal(jump.expected.minimum, 32);
  assert.equal(speed.file, "platform.json");
  assert.equal(speed.expected.maximum, 40);
  assert.equal(speed.pointer, "/levels/1/speed");
  assert.equal(sun.document, "skin");
  assert.equal(sun.schema, "skin");
  assert.equal(wave.file, "score.json");
  assert.ok(wave.expected.enum.includes("triangle"));
  assert.equal(extra.reason, "unknown-property");
  assert.ok(!JSON.stringify(broken).includes("do not echo secret"));
  const patch = {
    schemaVersion: 1,
    baseRevision: broken.revision,
    changes: [
      {
        document: "platform",
        operations: [
          { op: "add", path: jump.pointer, value: 54 },
          { op: "replace", path: speed.pointer, value: 25 },
        ],
      },
      {
        document: "skin",
        operations: [{ op: "replace", path: sun.pointer, value: "#123456" }],
      },
      {
        document: "score",
        operations: [
          { op: "replace", path: wave.pointer, value: "triangle" },
          { op: "remove", path: "/stray" },
        ],
      },
    ],
  };
  const save = () =>
    fs.writeFileSync(path.join(root, "fix.json"), JSON.stringify(patch));
  const args = ["edit", "--file", "fix.json"];
  save();
  const preview = project([...args, "--dry-run"]);
  assert.equal(preview.result.changes[0].diff[0].op, "add");
  assert.equal(preview.result.changes[2].diff[1].op, "remove");
  assert.equal(project(["inspect"]).revision, broken.revision);
  assert.equal(fs.existsSync(path.join(folder, ".lumen")), false);
  const fixed = project(args);
  assert.equal(fixed.revision, preview.result.nextRevision);
  assert.ok(project(["validate"]).result.valid);
  for (const op of [
    { op: "add", path: jump.pointer, value: 55 },
    { op: "remove", path: "/levels/0" },
    { op: "remove", path: "/missing" },
    { op: "add", path: "/levels/3", value: {} },
    { op: "add", path: "/__proto__", value: {} },
    { op: "remove", path: "/title", value: null },
  ]) {
    const input = {
      schemaVersion: 1,
      baseRevision: fixed.revision,
      document: "platform",
      operations: [op],
    };
    fs.writeFileSync(path.join(root, "fix.json"), JSON.stringify(input));
    project(args, 2);
    assert.equal(project(["inspect"]).revision, fixed.revision);
  }
});

test("CLI03 bound reports and resolve document aliases after optional field edits", (t) => {
  const { root, run } = workspace(t);
  const created = run(["init", "Grove", "--template", "adventure"]);
  const project = (args, exit) => run([...args, "--project", "Grove"], exit);
  const edit = (baseRevision, operation) => {
    fs.writeFileSync(
      path.join(root, "patch.json"),
      JSON.stringify({
        schemaVersion: 1,
        baseRevision,
        document: "adventure",
        operations: [operation],
      }),
    );
    return project(["edit", "--file", "patch.json"]);
  };
  const field = "/quality/cacheScenery";
  const added = edit(created.revision, {
    op: "add",
    path: field,
    value: false,
  });
  const removed = edit(added.revision, { op: "remove", path: field });
  assert.equal(removed.revision, created.revision);
  assert.equal(
    project(["undo", "--revision", removed.revision]).revision,
    added.revision,
  );
  assert.equal(
    project(["inspect", "adventure"]).result.quality.cacheScenery,
    false,
  );
  const change = (name, fn) => {
    const file = path.join(root, "Grove", name + ".json"),
      d = JSON.parse(fs.readFileSync(file));
    fn(d);
    fs.writeFileSync(file, JSON.stringify(d));
  };
  change("level", (d) => delete d.startup);
  change("courier", (d) => (d.seed = -1));
  assert.deepEqual(
    project(["validate"], 2).diagnostics.map(({ file, schema, pointer }) => [
      file,
      schema,
      pointer,
    ]),
    [
      ["level.json", "cook", "/startup"],
      ["courier.json", "model", "/seed"],
    ],
  );
  change("firefly", (d) => (d.sprites[0].frames = [Array(40).fill("!")]));
  const report = project(["validate"], 2).diagnostics;
  assert.equal(report.length, 16);
  assert.equal(report.at(-1).truncated, true);
  assert.equal(report.at(-1).schema, "recipe");
});
