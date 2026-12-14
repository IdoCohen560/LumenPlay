import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assets } from "../cli/assets.mjs";
const sample = () =>
  JSON.parse(readFileSync(new URL("../recipes/firefly.json", import.meta.url)));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "lumen-generate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function run(dir, recipe = sample(), args = [], exit = 0) {
  writeFileSync(join(dir, "recipe.json"), JSON.stringify(recipe));
  const r = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../cli/lumen.mjs", import.meta.url)),
      "generate",
      "--file",
      "recipe.json",
      "--json",
      ...args,
    ],
    { cwd: dir, encoding: "utf8", timeout: 30000 },
  );
  assert.equal(r.status, exit, r.stdout + r.stderr);
  const response = JSON.parse(r.stdout);
  return exit ? response.diagnostics[0] : response.result;
}
test("GEN01 preview is inert, cache is verified, independent generation reproduces output hashes", (t) => {
  const root = fixture(t);
  const preview = run(root, sample(), ["--dry-run"]);
  assert.equal(preview.costUSD, 0);
  assert.deepEqual(readdirSync(root), ["recipe.json"]);
  const first = run(root);
  const dir = join(root, first.output);
  assert.equal(first.cached, false);
  assert.equal(run(root).cached, true);
  assert.deepEqual(run(fixture(t)).assets, first.assets);
  const modified = sample();
  modified.seed++;
  assert.notEqual(run(root, modified).revision, first.revision);
  assert.equal(assets(dir, "pack", {}).written, first.assets.length);
  writeFileSync(join(dir, "wisp.png"), "tampered");
  assert.equal(run(root, sample(), [], 6).code, "GENERATION_CACHE_MISMATCH");
});
test("GEN02 reject invalid pivots, colors, frames, dimensions, duplicates and provider hooks", (t) => {
  const dir = fixture(t);
  for (const change of [
    (r) => (r.sprites[0].pivot[1] = 2),
    (r) => (r.sprites[0].palette.a = "green"),
    (r) => (r.sprites[0].frames[1][0] = "..."),
    (r) => (r.sprites[0].frames[0][0] = "!......."),
    (r) => (r.materials[0].size = 8192),
    (r) => (r.materials[0].color = null),
    (r) => (r.tracks[0].id = "../unsafe"),
    (r) => (r.tracks[1].id = "wisp"),
    (r) => (r.provider = "shell"),
    (r) => (r.sprites[0].id = "prototype"),
    (r) => (r.dialogue[0].text = ""),
    (r) => (r.hook = "command"),
  ]) {
    const data = sample();
    change(data);
    run(dir, data, [], 2);
  }
  assert.deepEqual(readdirSync(dir), ["recipe.json"]);
});
test("GEN04 generated loops have bounded peaks, zero endpoints, cue times and caption fallback", (t) => {
  const root = fixture(t),
    dir = join(root, run(root).output);
  const cues = JSON.parse(readFileSync(join(dir, "cues.json")));
  assert.equal(cues.dialogue[1].locale, "es");
  assert.equal(cues.dialogue[1].audio, null);
  assert.equal(cues.sprites.gem.frames, 1);
  assert.equal(cues.sprites.wisp.frames, 2);
  assert.equal(cues.sprites.wisp.duration, 2 / 6);
  assert.deepEqual(cues.sprites.wisp.pivot, [0.5, 0.5]);
  assert.equal(cues.tracks.garden.duration, 4);
  for (const id of ["garden", "pickup"]) {
    const bytes = readFileSync(join(dir, id + ".wav"));
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.readInt16LE(44), 0);
    assert.equal(bytes.readInt16LE(bytes.length - 2), 0);
    assert.ok(cues.tracks[id].peak > 0 && cues.tracks[id].peak < 1);
  }
});

