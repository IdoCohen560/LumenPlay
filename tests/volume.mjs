import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
test("FX03 visual simulation, fixed views, reduced motion and quality budgets", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-volume-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { result } = JSON.parse(
    execFileSync(process.execPath, [
      "cli/lumen.mjs",
      "volume",
      "--project",
      root,
      "--json",
      "--file",
      "recipes/volume.json",
    ]),
  );
  assert.equal(result.visualSimulation, true);
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== "https://fixture.test" || !/^\/[\w.-]+$/.test(u.pathname))
      return r.abort();
    return r.fulfill({
      path: path.join(root, result.output, path.basename(u.pathname)),
    });
  });
  await page.goto("https://fixture.test/index.html");
  await page.waitForFunction(
    () => document.querySelector("output").value.includes("20 steps"),
    null,
    { timeout: 8000 },
  );
  assert.match(await page.textContent("body"), /Visual simulation/);
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({
      path: path.join(process.env.LUMEN_CAPTURE, "volume.png"),
    });
  const results = await page.evaluate(async () => {
    const { volume } = await import("./volume.js");
    const c = document.createElement("canvas");
    c.width = c.height = 80;
    const gl = c.getContext("webgl2");
    const renderer = volume(gl, 911);
    function view(medium, tier, time = 3, yaw = 0) {
      renderer.draw(medium, tier, time, yaw, 0.25);
      const bytes = new Uint8Array(4 * 80 * 80);
      gl.readPixels(0, 0, 80, 80, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      return bytes;
    }
    const diff = (a, b) =>
      a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / (80 * 80 * 3);
    const samples = ["fire", "smoke", "cloud", "fog"].map((m) => {
      const high = view(m, "high");
      const low = view(m, "low"),
        reduced = view(m, "reduced");
      return {
        m,
        low: diff(high, low),
        reduced: diff(high, reduced),
        repeat: diff(high, view(m, "high")),
        animation: diff(high, view(m, "high", 3.6)),
        yaw: diff(high, view(m, "high", 3, 0.9)),
      };
    });
    renderer.dispose();
    return { samples, error: gl.getError() };
  });
  t.diagnostic(JSON.stringify(results));
  assert.equal(results.error, 0);
  for (const sample of results.samples) {
    assert.equal(sample.repeat, 0);
    assert.ok(sample.low > 0 && sample.low < 15);
    assert.ok(sample.reduced > 0 && sample.reduced < 35);
    assert.ok(sample.animation > 0.1 && sample.yaw > 0.1);
  }
  await page.selectOption("#tier", "high");
  assert.equal(await page.locator("canvas").getAttribute("width"), "448");
  await page.click("#play");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(
    () => document.querySelector("canvas").width === 160,
  );
  assert.equal(await page.textContent("#play"), "Play");
  assert.deepEqual(errors, []);
});
