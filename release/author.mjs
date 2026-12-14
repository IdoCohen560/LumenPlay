// Build exclusively from the clean source archive and its offline npm ci.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { digest, json } from "./contract.mjs";

const packages = [
  "@dimforge/rapier2d-compat",
  "@dimforge/rapier3d-compat",
  "@jitl/quickjs-wasmfile-release-sync",
  "@jitl/quickjs-ffi-types",
  "quickjs-emscripten-core",
  "fflate",
  "playwright",
  "playwright-core",
  "three",
];
const roots = new Set([
  "cli",
  "starter",
  "dist",
  "prism",
  "platform",
  "gallery",
  "adventure",
  "viewer",
  "studio",
  "recipes",
  "dialogue-preview",
  "graph-preview",
  "isolate-preview",
  "landscape-preview",
  "nav-preview",
  "stage-preview",
  "tile-preview",
  "volume-preview",
  "water-preview",
]);
const extra = new Set([
  "LICENSE",
  "release/device-report.mjs",
  "release/matrix.mjs",
  "release/memory.mjs",
  "release/device.html",
  "release/device.js",
  "release/embed.mjs",
  "release/host.css",
  "release/host.html",
  "release/host.js",
  "release/manual.css",
  "release/manual.js",
  "release/serve.mjs",
  "release/touch.html",
  "release/touch.js",
  "release/trace.js",
]);
function run(cwd, cmd, args, input) {
  return execFileSync(cmd, args, {
    input,
    cwd,
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 16 * 1024 * 1024,
  });
}
export function installedCLI(work, games, version) {
  const bin = path.join(work, "installed tools/node_modules/.bin/lumen");
  return (...args) => {
    const data = JSON.parse(
      run(games, bin, [...args, "--protocol", "1", "--json"]),
    );
    assert.equal(data.ok, true);
    assert.equal(data.protocolVersion, 1);
    assert.equal(data.engineVersion, version);
    return data;
  };
}
export function installedGuide(source) {
  return fs
    .readFileSync(path.join(source, "docs/installed.md"), "utf8")
    .replace(
      /\[([^\]]+)\]\(([^)]+\.md)(#[^)]+)?\)/g,
      "$1 (see LumenPlay/docs/$2 in the source ZIP)",
    );
}
export function packAuthor(source, work, stage) {
  const folder = path.join(work, "author");
  fs.mkdirSync(folder);
  const copy = (name) => {
    const from = path.join(source, name);
    assert.ok(fs.lstatSync(from).isFile());
    const target = path.join(folder, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(from, target, fs.constants.COPYFILE_EXCL);
  };
  const names = json(path.join(source, "release/source.json"));
  for (const name of names) {
    if (extra.has(name) || roots.has(name.split("/")[0])) copy(name);
  }
  fs.writeFileSync(path.join(folder, "README.md"), installedGuide(source), {
    flag: "wx",
  });
  fs.copyFileSync(
    path.join(stage, "THIRD-PARTY-NOTICES.txt"),
    path.join(folder, "THIRD-PARTY-NOTICES.txt"),
  );
  const lock = json(path.join(source, "package-lock.json"));
  const dependencies = {};
  for (const name of packages) {
    const dir = "node_modules/" + name;
    const entry = lock.packages[dir];
    assert.equal(
      json(path.join(source, dir, "package.json")).version,
      entry.version,
    );
    dependencies[name] = entry.version;
    fs.cpSync(path.join(source, dir), path.join(folder, dir), {
      recursive: true,
      filter: (file) => {
        assert.ok(!fs.lstatSync(file).isSymbolicLink());
        return path.basename(file) !== "node_modules";
      },
    });
  }
  const metadata = {
    name: "lumenplay-cli",
    sourceLockHash:
      "sha256:" +
      digest(fs.readFileSync(path.join(source, "package-lock.json"))),
    version: lock.version,
    private: true,
    license: "MIT",
    type: "module",
    engines: { node: ">=22.15.0" },
    bin: { lumen: "cli/lumen.mjs" },
    dependencies,
    bundleDependencies: packages,
  };
  fs.writeFileSync(
    path.join(folder, "package.json"),
    JSON.stringify(metadata, null, 2) + "\n",
  );
  fs.chmodSync(path.join(folder, "cli/lumen.mjs"), 0o755);
  const [pack] = JSON.parse(
    run(folder, "npm", [
      "pack",
      "--ignore-scripts",
      "--offline",
      "--json",
      "--pack-destination",
      stage,
    ]),
  );
  assert.deepEqual(pack.bundled.sort(), [...packages].sort());
  const included = new Set(pack.files.map((f) => f.path));
  for (const file of fs.readdirSync(folder, { recursive: true })) {
    if (
      !file.startsWith("node_modules/") &&
      fs.statSync(path.join(folder, file)).isFile()
    )
      assert.ok(included.has(file), file);
  }
  const tools = path.join(work, "installed tools");
  fs.mkdirSync(tools);
  fs.writeFileSync(path.join(tools, "package.json"), '{"private":true}');
  run(tools, "npm", [
    "install",
    "--offline",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--cache",
    path.join(work, "empty-cache"),
    path.join(stage, pack.filename),
  ]);
  const installed = path.join(tools, "node_modules/lumenplay-cli");
  for (const file of included) {
    assert.equal(
      digest(fs.readFileSync(path.join(installed, file))),
      digest(fs.readFileSync(path.join(folder, file))),
      file,
    );
  }
  const bin = path.join(tools, "node_modules/.bin/lumen");
  const games = path.join(work, "game projects");
  fs.mkdirSync(games);
  const cli = installedCLI(work, games, lock.version);
  cli("doctor");
  const capabilities = cli("capabilities").result;
  for (const name of ["chromium", "webgl2", "isolate", "flite"]) {
    const tool = capabilities.tools[name];
    assert.equal(tool.checked, false);
    const probe = cli(...tool.probe.split(" ")).result;
    assert.equal(probe.tool, name);
    assert.ok(probe.checked);
  }
  // Discover projects before copying loose examples. Only the trusted CLI and
  // its bundled recipes are available in this empty working directory.
  const starters = cli("templates").result;
  for (const id of ["platform", "studio", "adventure", "turns"]) {
    const entry = starters.find((t) => t.id === id);
    const created = cli(...entry.create.split(" "));
    const inspected = cli(...entry.inspect.split(" "));
    assert.equal(inspected.revision, created.revision);
    assert.equal(inspected.result.game.template, id);
    assert.equal(cli(...entry.validate.split(" ")).result.valid, true);
    if (id === "adventure") {
      const name = inspected.result.game.name;
      assert.equal(inspected.result.batch, "source-batch");
      const batch = {
        schemaVersion: 1,
        baseRevision: created.revision,
        changes: [
          {
            document: "adventure",
            operations: [
              { op: "replace", path: "/greeting", value: "arrival" },
              { op: "add", path: "/quality/cacheScenery", value: false },
            ],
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
      fs.writeFileSync(path.join(games, "linked.json"), JSON.stringify(batch));
      const edit = ["edit", "--project", name, "--file", "linked.json"];
      const preview = cli(...edit, "--dry-run");
      const applied = cli(...edit);
      assert.equal(preview.result.nextRevision, applied.revision);
      assert.equal(applied.result.changes.length, 2);
      assert.equal(
        cli("undo", "--project", name, "--revision", applied.revision).revision,
        created.revision,
      );
      const profile = cli(
        "profile",
        "--case",
        "island-idle",
        "--project",
        inspected.result.game.name,
      );
      assert.equal(profile.result.frames, 120);
      assert.equal(profile.result.budget.targetHz, 60);
      assert.equal(typeof profile.result.budget.withinFrameBudget, "boolean");
      assert.equal(profile.result.profile.backend, "webgl2");
      assert.equal(profile.result.quality.resolution, "auto");
      assert.ok(profile.result.levels.length > 0);
      const trace = json(
        path.join(games, inspected.result.game.name, profile.artifacts[0].path),
      );
      assert.equal(trace.revision, created.revision);
      assert.ok(
        trace.samples.every(
          (s) =>
            s.width === 960 * s.scale &&
            s.height === 680 * s.scale &&
            typeof s.shadows === "boolean",
        ),
      );
      const movement = cli(
        "profile",
        "--project",
        inspected.result.game.name,
        "--case",
        "island-route-2",
        "--speech",
      );
      const { route, profile: device, frames } = movement.result;
      assert.equal(device.width, 390);
      assert.equal(device.height, 844);
      assert.equal(device.speech, true);
      assert.equal(route.won, true);
      assert.deepEqual(
        route.legs.map((leg) => leg.stop),
        [2, 1, 0, 3],
      );
      assert.ok(
        route.legs.every(
          (leg) => leg.meters > 0 && leg.durationMs >= leg.inputToDrawMs,
        ),
      );
      assert.equal(route.legs.at(-1).lastFrame + 1, frames);
      const capture = json(
        path.join(
          games,
          inspected.result.game.name,
          movement.artifacts[0].path,
        ),
      );
      assert.equal(capture.samples.length, frames);
      assert.ok(
        capture.samples.every((s) => s.leg >= 0 && s.leg < 4 && s.meters >= 0),
      );
    }
    if (id === "turns") {
      const name = inspected.result.game.name;
      const rules = cli("inspect", "rules", "--project", name).result;
      const index = rules.actions.findIndex((a) => a.id === "land");
      assert.ok(index >= 0);
      const patch = {
        schemaVersion: 1,
        baseRevision: created.revision,
        document: "rules",
        operations: [
          { op: "add", path: "/saveSlot", value: "flight" },
          { op: "add", path: "/actions/0/hotspot", value: { x: 420, y: 160 } },
          { op: "add", path: "/actions/1/hotspot", value: { x: 710, y: 350 } },
          {
            op: "add",
            path: "/actions/" + index + "/branches",
            value: [{ to: "dusk", when: [{ meter: "fuel", min: 0, max: 0 }] }],
          },
        ],
      };
      fs.writeFileSync(path.join(games, "landing.json"), JSON.stringify(patch));
      const edit = ["edit", "--project", name, "--file", "landing.json"];
      const preview = cli(...edit, "--dry-run");
      assert.equal(cli(...edit).revision, preview.result.nextRevision);
      cli(...entry.build.split(" "), "--base", "/crossing/");
      const { game, verification } = cli(...entry.verify.split(" ")).result;
      assert.equal(game.progress.slot, "flight");
      assert.equal(game.hotspots, 2);
      assert.deepEqual(
        [
          ...new Set(
            verification.routes.flatMap((route) => route.hotspots ?? []),
          ),
        ].sort(),
        ["climb", "current"],
      );
      assert.deepEqual(verification.progress, { resume: true, restart: true });
      assert.equal(game.coverage.transitions, 14);
      assert.deepEqual(game.coverage.uncoveredTransitions, []);
      assert.equal(
        verification.routes.length,
        2 * (game.tests.length + Object.keys(game.routes).length),
      );
    }
    if (id === "studio") {
      const site = cli(...entry.build.split(" "), "--base", "/showcase/");
      const reviewed = cli(...entry.review.split(" "));
      assert.equal(reviewed.result.manifestHash, site.result.manifestHash);
      assert.equal(reviewed.result.review.frames.length, 6);
      assert.equal(reviewed.artifacts.length, 7);
    }
  }
  cli("examples");
  cli("init", "Orchard");
  const orchard = (...args) => cli(...args, "--project", "Orchard");
  const previous = orchard(
    "build",
    "--out",
    "previous",
    "--base",
    "/play/",
  ).result;
  const baseRevision = orchard("inspect", "rules").revision;
  fs.writeFileSync(
    path.join(games, "change.json"),
    JSON.stringify({
      schemaVersion: 1,
      document: "rules",
      baseRevision,
      operations: [{ op: "replace", path: "/winCount", value: 3 }],
    }),
  );
  const edit = ["edit", "--file", "change.json"];
  const preview = orchard(...edit, "--dry-run");
  const piped = JSON.parse(
    run(
      games,
      bin,
      ["--protocol", "1", "edit", "--project", "Orchard", "--stdin", "--json"],
      fs.readFileSync(path.join(games, "change.json")),
    ),
  );
  assert.equal(piped.ok, true);
  assert.equal(piped.revision, preview.result.nextRevision);
  const win = orchard("play", "--capture", "win").artifacts[0];
  assert.match(win.hash, /^sha256:[a-f0-9]{64}$/);
  const updatedBuild = orchard("build", "--base", "/play/").result;
  const playback = orchard(
    "replay",
    "--file",
    "recipes/collect-replay.json",
    "--build",
    "build",
  ).result;
  assert.equal(playback.checkpoints.at(-1).tick, 239);
  const verified = orchard("verify", "--case", "collect-three").result;
  assert.equal(verified.restart, true);
  assert.deepEqual(
    verified.runs.map((r) => r.mode),
    ["keyboard", "touch"],
  );
  const transfer = orchard("handoff", "pack", "--zip", "--base", "/play/");
  const prior = json(path.join(games, "Orchard/transfer/handoff.json"));
  prior.manifestHash = "sha256:" + "0".repeat(64);
  const oldBytes = JSON.stringify(prior);
  fs.writeFileSync(path.join(games, "prior.json"), oldBytes);
  const refresh = [
    "handoff",
    "rebuild",
    "--file",
    "prior.json",
    "--digest",
    "sha256:" + digest(oldBytes),
    "--out",
    "Refreshed",
  ];
  const target = cli(...refresh, "--dry-run").result.digest;
  assert.equal(target, transfer.result.digest);
  const updated = cli(...refresh, "--target", target);
  assert.equal(updated.result.played, true);
  assert.equal(updated.revision, transfer.revision);
  assert.equal(
    fs.readFileSync(path.join(games, "Refreshed/backup/handoff.json"), "utf8"),
    oldBytes,
  );
  const restored = cli(
    "handoff",
    "open",
    "--file",
    "Orchard/transfer/handoff.json",
    "--digest",
    transfer.result.digest,
    "--out",
    "Recovered",
  );
  assert.equal(restored.revision, transfer.revision);
  assert.equal(
    cli("build", "--project", "Recovered", "--base", "/play/").result
      .manifestHash,
    transfer.result.build.manifestHash,
  );
  cli("init", "Prism", "--template", "prism");
  cli("build", "--project", "Prism", "--base", "/play/");
  const prism = cli("verify", "--project", "Prism").result;
  assert.equal(prism.moves, 22);
  assert.equal(prism.restart, true);
  assert.equal(prism.remapped, true);
  assert.deepEqual(prism.locales, ["en", "es"]);
  assert.equal(prism.resumedAt, 11);
  assert.deepEqual(prism.modes, ["keyboard", "touch"]);
  cli("isolate", "--file", "recipes/orbits.js", "--dry-run");
  const { desktopMeasurement: desktop, memoryCalibration } = cli(
    "help",
    "device",
  ).result;
  assert.equal(memoryCalibration.referenceRuns, 3);
  assert.equal(memoryCalibration.defaultRun, "lab");
  assert.equal(desktop.visible, true);
  assert.deepEqual(desktop.browsers, ["chrome", "msedge"]);
  assert.equal(desktop.fullPairs, 3);
  cli("device", "build");
  const touch = cli("device", "touch").result;
  assert.equal(touch.entry, "touch.html");
  assert.equal(touch.deviceVerified, false);
  const recovery = cli("device", "resilience").result;
  assert.equal(recovery.scene404, 1);
  assert.ok(
    recovery.headless && !recovery.deviceVerified && recovery.hostInput,
  );
  assert.ok(recovery.undoWithoutStorage && recovery.restoredMoves === 1);
  assert.deepEqual(recovery.checkpointRecovery, {
    fallbackMoves: 1,
    repairedMoves: 0,
  });
  const diagnostic = cli("device", "remount").result;
  assert.equal(diagnostic.deviceVerified, false);
  assert.equal(diagnostic.headless, true);
  assert.deepEqual(
    diagnostic.samples.map((row) => row.cycle),
    [0, 5, 10, 15, 20],
  );
  assert.ok(
    diagnostic.samples.every((row) => row.bytes > 0 && row.documents === 1),
  );
  const { before, after, delta } = diagnostic.shallowBytes;
  assert.ok(before.code > 0 && after.code > 0);
  for (const key of Object.keys(before))
    assert.equal(after[key] - before[key], delta[key]);
  const reviews = cli("device", "prepare").result;
  assert.equal(reviews.profiles.length, 9);
  for (const slot of reviews.profiles) {
    const review = json(path.join(games, reviews.output, slot, "review.json"));
    assert.equal(review.checks.memory, false);
    assert.deepEqual(
      review.remount.samples.map((s) => s.cycle),
      [0, 5, 10, 15, 20],
    );
    assert.equal(review.remount.limitBytes, null);
  }
  assert.throws(
    () =>
      run(games, bin, [
        "device",
        "matrix",
        "--project",
        reviews.output,
        "--json",
      ]),
    (e) => {
      const report = JSON.parse(e.stdout);
      return (
        e.status === 6 &&
        report.ok === false &&
        report.result.results.length === 9 &&
        report.result.results.every((r) => r.reasons.includes("MISSING_TRACES"))
      );
    },
  );
  cli("studio", "--file", "recipes/studio.json", "--out", "editor");
  const scene = [
    "studio",
    "--file",
    "recipes/studio.json",
    "--changes",
    "recipes/crossing-edits.json",
    "--player",
  ];
  cli(...scene, "--out", "crossing");
  const check = cli(...scene, "--build", "crossing").result.verification;
  assert.equal(check.choices, 1);
  assert.equal(check.samples, 9);
  const turns = [
    "studio",
    "--file",
    "recipes/studio.json",
    "--player",
    "--rules",
    "recipes/crossing.json",
  ];
  cli(...turns, "--out", "sunset");
  const sunset = cli(
    ...turns,
    "--routes",
    "recipes/crossing-routes.json",
    "--build",
    "sunset",
  ).result;
  assert.equal(sunset.verification.routes.filter((r) => !r.test).length, 4);
  assert.equal(sunset.verification.routes.filter((r) => r.test).length, 10);
  assert.equal(sunset.game.coverage.actions, 13);
  assert.deepEqual(sunset.game.coverage.uncovered, []);
  const climb = [
    "platform",
    "--file",
    "recipes/bellrise.json",
    "--routes",
    "recipes/bellrise-routes.json",
  ];
  cli(...climb, "--out", "bells");
  const bells = cli(...climb, "--build", "bells").result;
  assert.ok(bells.levels.every((l) => l.state.won && !l.state.falls));
  assert.deepEqual(
    bells.verification.map((run) => run.mode),
    ["keyboard", "touch"],
  );
  const savedLevel = json(path.join(games, "recipes/bellrise.json"));
  savedLevel.saveSlot = "bellrise";
  fs.writeFileSync(path.join(games, "saved.json"), JSON.stringify(savedLevel));
  cli(
    "platform",
    "--file",
    "saved.json",
    "--skin",
    "recipes/bellrise-skin.json",
    "--score",
    "recipes/bellrise-score.json",
    "--out",
    "scored",
  );
  const planned = cli(
    "platform",
    "--file",
    "saved.json",
    "--solve",
    "--timing",
    "--build",
    "scored",
    "--skin",
    "recipes/bellrise-skin.json",
    "--score",
    "recipes/bellrise-score.json",
    "--capture",
    "recipes/bellrise-shots.json",
    "--soundtrack",
    "--out",
    "bell-review",
  ).result;
  assert.deepEqual(planned.verification, bells.verification);
  assert.deepEqual(
    planned.progress.checked.map((row) => row.nextStage),
    [1, 2, 0],
  );
  assert.equal(planned.capture.frames.length, 10);
  assert.equal(planned.capture.audio.tracks.length, 3);
  assert.equal(planned.score.patterns, 3);
  assert.equal(planned.skin.frames, 6);
  assert.ok(planned.embedding.focusRestored && planned.embedding.remounted);
  assert.equal(planned.capture.frames[0].pose.clip, "idle");
  assert.equal(planned.capture.audio.playback.length, 2);
  const collection = [
    "gallery",
    "--file",
    "recipes/gallery.json",
    "--sites",
    ".",
  ];
  const shelf = cli(...collection, "--out", "arcade").result;
  assert.equal(shelf.games, 2);
  assert.equal(
    cli(...collection, "--build", "arcade").result.digest,
    shelf.digest,
  );
  assert.equal(planned.search.length, 3);
  assert.ok(planned.timing.every((t) => t.tested > 0));
  cli("simulate", "--file", "recipes/physics.json");
  const landscape = cli(
    "landscape",
    "--file",
    "recipes/forest.json",
    "--review",
    "forest-shots",
  );
  assert.equal(landscape.result.runs.length, 2);
  assert.equal(landscape.result.review.frames.length, 4);
  assert.ok(
    landscape.result.runs.every(
      (run) =>
        run.samples.length === 12 && run.samples.every((s) => s.pixelsMatch),
    ),
  );
  const savedIsland = json(path.join(games, "recipes/post.json"));
  savedIsland.saveSlot = "courier";
  fs.writeFileSync(
    path.join(games, "recipes/resume.json"),
    JSON.stringify(savedIsland),
  );
  cli("adventure", "build", "--file", "recipes/resume.json", "--out", "island");
  const { play, embedding, input, progress } = cli(
    "adventure",
    "verify",
    "--out",
    "island",
  ).result;
  assert.deepEqual(
    progress.checked.map((c) => [c.branch, c.completed, c.cleared]),
    [
      [0, 1, true],
      [1, 1, true],
    ],
  );
  assert.deepEqual(input, {
    keyboard: true,
    tab: true,
    remap: true,
    gamepad: "simulated",
  });
  assert.deepEqual(play, {
    win: true,
    restart: true,
    deliveries: 3,
    routes: 2,
  });
  return {
    filename: pack.filename,
    bytes: pack.size,
    files: included.size,
    bundled: dependencies,
    orchard: verified.case,
    cachePins: {
      previous: previous.manifestHash,
      build: updatedBuild.manifestHash,
    },
    replay: playback.hash,
    win: win.hash,
    prism: prism.moves,
    studio: check,
    turns: sunset.game.reachable,
    platformLevels: bells.levels.length,
    templates: starters.map((t) => t.id),
    plannedTicks: planned.search.map((s) => s.ticks),
    testedActions: sunset.game.coverage.actions,
    adventure: play,
    embedding,
  };
}
