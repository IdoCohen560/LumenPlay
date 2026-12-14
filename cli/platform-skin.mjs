import {
  recipeSchema,
  record,
  array,
  integer,
  color,
  string,
  validateSprite,
} from "./recipe.mjs";
import { requireValue } from "./common.mjs";

const scene = record({
  sky: array(color, 3, 3),
  sun: color,
  ridges: array(color, 3, 3),
  trees: color,
  stone: array(color, 3, 3),
  grass: array(color, 2, 2),
  bell: color,
});
const clip = array(integer(0, 31), 64, 1);
export const skinSchema = record({
  schemaVersion: { const: 1 },
  scenes: array(scene, 12, 1),
  sprite: record({
    ...recipeSchema.properties.sprites.items.properties,
    frames: array(array(string(48, "^[.a-zA-Z0-9]+$"), 48, 1), 32, 1),
  }),
  clips: record({ idle: clip, run: clip, rise: clip, fall: clip }),
});

export function inspectSkin({ skin, levels }) {
  const { sprite, clips, scenes } = skin;
  requireValue(
    scenes.length === 1 || scenes.length === levels.length,
    "SKIN_SCENE_COUNT",
    { pointer: "/skin/scenes", remedy: "Use one scene or one per level." },
  );
  validateSprite(sprite, "/skin/sprite");
  const width = sprite.frames[0][0].length,
    height = sprite.frames[0].length;
  for (const [name, indices] of Object.entries(clips)) {
    for (const [index, n] of indices.entries())
      requireValue(n < sprite.frames.length, "MISSING_SPRITE_FRAME", {
        pointer: "/skin/clips/" + name + "/" + index,
        frame: n,
        available: sprite.frames.length,
      });
  }
  return {
    id: sprite.id,
    width,
    height,
    frames: sprite.frames.length,
    fps: sprite.fps,
    scenes: scenes.length,
    cycles: Object.fromEntries(
      Object.entries(clips).map(([name, frames]) => [
        name,
        frames.length / sprite.fps,
      ]),
    ),
  };
}
