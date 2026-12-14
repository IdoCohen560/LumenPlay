import fs from "node:fs";
import path from "node:path";
import {
  read,
  parse,
  safe,
  requireValue,
  encode,
  hash,
  fail,
} from "./common.mjs";
import { record, integer, array, check } from "./recipe.mjs";
import { publish } from "./project.mjs";
import { threeFiles } from "./model.mjs";
import { forest } from "../dist/forest.js";
const coord = integer(-10000, 10000);
export const landscapeSchema = record({
  schemaVersion: { const: 1 },
  seed: integer(0, 4294967295),
  radius: integer(1, 3),
  trees: integer(1, 128),
  lod: integer(8, 64),
  removed: array(record({ x: coord, z: coord, tree: integer(0, 127) }), 512),
  route: array(record({ x: coord, z: coord }), 32, 1),
});
export async function landscape(root, v, response) {
  requireValue(
    v.review === undefined || (v.out === undefined && !v["dry-run"]),
    "UNEXPECTED_OPTION",
  );
  const config = parse(
    read(v.file ?? path.join(root, "forest.json"), "forest"),
    "forest",
  );
  check(landscapeSchema, config, "");
  requireValue(
    config.removed.every((r) => r.tree < config.trees),
    "UNKNOWN_TREE",
  );
  const output = v.out ?? "forest-preview";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  const world = forest(config);
  const trace = config.route.map(world.move);
  world.cells.clear();
  if (!v["dry-run"]) {
    const files = landscapeFiles(config);
    if (v.review !== undefined) {
      const shots = (await import("./review.mjs")).review(root, v.review);
      const runs = await traverse(files, config, shots);
      const digest = hash(
        encode(
          Object.entries(files).map(([name, bytes]) => [name, hash(bytes)]),
        ),
      );
      return {
        trace,
        runs,
        review: shots.save(
          "landscape",
          "landscape",
          hash(files["forest.json"]),
          digest,
          response,
        ),
      };
    }
    publish(safe(path.join(root, output)), files);
  }
  return { output, dryRun: !!v["dry-run"], trace };
}

// Compare the two draws in the same context, with identical camera and LOD history.
function compareTrees(advance) {
  const canvas = document.querySelector("canvas");
  const gl = canvas.getContext("webgl2");
  const toggle = document.querySelector("input");
  const read = () => JSON.parse(canvas.dataset.report);
  const pixels = () => {
    const data = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(
      0,
      0,
      canvas.width,
      canvas.height,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data,
    );
    return new Uint32Array(data.buffer);
  };
  if (advance) document.querySelector("#next").click();
  const stats = read(),
    before = pixels();
  toggle.click();
  const all = read(),
    after = pixels();
  toggle.click();
  return {
    ...stats,
    unculled: all.near + all.far,
    pixelsMatch: before.every((v, i) => v === after[i]),
    valid:
      toggle.checked &&
      !gl.isContextLost() &&
      gl.getError() === gl.NO_ERROR &&
      before.some((v) => v !== before[0]),
  };
}

async function traverse(files, config, shots) {
  const { chromium } = await import("playwright");
  const browser = await chromium
    .launch({
      args: ["--enable-unsafe-swiftshader"],
    })
    .catch(() =>
      fail(5, "BROWSER_UNAVAILABLE", {
        browser: "chromium",
        remedy: "Install the matching Playwright Chromium build.",
      }),
    );
  const runs = [];
  try {
    for (const viewport of [
      { width: 960, height: 640 },
      { width: 390, height: 844 },
    ]) {
      const page = await browser.newPage({ viewport, serviceWorkers: "block" });
      const base = "https://fixture.test/forest/";
      let error = false;
      page.on("pageerror", () => {
        error = true;
      });
      await page.route("**/*", (route) => {
        const url = route.request().url(),
          file = url.slice(base.length);
        if (!url.startsWith(base) || !Object.hasOwn(files, file)) {
          error = true;
          return route.abort();
        }
        return route.fulfill({
          body: files[file],
          contentType: {
            ".html": "text/html",
            ".js": "text/javascript",
            ".css": "text/css",
            ".json": "application/json",
          }[path.extname(file)],
        });
      });
      await page.goto(base + "index.html");
      await page.waitForSelector("canvas[data-report]", { timeout: 15000 });
      const samples = [],
        world = forest(config);
      const n = config.route.length;
      for (let i = 0; i < 2 * n; i++) {
        const stop = i % n,
          expected = world.move(config.route[stop]);
        const s = await page.evaluate(compareTrees, i > 0);
        const point = {
          width: viewport.width,
          pass: Math.floor(i / n) + 1,
          stop,
        };
        if (
          error ||
          s.step !== stop ||
          !Number.isFinite(s.moveMs) ||
          s.moveMs < 0 ||
          !s.valid ||
          !s.pixelsMatch ||
          s.unculled !== s.trees ||
          s.near + s.far + s.blocked + s.outside !== s.trees ||
          s.loaded - s.released !== s.resident ||
          s.resident !== (2 * config.radius + 1) ** 2 ||
          s.geometries > s.resident + 3 ||
          s.calls > s.resident + 3 ||
          Object.entries(expected).some(([k, v]) => s[k] !== v)
        )
          fail(6, "LANDSCAPE_MISMATCH", { ...point, expected, actual: s });
        samples.push({ ...point, ...s });
        if (i === 0 || i === Math.max(1, Math.floor(n / 2)))
          await shots.observe(page, "view-" + (i + 1), samples.at(-1));
      }
      world.cells.clear();
      await page.close();
      runs.push({ viewport, browser: browser.version(), samples });
    }
    return runs;
  } catch (error) {
    if (error.diagnostic) throw error;
    fail(6, "BROWSER_CHECK_FAILED", {
      reason: error.name,
      remedy: "Check Chromium WebGL2 support and retry the landscape review.",
    });
  } finally {
    await browser.close();
  }
}

export function landscapeFiles(config) {
  const files = { "forest.json": encode(config) };
  threeFiles(files, false);
  for (const name of [
    "index.html",
    "preview.js",
    "../dist/forest.js",
    "style.css",
    "../dist/landscape.js",
  ])
    files[path.basename(name)] = fs.readFileSync(
      new URL("../landscape-preview/" + name, import.meta.url),
    );
  return files;
}
