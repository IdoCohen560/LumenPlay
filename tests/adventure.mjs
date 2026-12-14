import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  cpSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { adventure } from "../cli/adventure.mjs";
test("DATA04 adventure publishes coherent versions, restores a prior game and verifies both routes", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "adventure space "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync("recipes", join(root, "recipes"), { recursive: true });
  const file = join(root, "recipes", "post.json");
  const out = "public",
    dir = join(root, out),
    index = join(dir, "index.html");
  const run = (cmd, args = {}) => adventure(root, cmd, { out, ...args });
  const a = await run("build", { file });
  const original = readFileSync(index, "utf8");
  const names = readdirSync(dir);
  const path = join(root, "recipes", "firefly.json");
  const media = JSON.parse(readFileSync(path));
  media.tracks[1].notes[0] = 60;
  writeFileSync(path, JSON.stringify(media));
  const b = await run("build", { file });
  assert.notEqual(b.revision, a.revision);
  assert.deepEqual(b.compiled, ["track:pickup"]);
  const added = readdirSync(dir).filter((n) => !names.includes(n));
  assert.equal(added.filter((n) => n.endsWith(".wav")).length, 1);
  assert.ok(added.every((n) => n.endsWith(".json") || n.endsWith(".wav")));
  await run("activate", { revision: a.revision });
  assert.equal(readFileSync(index, "utf8"), original);
  const recipe = JSON.parse(readFileSync(file));
  recipe.walk = "absent";
  writeFileSync(file, JSON.stringify(recipe));
  await assert.rejects(run("build", { file }), /MISSING_CLIP/);
  assert.equal(readFileSync(index, "utf8"), original);
  const { play, embedding, input } = await run("verify");
  assert.deepEqual(input, {
    keyboard: true,
    tab: true,
    remap: true,
    gamepad: "simulated",
  });
  assert.deepEqual(embedding, {
    offscreen: true,
    audioSuspended: true,
    manualPausePreserved: true,
    resumed: true,
  });
  assert.deepEqual(play, {
    win: true,
    restart: true,
    deliveries: 3,
    routes: 2,
  });
  const runtime = JSON.parse(
    readFileSync(join(dir, a.revision + ".json")),
  ).runtime;
  writeFileSync(join(dir, runtime, "game.js"), "untrusted()");
  await assert.rejects(run("verify"), /ADVENTURE_MISMATCH/);
});

import { spawnSync } from "node:child_process";
import { defaultMission } from "../adventure/mission.js";

test("Custom 3D routes independently select goals, finish mode, dialogue and ending", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "lp-mission-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync("recipes", join(root, "recipes"), { recursive: true });
  const file = join(root, "recipes/post.json");
  const game = JSON.parse(readFileSync(file));
  game.mission = defaultMission(game);
  game.saveSlot = "courier";
  const routes = (game.mission.routes = [
    {
      label: "Express",
      stops: [1, 2],
      finish: "last",
      ending: "Iris is awake",
    },
    {
      label: "Round trip",
      stops: [2, 0, 1],
      finish: "home",
      ending: "Back before sunrise",
    },
  ]);
  game.lights[2].prompt = "iris";
  const speech = !!spawnSync("/usr/bin/ffmpeg", ["-filters"], {
    encoding: "utf8",
  }).stdout?.includes(" flite ");
  const build = async (data, voice = false) => {
    writeFileSync(file, JSON.stringify(data));
    return adventure(root, "build", { file, out: "site", speech: voice });
  };
  async function invalid(modify, code, pointer) {
    const invalidGame = structuredClone(game);
    modify(invalidGame.mission.routes);
    await assert.rejects(
      build(invalidGame),
      (e) => e.diagnostic?.code === code && e.diagnostic.pointer === pointer,
    );
  }
  await invalid(
    (r) => (r[1].stops = [0, 0]),
    "DUPLICATE_ROUTE_STOP",
    "/mission/routes/1/stops/1",
  );
  await invalid(
    (r) => (r[0].stops = [7]),
    "UNKNOWN_ROUTE_STOP",
    "/mission/routes/0/stops/0",
  );
  await invalid(
    (r) => (r[0].label = r[1].label),
    "DUPLICATE_ROUTE_LABEL",
    "/mission/routes/1/label",
  );
  for (const quality of [
    { resolution: "auto", shadows: "on", targetHz: 0 },
    { resolution: "unlimited", shadows: "auto", targetHz: 60 },
    { resolution: "full", shadows: "yes", targetHz: 120 },
  ]) {
    await assert.rejects(build({ ...game, quality }), (e) =>
      e.diagnostic?.pointer?.startsWith("/quality/"),
    );
  }
  game.controls = {
    up: ["KeyI"],
    left: ["KeyJ"],
    down: ["KeyK"],
    right: ["KeyL"],
    run: ["Space"],
    gamepad: "off",
  };
  await assert.rejects(
    build({ ...game, controls: { ...game.controls, right: ["KeyL", "KeyI"] } }),
    (e) =>
      e.diagnostic.code === "DUPLICATE_CONTROL" &&
      e.diagnostic.pointer === "/controls/right/1" &&
      e.diagnostic.conflict === "/controls/up/0",
  );
  for (const key of [
    "Escape",
    "Tab",
    "F5",
    "ControlLeft",
    "Enter",
    "AltLeft",
    "MetaRight",
    "KeyAA",
  ]) {
    await assert.rejects(
      build({ ...game, controls: { ...game.controls, up: [key] } }),
      (e) => e.diagnostic.pointer === "/controls/up/0",
    );
  }
  game.quality = {
    targetHz: 30,
    resolution: "reduced",
    shadows: "off",
    antialias: false,
  };
  await assert.rejects(build(game), /INVALID_WAYPOINT_PROMPT/);
  assert.ok(!readdirSync(root).includes("site"));
  const mediaFile = join(root, "recipes/firefly.json");
  const media = JSON.parse(readFileSync(mediaFile));
  media.dialogue.push({
    id: "iris",
    locale: "en",
    speaker: "Iris",
    text: "Look for the violet light.",
  });
  writeFileSync(mediaFile, JSON.stringify(media));
  const built = await build(game, speech);
  assert.deepEqual(built.mission, routes);
  assert.equal(built.progress.slot, "courier");
  const subtitle = structuredClone(game);
  subtitle.mission.intro = "New instructions";
  assert.equal(
    (await build(subtitle, speech)).progress.digest,
    built.progress.digest,
  );
  subtitle.mission.routes[0].stops.reverse();
  assert.notEqual(
    (await build(subtitle, speech)).progress.digest,
    built.progress.digest,
  );
  await build(game, speech);
  assert.deepEqual(built.quality, game.quality);
  const verified = await adventure(root, "verify", { out: "site" });
  assert.equal(verified.revision, built.revision);
  assert.deepEqual(
    verified.progress.checked.map((c) => [
      c.branch,
      c.completed,
      c.next,
      c.cleared,
    ]),
    [
      [0, 1, 2, true],
      [1, 1, 0, true],
    ],
  );
  assert.equal(verified.input.gamepad, "disabled");
  assert.deepEqual(verified.controls, game.controls);
  assert.deepEqual(
    verified.runs,
    routes.map((route, branch) => ({
      ...route,
      branch,
      prompts: [{ id: "iris", voiced: speech }],
    })),
  );
});

