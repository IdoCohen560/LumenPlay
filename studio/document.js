import { world2D } from "../dist/scene.js";
import { timeline } from "../dist/cinema.js";
const isID = (v) =>
  typeof v === "string" &&
  /^(?!(constructor|prototype)$)[a-z][a-z0-9_-]{0,31}$/.test(v);
const bounded = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const short = (v, max) =>
  typeof v === "string" &&
  v.trim() &&
  v.length <= max &&
  !/[\x00-\x1f]/.test(v);
function guard(test, code) {
  if (!test) throw Error(code);
}
function exact(obj, keys) {
  guard(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).length === keys.length &&
      keys.every((k) => Object.hasOwn(obj, k)),
    "INVALID_FIELDS",
  );
}
export function inspect(doc) {
  const assets = new Set(doc.sprites.map((a) => a.id));
  const world = world2D(doc.scene);
  guard(doc.scene.entities.length <= 128, "ENTITY_LIMIT");
  for (const e of doc.scene.entities) {
    guard(
      isID(e.id) && assets.has(e.components?.sprite?.asset),
      "INVALID_ENTITY",
    );
    const matrix = world.matrix(e.id);
    for (const m of [e.transform, matrix]) {
      guard(
        m?.length === 6 &&
          m.every((v, i) => Math.abs(v) <= (i < 4 ? 128 : 16384)) &&
          Math.abs(m[0] * m[3] - m[1] * m[2]) > 0.0001,
        "INVALID_TRANSFORM",
      );
    }
  }
  const movie = timeline(doc.sequence);
  const { shots, lines } = doc.sequence;
  guard(shots.length <= 128 && lines.length <= 16, "TIMELINE_LIMIT");
  for (const s of shots)
    guard(
      s.camera[2] >= 0.25 &&
        s.camera[2] <= 4 &&
        s.camera.every((v) => Math.abs(v) <= 100) &&
        bounded(s.light, 0, 10) &&
        bounded(s.pose, -1, 1) &&
        typeof s.cut === "boolean",
      "INVALID_KEY",
    );
  const names = new Set(lines.map((l) => l.audio));
  guard(
    names.size === lines.length && doc.branches.length <= 32,
    "INVALID_DIALOGUE",
  );
  const choices = new Set();
  for (const branch of doc.branches) {
    exact(branch, ["from", "to", "label"]);
    const key = JSON.stringify([branch.from, branch.label]);
    guard(
      names.has(branch.from) &&
        names.has(branch.to) &&
        branch.from !== branch.to &&
        short(branch.label, 64) &&
        !choices.has(key),
      "INVALID_BRANCH",
    );
    choices.add(key);
  }
  guard(
    new TextEncoder().encode(JSON.stringify(doc)).length <= 65536,
    "PROJECT_LIMIT",
  );
  return {
    world,
    movie,
    sample(time) {
      const frame = movie.sample(time);
      return {
        ...frame,
        choices: doc.branches.filter((b) => b.from === frame.audio),
      };
    },
  };
}
export function apply(project, op) {
  guard(op && typeof op === "object", "INVALID_EDIT");
  const doc = structuredClone(project);
  const fields = (...keys) => exact(op, ["op", ...keys]);
  const { id } = op;
  switch (op.op) {
    case "place":
      fields("id", "asset", "x", "y");
      guard(
        isID(id) &&
          isID(op.asset) &&
          bounded(op.x, -2048, 2048) &&
          bounded(op.y, -2048, 2048),
        "INVALID_PLACEMENT",
      );
      doc.scene.entities.push({
        id,
        components: { sprite: { asset: op.asset } },
        transform: [4, 0, 0, 4, op.x, op.y],
      });
      break;
    case "transform": {
      fields("id", "matrix");
      const e = doc.scene.entities.find((e) => e.id === id);
      guard(e && Array.isArray(op.matrix), "INVALID_TRANSFORM");
      e.transform = op.matrix.slice();
      break;
    }
    case "parent":
    case "remove": {
      const world = world2D(doc.scene);
      if (op.op === "parent") {
        fields("id", "parent");
        guard(op.parent === null || isID(op.parent), "INVALID_PARENT");
        world.reparent(id, op.parent);
      } else {
        fields("id");
        guard(world.remove(id), "UNKNOWN_ENTITY");
      }
      doc.scene = world.save();
      if (op.op === "parent" && op.parent === null)
        delete doc.scene.entities.find((e) => e.id === id).parent;
      break;
    }
    case "key": {
      fields("at", "camera", "light", "pose", "cut");
      guard(Array.isArray(op.camera), "INVALID_CAMERA");
      const keys = doc.sequence.shots.filter((s) => s.at !== op.at);
      keys.push({
        at: op.at,
        camera: op.camera.slice(),
        light: op.light,
        pose: op.pose,
        cut: op.cut,
      });
      doc.sequence.shots = keys.sort((a, b) => a.at - b.at);
      break;
    }
    case "line": {
      fields("id", "text", "at", "duration");
      guard(
        isID(id) && short(op.text, 180) && bounded(op.duration, 0.05, 60),
        "INVALID_LINE",
      );
      const lines = doc.sequence.lines;
      const line = lines.find((l) => l.audio === id);
      if (line)
        Object.assign(line, {
          text: op.text,
          at: op.at,
          duration: op.duration,
        });
      else
        lines.push({
          audio: id,
          text: op.text,
          at: op.at,
          duration: op.duration,
          phones: [],
        });
      lines.sort((a, b) => a.at - b.at);
      break;
    }
    case "branch":
      fields("from", "to", "label");
      doc.branches.push({ from: op.from, to: op.to, label: op.label });
      break;
    default:
      throw Error("UNKNOWN_EDIT");
  }
  inspect(doc);
  return doc;
}
export function replay(base, ops) {
  guard(Array.isArray(ops) && ops.length <= 128, "EDIT_LIMIT");
  inspect(base);
  return ops.reduce(apply, base);
}
