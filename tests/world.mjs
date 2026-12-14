import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { once } from "node:events";
import { serve } from "../server.mjs";
import {
  random,
  track,
  scenes,
  collisions,
  performanceBudget,
  cache,
  clock,
} from "../dist/index.js";
test("world transitions and animation", () => {
  let count = 0;
  const scene = {
    update() {
      count++;
    },
    draw() {},
    destroy() {
      count += 10;
    },
  };
  const w = scenes(scene);
  w.change(() => ({ ...scene }));
  assert.equal(count, 0);
  w.update(0.02);
  w.destroy();
  w.destroy();
  assert.equal(count, 21);
  assert.equal(
    track(
      [
        [0, 0],
        [2, 10],
      ],
      true,
    )(3),
    5,
  );
  assert.throws(() =>
    track([
      [2, 0],
      [2, 3],
    ]),
  );
  const a = random(12),
    b = random(12);
  for (let i = 0; i < 50; i++) assert.equal(a(), b());
  const update = clock(() => count++, 120);
  update(1 / 60);
  assert.equal(count, 23);
});
test("collision pairs and quality recovery", () => {
  const items = [9, 0, 5, 15].map((x) => ({ x, y: 0, w: 6, h: 2 }));
  const pairs = [];
  collisions()(items, (a, b) => pairs.push([a.x, b.x]));
  assert.deepEqual(pairs, [
    [0, 5],
    [5, 9],
  ]);
  assert.equal(items[0].x, 9);
  const budget = performanceBudget();
  for (const fps of [10, 15, 20, 25, 30])
    for (let i = 0; i < fps; i++) budget.sample(1 / fps);
  assert.equal(budget.scale, 0.5);
  for (let i = 0; i < 1100; i++) budget.sample(1 / 60);
  assert.equal(budget.scale, 1);
});
test("cache shares work and releases late results", async () => {
  const freed = [];
  const c = cache(
    async (key) => key,
    (item) => freed.push(item),
  );
  const a = c.get("x");
  assert.equal(c.get("x"), a);
  c.clear();
  await assert.rejects(a);
  await c.get("x");
  c.clear();
  await Promise.resolve();
  assert.deepEqual(freed, ["x", "x"]);
});
test("Orbital renders, scores, pauses and accepts keyboard input", async (t) => {
  const server = serve(0);
  t.after(() => server.close());
  await once(server, "listening");
  const b = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 640, height: 500 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("http://127.0.0.1:" + server.address().port + "/orbit/");
  p.setDefaultTimeout(12000);
  await p.click("button");
  await p.waitForFunction(() =>
    document.querySelector("p").textContent.endsWith("· 1"),
  );
  await p.click("button");
  assert.equal(await p.innerText("button"), "Resume");
  await p.click("button");
  await p.keyboard.down("ArrowRight");
  await p.waitForFunction(
    () => document.querySelector("button").textContent === "Retry",
  );
  await p.keyboard.up("ArrowRight");
  await p.click("button");
  await p.waitForFunction(() =>
    document.querySelector("p").textContent.endsWith("· 0"),
  );
  assert.deepEqual(errors, []);
});

test("PERF02 adaptive sweep agrees with pair oracle across layouts and movement", () => {
  const rand = random(109);
  const sweep = collisions();
  for (const mode of ["column", "row", "same", "mixed", "cluster", "sparse"]) {
    const boxes = Array.from({ length: 100 }, (_, id) => ({
      id,
      x: mode === "same" || mode === "column" ? 1 : rand() * 100,
      y: mode === "same" || mode === "row" ? 1 : rand() * 100,
      w: mode === "mixed" ? 1 + rand() * 60 : mode === "cluster" ? 30 : 1,
      h: mode === "mixed" ? 1 + rand() * 60 : mode === "cluster" ? 30 : 1,
    }));
    for (let frame = 0; frame < 3; frame++) {
      const expected = [],
        actual = [];
      for (const a of boxes)
        for (const b of boxes)
          if (
            a.id < b.id &&
            Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) &&
            Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y)
          )
            expected.push(a.id * 100 + b.id);
      sweep(boxes, (a, b) =>
        actual.push(Math.min(a.id, b.id) * 100 + Math.max(a.id, b.id)),
      );
      assert.deepEqual(
        actual.sort((a, b) => a - b),
        expected,
      );
      boxes.forEach((box, i) => {
        assert.equal(box.id, i);
        box.x += rand();
        box.y -= rand();
      });
    }
  }
});
test("PERF03 backs out ineffective cuts and retains beneficial scaling", () => {
  function feed(b, hz, seconds) {
    for (let i = 0; i < hz * seconds; i++) b.sample(1 / hz);
  }
  for (const hz of [30, 50]) {
    const b = performanceBudget();
    feed(b, hz, 10);
    assert.equal(b.scale, 1);
  }
  const b = performanceBudget();
  feed(b, 40, 1);
  feed(b, 55, 4);
  assert.ok(b.scale < 1);
  feed(b, 60, 20);
  assert.equal(b.scale, 1);
});
