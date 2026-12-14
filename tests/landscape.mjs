import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import {
  terrain,
  cellWindow,
  detail,
  hidden,
  frustum,
} from "../dist/landscape.js";
test("FX02 seeded terrain shares normals, edges and triangle collision surfaces", () => {
  const a = terrain(12, -1, 0),
    b = terrain(12, 0, 0),
    c = terrain(12, -1, 1);
  const repeat = terrain(12, -1, 0);
  for (const key of ["positions", "normals", "indices"])
    assert.deepEqual(a[key], repeat[key]);
  assert.notDeepEqual(a.positions, terrain(13, -1, 0).positions);
  const vertex = (data, k) => data.slice(k * 3, k * 3 + 3);
  for (const key of ["positions", "normals"])
    for (let i = 0; i <= 32; i++) {
      assert.deepEqual(vertex(a[key], 33 * i + 32), vertex(b[key], 33 * i));
      assert.deepEqual(vertex(a[key], 33 * 32 + i), vertex(c[key], i));
    }
  for (let i = 0; i < a.indices.length; i += 3) {
    const vertices = a.indices.slice(i, i + 3);
    const mean = (axis) =>
      vertices.reduce((sum, k) => sum + a.positions[3 * k + axis], 0) / 3;
    assert.ok(Math.abs(a.height(mean(0), mean(2)) - mean(1)) < 1e-10);
  }
  assert.equal(a.height(0, 32), b.height(0, 32));
  assert.throws(() => a.height(0.1, 1));
  assert.throws(() => terrain(0, 0, 0, 1e6));
});
test("R07 eviction before allocation, adjacent movement, teleport and clear", () => {
  let live = 0;
  const cells = cellWindow(
    1,
    () => {
      assert.ok(++live <= 9);
      return {};
    },
    () => live--,
  );
  for (const i of [0, -1, -2, -1, 0, 1, 100, 0]) {
    cells.move(i, 0);
    assert.equal(live, 9);
  }
  assert.throws(() => cells.move(Infinity, 0));
  cells.clear();
  cells.clear();
  assert.equal(live, 0);
});
test("R04 partial exposure and boundary cases remain visible", () => {
  const solid = { min: [-1, -1, -1], max: [1, 1, 1] };
  const tree = { min: [-0.5, -0.5, -5], max: [0.5, 0.5, -4] };
  assert.ok(hidden([0, 0, 4], tree, solid));
  assert.ok(!hidden([0, 0, 0], tree, solid));
  assert.ok(!hidden([3, 0, 4], tree, solid));
  assert.ok(!hidden([0, 0, 4], { ...tree, max: [3, 0.5, -4] }, solid));
  assert.ok(!hidden([0, 0, 4], { ...tree, max: [8 / 3, 0.5, -4] }, solid));
  const sees = frustum([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  assert.ok(sees(solid));
  assert.ok(!sees(tree));
  let previous;
  assert.deepEqual(
    [9, 10, 11, 10, 9, 8].map((n) => (previous = detail(n, 10, previous, 1))),
    [0, 0, 1, 1, 1, 0],
  );
});
test("R04 R07 FX02 exported route matches unculled pixels with bounded cells and GPU geometries", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-forest-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const run = (...extra) =>
    JSON.parse(
      execFileSync(process.execPath, [
        "cli/lumen.mjs",
        "landscape",
        "--project",
        root,
        "--file",
        "recipes/forest.json",
        "--json",
        ...extra,
      ]),
    ).result;
  const dry = run("--dry-run");
  assert.deepEqual(fs.readdirSync(root), []);
  const { output, trace } = run();
  assert.deepEqual(dry.trace, trace);
  assert.deepEqual(
    trace.map((t) => t.trees),
    [1999, 1999, 1999, 2000, 1999, 1999],
  );
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 720, height: 600 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== "https://fixture.test" ||
      !/^\/nested\/[\w.-]+$/.test(url.pathname)
    )
      return route.abort();
    return route.fulfill({
      path: path.join(root, output, path.basename(url.pathname)),
    });
  });
  await page.goto("https://fixture.test/nested/index.html");
  await page.waitForSelector("canvas[data-report]", { timeout: 10000 });
  const samples = await page.evaluate((count) => {
    const canvas = document.querySelector("canvas"),
      toggle = document.querySelector("input");
    const read = () => JSON.parse(canvas.dataset.report);
    return Array.from({ length: count }, () => {
      const stats = read(),
        before = canvas.toDataURL();
      toggle.click();
      const same = before === canvas.toDataURL(),
        all = read();
      toggle.click();
      document.querySelector("#next").click();
      return { stats, same, all };
    });
  }, trace.length);
  t.diagnostic(JSON.stringify(samples.map(({ stats }) => stats)));
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({
      path: path.join(process.env.LUMEN_CAPTURE, "forest.png"),
    });
  assert.deepEqual(errors, []);
  assert.ok(samples[0].stats.blocked > 0);
  for (const [i, { stats, same, all }] of samples.entries()) {
    assert.ok(same, "pixel mismatch at " + i);
    assert.equal(stats.resident, 25);
    assert.equal(stats.loaded - stats.released, 25);
    assert.equal(stats.terrainBytes, 960600);
    assert.equal(stats.trees, trace[i].trees);
    assert.equal(all.near + all.far, stats.trees);
    assert.equal(
      stats.near + stats.far + stats.blocked + stats.outside,
      stats.trees,
    );
    assert.ok(stats.near && stats.far && stats.outside);
    assert.ok(stats.calls <= 28 && stats.geometries <= 28);
  }
});

