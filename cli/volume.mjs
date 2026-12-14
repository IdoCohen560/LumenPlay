import path from "node:path";
import { read, parse } from "./common.mjs";
import { record, integer, check } from "./recipe.mjs";
import { preview } from "./effect-preview.mjs";
import { volumeBudget } from "../dist/volume.js";
export const volumeSchema = record({
  schemaVersion: { const: 1 },
  seed: integer(0, 4294967295),
  medium: { enum: ["fire", "smoke", "cloud", "fog"] },
  tier: { enum: ["high", "low", "reduced"] },
  yaw: integer(-180, 180),
  wind: { type: "number", minimum: -1, maximum: 1 },
  time: integer(0, 3600),
});
export function volume(root, v) {
  const config = parse(
    read(v.file ?? path.join(root, "volume.json"), "volume"),
    "volume",
  );
  check(volumeSchema, config, "");

  const budget = volumeBudget(config.tier);
  return {
    ...preview(root, v, "volume", config),
    visualSimulation: true,
    ...budget,
  };
}
