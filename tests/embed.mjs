import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { serveFixture } from "../release/serve.mjs";
import { chromium, firefox, webkit } from "playwright";
import { embed } from "../release/embed.mjs";
const engines = [chromium, firefox];
if (process.env.LUMEN_WEBKIT) engines.push(webkit);
for (const engine of engines)
  test(
    "REL02 nested static deployment, focus, navigation, sound and remount in " +
      engine.name(),
    async (t) => {
      const site = await embed();
      const errors = [];
      const { origin, close: shutdown } = await serveFixture(site);
      t.after(shutdown);
      const browser = await engine.launch(
        engine === webkit && process.env.LUMEN_WEBKIT !== "1"
          ? { executablePath: process.env.LUMEN_WEBKIT }
          : {},
      );
      t.after(() => browser.close());
      const page = await browser.newPage({
        viewport: { width: 1366, height: 900 },
        serviceWorkers: "block",
      });
      page.setDefaultTimeout(10000);
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/*", (r) => {
        if (new URL(r.request().url()).origin === origin) return r.continue();
        errors.push("external request");
        return r.abort();
      });
      await page.addInitScript(() => {
        if (window === top) {
          window.audioEvents = [];
          return;
        }
        const prototype = AudioContext.prototype;
        for (const method of ["resume", "close"]) {
          const original = prototype[method];
          prototype[method] = function (...args) {
            const events = parent.audioEvents;
            events.push(method);
            return original.apply(this, args).then((v) => {
              events.push(this.state);
              return v;
            });
          };
        }
      });
      const notes = page.locator("#notes"),
        board = page.frameLocator('iframe[title="Prism"]'),
        orchard = page.frameLocator('iframe[title="Orchard"]');
      const open = async () => {
        await page.click("#mount");
        await board.locator("canvas[data-state]").waitFor();
        await orchard.getByText("0 / 3").waitFor();
        assert.ok(await notes.evaluate((e) => e === document.activeElement));
      };
      const close = async () => {
        await page.click("#remove");
        await page.waitForFunction(() => !document.querySelector("iframe"));
        assert.equal(page.frames().length, 1);
      };
      await page.goto(origin + "/games/index.html");
      await open();
      await page.keyboard.type("first");
      assert.equal(await notes.inputValue(), "first");
      await board.locator("#audio").click();
      await board.locator("#audio[aria-pressed=true]").waitFor();
      assert.deepEqual(await page.evaluate(() => window.audioEvents), [
        "resume",
        "running",
      ]);
      await board.locator("canvas").click();
      await page.keyboard.press("ArrowUp");
      assert.equal(await board.locator("output").innerText(), "01");
      await orchard.locator("canvas").focus();
      await page.keyboard.down("ArrowRight");
      await orchard.getByText("1 / 3").waitFor();
      await page.keyboard.up("ArrowRight");
      assert.equal(await board.locator("output").innerText(), "01");
      await close();
      assert.ok(
        (await page.evaluate(() => window.audioEvents)).includes("close"),
      );
      await notes.fill("");
      await page.keyboard.type("host");
      assert.equal(await notes.inputValue(), "host");
      await page.click("a");
      await page.waitForURL("**/away.html");
      await page.goBack();
      await page.waitForURL("**/games/index.html");
      const cdp =
        engine === chromium ? await page.context().newCDPSession(page) : null;
      const memory = [];
      async function sample(cycle, readings = memory) {
        if (!cdp) return;
        await cdp.send("HeapProfiler.collectGarbage");
        readings.push({
          cycle,
          ...(await cdp.send("Memory.getDOMCounters")),
          ...(await cdp.send("Runtime.getHeapUsage")),
        });
      }
      await open();
      await close();
      await sample(0);
      for (let i = 1; i <= 20; i++) {
        await open();
        assert.equal(
          await board.locator("#audio").getAttribute("aria-pressed"),
          "false",
        );
        await close();
        if (i % 5 === 0) await sample(i);
      }
      await notes.fill("");
      await page.keyboard.type("after");
      assert.equal(await notes.inputValue(), "after");
      assert.deepEqual(errors, []);
      function checkRetention(points) {
        for (const point of points) {
          assert.equal(point.documents, 1);
          assert.ok(point.jsEventListeners <= points[0].jsEventListeners);
          assert.ok(point.nodes <= points[0].nodes, JSON.stringify(points));
        }
      }
      checkRetention(memory);
      const desktop = page.viewportSize();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload();
      const batch = page.locator("#batch");
      const checkpoint = page.locator("#progress");
      // Interrupt within the same task, even if the warmup loads in one frame.
      await page.evaluate(() => {
        document.querySelector("#batch").click();
        document.querySelector("#stop").click();
      });
      await checkpoint.filter({ hasText: "Reload to restart" }).waitFor();
      assert.equal(await batch.isEnabled(), false);
      assert.equal(page.frames().length, 1);
      await page.reload();
      const audioFault = "**/games/Prism/index.html";
      await page.route(audioFault, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: '<canvas data-state="loaded"></canvas><button id="audio" aria-pressed="true"></button>',
        }),
      );
      await batch.click();
      await checkpoint
        .filter({ hasText: "0 / 20 · Prism did not start muted" })
        .waitFor();
      assert.equal(await batch.isEnabled(), false);
      assert.equal(page.frames().length, 1);
      await page.unroute(audioFault);
      await page.reload();
      await batch.click();
      const checkpoints = [],
        readings = [];
      await checkpoint.filter({ hasText: "0 / 20 · Record" }).waitFor();
      assert.equal(await batch.isEnabled(), true);
      assert.equal(await page.isEnabled("#mount"), false);
      await sample(0, readings);
      for (const count of [5, 10, 15, 20]) {
        await batch.click();
        const expected = count + " / 20 · Record";
        // Surface a terminal host error immediately, including the failed cycle.
        await checkpoint
          .filter({
            hasText: new RegExp("^" + expected + "|Reload to restart"),
          })
          .waitFor({ timeout: 90000 });
        const progress = await checkpoint.innerText();
        assert.ok(progress.startsWith(expected), progress);
        assert.equal(page.frames().length, 1);
        assert.equal(await batch.isEnabled(), count < 20);
        assert.equal(await page.isEnabled("#mount"), count === 20);
        checkpoints.push(count);
        await sample(count, readings);
      }
      checkRetention(readings);
      await notes.fill("typing still works");
      assert.equal(await notes.inputValue(), "typing still works");
      assert.deepEqual(errors, []);
      t.diagnostic(
        JSON.stringify({
          engine: engine.name(),
          version: browser.version(),
          viewport: desktop,
          hostExercise: {
            viewport: page.viewportSize(),
            checkpoints,
            memory: readings,
          },
          cycles: 20,
          memory,
        }),
      );
    },
  );

