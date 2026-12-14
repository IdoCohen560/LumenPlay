import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { particles } from "../dist/effects.js";
const spray = JSON.parse(fs.readFileSync("recipes/spray.json"));
test("FX01 seeded replay, interpolated radius and opacity, expiration and edits", () => {
  function record(recipe) {
    const pool = particles({ ...recipe, life: 4, count: 1 }, 640, 640, "high");
    const frames = [];
    pool.burst(320, 320);
    for (let i = 0; i < 4; i++) {
      pool.frame((...v) => frames.push(v));
      pool.step();
    }
    assert.equal(pool.frame().live, 0);
    return frames;
  }
  const first = record(spray);
  assert.deepEqual(first, record(spray));
  assert.notDeepEqual(first, record({ ...spray, seed: 0 }));
  const edited = record({ ...spray, radius: [2, 6, 2], opacity: [1, 0] });
  assert.deepEqual(
    edited.map((v) => v.slice(2, 4)),
    [
      [2, 1],
      [4, 0.75],
      [6, 0.5],
      [4, 0.25],
    ],
  );
  assert.deepEqual(
    edited.map((v) => v.slice(0, 2)),
    first.map((v) => v.slice(0, 2)),
  );
  assert.throws(() => record({ ...spray, radius: [1, -2] }));
});
test("FX01 repeated bursts respect allocation and independent per-pixel coverage limits", () => {
  for (const tier of ["high", "low"]) {
    const pool = particles({ ...spray, count: 2048 }, 96, 96, tier);
    const limit = tier === "high" ? 24 : 6;
    for (let t = 0; t < 90; t++) {
      pool.burst(48, 48);
      const coverage = new Uint8Array(96 * 96);
      const stats = pool.frame((x, y, r) => {
        for (
          let j = Math.max(0, Math.floor(y - r));
          j <= Math.min(95, Math.ceil(y + r));
          j++
        )
          for (
            let i = Math.max(0, Math.floor(x - r));
            i <= Math.min(95, Math.ceil(x + r));
            i++
          ) {
            if ((x - i) ** 2 + (y - j) ** 2 <= r * r)
              assert.ok(++coverage[j * 96 + i] <= limit);
          }
      });
      assert.equal(stats.live, tier === "high" ? 1024 : 128);
      assert.ok(stats.peak <= limit);
      if (!t) assert.equal(stats.drawn, limit);
      pool.step();
    }
  }
  const { result } = JSON.parse(
    execFileSync(process.execPath, [
      "cli/lumen.mjs",
      "effects",
      "--file",
      "recipes/spray.json",
      "--json",
    ]),
  );
  assert.deepEqual(
    result.map((v) => [v.peak, v.remaining]),
    [
      [6, 0],
      [24, 0],
    ],
  );
});

test("Effect exports reject invalid or executable inputs without writing", async (t) => {
  const { tmpdir } = await import("node:os");
  const root = fs.mkdtempSync(tmpdir() + "/lp-effects-");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [cmd, override] of [
    ["water", { spray: { ...spray, count: 999999 } }],
    ["water", { size: 8 }],
    ["volume", { medium: "unsupported" }],
    ["volume", { shader: "untrusted" }],
  ]) {
    const config = JSON.parse(fs.readFileSync("recipes/" + cmd + ".json"));
    const file = root + "/input.json";
    fs.writeFileSync(file, JSON.stringify({ ...config, ...override }));
    assert.throws(
      () =>
        execFileSync(process.execPath, [
          "cli/lumen.mjs",
          cmd,
          "--project",
          root,
          "--file",
          file,
          "--json",
        ]),
      (e) =>
        e.status === 2 &&
        ["INVALID_RECIPE", "INVALID_SPLASH"].includes(
          JSON.parse(e.stdout).diagnostics[0].code,
        ),
    );
    assert.deepEqual(fs.readdirSync(root), ["input.json"]);
  }
});
