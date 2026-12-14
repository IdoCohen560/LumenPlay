import { effectsSchema } from "./effects.mjs";

import path from "node:path";
import { read, parse, requireValue, hash } from "./common.mjs";
import { record, integer, array, check } from "./recipe.mjs";
import { preview } from "./effect-preview.mjs";
import { waves } from "../dist/water.js";
export const waterSchema = record({
  spray: effectsSchema,
  schemaVersion: { const: 1 },
  size: integer(8, 256),
  tier: { type: "string", enum: ["low", "high"] },
  ticks: integer(1, 600),
  splashes: array(
    record({
      tick: integer(0, 599),
      x: integer(1, 254),
      y: integer(1, 254),
      strength: { type: "number", minimum: -1, maximum: 1 },
    }),
    64,
    1,
  ),
});
export function water(root, v) {
  const config = parse(
    read(v.file ?? path.join(root, "water.json"), "water"),
    "water",
  );
  check(waterSchema, config, "");

  const { size, ticks, splashes } = config;
  const events = new Map();
  for (const s of splashes) {
    requireValue(
      s.x < size - 1 && s.y < size - 1 && s.tick < ticks && !events.has(s.tick),
      "INVALID_SPLASH",
      { tick: s.tick },
    );
    events.set(s.tick, s);
  }
  const cpu = waves(size);
  let peak = 0,
    last = 0;
  for (let t = 0; t < ticks; t++) {
    last = cpu.step(events.get(t));
    peak = Math.max(peak, last);
  }
  return {
    ...preview(root, v, "water", config),
    size,
    ticks,
    peak,
    last,
    digest: hash(new Uint8Array(cpu.state.buffer)),
  };
}
