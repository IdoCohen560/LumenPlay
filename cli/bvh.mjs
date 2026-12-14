// Strict single-root BVH subset. Bound work before allocating sampled tracks.
import { Quaternion, Vector3 } from "three";
import { read, requireValue } from "./common.mjs";
export function importBVH(file, units) {
  const scales = { m: 1, cm: 0.01, mm: 0.001 };
  requireValue(Object.hasOwn(scales, units), "BVH_UNITS");
  const tokens =
    read(file, "BVH", 2 * 1024 * 1024).match(/[{}:]|[^\s{}:]+/g) ?? [];
  let cursor = 0;
  const names = new Set(),
    channels = [];
  function next() {
    requireValue(cursor < tokens.length, "BVH_TRUNCATED");
    return tokens[cursor++];
  }
  function expect(v) {
    requireValue(next() === v, "BVH_SYNTAX", { token: cursor });
  }
  function number() {
    const raw = next(),
      v = Number(raw);
    requireValue(
      raw.length <= 32 &&
        /^[+.-]?[0-9.eE+-]+$/.test(raw) &&
        Number.isFinite(v) &&
        Math.abs(v) <= 1e6,
      "BVH_NUMBER",
      { token: cursor },
    );
    return v;
  }
  const axes = {
    X: new Vector3(1, 0, 0),
    Y: new Vector3(0, 1, 0),
    Z: new Vector3(0, 0, 1),
  };
  const offset = () => {
    expect("OFFSET");
    for (let i = 0; i < 3; i++) number();
  };
  function joint(root) {
    const name = next().toLowerCase();
    requireValue(
      /^[a-z][a-z0-9_-]{0,31}$/.test(name) &&
        !names.has(name) &&
        names.size < 64,
      "BVH_JOINT",
    );
    names.add(name);
    expect("{");
    offset();
    expect("CHANNELS");
    const count = root ? 6 : 3;
    requireValue(number() === count, "BVH_CHANNELS");
    const order = Array.from({ length: count }, () => next());
    requireValue(
      new Set(order).size === count &&
        order.every((c, i) =>
          root && i < 3 ? /^[XYZ]position$/.test(c) : /^[XYZ]rotation$/.test(c),
        ),
      "BVH_CHANNELS",
    );
    channels.push({ name, order });
    while (tokens[cursor] === "JOINT") {
      next();
      joint(false);
    }
    if (tokens[cursor] === "End") {
      next();
      expect("Site");
      expect("{");
      offset();
      expect("}");
    }
    expect("}");
  }
  expect("HIERARCHY");
  expect("ROOT");
  joint(true);
  expect("MOTION");
  expect("Frames");
  expect(":");
  const frames = number();
  expect("Frame");
  expect("Time");
  expect(":");
  const fps = 1 / number();
  requireValue(
    Number.isInteger(frames) &&
      frames >= 2 &&
      frames <= 2048 &&
      frames * names.size <= 16384 &&
      fps >= 1 &&
      fps <= 240,
    "BVH_LIMIT",
  );
  const root = [],
    tracks = channels.map(({ name }) => ({ joint: name, rotations: [] }));
  for (let i = 0; i < frames; i++) {
    const point = [0, 0, 0];
    for (const [index, { order }] of channels.entries()) {
      const rotation = new Quaternion();
      for (const key of order) {
        const v = number(),
          axis = key[0];
        if (key.endsWith("position"))
          point["XYZ".indexOf(axis)] = v * scales[units];
        else
          rotation.multiply(
            new Quaternion().setFromAxisAngle(axes[axis], (v * Math.PI) / 180),
          );
      }
      tracks[index].rotations.push(
        rotation
          .normalize()
          .toArray()
          .map((v) => Math.max(-1, Math.min(1, v))),
      );
    }
    root.push(point);
  }
  requireValue(cursor === tokens.length, "BVH_TRAILING_DATA");
  return { root, tracks, fps };
}
