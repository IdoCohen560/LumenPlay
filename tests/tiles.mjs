import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { tileMap } from "../dist/tiles.js";

test("R02 sparse maps pan across negative coordinates without scanning distant chunks", () => {
  const map = tileMap({ tile: 8, frames: 4, chunk: 8, layers: 2 });
  for (let i = -5000; i < 5000; i++) map.set(0, i * 8, 0, 1);
  map.set(1, -1, 0, 2);
  const frame = map.batch({ x: -8, y: 0, width: 16, height: 8 }, [
    { layer: 0, x: 0, y: 0, frame: 3 },
    { layer: 1, x: 8000, y: 0, frame: 1 },
  ]);
  assert.equal(frame.probes, 4);
  assert.equal(frame.chunks, 3);
  assert.deepEqual([...frame.data], [8, 0, 1, 8, 0, 3, 0, 0, 2]);
  assert.equal(map.size, 10001);
  map.set(1, -1, 0, 0);
  assert.equal(map.size, 10000);
  for (const args of [
    [2, 0, 0, 1],
    [0, 0, 0, -1],
    [0, 1.2, 1, 2],
    [0, 0, 0, 5],
  ])
    assert.throws(() => map.set(...args));
  assert.throws(() => map.batch({ x: 0, y: 0, width: 1e10, height: 32 }));
  const limited = tileMap({ tile: 1, frames: 2, capacity: 1 });
  limited.set(0, 0, 0, 1);
  limited.set(0, 1, 0, 2);
  assert.throws(
    () => limited.batch({ x: 0, y: 0, width: 2, height: 1 }),
    /capacity/,
  );
});
for (const ratio of [1, 2])
  test(
    "R02 atlas golden pixels, layer ordering and one GPU submission at DPR " +
      ratio,
    async (t) => {
      const browser = await chromium.launch({
        args: ["--enable-unsafe-swiftshader"],
      });
      t.after(() => browser.close());
      const page = await browser.newPage({ deviceScaleFactor: ratio });
      await page.route("**/*", (route) =>
        route.request().url().endsWith("tiles.js")
          ? route.fulfill({
              contentType: "text/javascript",
              body: readFileSync("dist/tiles.js"),
            })
          : route.fulfill({
              contentType: "text/html",
              body: "<canvas></canvas>",
            }),
      );
      await page.goto("https://tile.test/");
      const result = await page.evaluate(async () => {
        const { tileMap, atlasRenderer } = await import("/tiles.js");
        const atlas = document.createElement("canvas");
        atlas.width = 4;
        atlas.height = 4;
        const ctx = atlas.getContext("2d");
        for (const [i, color] of ["red", "lime", "blue", "white"].entries()) {
          ctx.fillStyle = color;
          ctx.fillRect((i % 2) * 2, Math.floor(i / 2) * 2, 2, 2);
        }
        const map = tileMap({ tile: 2, frames: 4, layers: 2, chunk: 2 });
        for (let y = 0; y < 2; y++)
          for (let x = 0; x < 5; x++) map.set(0, x, y, 1 + ((x + y) % 3));
        map.set(1, 2, 1, 4);
        const canvas = document.querySelector("canvas");
        canvas.width = 6 * devicePixelRatio;
        canvas.height = 4 * devicePixelRatio;
        const gl = canvas.getContext("webgl2", { antialias: false });
        const render = atlasRenderer(gl, atlas, 2);
        const draw = gl.drawArraysInstanced.bind(gl);
        let calls = 0;
        gl.drawArraysInstanced = (...args) => {
          calls++;
          draw(...args);
        };
        const images = [];
        for (const x of [0, 2, 4]) {
          const frame = map.batch({ x, y: 0, width: 6, height: 4 }, [
            { layer: 0, frame: 4, x: 4, y: 0 },
          ]);
          render.draw(frame);
          const pixels = new Uint8Array(canvas.width * canvas.height * 4);
          gl.readPixels(
            0,
            0,
            canvas.width,
            canvas.height,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            pixels,
          );
          const rows = [];
          for (let y = canvas.height - 1; y >= 0; y--) {
            let row = "";
            for (let i = 0; i < canvas.width; i++) {
              const p = (y * canvas.width + i) * 4;
              row +=
                {
                  "255,0,0,255": "R",
                  "0,255,0,255": "G",
                  "0,0,255,255": "B",
                  "255,255,255,255": "W",
                }[pixels.slice(p, p + 4).join(",")] ?? "?";
            }
            rows.push(row);
          }
          images.push(rows);
        }
        render.destroy();
        render.destroy();
        return { images, calls, error: gl.getError() };
      });
      const golden = [
        ["RGW", "GBW"],
        ["GWR", "BWG"],
        ["WRG", "WGB"],
      ];
      const n = ratio * 2;
      assert.deepEqual(
        result.images,
        golden.map((grid) =>
          grid.flatMap((row) =>
            Array(n).fill([...row].map((v) => v.repeat(n)).join("")),
          ),
        ),
      );
      assert.equal(result.calls, 3);

      assert.equal(result.error, 0);
    },
  );

import { mkdtempSync, rmSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { tiles } from "../cli/tiles.mjs";
test("R02 tile authoring previews without writes, rejects bad bindings and exports a keyboard-pannable atlas", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lumen-map-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = "recipes/tiles.json";
  const plan = tiles(dir, { file, "dry-run": true });
  assert.deepEqual(readdirSync(dir), []);
  assert.equal(plan.storedChunks, 6);
  assert.equal(plan.visibleChunks, 4);
  assert.equal(plan.visibleTiles, 147);
  const sample = JSON.parse(readFileSync(file));
  sample.regions[0].rows[0] = "W".repeat(24);
  writeFileSync(join(dir, "tiles.json"), JSON.stringify(sample));
  assert.throws(() => tiles(dir, {}), /UNKNOWN_FRAME/);
  const site = join(dir, tiles(dir, { file }).output);
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1000, height: 680 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const asset =
      new URL(route.request().url()).pathname.slice("/map/".length) ||
      "index.html";
    if (!readdirSync(site).includes(asset)) return route.abort();
    return route.fulfill({
      body: readFileSync(join(site, asset)),
      contentType: {
        ".js": "text/javascript",
        ".json": "application/json",
        ".css": "text/css",
        ".html": "text/html",
        ".png": "image/png",
      }[extname(asset)],
    });
  });
  await page.goto("https://lumen.test/map/");
  await page
    .getByText("Camera 0, 0 · 4/6 chunks · 147 tiles · 1 draw")
    .waitFor({ timeout: 10000 });
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({
      path: join(process.env.LUMEN_CAPTURE, "tile-preview.png"),
    });
  const strip = await page.evaluate(
    async (encoded) => {
      const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))], {
          type: "image/png",
        }),
      );
      const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext(
        "2d",
      );
      ctx.drawImage(bitmap, 0, 0);
      const row = ctx.getImageData(
        115,
        Math.floor(bitmap.height * 0.55),
        760,
        1,
      ).data;
      bitmap.close();
      return row.filter((c, i) => i % 4 === 0 && c < 200).length;
    },
    (await page.locator("canvas").screenshot()).toString("base64"),
  );
  assert.equal(strip, 0, "Grass or water leaked into the continuous sand path");
  await page.focus("canvas");
  await page.keyboard.press("ArrowRight");
  await page.getByText(/Camera 16, 0 · 6\/6 chunks/).waitFor({ timeout: 5000 });
  await page.locator("button").click();
  await page.getByText(/Camera 0, 0/).waitFor({ timeout: 5000 });
  assert.deepEqual(errors, []);
});
