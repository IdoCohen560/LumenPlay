import { world2D, SceneError } from "../dist/scene.js";
import { board } from "../prism/board.js";
import { fail, requireValue, exact, encode } from "./common.mjs";

export function puzzle(scene) {
  try {
    return board(world2D(scene));
  } catch (error) {
    if (error instanceof SceneError)
      fail(2, error.code, { file: "scene.json", pointer: error.pointer });
    if (error.entity)
      fail(2, "INVALID_TILE_LAYOUT", {
        file: "scene.json",
        entity: error.entity,
      });
    throw error;
  }
}
export const scenePatch = {
  type: "object",
  required: ["schemaVersion", "document", "baseRevision", "operations"],
  additionalProperties: false,
  properties: {
    schemaVersion: { const: 1 },
    document: { const: "scene" },
    baseRevision: { type: "string", pattern: "^sha256:[0-9a-f]{64}$" },
    operations: {
      type: "array",
      minItems: 1,
      maxItems: 2,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["op", "path", "value"],
        properties: {
          op: { const: "replace" },
          path: { type: "string", pattern: "^/(entities|prefabs)$" },
          value: { type: ["object", "array"] },
        },
      },
    },
  },
};
export function editScene(patch, current) {
  exact(patch, scenePatch.required, "patch");
  requireValue(
    patch.document === "scene" &&
      patch.schemaVersion === 1 &&
      Array.isArray(patch.operations) &&
      patch.operations.length >= 1 &&
      patch.operations.length <= 2,
    "INVALID_PATCH",
  );
  const next = structuredClone(current.scene),
    seen = new Set();
  for (const op of patch.operations) {
    exact(op, ["op", "path", "value"], "operation");
    requireValue(
      op.op === "replace" &&
        ["/entities", "/prefabs"].includes(op.path) &&
        !seen.has(op.path),
      "INVALID_OPERATION",
    );
    seen.add(op.path);
    next[op.path.slice(1)] = op.value;
  }
  puzzle(next);
  return encode(next);
}