for (const engine of engines)
  test(
    "REL02 missing scene, failed writes, damaged checkpoints, reduced motion and high DPI in " +
      engine.name(),
    async () => {
      const { resilience } = await import("../cli/resilience.mjs");
      const report = await resilience(engine.name());
      assert.equal(report.deviceVerified, false);
      assert.equal(report.scene404, 1);
      assert.equal(report.siblingPickups, 1);
      assert.ok(report.reducedMotion && report.motionRestored);
      assert.ok(report.undoWithoutStorage && report.hostInput);
      assert.equal(report.restoredMoves, 1);
      assert.deepEqual(report.checkpointRecovery, {
        fallbackMoves: 1,
        repairedMoves: 0,
      });
      assert.equal(report.surface.dpr, 2);
      assert.deepEqual(
        report.surface.pixels,
        report.surface.css.map((n) => n * 2),
      );
    },
  );

test("The memory-only website fixture matches normal CLI exports byte for byte", async (t) => {
  const { default: fs } = await import("node:fs");
  const { default: path } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { create, snapshot } = await import("../cli/project.mjs");
  const { execute } = await import("../cli/runner.mjs");
  const site = await embed();
  const dir = fs.mkdtempSync(path.join(tmpdir(), "lp-fixture-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, template] of [
    ["Orchard", "collect"],
    ["Prism", "prism"],
  ]) {
    const root = path.join(dir, name);
    create(root, 42, {}, template);
    if (template === "collect")
      fs.writeFileSync(
        path.join(root, "rules.json"),
        JSON.stringify({ speed: 300, winCount: 3 }),
      );
    const state = snapshot(root);
    const { output } = await execute(
      "build",
      root,
      { base: "/games/" + name + "/" },
      state,
      {},
    );
    for (const file of [...Object.keys(state.files), "lumen-build.json"])
      assert.deepEqual(
        site[name + "/" + file],
        fs.readFileSync(path.join(root, output, file)),
      );
  }
});

test("REL02 WebGL recovery restores exact pixels and the next camera view renders", async () => {
  const { resilience } = await import("../cli/resilience.mjs");
  const r = await resilience("chromium", { graphics: true });
  assert.equal(r.deviceVerified, false);
  assert.ok(r.headless && r.contextRestored);
  assert.equal(r.before, r.restored);
  assert.match(r.before, /^sha256:[a-f0-9]{64}$/);
  assert.notEqual(r.moved, r.before);
  assert.equal(r.step, 1);
});

