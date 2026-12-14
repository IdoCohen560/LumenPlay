import { test } from "node:test";
import assert from "node:assert/strict";
import two from "@dimforge/rapier2d-compat";
import three from "@dimforge/rapier3d-compat";
import { physics } from "../dist/physics.js";
await Promise.all([two.init(), three.init()]);
const close = (a, b, tol = 0.01) =>
  assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
for (const [dim, R] of [
  [2, two],
  [3, three],
]) {
  const v = (x, y, z = 0) => [x, y, z].slice(0, dim);
  function scene(t, opts = {}) {
    const sim = physics(R, { gravity: v(0, -10), ...opts });
    t.after(() => sim.destroy());
    return sim;
  }
  function floor(w, extra = {}) {
    w.add({
      id: "floor",
      kind: "fixed",
      position: v(0, -0.5),
      shape: { box: v(60, 1, 10) },
      ...extra,
    });
  }
  const label = dim === 2 ? "PH01" : "PH02";
  test(
    label +
      " stack resolves, triggers enter and exit, replay stays within tolerance",
    (t) => {
      function run() {
        const w = scene(t);
        floor(w);
        w.add({
          id: "gate",
          kind: "fixed",
          position: v(0, 4),
          shape: { box: v(5, 0.25, 5) },
          sensor: true,
        });
        for (let i = 0; i < 3; i++)
          w.add({
            id: "box" + i,
            kind: "dynamic",
            position: v(0, 5 + i * 1.1),
            shape: { box: v(1, 1, 1) },
          });
        const events = [],
          poses = [];
        for (let i = 0; i < 360; i++) {
          events.push(...w.step());
          if (i % 30 === 0) poses.push(...w.state("box2").position);
        }
        for (let i = 0; i < 3; i++)
          close(w.state("box" + i).position[1], 0.5 + i, 0.04);
        assert.equal(events.filter((e) => e.sensor && e.started).length, 3);
        assert.equal(events.filter((e) => e.sensor && !e.started).length, 3);
        assert.ok(events.some((e) => !e.sensor && e.started));
        assert.equal(w.tick, 360);
        return poses;
      }
      const first = run(),
        second = run();
      first.forEach((x, i) => close(x, second[i], 1e-5));
    },
  );
  test(
    label + " swept sphere, CCD, collision layers and ray exclusions",
    (t) => {
      const w = scene(t, { gravity: v(0, 0) });
      w.add({
        id: "wall",
        kind: "fixed",
        position: v(0, 0),
        shape: { box: v(0.05, 4, 4) },
        groups: 0x10001,
      });
      w.add({
        id: "trigger",
        kind: "fixed",
        position: v(-2, 0),
        shape: { box: v(0.1, 2, 2) },
        sensor: true,
      });
      w.step();
      const origin = v(-4, 0),
        dir = v(3, 0);
      assert.equal(w.ray(origin, dir, 7, { sensors: true }).id, "trigger");
      assert.equal(w.ray(origin, dir, 7, { ignore: "wall" }), null);
      assert.equal(w.ray(origin, dir, 7, { groups: 0x20002 }), null);
      const wall = w.ray(origin, dir, 7);
      close(wall.distance, 3.975);
      close(wall.normal[0], -1);
      const hit = w.sweep(origin, v(10, 0), 0.25);
      assert.equal(hit.id, "wall");
      close(hit.fraction, 0.3725, 0.001);
      for (const [id, groups, y] of [
        ["solid", 0x10001, 0],
        ["ghost", 0x20002, 1],
      ])
        w.add({
          id,
          groups,
          kind: "dynamic",
          position: v(-4, y),
          velocity: v(600, 0),
          continuous: true,
          shape: { ball: 0.2 },
        });
      const contacts = [...w.step(), ...w.step()];
      assert.ok(w.state("solid").position[0] < 0);
      assert.ok(w.state("ghost").position[0] > 5);
      assert.ok(
        contacts.every((e) => ![e.a, e.b].includes("ghost") || e.sensor),
      );
    },
  );
  test(label + " material friction and restitution change motion", (t) => {
    function measure(friction, bounce) {
      const w = scene(t);
      floor(w, { friction, bounce });
      w.add({
        id: "box",
        kind: "dynamic",
        position: v(0, 2),
        velocity: v(3, 0),
        shape: { box: v(1, 1, 1) },
        friction,
        bounce,
      });
      let upward = 0;
      for (let i = 0; i < 120; i++) {
        w.step();
        upward = Math.max(upward, w.state("box").velocity[1]);
      }
      return { speed: w.state("box").velocity[0], upward };
    }
    assert.ok(measure(0.8, 0).speed < 0.3);
    close(measure(0, 0).speed, 3, 0.1);
    assert.ok(measure(0, 0.9).upward > 3.5);
  });
  test(
    label + " rope, fixed joints, release, reset and invalid inputs",
    (t) => {
      const w = scene(t, { limit: 3 });
      w.add({
        id: "top",
        kind: "fixed",
        position: v(0, 5),
        shape: { ball: 0.1 },
      });
      w.add({
        id: "bob",
        kind: "dynamic",
        position: v(0, 4),
        shape: { ball: 0.15 },
      });
      w.joint("cable", "top", "bob", v(0, 0), v(0, 0), 2);
      for (let i = 0; i < 90; i++) w.step();
      close(w.state("bob").position[1], 3, 0.04);
      w.disconnect("cable");
      w.reset("bob", v(0, 4));
      w.joint("brace", "top", "bob", v(0, -1), v(0, 0));
      for (let i = 0; i < 60; i++) w.step();
      close(w.state("bob").position[1], 4, 0.03);
      w.remove("top");
      for (let i = 0; i < 60; i++) w.step();
      assert.ok(w.state("bob").position[1] < 1);
      assert.throws(() => w.ray(v(0, 0), v(0, 0), 5));
      assert.throws(() =>
        w.add({
          id: "oops",
          kind: "dynamic",
          position: v(0, 0),
          shape: { ball: -1 },
        }),
      );
      assert.throws(() => w.velocity("bob", v(0, Infinity)));
      assert.throws(() => w.move("bob", v(0, 0)));
      assert.equal(w.size, 1);
      w.destroy();
      w.destroy();
      assert.throws(() => w.step(), /closed/);
    },
  );
}

