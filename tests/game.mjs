import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium, firefox } from "playwright";
import { serve } from "../server.mjs";
import { clock, clip } from "../dist/index.js";
test("stable timing and sprite playback", () => {
  for (const hz of [30, 60, 120, 144]) {
    let steps = 0;
    const run = clock(() => steps++);
    for (let i = 0; i < hz; i++) run(1 / hz);
    assert.equal(steps, 60);
    run(10);
    assert.equal(steps, 65);
    assert.throws(() => run(NaN));
  }
  assert.equal(clip(4, 8)(0.5), 0);
  assert.equal(clip(4, 8, false)(1), 3);
  assert.throws(() => clip(0, 2));
});
for (const engine of [chromium, firefox])
  test(engine.name(), { concurrency: true }, async (t) => {
    const server = serve(0);
    t.after(() => server.close());
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;
    assert.equal((await fetch(base + "/.git/config")).status, 404);
    const browser = await engine.launch();
    t.after(() => browser.close());
    const p = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.addInitScript(() => {
      window.clips = [];
      const original = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.clips.push([this.buffer.duration, this.context.state]);
        return original.apply(this, args);
      };
    });
    await p.goto(base);
    p.setDefaultTimeout(15000);
    await p.click("#start");
    assert.match(await p.innerText("p"), /Follow/);
    await p.click("#pause");
    await p.click("#sound");
    assert.equal(await p.innerText("#sound"), "Unmute");
    await p.click("#sound");
    await p.click("#pause");
    const box = await p.locator("canvas").boundingBox();
    const frames = p.evaluate(
      () =>
        new Promise((resolve) => {
          let last,
            intervals = [];
          function sample(now) {
            if (last) intervals.push(now - last);
            last = now;
            if (intervals.length === 120)
              resolve(intervals.sort((a, b) => a - b)[114]);
            else requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
        }),
    );
    for (const [i, h] of [270, 130, 395, 210, 345, 150].entries()) {
      await p.mouse.click(
        box.x + box.width / 2,
        box.y + (box.height * h) / 540,
      );
      await p.waitForFunction(
        (n) => document.querySelector("#score").textContent === n + " / 6",
        i + 1,
      );
    }
    console.log(engine.name(), "120 rAF intervals p95 ms", await frames);
    assert.equal(await p.innerText("h1"), "Home safe");
    const clips = await p.evaluate(() => window.clips);
    assert.equal(clips.length, 10);
    assert.ok(
      clips
        .slice(2)
        .every(([duration, state]) => duration > 0 && state === "running"),
    );
    await p.click("#start");
    assert.equal(await p.innerText("#score"), "0 / 6");
    await p.setViewportSize({ width: 390, height: 844 });
    await p.route("**/ping.wav", (r) =>
      r.fulfill({ status: 404, body: "missing" }),
    );
    await p.reload();
    await p.click("#start");
    assert.match(await p.innerText("aside"), /unavailable/);
    assert.match(await p.innerText("p"), /Follow/);
    assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    assert.equal(
      await p.evaluate(async () => {
        const { images } = await import("../dist/index.js");
        try {
          await images({ a: "https://example.org/file.png" });
        } catch (e) {
          return e.message;
        }
      }),
      "Local assets only",
    );
    assert.deepEqual(errors, []);
  });
