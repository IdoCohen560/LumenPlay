import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { reach, retarget } from "../dist/rig.js";
import { walker } from "../dist/stage.js";
import { constraints, cloth } from "../dist/constraints.js";
const fixture = () => JSON.parse(fs.readFileSync("recipes/stage.json"));
const near = (a, b, eps = 1e-8) =>
  assert.ok(Math.abs(a - b) <= eps, a + " != " + b);
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
test("AN02 constrain both segments for folded, collinear and unreachable targets", () => {
  for (const [target, a, b, error] of [
    [[0, 0, 0], 1, 1, 0],
    [[0, 0, 0], 2, 1, 1],
    [[3, 0, 0], 1, 1, 1],
    [[1, 1, 0], 1, 1, 0],
  ]) {
    const start = [0, 0, 0];
    const limb = reach(start, target, target, a, b);
    near(distance(start, limb.middle), a);
    near(distance(limb.middle, limb.end), b);
    near(limb.error, error);
  }
  assert.throws(() => reach([0, 0, 0], [0, 1, 0], [0, 0, 1], -1, 1));
});
test("AN02 root deltas across loop wraps, world-space stance and both ramp directions", () => {
  for (const slope of [0.15, -0.15]) {
    const walk = walker({ ...fixture(), slope });
    let x = 0;
    let last = [null, null];
    for (let i = 0; i <= 300; i++) {
      if (i) x += walk.motion.delta((i - 1) / 60, i / 60)[0];
      const f = walk.sample(i / 60);
      near(f.hips[0], x);
      near(f.hips[1], x * slope + 0.82);
      f.legs.forEach((l, j) => {
        near(distance(l.start, l.middle), 0.435);
        near(distance(l.middle, l.end), 0.435);
        if (l.planted) {
          near(l.end[1] - 0.085, l.end[0] * slope, 0.0001);
          if (last[j]) near(distance(last[j], l.end), 0, 0.0001);
        }
        last[j] = l.planted ? l.end : null;
      });
    }
    near(x, 5);
  }
});
test("AN03 capture transfer respects nonidentity rest poses, basis changes, shortest arc, scale and missing joints", () => {
  const h = Math.SQRT1_2;
  const source = { height: 2, joints: [{ name: "arm", rest: [0, 0, h, h] }] };
  const target = {
    height: 3,
    joints: [
      { name: "elbow", rest: [0, h, 0, h] },
      { name: "other", rest: [0, 0, 0, 1] },
    ],
  };
  const capture = {
    fps: 2,
    root: [
      [4, 1, 2],
      [6, 1, 2],
    ],
    tracks: [
      {
        joint: "arm",
        rotations: [
          [0, 0, h, h],
          [0, 0, -1, 0],
        ],
      },
    ],
  };
  const bindings = [
    { from: "arm", to: "elbow", basis: [h, 0, 0, h] },
    { from: "missing", to: "other" },
  ];
  const motion = retarget(source, target, capture, bindings);
  assert.deepEqual(motion.missing, ["missing -> other"]);
  assert.deepEqual(motion.pose(0).get("other"), [0, 0, 0, 1]);
  near(distance(motion.pose(0).get("elbow"), target.joints[0].rest), 0);
  near(motion.pose(0.25).get("elbow")[1], Math.sin(Math.PI / 8));
  near(Math.abs(motion.pose(0.5, false).get("elbow")[3]), 1);
  assert.deepEqual(motion.translation(0.5), [3, 0, 0]);
  assert.deepEqual(motion.translation(0.75), [4.5, 0, 0]);
  assert.throws(() =>
    retarget(source, target, capture, [bindings[0], bindings[0]]),
  );
});
test("PH05 ragdoll drops, hits ground, blends back and culls without simulation", () => {
  const pose = [
    [0, 1, 0],
    [0, 1.4, 0],
    [0.3, 1.4, 0],
    [-0.3, 1.4, 0],
  ];
  const body = constraints(
    pose,
    [
      [0, 1],
      [1, 2],
      [1, 3],
      [2, 3],
    ],
    [],
    0.06,
  );
  body.release(pose, [1, 0.1, 0]);
  for (let i = 0; i < 240; i++) body.tick(pose, 1, 10);
  near(Math.min(...body.points.map((p) => p[1])), 0.06, 0.002);
  near(distance(body.points[0], body.points[1]), 0.4, 0.005);
  body.recover(20);
  const start = body.points[0][1];
  for (let i = 0; i < 10; i++) body.tick(pose, 1, 10);
  near(body.points[0][1], (start + 1) / 2);
  for (let i = 0; i < 10; i++) body.tick(pose, 1, 10);
  assert.deepEqual(body.points, pose);
  body.release(pose);
  assert.equal(
    body.tick(pose, 10, 10, () => {
      throw Error("unexpected simulation");
    }),
    0,
  );
  assert.equal(body.state, "animated");
});
test("PH05 pinned cloth settles and releases its solve budget at range", () => {
  const { body, rest } = cloth(9, 11, 0.045, [0, 1, 0]);
  for (let i = 0; i < 540; i++) body.tick(rest, 1, 12);
  const p = structuredClone(body.points);
  body.tick(rest, 1, 12);
  assert.ok(body.points[98][1] < 0.6);
  near(distance(body.points[0], rest[0]), 0);
  near(distance(body.points[8], rest[8]), 0);
  assert.ok(body.points.every((v, i) => distance(p[i], v) < 0.0001));
  assert.equal(body.tick(rest, 15, 12), 0);
  assert.deepEqual(body.points, rest);
});
test("AN03 bounded BVH import, rotation order, root scale and malformed input rejection", async (t) => {
  const { stage } = await import("../cli/stage.mjs");
  const { importBVH } = await import("../cli/bvh.mjs");
  const { tmpdir } = await import("node:os");
  const tmp = fs.mkdtempSync(tmpdir() + "/lp-bvh-");
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const bvh = "recipes/stride.bvh";
  const input = fs.readFileSync(bvh, "utf8");
  const result = stage(tmp, {
    file: "recipes/stage.json",
    bvh,
    units: "cm",
    "dry-run": true,
  });
  near(result.trace.at(-1).hips[0], (0.88 * 5 * 1.7) / 1.5);
  assert.deepEqual(result.missing, []);
  const custom = tmp + "/test.bvh";
  fs.writeFileSync(custom, input.replace("0 0 10 25", "90 90 0 25"));
  near(
    distance(
      importBVH(custom, "cm").tracks[1].rotations[0],
      [0.5, 0.5, 0.5, 0.5],
    ),
    0,
  );
  for (const invalid of [
    input.replace("Frames: 5", "Frames: 100000"),
    input.replace("Zrotation", "Yrotation"),
    input.slice(0, -10),
    input + " garbage",
    input.replace("Right", "Left"),
  ]) {
    fs.writeFileSync(custom, invalid);
    assert.throws(() => importBVH(custom, "cm"), /BVH_/);
  }
  assert.throws(() => importBVH(bvh, "feet"), /BVH_UNITS/);
});