test("PH03 steps, allowed slopes, steep slopes and platform transport", (t) => {
  for (const shape of [{ box: [0.6, 1.6, 0.6] }, { capsule: [0.42, 0.38] }])
    for (const type of ["step", "platform", "ramp", "steep"]) {
      const w = physics(three, { gravity: [0, -9.8, 0] });
      t.after(() => w.destroy());
      w.add({
        id: "floor",
        kind: type === "platform" ? "kinematic" : "fixed",
        position: [0, -0.5, 0],
        shape: { box: [20, 1, 8] },
      });
      if (type === "step")
        w.add({
          id: "ledge",
          kind: "fixed",
          position: [2, 0.1, 0],
          shape: { box: [2, 0.2, 5] },
        });
      if (["ramp", "steep"].includes(type)) {
        const angle = type === "ramp" ? 0.3 : 1;
        w.add({
          id: "ramp",
          kind: "fixed",
          position: [1 + Math.cos(angle) * 2, Math.sin(angle) * 2 - 0.15, 0],
          shape: { box: [4, 0.2, 4] },
          rotation: [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)],
        });
      }
      w.add({ id: "p", kind: "kinematic", position: [0, 0.83, 0], shape });
      const ctrl = w.character("p", { stepHeight: 0.36, minWidth: 0.05 });
      w.step();
      let result;
      for (let i = 0; i < 110; i++) {
        if (type === "platform") w.move("floor", [0.02 * (i + 1), -0.5, 0]);
        result = ctrl.walk([type === "platform" ? 0 : 0.02, -0.004, 0]);
        w.step();
      }
      const [x, y] = w.state("p").position;
      assert.ok(result.grounded);
      if (type === "platform") {
        close(x, 2.2, 0.001);
        assert.equal(result.floor, "floor");
      }
      if (type === "step") {
        close(y, 1.015, 0.01);
        assert.equal(result.floor, "ledge");
      }
      if (type === "ramp") {
        assert.ok(y > 1.1 && x > 1.9);
        assert.equal(result.floor, "ramp");
      }
      if (type === "steep") assert.ok(x < 0.9 && y < 0.85);
      w.remove("p");
      assert.throws(() => ctrl.walk([0, 0, 0]), /closed/);
    }
});

