import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { platform } from "../cli/platform.mjs";
const file = "recipes/bellrise.json",
  skin = "recipes/bellrise-skin.json";
const load = (f) => JSON.parse(fs.readFileSync(f));
function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-skin-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test("Skin rejects invalid palettes, malformed pixels and missing poses before export", async (t) => {
  const root = project(t);
  const input = path.join(root, "input.json");
  for (const [edit, reason] of [
    [(x) => (x.sprite.frames[0][0] = ".."), "FRAME_DIMENSIONS"],
    [(x) => delete x.sprite.palette.y, "INVALID_PIXEL"],
    [(x) => x.sprite.frames[0].fill(".".repeat(16)), "INVALID_PIXEL"],
    [(x) => (x.sprite.frames[0][0] = "a".repeat(49)), "INVALID_RECIPE"],
    [(x) => (x.clips.run = [30]), "MISSING_SPRITE_FRAME"],
    [(x) => x.scenes.pop(), "SKIN_SCENE_COUNT"],
    [(x) => (x.scenes[0].trees = "url(invalid)"), "INVALID_RECIPE"],
    [(x) => (x.sprite.pivot[0] = 3), "INVALID_RECIPE"],
  ]) {
    const data = load(skin);
    edit(data);
    fs.writeFileSync(input, JSON.stringify(data));
    await assert.rejects(
      platform(root, { file, skin: input, out: "site" }),
      new RegExp(reason),
    );
  }
  assert.deepEqual(fs.readdirSync(root), ["input.json"]);
});
test("Gameplay and both input modes agree through animated takeoff, flight and landing", async (t) => {
  const root = project(t);
  const opts = { file, solve: true, "dry-run": true };
  const plain = await platform(root, opts);
  const styled = await platform(root, { ...opts, skin });
  assert.deepEqual(plain.inputs, styled.inputs);
  assert.deepEqual(plain.levels, styled.levels);
  assert.equal(styled.skin.cycles.run, 0.4);
  await platform(root, { file, skin, out: "site" });
  const embedded = path.join(root, "site/game.json");
  await assert.rejects(
    platform(root, { file: embedded, skin, out: "other" }),
    /DUPLICATE_SKIN/,
  );
  const capture = path.join(root, "frames.json");
  fs.writeFileSync(
    capture,
    JSON.stringify({
      schemaVersion: 1,
      shots: ["0", "1", "7", "13", "jump", "52", "land"].map((at) => ({
        level: 1,
        at,
      })),
    }),
  );
  const run = await platform(root, {
    file: embedded,
    solve: true,
    build: "site",
    capture,
    out: "review",
  });
  const frames = run.capture.frames;
  for (const offset of [0, 7]) {
    const poses = frames
      .slice(offset, offset + 7)
      .map((f) => [f.pose.clip, f.pose.frame]);
    assert.deepEqual(poses, [
      ["idle", 0],
      ["run", 2],
      ["run", 0],
      ["run", 3],
      ["rise", 4],
      ["fall", 5],
      ["run", 2],
    ]);
  }
  assert.deepEqual(run.levels, plain.levels);
});
test("Canvas draws exact sprite pixels, mirrors the pivot and freezes animation when time resets", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({
    type: "module",
    content:
      fs.readFileSync("platform/art.js", "utf8") + "\nwindow.artwork=artwork;",
  });
  const data = load(skin);
  data.sprite = {
    ...data.sprite,
    palette: { a: "#ff0000", b: "#0000ff" },
    frames: [["ab"], ["ba"]],
  };
  data.clips = { idle: [0, 1], run: [1], rise: [0], fall: [0] };
  const samples = await page.evaluate((skin) => {
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 520;
    const render = window.artwork(canvas, { rows: [] }, 0, skin);
    function sample(t, facing) {
      render({}, { x: 5, y: 5, facing, grounded: true }, t, false);
      const pixel = (x) => [
        ...canvas.getContext("2d").getImageData(x, 190, 1, 1).data,
      ];
      return [pixel(190), pixel(210)];
    }
    return [sample(0, 1), sample(0, -1), sample(0.1, 1), sample(0, 1)];
  }, data);
  const red = [255, 0, 0, 255],
    blue = [0, 0, 255, 255];
  assert.deepEqual(samples, [
    [red, blue],
    [blue, red],
    [blue, red],
    [red, blue],
  ]);
});
