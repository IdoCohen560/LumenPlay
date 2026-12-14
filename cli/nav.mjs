import { read, parse, encode, hash, fail, requireValue } from "./common.mjs";
import path from "node:path";
import { record, array, integer, string, id, check } from "./recipe.mjs";
import { observer } from "../dist/behavior.js";
import { preview } from "./effect-preview.mjs";
const cell = array(integer(0, 63), 2, 2);
export const navSchema = record({
  schemaVersion: { const: 1 },
  rows: array(string(64, "^[.#+]+$"), 64, 1),
  start: cell,
  sight: integer(0, 90),
  hearing: integer(0, 90),
  memory: integer(0, 256),
  tree: record({
    root: id,
    nodes: array(
      record({
        id,
        op: { enum: ["select", "sequence", "when", "action"] },
        key: string(32),
        children: array(id, 16),
      }),
      64,
      1,
    ),
  }),
  nodeBudget: integer(1, 64),
  searchBudget: integer(1, 4096),
  frames: array(
    record({
      target: cell,
      sounds: array(cell, 8),
      obstacles: array(cell, 64),
    }),
    128,
    1,
  ),
});
export function nav(root, v) {
  const data = parse(read(v.file ?? path.join(root, "nav.json"), "nav"), "nav");
  check(navSchema, data, "");
  const trace = [];
  let agent;
  try {
    agent = observer(data);
    for (const step of data.frames) trace.push(agent.step(step));
  } catch (e) {
    fail(2, "INVALID_NAV", { tick: trace.length, reason: e.message });
  }
  const tick = trace.findIndex((s) => s.limited);
  requireValue(tick === -1, "DECISION_LIMIT", { tick });
  const digest = hash(encode(trace));
  return {
    ...preview(root, v, "nav", data),
    regions: agent.mesh.faces.length,
    trace,
    digest,
  };
}