import { chromium, firefox } from "playwright";
const voice = spawnSync("/usr/bin/ffmpeg", ["-filters"], {
  encoding: "utf8",
}).stdout?.includes(" flite ");
for (const engine of [chromium, firefox])
  test(
    "Generated pack renders frames, decodes audio and resolves captions in " +
      engine.name(),
    async (t) => {
      const root = fixture(t);
      const generated = run(
        root,
        sample(),
        voice ? ["--speech", "--bc1"] : ["--bc1"],
      );
      const dir = join(root, generated.output);
      assets(dir, "pack", {});
      const pack = join(dir, "asset-pack");
      const manifest = JSON.parse(readFileSync(join(pack, "current.json")));
      const browser = await engine.launch();
      t.after(() => browser.close());
      const page = await browser.newPage();
      await page.route("**/*", (route) => {
        const file = new URL(route.request().url()).pathname.slice(1);
        if (!file)
          return route.fulfill({
            contentType: "text/html",
            body: '<canvas width="8" height="8"></canvas>',
          });
        if (["index.js", "world.js", "assets.js", "media.js"].includes(file))
          return route.fulfill({
            contentType: "text/javascript",
            body: readFileSync(new URL("../dist/" + file, import.meta.url)),
          });
        if (manifest.assets.some((a) => a.path === file))
          return route.fulfill({ body: readFileSync(join(pack, file)) });
        return route.abort();
      });
      await page.goto("https://lumen.test/");
      const result = await page.evaluate(async (manifest) => {
        const { loadMedia } = await import("/media.js");
        const audio = new OfflineAudioContext(1, 48000, 48000);
        const base = new URL(location.href);
        const pack = await loadMedia(manifest, base, audio);
        const ctx = document.querySelector("canvas").getContext("2d");
        function frame(s) {
          ctx.clearRect(0, 0, 8, 8);
          pack.draw(ctx, "wisp", s, 4, 4);
          return ctx.getImageData(1, 1, 1, 1).data[3];
        }
        const frames = [frame(0), frame(1 / 6), frame(2 / 6)];
        const line = pack.line("welcome", "en-US");
        if (line.audio) pack.play(line.audio);
        const music = pack.play("garden");
        const effect = pack.play("pickup");
        const rendered = await audio.startRendering();
        const audible = rendered
          .getChannelData(0)
          .some((v) => Math.abs(v) > 0.05);
        const image = pack.image("moss_normal");
        const normal = image.width;
        pack.destroy();
        pack.destroy();
        let rejected = false;
        try {
          await loadMedia(
            {
              ...manifest,
              assets: manifest.assets.filter((a) => a.id !== "moss_normal"),
            },
            base,
            audio,
          );
        } catch (e) {
          rejected = e.message.includes("moss_normal");
        }
        return {
          frames,
          audible,
          normal,
          closed: image.width,
          loops: [music.loop, effect.loop],
          voice: line.audio,
          caption: pack.line("welcome", "es-MX").text,
          rejected,
        };
      }, manifest);
      assert.deepEqual(result, {
        frames: [255, 0, 255],
        audible: true,
        normal: 64,
        closed: 0,
        loops: [true, false],
        voice: voice ? "voice_welcome_en" : null,
        caption: "Sigue las luces.",
        rejected: true,
      });
    },
  );

import { decodedSize } from "../cli/assets.mjs";
import { crc32 } from "node:zlib";
test("DATA02 rejects damaged image streams, extra bytes and PCM rate mismatches", (t) => {
  const root = fixture(t),
    dir = join(root, run(root).output);
  const image = readFileSync(join(dir, "gem.png"));
  const wav = readFileSync(join(dir, "pickup.wav"));
  assert.throws(
    () => decodedSize(Buffer.concat([image, Buffer.alloc(1)]), ".png"),
    /INVALID_PNG/,
  );
  image[41] ^= 1;
  assert.throws(() => decodedSize(image, ".png"), /INVALID_PNG/);
  const end = 41 + image.readUInt32BE(33);
  image.writeUInt32BE(crc32(image.subarray(37, end)), end);
  assert.throws(() => decodedSize(image, ".png"), /INVALID_PNG_STREAM/);
  wav.writeUInt32LE(9999, 28);
  assert.throws(() => decodedSize(wav, ".wav"), /INVALID_WAV_ALIGNMENT/);
});