test("landscape review traverses twice per viewport without publishing the site", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "forest-review-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const args = [
    "cli/lumen.mjs",
    "landscape",
    "--project",
    root,
    "--file",
    "recipes/forest.json",
    "--review",
    "shots",
    "--json",
  ];
  for (const extra of [["--out", "demo"], ["--dry-run"]]) {
    assert.throws(
      () => execFileSync(process.execPath, [...args, ...extra]),
      (e) =>
        e.status === 2 &&
        JSON.parse(e.stdout).diagnostics[0].code === "UNEXPECTED_OPTION",
    );
    assert.deepEqual(fs.readdirSync(root), []);
  }
  const { result, artifacts } = JSON.parse(
    execFileSync(process.execPath, args),
  );
  assert.deepEqual(fs.readdirSync(root), ["shots"]);
  assert.equal(artifacts.length, 5);
  const review = JSON.parse(
    fs.readFileSync(path.join(root, "shots/review.json")),
  );
  assert.deepEqual(review.frames, result.review.frames);
  assert.deepEqual(
    review.frames.map((f) => f.layout),
    ["desktop", "desktop", "mobile", "mobile"],
  );
  assert.ok(review.frames.every((f) => !f.overflowX));
  for (const run of result.runs) {
    assert.equal(run.samples.length, 12);
    assert.ok(run.samples.every((s, i) => s.step === i % 6 && s.moveMs >= 0));
    assert.ok(
      run.samples.every(
        (s) => s.pixelsMatch && s.resident === 25 && s.geometries <= 28,
      ),
    );
    assert.ok(run.samples[6].loaded > run.samples[0].loaded);
  }
  assert.equal(result.runs.length, 2);
  assert.throws(
    () => execFileSync(process.execPath, args),
    (e) => e.status === 3,
  );
});

test("terrain normals use centered world heights even on size limits and signed edges", () => {
  for (const size of [1, 5, 32, 254]) {
    const tile = (x, z) => terrain(4294967295, x, z, size);
    const center = tile(-1, 0),
      west = tile(-2, 0),
      east = tile(0, 0),
      north = tile(-1, -1),
      south = tile(-1, 1);
    function height(x, z) {
      const t =
        x < -size
          ? west
          : x > 0
            ? east
            : z < 0
              ? north
              : z > size
                ? south
                : center;
      return t.height(x, z);
    }
    for (const i of new Set([0, Math.floor(size / 2), size])) {
      for (let j = 0; j <= size; j++) {
        const x = i - size,
          z = j;
        const dx = height(x - 1, z) - height(x + 1, z),
          dz = height(x, z - 1) - height(x, z + 1);
        const len = Math.hypot(dx, 2, dz);
        const k = (j * (size + 1) + i) * 3;
        assert.deepEqual(
          center.normals.slice(k, k + 3),
          new Float32Array([dx / len, 2 / len, dz / len]),
        );
      }
    }
  }
});
