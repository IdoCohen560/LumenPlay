import { validateBytes } from "gltf-validator";
import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { assets, decodedSize } from "../cli/assets.mjs";
import { model } from "../cli/model.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "model-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const sample = "recipes/courier.json";
test("GEN03 bounded recipes reject bad scales, binding graphs and unknown inputs", (t) => {
  const root = fixture(t),
    file = join(root, "model.json");
  for (const change of [
    (r) => (r.joints[1].parent = "head"),
    (r) => (r.parts[0].joint = "missing"),
    (r) => (r.clips[1].tracks[0].joint = "absent"),
    (r) => (r.units = "feet"),
    (r) => (r.parts[0].size[0] = 0),
    (r) => (r.parts[0].size[2] = 9999),
    (r) => (r.materials[0].uri = "external"),
    (r) => (r.license = ""),
    (r) => r.parts.forEach((p) => (p.detail = "near")),
  ]) {
    const r = JSON.parse(readFileSync(sample));
    change(r);
    writeFileSync(file, JSON.stringify(r));
    assert.throws(
      () => model(root, {}),
      (e) => e.exit === 2,
    );
  }
  assert.deepEqual(readdirSync(root), ["model.json"]);
});
test("GEN03 pack checks both LODs against the embedded source recipe", (t) => {
  const root = fixture(t);
  const preview = model(root, { file: sample, "dry-run": true });
  assert.deepEqual(readdirSync(root), []);
  const result = model(root, { file: sample });
  assert.deepEqual(result.variants, preview.variants);
  assert.ok(result.variants[0].triangles > result.variants[1].triangles * 4);
  const dir = join(root, result.output);
  assert.equal(assets(dir, "pack", {}).written, 2);
  const file = join(dir, result.variants[0].file);
  const data = readFileSync(file);
  data[data.length - 4] ^= 1;
  writeFileSync(file, data);
  assert.throws(() => assets(dir, "pack", {}), /MODEL_MISMATCH/);
  assert.throws(
    () => decodedSize(data.subarray(0, 20), ".glb"),
    /INVALID_MODEL/,
  );
});
test("R03 exported viewer loads both rigs, clips, material tiers and shadows offline", async (t) => {
  const root = fixture(t);
  const run = spawnSync(
    process.execPath,
    [
      "cli/lumen.mjs",
      "model",
      "--project",
      root,
      "--file",
      sample,
      "--environment",
      "recipes/grove.json",
      "--viewer",
      "--json",
    ],
    { encoding: "utf8" },
  );
  assert.equal(run.status, 0, run.stdout);
  const dir = join(root, JSON.parse(run.stdout).result.output);
  for (const variant of JSON.parse(run.stdout).result.variants) {
    const glb = readFileSync(join(dir, variant.file));
    const report = await validateBytes(glb);
    assert.deepEqual(report.issues.messages, []);
    const doc = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
    const source = JSON.parse(
      readFileSync(
        variant.id.startsWith("courier") ? sample : "recipes/grove.json",
      ),
    );
    assert.equal(doc.asset.copyright, source.license);
    assert.equal(doc.scenes[0].extras.units, "meters");
    assert.deepEqual(doc.scenes[0].extras.collisions, source.collisions);
    const near = variant.id.endsWith("_near");
    for (const mat of doc.materials) {
      assert.ok(mat.pbrMetallicRoughness.baseColorTexture);
      assert.equal(!!mat.normalTexture, near);
    }
    if (variant.id.startsWith("courier")) {
      assert.equal(doc.skins[0].joints.length, 7);
      assert.deepEqual(
        doc.animations.map((c) => c.name),
        ["look", "stride"],
      );
      for (const prim of doc.meshes[0].primitives) {
        assert.ok(Number.isInteger(prim.attributes.JOINTS_0));
        assert.ok(Number.isInteger(prim.attributes.WEIGHTS_0));
      }
    }
  }
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 780, height: 740 },
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 300));
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== "https://model.test" ||
      !/^\/nested\/[\w./-]*$/.test(url.pathname)
    ) {
      errors.push("Unexpected request");
      return route.abort();
    }
    const file = url.pathname.slice(8) || "index.html";
    const type = {
      ".html": "text/html",
      ".css": "text/css",
      ".js": "text/javascript",
      ".json": "application/json",
      ".glb": "model/gltf-binary",
    }[extname(file)];
    return route.fulfill({
      body: readFileSync(join(dir, file)),
      contentType: type,
    });
  });
  await page.goto("https://model.test/nested/");
  const wait = async (text) => {
    try {
      await page
        .getByRole("status")
        .filter({ hasText: text })
        .waitFor({ timeout: 15000 });
    } catch (e) {
      throw Error(JSON.stringify([await page.innerText("body"), errors]));
    }
  };
  await wait("11032 triangles");
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({
      path: join(process.env.LUMEN_CAPTURE, "courier.png"),
    });
  const rest = await page.locator("canvas").screenshot();
  async function samplePixels(bytes) {
    return page.evaluate(async (encoded) => {
      const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))], {
          type: "image/png",
        }),
      );
      const ctx = new OffscreenCanvas(40, 32).getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, 40, 32);
      bitmap.close();
      return [
        [1, 1],
        [7, 9],
        [20, 12],
        [20, 17],
        [27, 24],
        [20, 25],
      ].map(([x, y]) =>
        Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3),
      );
    }, bytes.toString("base64"));
  }
  function compare(actual, expected) {
    for (const [i, channels] of actual.entries())
      for (const [c, value] of channels.entries())
        assert.ok(
          Math.abs(value - expected[i][c]) <= 28,
          "Lighting sample " + i + " differs: " + channels,
        );
  }
  compare(await samplePixels(rest), [
    [217, 231, 233],
    [39, 100, 78],
    [22, 43, 50],
    [200, 107, 36],
    [126, 174, 94],
    [198, 180, 129],
  ]);
  await page.selectOption("#camera", "flat");
  await page.waitForTimeout(120);
  assert.ok(!(await page.locator("canvas").screenshot()).equals(rest));
  await page.selectOption("#camera", "orbit");
  await page.evaluate(() => {
    const gl = document.querySelector("canvas").getContext("webgl2");
    window.loss = gl.getExtension("WEBGL_lose_context");
    window.loss.loseContext();
  });
  await wait("Graphics paused");
  await page.evaluate(() => window.loss.restoreContext());
  await wait("11032 triangles");
  await page.selectOption("#motion", "stride");
  await page.waitForTimeout(225);
  assert.ok(!(await page.locator("canvas").screenshot()).equals(rest));
  await page.selectOption("#motion", "");
  await page.selectOption("#shadow", "512");
  await page.selectOption("#detail", "far");
  await wait("1512 triangles");
  await page.selectOption("#shadow", "0");
  await wait("756 triangles");
  compare(await samplePixels(await page.locator("canvas").screenshot()), [
    [217, 231, 233],
    [59, 112, 91],
    [80, 75, 59],
    [169, 91, 30],
    [136, 187, 101],
    [206, 185, 124],
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.focus("canvas");
  await page.keyboard.press("ArrowRight");
  await page.selectOption("#motion", "look");
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({ path: join(process.env.LUMEN_CAPTURE, "far.png") });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await page.selectOption("#detail", "near");
  await wait("5516 triangles");
  assert.deepEqual(errors, []);
});
