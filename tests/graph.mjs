import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
test("ED03 material graph compiles to matching GLSL, particles and cycle diagnostics", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-graph-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "graph.json");
  fs.copyFileSync("recipes/graph.json", file);
  function run(...args) {
    const r = spawnSync(process.execPath, [
      "cli/lumen.mjs",
      "graph",
      "--project",
      dir,
      "--json",
      ...args,
    ]);
    const data = JSON.parse(r.stdout);
    assert.equal(r.status, data.ok ? 0 : 2);
    return data;
  }
  const base = run().result;
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  let attempts = 0;
  const { promise: ready, resolve: release } = Promise.withResolvers();
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== "https://lab.test" || !/^\/[\w.-]+$/.test(u.pathname))
      return r.abort();
    if (u.pathname === "/graph.json" && ++attempts === 1) {
      await ready;
      return r.fulfill({ status: 503, body: "Unavailable" });
    }
    return r.fulfill({
      path: path.join(dir, base.output, path.basename(u.pathname)),
    });
  });
  await page.goto("https://lab.test/index.html", {
    waitUntil: "domcontentloaded",
  });
  assert.equal(await page.locator("#status").textContent(), "Loading graph…");
  for (const control of ["#save", "#tick", "#reset", "#apply"])
    assert.ok(await page.isDisabled(control));
  release();
  await page.getByRole("button", { name: "Try again" }).click();
  await page.locator("#save:enabled").waitFor();
  assert.equal(attempts, 2);
  const text = (id) => page.locator(id).textContent();
  assert.equal(await text("pre"), base.compiled.variant.fragment);
  const pixel = () =>
    page.evaluate(() => {
      const gl = document.querySelector("#surface").getContext("webgl2");
      const rgba = new Uint8Array(4);
      gl.readPixels(320, 320, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      return [...rgba];
    });
  const before = await pixel();
  assert.ok(before[1] > 50);
  await page.getByLabel("jade weight").fill("0.15");
  await page.getByLabel("count").fill("12");
  await page.click("#apply");
  assert.notDeepEqual(await pixel(), before);
  assert.match(await text("#stats"), /12 live/);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#save"),
  ]);
  fs.writeFileSync(file, fs.readFileSync(await download.path()));
  const updated = run("--dry-run").result;
  assert.notEqual(updated.digest, base.digest);
  assert.equal(updated.compiled.burst.count, 12);
  assert.equal(await text("pre"), updated.compiled.variant.fragment);
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({
      path: path.join(process.env.LUMEN_CAPTURE, "graph.png"),
    });
  await page.getByLabel("jade A").selectOption("pearl");
  await page.click("#apply");
  assert.ok(await page.isDisabled("#save"));
  const d = JSON.parse(fs.readFileSync(file));
  d.nodes[2].inputs[0] = "pearl";
  fs.writeFileSync(file, JSON.stringify(d));
  const error = run("--out", "invalid").diagnostics[0];
  assert.equal(error.reason, "CYCLE pearl");
  assert.equal(await text("#status"), error.reason);
  assert.equal(fs.existsSync(path.join(dir, "invalid")), false);
  for (const [k, v] of [
    ["op", "eval"],
    ["weight", 5],
    ["color", "malformed"],
  ]) {
    const invalid = JSON.parse(fs.readFileSync("recipes/graph.json"));
    invalid.nodes[0][k] = v;
    fs.writeFileSync(file, JSON.stringify(invalid));
    assert.equal(run("--dry-run").diagnostics[0].code, "INVALID_RECIPE");
  }
});