test("PH03 wheel traction, steering, braking and reset on two surfaces", (t) => {
  const speeds = [];
  for (const friction of [0.015, 0.9]) {
    const w = physics(three, { gravity: [0, -9.81, 0] });
    t.after(() => w.destroy());
    w.add({
      id: "floor",
      kind: "fixed",
      position: [0, -0.5, 0],
      shape: { box: [150, 1, 150] },
      friction,
    });
    w.add({
      id: "car",
      kind: "dynamic",
      position: [0, 0.85, 0],
      shape: { box: [1.6, 0.45, 3] },
    });
    const car = w.vehicle("car");
    for (let i = 0; i < 50; i++) w.step();
    assert.ok(
      car.wheels().every((wheel) => wheel.contact && wheel.ground === "floor"),
    );
    car.drive({ throttle: 1 });
    for (let i = 0; i < 110; i++) w.step();
    const speed = w.state("car").velocity[2];
    speeds.push(speed);
    assert.ok(speed > 1);
    car.drive({ brake: 1 });
    for (let i = 0; i < 140; i++) w.step();
    assert.ok(Math.abs(w.state("car").velocity[2]) < 0.15);
    w.reset("car", [0, 0.85, 0]);
    close(w.state("car").position[2], 0);
    assert.deepEqual(w.state("car").velocity, [0, 0, 0]);
    assert.ok(car.wheels().every((wheel) => wheel.angle === 0));
    if (friction > 0.1) {
      car.drive({ steer: 0.25, throttle: 0.5 });
      for (let i = 0; i < 160; i++) w.step();
      assert.ok(Math.abs(w.state("car").position[0]) > 0.25);
    }
    car.destroy();
    car.destroy();
    assert.throws(() => car.drive({}), /closed/);
  }
  assert.ok(speeds[1] > 3 * speeds[0]);
});

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

