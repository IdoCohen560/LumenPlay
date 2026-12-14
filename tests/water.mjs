import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { waves, wavePeak } from "../dist/water.js";

test("PH06 FX04 fixed edge, symmetry, decay, rest and instability checks", () => {
  const n = 33,
    cpu = waves(n),
    i = 2 * (16 * n + 16);
  assert.equal(cpu.step(), 0);
  assert.throws(() => cpu.step({ x: 0, y: 1, strength: 1 }));
  assert.throws(() => cpu.step({ x: 5, y: 1, strength: NaN }));
  assert.throws(() => waves(257));
  assert.throws(() => wavePeak(Float32Array.of(9)));
  assert.throws(() => wavePeak(Float32Array.of(NaN)));
  cpu.step({ x: 16, y: 16, strength: 1 });
  assert.equal(cpu.state[i], Math.fround(0.975));
  cpu.step();
  assert.ok(cpu.state[i + 2] > 0);
  assert.equal(cpu.state[i + 2], cpu.state[i - 2 * n]);
  for (let t = 0; t < 600; t++) {
    assert.ok(cpu.step() < 2);
    for (let j = 0; j < n; j++)
      for (const k of [j, n * (n - 1) + j, j * n, j * n + n - 1])
        assert.equal(cpu.state[k * 2], 0);
  }
  assert.ok(wavePeak(cpu.state) < 0.001);
});

test("R06 PH06 FX04 exported WebGPU water, checkpoints, material tiers and device loss", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-water-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const run = (...extra) =>
    JSON.parse(
      execFileSync(process.execPath, [
        "cli/lumen.mjs",
        "water",
        "--project",
        root,
        "--json",
        "--file",
        "recipes/water.json",
        ...extra,
      ]),
    ).result;
  const dry = run("--dry-run");
  assert.deepEqual(fs.readdirSync(root), []);
  const { output, digest } = run();
  assert.equal(dry.digest, digest);
  const browser = await chromium.launch({
    args: [
      "--enable-unsafe-webgpu",
      "--enable-unsafe-swiftshader",
      "--use-angle=vulkan",
      "--enable-features=Vulkan",
      "--use-vulkan=swiftshader",
      "--disable-vulkan-surface",
    ],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 740, height: 780 } });
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/probe")
      return r.fulfill({
        contentType: "text/html",
        body: '<canvas width="128" height="128"></canvas><canvas></canvas>',
      });
    if (u.origin !== "https://fixture.test" || !/^\/[\w.-]+$/.test(u.pathname))
      return r.abort();
    return r.fulfill({
      path: path.join(root, output, path.basename(u.pathname)),
    });
  });
  await page.goto("https://fixture.test/probe");
  const results = await page.evaluate(async () => {
    const { waterSurface, waves } = await import("./water.js");
    const canvases = document.querySelectorAll("canvas");
    let device;
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      device = await request.apply(this, args);
      return device;
    };
    const reports = [];
    for (const tier of ["high", "low"]) {
      const n = 41,
        reference = waves(n),
        surface = await waterSurface(...canvases, n, tier);
      const report = {
        backend: surface.backend,
        material: surface.material,
        reason: surface.reason,
        errors: [],
      };
      const compare = async () => {
        const field = await surface.snapshot();
        report.errors.push(
          Math.max(...field.map((v, i) => Math.abs(v - reference.state[i]))),
        );
      };
      const run = async (count, s) => {
        await surface.advance(count, s);
        for (let j = 0; j < count; j++) reference.step(j === 0 ? s : undefined);
      };
      await run(1, { x: 20, y: 20, strength: 1 });
      await compare();
      await run(60, { x: 1, y: 39, strength: -0.8 });
      await run(60);
      await compare();
      await run(13, { x: 6, y: 9, strength: 0.7 });
      if (!device) throw Error("No WebGPU device " + surface.reason);
      report.beforeLoss = surface.backend;
      device.destroy();
      await device.lost;
      report.afterLoss = surface.backend;
      report.cause = surface.reason;
      await run(1);
      await compare();
      report.fallbackVisible = !canvases[1].hidden && canvases[0].hidden;
      surface.dispose();
      reports.push(report);
    }
    navigator.gpu.requestAdapter = async () => null;
    const cpu = await waterSurface(...canvases, 21, "high");
    await cpu.advance(2, { x: 10, y: 10, strength: 1 });
    const unavailable = [
      cpu.backend,
      cpu.material,
      cpu.reason,
      (await cpu.snapshot())[440],
    ];
    cpu.dispose();
    return { reports, unavailable };
  });
  t.diagnostic(JSON.stringify({ results, errors }));
  for (const [i, r] of results.reports.entries()) {
    assert.equal(r.backend, "webgpu");
    assert.equal(r.material, i ? "simple" : "reflective");
    assert.equal(r.beforeLoss, "webgpu");
    assert.equal(r.afterLoss, "cpu");
    assert.equal(r.cause, "device lost");
    assert.ok(r.fallbackVisible);
    assert.ok(r.errors.every((e) => e < 0.00001));
  }
  assert.deepEqual(results.unavailable.slice(0, 3), [
    "cpu",
    "simple",
    "adapter unavailable",
  ]);
  assert.ok(results.unavailable[3] > 0);
  await page.goto("https://fixture.test/index.html");
  await page.waitForFunction(
    () => document.querySelector("output").value === "webgpu / reflective",
    null,
    { timeout: 10000 },
  );
  await page.click("#toggle");
  const canvas = page.locator("canvas:visible:not(#spray)");
  await page.locator("#spray").evaluate((el) => (el.hidden = true));
  const a = await canvas.screenshot();
  await page.click("#drop");
  await page.waitForTimeout(120);
  const b = await canvas.screenshot();
  assert.ok(
    !a.equals(b),
    "visible WebGPU output must change independently of spray",
  );
  await page.locator("#spray").evaluate((el) => (el.hidden = false));
  assert.ok(
    await page.evaluate(() =>
      document
        .querySelector("#spray")
        .getContext("2d")
        .getImageData(0, 0, 640, 640)
        .data.some((channel) => channel),
    ),
  );
  await page.click("#toggle");
  await page.waitForTimeout(660);
  await page.click("#toggle");
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({
      path: path.join(process.env.LUMEN_CAPTURE, "water.png"),
    });
  assert.deepEqual(errors, []);
});
