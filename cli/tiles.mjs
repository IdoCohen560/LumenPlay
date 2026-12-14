import fs from "node:fs";
import path from "node:path";
import { tileMap } from "../dist/tiles.js";
import { read, parse, safe, requireValue, encode } from "./common.mjs";
import {
  record,
  integer,
  array,
  check,
  recipeSchema,
  planRecipe,
} from "./recipe.mjs";
import { atlas } from "./artwork.mjs";
import { publish } from "./project.mjs";
const coord = integer(-100000, 100000);
export const tilesSchema = record({
  schemaVersion: { const: 1 },
  license: recipeSchema.properties.license,
  sheet: recipeSchema.properties.sprites.items,
  tile: integer(1, 128),
  layers: integer(1, 8),
  view: record({
    x: coord,
    y: coord,
    width: integer(1, 2048),
    height: integer(1, 2048),
  }),
  regions: array(
    record({
      layer: integer(0, 7),
      x: coord,
      y: coord,
      rows: array(
        {
          type: "string",
          pattern: "^[.1-9A-W]+$",
          minLength: 1,
          maxLength: 128,
        },
        128,
        1,
      ),
    }),
    128,
    1,
  ),
});
export function tiles(root, v) {
  const recipe = parse(
    read(v.file ?? path.join(root, "tiles.json"), "tiles"),
    "tiles",
  );
  check(tilesSchema, recipe, "");
  const { sheet, tile, layers, view, regions, license } = recipe;
  planRecipe(
    {
      schemaVersion: 1,
      provider: "local",
      seed: 0,
      license,
      sprites: [sheet],
      materials: [],
      tracks: [],
      dialogue: [],
    },
    false,
  );
  const frameSize = sheet.frames[0].length;
  requireValue(frameSize === sheet.frames[0][0].length, "EXPECTED_SQUARE");
  const output = v.out ?? "tiles-preview";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  const settings = { tile, frames: sheet.frames.length, layers, chunk: 8 };
  requireValue(
    (Math.ceil(view.width / tile) + 1) *
      (Math.ceil(view.height / tile) + 1) *
      layers <=
      65536,
    "TILE_VIEW_LIMIT",
  );
  const map = tileMap(settings);
  const cells = [];
  for (const { layer, x, y, rows } of regions) {
    requireValue(
      layer < layers && rows.every((row) => row.length === rows[0].length),
      "INVALID_REGION",
    );
    rows.forEach((row, j) =>
      [...row].forEach((symbol, i) => {
        if (symbol === ".") return;
        const frame = parseInt(symbol, 36);
        requireValue(frame <= settings.frames, "UNKNOWN_FRAME", { frame });
        const args = [layer, x + i, y + j, frame];
        map.set(...args);
        cells.push(args);
      }),
    );
  }
  const { probes, chunks, count } = map.batch(view);
  if (!v["dry-run"]) {
    const files = {
      "sheet.png": atlas(sheet).image,
      "tiles.json": encode({ settings, view, cells, frameSize, license }),
    };
    for (const filename of [
      "../dist/tiles.js",
      "../dist/render.js",
      "../LICENSE",
      "index.html",
      "preview.js",
      "style.css",
    ])
      files[path.basename(filename)] = fs.readFileSync(
        new URL("../tile-preview/" + filename, import.meta.url),
      );
    publish(safe(path.join(root, output)), files);
  }
  return {
    output,
    dryRun: !!v["dry-run"],
    storedChunks: map.size,
    probes,
    visibleChunks: chunks,
    visibleTiles: count,
    draws: count ? 1 : 0,
  };
}