test("simulate emits stable machine traces for both dimensions and rejects invalid data", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lumen simulate "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "scene.json");
  const recipe = JSON.parse(readFileSync("recipes/physics.json"));
  function run(data, status = 0) {
    writeFileSync(file, JSON.stringify(data));
    const p = spawnSync(
      process.execPath,
      ["cli/lumen.mjs", "simulate", "--file", file, "--json"],
      { encoding: "utf8", timeout: 10000 },
    );
    assert.equal(p.status, status, p.stdout.slice(0, 320));
    const result = JSON.parse(p.stdout);
    return result.ok ? result.result : result.diagnostics[0];
  }
  const trace = run(recipe);
  assert.equal(run(recipe).traceHash, trace.traceHash);
  assert.equal(trace.samples.length, 5);
  close(trace.samples.at(-1).poses.orb.position[1], 0.25);
  assert.ok(trace.contacts.some((e) => e.started && e.sensor));
  assert.equal(trace.rays[0].id, "ground");
  for (const patch of [
    { ticks: 0 },
    { samples: [90, 1] },
    { gravity: [0, -10, 0] },
    { commands: [{ tick: 5, body: "orb", action: "exec", value: [1, 1] }] },
    { url: "external" },
  ])
    run({ ...recipe, ...patch }, 2);
  recipe.gravity.push(0);
  for (const b of recipe.bodies) {
    b.position.push(0);
    if (b.shape === "box") b.size.push(3);
  }
  recipe.commands[0].value.push(0);
  recipe.rays[0].origin.push(0);
  recipe.rays[0].direction.push(0);
  const r = run(recipe);
  assert.equal(r.dimension, 3);
  assert.equal(r.rays[0].id, "ground");
  close(r.samples.at(-1).poses.orb.position[1], 0.25);
});
test("PH01 PH02 browser loads only the selected local WASM module under CSP", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const dim of [2, 3]) {
    const page = await browser.newPage();
    const files = [];
    await page.route("**/*", (route) => {
      const file = new URL(route.request().url()).pathname.slice(1);
      if (!file)
        return route.fulfill({
          headers: {
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'",
          },
          contentType: "text/html",
          body: "<body></body>",
        });
      files.push(file);
      if (!["physics.js", "solver.mjs"].includes(file)) return route.abort();
      return route.fulfill({
        contentType: "text/javascript",
        body: readFileSync(
          file === "physics.js"
            ? "dist/physics.js"
            : "node_modules/@dimforge/rapier" + dim + "d-compat/rapier.mjs",
        ),
      });
    });
    await page.goto("https://physics.test/");
    const y = await page.evaluate(async (dim) => {
      const { default: R } = await import("./solver.mjs");
      const { physics } = await import("./physics.js");
      await R.init();
      const w = physics(R, { gravity: [0, -10, 0].slice(0, dim) });
      w.add({
        id: "floor",
        kind: "fixed",
        position: [0, -0.5, 0].slice(0, dim),
        shape: { box: [30, 1, 5].slice(0, dim) },
      });
      w.add({
        id: "orb",
        kind: "dynamic",
        position: [0, 3, 0].slice(0, dim),
        shape: { ball: 0.25 },
      });
      for (let i = 0; i < 160; i++) w.step();
      const pos = w.state("orb").position;
      w.destroy();
      return pos[1];
    }, dim);
    close(y, 0.25);
    assert.deepEqual(files, ["solver.mjs", "physics.js"]);
    await page.close();
  }
});

import { breakable } from "../dist/physics.js";
test("PH04 fracture caps released pieces and rebuild reproduces a constrained prop", (t) => {
  const w = physics(three, { gravity: [0, -9.81, 0], limit: 12 });
  t.after(() => w.destroy());
  w.add({
    id: "anchor",
    kind: "fixed",
    position: [0, 4, 0],
    shape: { ball: 0.1 },
  });
  w.add({
    id: "floor",
    kind: "fixed",
    position: [0, -0.5, 0],
    shape: { box: [10, 1, 10] },
  });
  const pieces = Array.from({ length: 8 }, (_, i) => ({
    id: "piece" + i,
    kind: "dynamic",
    shape: { box: [0.3, 0.3, 0.3] },
    position: [(i - 3.5) * 0.5, 3, 0],
  }));
  const prop = breakable(w, "anchor", pieces, { threshold: 4, debrisLimit: 3 });
  function replay() {
    for (let i = 0; i < 60; i++) w.step();
    close(w.state("piece2").position[1], 3);
    assert.equal(prop.fracture(3.9), false);
    assert.equal(prop.fracture(4), true);
    assert.equal(prop.fracture(4), false);
    assert.equal(prop.debris, 3);
    assert.equal(w.size, 5);
    const trace = [];
    for (let i = 0; i < 120; i++) {
      w.step();
      if (i % 10 === 0) trace.push(w.state("piece2").position[1]);
    }
    close(trace.at(-1), 0.15);
    return trace;
  }
  const first = replay();
  prop.rebuild();
  assert.equal(prop.debris, 0);
  assert.equal(w.size, 10);
  const second = replay();
  first.forEach((y, i) => close(second[i], y, 0.005));
  prop.rebuild();
  for (const p of pieces) assert.deepEqual(w.state(p.id).position, p.position);
  prop.destroy();
  assert.equal(w.size, 2);
  assert.throws(() => breakable(w, "anchor", [pieces[0], pieces[0]]));
  assert.equal(w.size, 2);
});
