import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { motion } from "../dist/motion.js";
const markers = [
  { phase: 0.25, name: "left" },
  { phase: 0.75, name: "right" },
];
const states = {
  idle: { duration: 2 },
  walk: { duration: 1, sync: "gait", markers },
  run: { duration: 0.5, sync: "gait", markers },
};
test("AN01 interruptible fades preserve weights and deliver each stride event once", () => {
  const m = motion(states, "idle");
  m.change("walk", 0.4);
  const frame = m.advance(0.2);
  assert.deepEqual(
    frame.samples.map((s) => s.weight),
    [0.5, 0.5],
  );
  m.change("run", 0.2);
  const middle = m.advance(0.1);
  assert.deepEqual(
    middle.samples.map((s) => s.weight),
    [0.5, 0.25, 0.25],
  );
  assert.deepEqual(
    middle.events.map((e) => e.name),
    ["left"],
  );
  assert.equal(middle.samples[0].seconds * 2, middle.samples[1].seconds);
  const events = m.advance(1).events;
  assert.deepEqual(
    events.map((e) => e.name),
    ["right", "left", "right", "left"],
  );
  assert.ok(Math.abs(events[0].offset - 0.175) < 1e-8);
  m.change("idle", 0);
  assert.deepEqual(m.advance(0.5).events, []);
  for (const hz of [30, 60, 120]) {
    const gait = motion(states, "walk");
    const steps = Array.from({ length: hz * 3 }, () =>
      gait.advance(1 / hz),
    ).flatMap((f) => f.events);
    assert.deepEqual(
      steps.map((e) => e.name),
      ["left", "right", "left", "right", "left", "right"],
    );
  }
  assert.throws(() => motion({ bad: { duration: 0 } }, "bad"));
  assert.throws(() => m.advance(Infinity));
  assert.throws(() => m.change("missing"));
});
test("R01 Canvas fallback, pixel ceiling, camera switch and idempotent disposal", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.route("**/*", (r) =>
    r.request().url().endsWith("render.js")
      ? r.fulfill({
          contentType: "text/javascript",
          body: readFileSync("dist/render.js"),
        })
      : r.fulfill({
          contentType: "text/html",
          body: '<canvas style="width:600px;height:400px"></canvas>',
        }),
  );
  await page.goto("https://display.test/");
  const result = await page.evaluate(async () => {
    const { display } = await import("./render.js");
    const canvas = document.querySelector("canvas");
    canvas.getContext("2d");
    const log = [];
    const screen = display(
      canvas,
      "first",
      {
        webgl2() {
          throw Error("unexpected");
        },
        "2d"(ctx) {
          return {
            resize: ({ width, height }) => log.push(width * height),
            render: (id) => {
              ctx.fillRect(0, 0, 5, 5);
              log.push(id);
            },
            dispose: () => log.push("closed"),
          };
        },
      },
      { pixelLimit: 240000 },
    );
    screen.draw();
    const errors = [];
    for (const value of [-1, 0, 0.24, 1.1, NaN, Infinity]) {
      try {
        screen.setResolutionScale(value);
      } catch (e) {
        errors.push(e.name);
      }
    }
    screen.setResolutionScale(0.5);
    const pending = [screen.resolutionScale, canvas.width, canvas.height];
    screen.draw();
    const reduced = [
      canvas.clientWidth,
      canvas.clientHeight,
      canvas.width,
      canvas.height,
    ];
    screen.setResolutionScale(0.5);
    screen.draw();
    screen.setResolutionScale(1);
    canvas.style.width = "100px";
    screen.switchCamera("second");
    screen.draw();
    screen.destroy();
    screen.destroy();
    try {
      screen.setResolutionScale(1);
    } catch (e) {
      errors.push(e.message);
    }
    return [screen.backend, log, screen.draw(), pending, reduced, errors];
  });
  assert.deepEqual(result, [
    "2d",
    [240000, "first", 60000, "first", "first", 160000, "second", "closed"],
    false,
    [0.5, 600, 400],
    [600, 400, 300, 200],
    [...Array(6).fill("RangeError"), "Display closed"],
  ]);
});

test("AN01 crossfade samples drive a real bone through an interrupted gait and return to rest", async () => {
  const T = await import("three");
  const root = new T.Group(),
    bone = new T.Bone();
  bone.name = "leg";
  root.add(bone);
  const m = new T.AnimationMixer(root);
  const actions = {};
  for (const [id, angle] of [
    ["idle", 0],
    ["walk", 0.4],
    ["run", 0.8],
  ]) {
    const q = new T.Quaternion()
      .setFromAxisAngle(new T.Vector3(1, 0, 0), angle)
      .toArray();
    const track = new T.QuaternionKeyframeTrack(
      "leg.quaternion",
      [0, states[id].duration],
      [...q, ...q],
    );
    actions[id] = m
      .clipAction(new T.AnimationClip(id, states[id].duration, [track]))
      .play();
  }
  const gait = motion(states, "idle");
  function sample(dt) {
    for (const action of Object.values(actions)) action.weight = 0;
    for (const sample of gait.advance(dt).samples) {
      actions[sample.id].weight = sample.weight;
      actions[sample.id].time = sample.seconds;
    }
    m.update(0);
    return bone.rotation.x;
  }
  assert.equal(sample(0), 0);
  gait.change("walk", 0.4);
  assert.ok(Math.abs(sample(0.2) - 0.2) < 0.0001);
  gait.change("run", 0.2);
  assert.ok(Math.abs(sample(0) - 0.2) < 0.0001);
  assert.ok(Math.abs(sample(0.1) - 0.5) < 0.0001);
  assert.ok(Math.abs(sample(0.1) - 0.8) < 0.0001);
  gait.change("idle", 0.1);
  assert.ok(Math.abs(sample(0.1)) < 0.0001);
  m.stopAllAction();
});
