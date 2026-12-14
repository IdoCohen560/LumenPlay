import path from "node:path";
import { read, parse } from "./common.mjs";
import { record, integer, array, check, color, fraction } from "./recipe.mjs";
import { particles } from "../dist/effects.js";
export const effectsSchema = record({
  seed: integer(0, 4294967295),
  count: integer(1, 2048),
  life: integer(1, 600),
  speed: { type: "number", minimum: 0, maximum: 64 },
  gravity: { type: "number", minimum: -8, maximum: 8 },
  color,
  radius: array({ type: "number", minimum: 0, maximum: 64 }, 16, 2),
  opacity: array(fraction, 16, 2),
});
export function effects(root, v) {
  const recipe = parse(
    read(v.file ?? path.join(root, "effects.json"), "effects"),
    "effects",
  );
  check(effectsSchema, recipe, "");
  return ["low", "high"].map((tier) => {
    const pool = particles(recipe, 640, 640, tier);
    const emitted = pool.burst(320, 320);
    let peak = 0,
      draws = 0;
    for (let i = 0; i < recipe.life; i++) {
      const stats = pool.frame();
      peak = Math.max(peak, stats.peak);
      draws += stats.drawn;
      pool.step();
    }
    return { tier, emitted, peak, draws, remaining: pool.frame().live };
  });
}
