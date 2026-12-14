import path from "node:path";
import { read, parse, hash, fail } from "./common.mjs";
import { array, record, id, check, fraction, color } from "./recipe.mjs";
import { effectsSchema } from "./effects.mjs";
import { particles } from "../dist/effects.js";
import { compile } from "../graph-preview/compile.js";
import { preview } from "./effect-preview.mjs";
export const graphSchema = record({
  schemaVersion: { const: 1 },
  output: id,
  nodes: array(
    record({
      id,
      op: { enum: ["color", "mix", "rim"] },
      inputs: array(id, 2),
      color,
      weight: fraction,
    }),
    32,
    1,
  ),
  burst: effectsSchema,
});
export function graph(root, v) {
  const data = parse(
    read(v.file ?? path.join(root, "graph.json"), "graph"),
    "graph",
  );
  check(graphSchema, data, "");
  let compiled;
  try {
    compiled = compile(data, particles);
  } catch (e) {
    fail(2, "INVALID_GRAPH", { reason: e.message });
  }
  return {
    ...preview(root, v, "graph", data),
    compiled,
    digest: hash(JSON.stringify(compiled)),
  };
}
