import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
  cpSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { KTXLoader } from "three/examples/jsm/loaders/KTXLoader.js";
import { cook } from "../cli/cook.mjs";
import { assets, decodedSize } from "../cli/assets.mjs";
import { bc1Texture, uploadBC1 } from "../dist/texture.js";
import { assetRegistry } from "../dist/assets.js";
const read = (file) => JSON.parse(readFileSync(file));
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "lumen level "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync("recipes", join(root, "input"), { recursive: true });
  return {
    root,
    file: join(root, "input", "level.json"),
    pack: join(root, "asset-pack"),
  };
}
test("DATA02 DATA04 cook one level, update one asset, refuse broken inputs and roll back", (t) => {
  const { root, file, pack } = setup(t);
  const preview = cook(root, { file, "dry-run": true });
  assert.deepEqual(readdirSync(root), ["input"]);
  const run = spawnSync(
    process.execPath,
    ["cli/lumen.mjs", "cook", "--project", root, "--file", file, "--json"],
    { encoding: "utf8" },
  );
  assert.equal(run.status, 0, run.stdout);
  const first = JSON.parse(run.stdout).result;
  assert.equal(first.revision, preview.revision);
  assert.equal(first.written, 14);
  const current = join(pack, "current.json");
  const original = readFileSync(current, "utf8");
  const registry = assetRegistry(JSON.parse(original));
  assert.equal(registry.plan(["level"]).assets.length, 7);
  assert.ok(registry.plan(["level"]).bytes < 110000);
  const unchanged = cook(root, { file });
  assert.equal(unchanged.written, 0);
  assert.deepEqual(unchanged.compiled, []);
  assert.equal(unchanged.cacheHits.length, 9);
  const media = join(root, "input", "firefly.json");
  const recipe = read(media);
  recipe.sprites[0].palette.a = "#22ffaa";
  writeFileSync(media, JSON.stringify(recipe));
  const updated = cook(root, { file });
  assert.equal(updated.written, 1);
  assert.deepEqual(updated.compiled, ["sprite:wisp"]);
  assert.equal(updated.reused, 13);
  assert.notEqual(updated.revision, first.revision);
  const lastGood = readFileSync(current, "utf8");
  const level = read(file);
  for (const patch of [
    { startup: ["unknown"] },
    { models: ["../file.json"] },
    { background: ["wisp"] },
    { models: ["courier.json", "courier.json"] },
  ]) {
    writeFileSync(file, JSON.stringify({ ...level, ...patch }));
    assert.throws(
      () => cook(root, { file }),
      (e) => e.exit === 2,
    );
    assert.equal(readFileSync(current, "utf8"), lastGood);
  }
  assets(root, "activate", { revision: first.revision });
  assert.equal(readFileSync(current, "utf8"), original);
});
test("DATA02 KTX mip chain is readable independently and corrupt lengths fail before upload", (t) => {
  const { root, file, pack } = setup(t);
  cook(root, { file });
  const reg = assetRegistry(read(join(pack, "current.json")));
  const asset = reg.get("moss_albedo_bc1");
  const data = readFileSync(join(pack, asset.path));
  const parsed = bc1Texture(data);
  assert.equal(parsed.decodedBytes, asset.decodedBytes);
  assert.equal(parsed.decodedBytes, 2744);
  const other = new KTXLoader().parse(Uint8Array.from(data).buffer, true);
  assert.deepEqual(
    other.mipmaps.map((m) => m.width),
    [64, 32, 16, 8, 4, 2, 1],
  );
  assert.equal(other.format, 0x83f0);
  assert.equal(uploadBC1({ getExtension: () => null }, data), null);
  for (const offset of [0, 28, 36, 56, 64, data.length - 12]) {
    const copy = Buffer.from(data);
    copy[offset] ^= 1;
    assert.throws(() => decodedSize(copy, ".ktx"), /INVALID_KTX/);
  }
  assert.throws(() => decodedSize(data.subarray(0, -1), ".ktx"), /INVALID_KTX/);
});
test("DATA03 nested browser pack streams first play before background and samples the compressed texture", async (t) => {
  const { root, file, pack } = setup(t);
  const { revision } = cook(root, { file });
  const manifest = read(join(pack, "current.json"));
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const requested = [];
  await page.route("**/*", (route) => {
    const name = new URL(route.request().url()).pathname.slice(
      "/games/forest/".length,
    );
    if (!name)
      return route.fulfill({
        contentType: "text/html",
        body: '<canvas width="1" height="1"></canvas>',
      });
    if (["texture.js", "assets.js"].includes(name))
      return route.fulfill({
        contentType: "text/javascript",
        body: readFileSync(join("dist", name)),
      });
    if (name === revision + ".json")
      return route.fulfill({ body: readFileSync(join(pack, name)) });
    const asset = manifest.assets.find((a) => a.path === name);
    if (!asset) return route.abort();
    requested.push(asset.id);
    return route.fulfill({ body: readFileSync(join(pack, name)) });
  });
  await page.goto("https://play.test/games/forest/");
  const result = await page.evaluate(async (revision) => {
    const { fetchRegistry, assetStore, fetchAsset } = await import(
      "./assets.js"
    );
    const { uploadBC1 } = await import("./texture.js");
    const base = new URL(location.href);
    const registry = await fetchRegistry(revision, base);
    const store = assetStore(
      registry,
      4 * 1024 * 1024,
      (a, signal) => fetchAsset(a, base, signal),
      () => {},
      { concurrency: 2 },
    );
    const first = await store.acquire(["level"]);
    const desc = JSON.parse(
      new TextDecoder().decode(first.values.get("level")),
    );
    const warm = await store.prefetch(desc.background);
    const gl = document.querySelector("canvas").getContext("webgl2");
    const ext = gl.getExtension("WEBGL_compressed_texture_s3tc");
    const id = ext ? "moss_albedo_bc1" : "moss_albedo";
    const surface = await store.acquire([id]);
    const bytes = surface.values.get(id);
    let texture;
    if (ext) texture = uploadBC1(gl, bytes);
    else {
      texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        bitmap,
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      bitmap.close();
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const program = gl.createProgram();
    for (const [type, src] of [
      [
        gl.VERTEX_SHADER,
        "void main(){gl_Position=vec4(0.,0.,0.,1.);gl_PointSize=1.;}",
      ],
      [
        gl.FRAGMENT_SHADER,
        "precision mediump float;uniform sampler2D tex;void main(){gl_FragColor=texture2D(tex,vec2(.5));}",
      ],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.drawArrays(gl.POINTS, 0, 1);
    const color = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, color);
    gl.deleteTexture(texture);
    surface.release();
    first.release();
    const resident = store.bytes;
    store.destroy();
    return { id, color: [...color], error: gl.getError(), warm, resident };
  }, revision);
  t.diagnostic(JSON.stringify(result));
  assert.equal(result.error, 0);
  assert.ok(result.warm && result.resident < 4 * 1024 * 1024);
  assert.ok(
    result.color[1] > result.color[0] && result.color[1] > result.color[2],
  );
  assert.equal(requested.indexOf("level"), 6);
  assert.ok(requested.indexOf("garden") > 6);
  assert.equal(requested.at(-1), result.id);
});

test("DATA04 damaged compilation cache fails without switching the active revision", (t) => {
  const { root, file, pack } = setup(t);
  cook(root, { file });
  const current = readFileSync(join(pack, "current.json"), "utf8");
  const cache = join(root, ".lumen", "cook");
  const target = join(cache, readdirSync(cache)[0]);
  const data = readFileSync(target);
  data[data.length - 1] ^= 1;
  writeFileSync(target, data);
  assert.throws(() => cook(root, { file }), /INVALID_COOK_CACHE/);
  assert.equal(readFileSync(join(pack, "current.json"), "utf8"), current);
});