test("Remount failure reports the checkpoint and cause without page content", async (t) => {
  const { measureRemounts } = await import("../cli/remount.mjs");
  const site = await embed();
  // The measurement must read the DOM even when a game has installed
  // its own wrappers for methods on its document and elements.
  site["Prism/index.html"] = `
    <button id="audio" aria-pressed="true">private fixture text</button>
    <script>
      document.querySelector = () => { throw Error("unexpected child lookup") };
      document.getElementById("audio").getAttribute = () => "false";
    </script>
    <canvas data-state="loaded"></canvas>`;
  const server = await serveFixture(site);
  t.after(server.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  await assert.rejects(
    measureRemounts(browser, server.origin, false),
    (error) => {
      assert.equal(error.exit, 6);
      assert.deepEqual(error.diagnostic, {
        code: "REMOUNT_INCOMPLETE",
        cycle: 0,
        phase: "counters",
        status: "audio",
        scriptErrors: 0,
        blockedRequests: 0,
        frames: 1,
      });
      return true;
    },
  );
});

test("Remount counters detect deliberately retained arrays after both game frames leave", async (t) => {
  const { measureRemounts } = await import("../cli/remount.mjs");
  const site = await embed();
  site["host.js"] = String(site["host.js"]).replace(
    "completed++;",
    "completed++; (window.retained ??= []).push(Array(4096).fill(completed));",
  );
  const server = await serveFixture(site, true);
  t.after(server.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { samples, warnings } = await measureRemounts(
    browser,
    server.origin,
    false,
  );
  assert.deepEqual(
    samples.map((r) => r.cycle),
    [0, 5, 10, 15, 20],
  );
  assert.ok(samples.every((r) => r.documents === 1));
  assert.ok(samples.at(-1).bytes - samples[0].bytes > 250000);
  assert.ok(warnings.includes("MEMORY_GROWTH"));
});

test("Audio probe and Prism captions distinguish an unavailable Web Audio API from a failed start", async (t) => {
  const { audioProbe } = await import("../cli/tools.mjs");
  const server = await serveFixture(await embed());
  t.after(server.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.evaluate(() => {
    window.AudioContext = class {
      constructor() {
        throw new Error("private diagnostic");
      }
    };
  });
  assert.equal(await audioProbe(page), "failed");
  await page.addInitScript(() => {
    window.AudioContext = undefined;
  });
  await page.goto(server.origin + "/games/Prism/index.html");
  assert.equal(await audioProbe(page), "unavailable");
  await page.locator("canvas[data-state]").waitFor();
  await page.click("#audio");
  assert.ok(await page.isDisabled("#audio"));
  assert.equal(await page.textContent("#audio"), "Silent");
  assert.equal(await page.getAttribute("#audio", "aria-pressed"), "false");
  await page.click("summary");
  await page.check("#captions");
  await page.click("summary");
  await page.locator("canvas").focus();
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.textContent("#cue"), "[Step]");
  assert.equal(await page.innerText("output"), "01");
});

for (const engine of engines)
  test("REL02 native touch control in " + engine.name(), async (t) => {
    const files = Object.fromEntries(
      ["touch.html", "touch.js", "host.css"].map((file) => [
        file,
        readFileSync(new URL("../release/" + file, import.meta.url)),
      ]),
    );
    const { origin, close, requests } = await serveFixture(files);
    t.after(close);
    const browser = await engine.launch(
      engine === webkit && process.env.LUMEN_WEBKIT !== "1"
        ? { executablePath: process.env.LUMEN_WEBKIT }
        : {},
    );
    t.after(() => browser.close());
    const page = await browser.newPage({
      hasTouch: true,
      viewport: { width: 320, height: 568 },
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const report = async () =>
      JSON.parse(await page.locator("#report").inputValue());
    await page.goto(origin + "/games/touch.html");
    const target = page.locator("#target");
    assert.equal((await report()).status, "ready");
    assert.equal((await report()).subtleCrypto, true);
    await target.tap();
    const first = await report();
    assert.equal(first.status, "complete", JSON.stringify(first));
    assert.equal(first.deviceVerified, false);
    assert.ok(first.events.every((e) => e.trusted));
    await target.tap();
    assert.equal((await report()).status, "multiple");
    await page.reload();
    await target.click();
    assert.notEqual((await report()).status, "complete");
    await page.reload();
    await target.evaluate((e) => e.click());
    assert.equal((await report()).status, "untrusted");
    await target.evaluate((e) => {
      for (let i = 0; i < 50; i++) e.click();
    });
    const bounded = await report();
    assert.equal(bounded.events.length, 32);
    assert.equal(bounded.status, "overflow");
    await page.reload();
    await page.evaluate(() =>
      document.addEventListener("touchend", (e) => e.stopPropagation(), true),
    );
    await target.tap();
    assert.equal((await report()).status, "no-touch-end");
    await page.reload();
    await page.evaluate(() =>
      document.addEventListener("click", (e) => e.stopPropagation(), true),
    );
    await target.tap();
    assert.equal((await report()).status, "no-click");
    assert.deepEqual(errors, []);
    assert.ok(requests.every((n) => Object.hasOwn(files, n)));
  });
