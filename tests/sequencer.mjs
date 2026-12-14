import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sequencer, noteHz } from "../dist/sequencer.js";
import { platform } from "../cli/platform.mjs";

test("Sequencer handles triplets, rests and chords across long sessions and random seeks", () => {
  const pattern = { bpm: 127, subdivisions: 3, steps: [[69, 81], [], [57]] };
  const at = sequencer(pattern);
  pattern.steps[0][0] = 60;
  assert.deepEqual(at(0), [440, 880]);
  assert.ok(Object.isFrozen(at(0)));
  assert.deepEqual(at(10), []);
  assert.deepEqual(at(19), [220]);
  const tick = 60 * 60 * 60 * 24;
  assert.deepEqual(at(tick), [440, 880]);
  let strikes = 0;
  for (let i = 0; i < 60 * 60; i++) strikes += at(i).length;
  assert.equal(strikes, 127 * 3);
  assert.equal(noteHz(69), 440);
  for (const n of [-1, NaN, Infinity, 69.5, 128])
    assert.throws(() => noteHz(n));
  for (const n of [-1, NaN, Infinity, 1.2, Number.MAX_SAFE_INTEGER])
    assert.throws(() => at(n));
  for (const patch of [
    { steps: [] },
    { steps: [[1, 2, 3, 4, 5]] },
    { steps: [[-1]] },
    { bpm: 0 },
    { subdivisions: 5 },
  ])
    assert.throws(() => sequencer({ ...pattern, ...patch }));
  const fast = sequencer(
    { bpm: 240, subdivisions: 4, steps: [[69], [81]] },
    16,
  );
  assert.deepEqual(fast(1), [880]);
});
test("CLI score composition preserves inputs and checks every rendered browser cue", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-score-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = "recipes/bellrise.json",
    score = "recipes/bellrise-score.json",
    routes = "recipes/bellrise-routes.json";
  const input = JSON.parse(fs.readFileSync(score));
  const preview = await platform(root, {
    file,
    routes,
    score,
    "dry-run": true,
  });
  const original = await platform(root, { file, routes, "dry-run": true });
  assert.deepEqual(preview.levels, original.levels);
  assert.deepEqual(
    preview.score.levels[0].preview.map((c) => c.tick).slice(0, 3),
    [1, 1, 18],
  );
  assert.deepEqual(fs.readdirSync(root), []);
  await platform(root, { file, score, out: "site" });
  const embedded = path.join(root, "site/game.json");
  const built = await platform(root, {
    file: embedded,
    routes,
    build: "site",
    soundtrack: true,
    out: "render",
  });
  assert.deepEqual(built.score, preview.score);
  for (const [i, track] of built.capture.audio.tracks.entries()) {
    const sheet = JSON.parse(
      fs.readFileSync(path.join(root, "render", track.sheet)),
    );
    assert.equal(track.music, preview.score.levels[i].music);
    assert.equal(track.effects, preview.score.levels[i].effects);
    assert.deepEqual(sheet.cues.slice(0, 12), preview.score.levels[i].preview);
    assert.ok(sheet.cues.some((c) => c.signal === "land"));
    assert.ok(sheet.cues.at(-1).signal === "finish");
  }
  await assert.rejects(
    platform(root, { file: embedded, score, "dry-run": true }),
    /DUPLICATE_SCORE/,
  );
  const custom = path.join(root, "score.json");
  const attempt = () => {
    fs.writeFileSync(custom, JSON.stringify(input));
    return platform(root, { file, routes, score: custom, "dry-run": true });
  };
  input.patterns.pop();
  await assert.rejects(attempt(), /SCORE_PATTERN_COUNT/);
  input.patterns.pop();
  input.patterns[0].steps = [[]];
  assert.ok(
    (await attempt()).score.levels.every((l) => l.music === 0 && l.effects > 0),
  );
  input.effects.finish.wave = "unknown";
  await assert.rejects(attempt(), /INVALID_RECIPE/);
  input.effects.finish.wave = "triangle";
  input.patterns[0].steps = [[140]];
  await assert.rejects(attempt(), /INVALID_RECIPE/);
});
