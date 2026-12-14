import test from "node:test";
import assert from "node:assert/strict";
import { clock, random } from "../dist/index.js";
import {
  session,
  pool,
  adapters,
  replay,
  firstDivergence,
} from "../dist/systems.js";

test("CORE04 events, transition validity, update order and listener teardown", () => {
  const app = session("menu", {
    menu: ["play"],
    play: ["retry"],
    retry: ["play"],
  });
  const seen = [];
  app.listen("transition", (t) => seen.push(t.to));
  app.system(2, () => seen.push("animate"));
  const stop = app.system(1, () => seen.push("physics"));
  assert.throws(() => app.enter("retry"));
  app.enter("play");
  app.tick(1 / 60);
  stop();
  app.enter("retry");
  app.enter("play");
  app.tick(1 / 60);
  assert.deepEqual(seen, [
    "play",
    "physics",
    "animate",
    "retry",
    "play",
    "animate",
  ]);
  app.destroy();
  assert.equal(app.signal.aborted, true);
  assert.throws(() => app.tick(1 / 60));
  assert.throws(() => app.enter("retry"));
});
test("CORE05 recycled objects never accept stale handles or accumulate listeners", () => {
  const app = session("wave", { wave: [] });
  let allocated = 0,
    hits = 0;
  const p = pool(() => ({ serial: ++allocated }), 1000);
  let old;
  for (let round = 0; round < 12; round++) {
    const wave = Array.from({ length: 1000 }, () => p.acquire());
    assert.throws(() => p.acquire());
    if (old) assert.equal(p.get(old), undefined);
    for (const id of wave) app.listen("hit", () => hits++, p.signal(id));
    app.emit("hit", 0);
    assert.equal(hits, 1000 * (round + 1));
    for (const id of wave) p.release(id);
    assert.equal(p.size, 0);
    old = wave[0];
  }
  assert.equal(allocated, 1000);
  p.destroy();
  app.destroy();
});
test("CORE07 only host-selected adapters run and cleanup is idempotent", () => {
  const calls = [];
  const host = adapters({
    draw: () => {
      calls.push("mount");
      return () => calls.push("unmount");
    },
  });
  const manifest = { api: 1, id: "draw", capabilities: ["sprites"] };
  assert.deepEqual(host.inspect(manifest).capabilities, ["sprites"]);
  assert.throws(() => host.mount({ ...manifest, api: 2 }));
  assert.throws(() => host.mount({ ...manifest, hook: "run" }));
  assert.throws(() => host.mount({ ...manifest, id: "unknown" }));
  assert.deepEqual(calls, []);
  const unload = host.mount(manifest);
  unload();
  unload();
  assert.deepEqual(calls, ["mount", "unmount"]);
});
test("CORE09 compare seeded state at fixed ticks across rendering cadences", () => {
  function record(hz, delta = 1) {
    const rng = random(41);
    let x = 0;
    const trace = replay([
      { tick: 17, action: delta },
      { tick: 70, action: -3 },
    ]);
    const run = clock(() =>
      trace.step((actions) => {
        for (const action of actions) x += action;
        x += rng();
        return { x };
      }),
    );
    for (let i = 0; i < hz * 2; i++) run(1 / hz);
    return trace.hashes;
  }
  const a = record(30);
  assert.equal(a.length, 120);
  assert.equal(firstDivergence(a, record(120)), null);
  assert.equal(firstDivergence(a, record(120, 2)), 17);
  assert.equal(firstDivergence(a, a.slice(0, 90)), 90);
});

test("CORE06 queue limits, early cancellation and late results", async () => {
  const { jobs } = await import("../dist/systems.js");
  let complete;
  const queue = jobs(() => new Promise((r) => (complete = r)), {
    parallel: 1,
    limit: 2,
  });
  const scene = session("play", { play: [] });
  const first = queue.run(1, scene.signal);
  const second = queue.run(2, scene.signal);
  await assert.rejects(queue.run(3), /queue full/);
  scene.destroy();
  complete(99);
  await assert.rejects(first, { name: "AbortError" });
  await assert.rejects(second, { name: "AbortError" });
  assert.equal(queue.size, 0);
  queue.destroy();
  await assert.rejects(queue.run(1), { name: "AbortError" });
});
test("CORE06 real browser workers match local simulation and cancel on scene disposal", async (t) => {
  const { chromium } = await import("playwright");
  const { readFileSync } = await import("node:fs");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const url = "https://queue.invalid/";
  await page.route("**/*", (r) => {
    const name = r.request().url().slice(url.length);
    if (!name)
      return r.fulfill({ body: "<html></html>", contentType: "text/html" });
    if (name === "work.js")
      return r.fulfill({
        contentType: "text/javascript",
        body: "onmessage=e=>{let x=0;for(let i=0;i<e.data;i++)x=Math.imul(33,x)+i|0;postMessage(x)}",
      });
    if (name === "systems.js")
      return r.fulfill({
        contentType: "text/javascript",
        body: readFileSync(new URL("../dist/systems.js", import.meta.url)),
      });
    return r.abort();
  });
  await page.goto(url);
  const result = await page.evaluate(async () => {
    const { jobs, session } = await import("/systems.js");
    function sum(n) {
      let x = 0;
      for (let i = 0; i < n; i++) x = (Math.imul(33, x) + i) | 0;
      return x;
    }
    const scene = session("playing", { playing: [] });
    const thread = jobs(
      () => {
        throw Error("Expected worker");
      },
      { worker: () => new Worker("/work.js") },
    );
    const local = jobs(sum);
    const samples = await Promise.all([thread.run(100000), local.run(100000)]);
    const pending = thread.run(1e8, scene.signal);
    scene.destroy();
    const cancel = await pending.catch((e) => e.name);
    local.destroy();
    thread.destroy();
    return { samples, cancel, active: thread.size };
  });
  assert.equal(result.samples[0], result.samples[1]);
  assert.equal(result.cancel, "AbortError");
  assert.equal(result.active, 0);
});