test("UX03 mission saves reject impossible stops, rewards, time and completed runs", async () => {
  const { validDelivery } = await import("../adventure/mission.js");
  const routes = [
    { stops: [1], finish: "last" },
    { stops: [0, 1], finish: "home" },
  ];
  const record = { branch: 1, completed: 2, found: [1, 3], elapsedMs: 4200 };
  const valid = (v) => validDelivery(v, routes, 4);
  assert.ok(valid(record));
  assert.ok(valid(null));
  assert.ok(valid({ ...record, branch: 0, completed: 0 }));
  for (const change of [
    { branch: 2 },
    { branch: "1" },
    { branch: 0, completed: 1 },
    { completed: 3 },
    { completed: -1 },
    { found: [1, 1] },
    { found: [4] },
    { found: [-1] },
    { found: ["0"] },
    { elapsedMs: -1 },
    { elapsedMs: Infinity },
    { elapsedMs: 1.5 },
  ]) {
    assert.equal(valid({ ...record, ...change }), false);
  }
});

import { islandTravel } from "../adventure/travel.js";
test("AI01 island planner bounds each slice, avoids wall corners and abandons superseded searches", () => {
  const wall = (height) => ({ center: [0, 1, 0], size: [1, 2, height] });
  const goal = { x: 12, z: 0 };
  const { plan, inside, clear } = islandTravel(25, [wall(12)]);
  assert.equal(clear(-12, 0, 12, 0), false);
  assert.equal(clear(-12, 8, 12, 8), true);
  assert.equal(clear(-0.7, 6.15, -0.65, 6.2), false);
  assert.equal(clear(-0.7, 6.17, -0.65, 6.22), true);
  assert.deepEqual(plan(-12, 0, { x: -10, z: 0 }).next(), {
    done: true,
    value: [{ x: -10, z: 0 }],
  });
  assert.deepEqual(plan(-12, 0, { x: 0, z: 0 }).next().value, []);
  const cancelled = plan(-12, 0, goal);
  assert.equal(cancelled.next().done, false);
  cancelled.return();
  assert.equal(cancelled.next().done, true);
  function run(search) {
    let expanded = 0;
    for (let n = 0; n < 14001; n++) {
      const result = search.next();
      if (result.done) return result.value;
      assert.ok(
        result.value > expanded &&
          result.value - expanded <= 1024 &&
          result.value < 14000,
      );
      expanded = result.value;
    }
    assert.fail("search never completed");
  }
  for (const start of [
    { x: -12, z: 0 },
    { x: -12.061, z: 0.197 },
    { x: 12.012, z: -0.5 },
  ]) {
    const end = { x: -start.x, z: 0 };
    const route = run(plan(start.x, start.z, end));
    assert.ok(route.length > 1);
    assert.deepEqual(route.at(-1), end);
    let prior = start;
    for (const p of route) {
      assert.ok(inside(p.x, p.z));
      assert.ok(clear(prior.x, prior.z, p.x, p.z));
      for (let i = 0; i <= 50; i++) {
        const x = prior.x + ((p.x - prior.x) * i) / 50,
          z = prior.z + ((p.z - prior.z) * i) / 50;
        assert.ok(Math.abs(x) >= 0.68 || Math.abs(z) >= 6.18);
      }
      prior = p;
    }
  }
  assert.deepEqual(run(islandTravel(25, [wall(52)]).plan(-12, 0, goal)), []);
});
