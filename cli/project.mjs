import { editScene, puzzle } from "./scene.mjs";
import { writeLocked, commit } from "./transactions.mjs";
import fs from "node:fs";
import path from "node:path";
import {
  atomic,
  encode,
  exact,
  fail,
  hash,
  parse,
  privateDir,
  read,
  requireValue,
  safe,
  version,
} from "./common.mjs";

const limits = { winCount: [1, 100], speed: [50, 600] };
export const patchSchema = {
  type: "object",
  required: ["schemaVersion", "document", "baseRevision", "operations"],
  additionalProperties: false,
  properties: {
    schemaVersion: { const: 1 },
    document: { const: "rules" },
    baseRevision: { type: "string", pattern: "^sha256:[0-9a-f]{64}$" },
    operations: {
      type: "array",
      minItems: 1,
      maxItems: 2,
      items: {
        oneOf: Object.entries(limits).map(([name, [minimum, maximum]]) => ({
          type: "object",
          required: ["op", "path", "value"],
          additionalProperties: false,
          properties: {
            op: { const: "replace" },
            path: { const: "/" + name },
            value: { type: "integer", minimum, maximum },
          },
        })),
      },
    },
  },
};
export function runtime(template = "collect") {
  const map = {
    "index.html": "starter/index.html",
    "game.js": "starter/game.js",
    "style.css": "starter/style.css",
    "engine/LICENSE": "LICENSE",
    "engine/index.js": "dist/index.js",
    "engine/world.js": "dist/world.js",
  };
  if (template === "prism") {
    for (const file of ["index.html", "game.js", "style.css", "board.js"])
      map[file] = "prism/" + file;
    map["engine/player.js"] = "dist/player.js";
    map["engine/scene.js"] = "dist/scene.js";
    delete map["engine/index.js"];
    delete map["engine/world.js"];
  }
  return Object.fromEntries(
    Object.entries(map).map(([name, source]) => [
      name,
      fs.readFileSync(new URL("../" + source, import.meta.url), "utf8"),
    ]),
  );
}
export function validate(rules) {
  exact(rules, Object.keys(limits), "rules.json");
  for (const [name, [min, max]] of Object.entries(limits)) {
    const n = rules[name];
    requireValue(
      Number.isSafeInteger(n) && n >= min && n <= max,
      "RULE_RANGE",
      {
        file: "rules.json",
        pointer: "/" + name,
        expected: "integer " + min + ".." + max,
      },
    );
  }
}
export function validateGame(game, expected = version) {
  exact(
    game,
    ["schemaVersion", "template", "name", "seed", "engineVersion"],
    "game.json",
  );
  requireValue(
    game.schemaVersion === 1 &&
      ["collect", "prism"].includes(game.template) &&
      game.engineVersion === expected,
    "UNSUPPORTED_PROJECT",
    { file: "game.json", expected },
  );
  requireValue(
    typeof game.name === "string" &&
      /^[\p{L}\p{N} _.-]{1,80}$/u.test(game.name),
    "INVALID_NAME",
    { file: "game.json", pointer: "/name" },
  );
  requireValue(
    Number.isInteger(game.seed) && game.seed >= 0 && game.seed <= 4294967295,
    "INVALID_SEED",
    { file: "game.json", pointer: "/seed" },
  );
}
export function publish(dest, files, beforeRename) {
  safe(dest);
  if (fs.existsSync(dest)) fail(3, "DESTINATION_EXISTS");
  const stage = fs.mkdtempSync(path.join(path.dirname(dest), ".lumen-stage-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      const target = path.join(stage, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, text, { flag: "wx" });
    }
    // Windows may briefly hold new files open. Only retry the final
    // directory rename, and repeat revision and destination checks each time.
    for (let attempt = 0; ; attempt++) {
      safe(stage);
      beforeRename?.(stage);
      if (fs.existsSync(safe(dest))) fail(3, "DESTINATION_EXISTS");
      try {
        fs.renameSync(stage, dest);
        break;
      } catch (error) {
        const busy =
          error.code === "EBUSY" ||
          (process.platform === "win32" && error.code === "EPERM");
        if (!busy) throw error;
        if (attempt === 5)
          fail(3, "DESTINATION_BUSY", {
            remedy:
              "Close any process holding the output files and retry in a fresh directory.",
          });
        Atomics.wait(
          new Int32Array(new SharedArrayBuffer(4)),
          0,
          0,
          10 * 2 ** attempt,
        );
      }
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
export function guidance(template) {
  return {
    ".gitignore": ".lumen/\nbuild/\n",
    "AGENTS.md":
      template === "prism"
        ? "# Prism game\n\nRun inspect scene, schema scene, solve, play --case solve and verify --build build with the LumenPlay CLI. Board positions use an 8 by 6 grid. Use schema replay for custom input checks. Keep local credentials out of project data.\n"
        : "# Collect game\n\nUse the LumenPlay CLI with this directory as the project root. Run help --json, inspect rules, schema patch and validate. Play and verify use winCount by default. Assert a specific target with --case collect-N or --case collect-three. Use schema replay for custom input checks. Use edit --file <patch> --dry-run before applying. Then build --base /play/ --out build and verify --build build. Code changes require an independent review and are refused by automated play. Keep .lumen local.\n",
  };
}
export function starterFiles(name, seed, template) {
  const game = {
    schemaVersion: 1,
    template,
    name,
    seed,
    engineVersion: version,
  };
  validateGame(game);
  const files = {
    ...runtime(template),
    "game.json": encode(game),
    ...(template === "prism"
      ? {
          "scene.json": fs.readFileSync(
            new URL("../prism/scene.json", import.meta.url),
            "utf8",
          ),
        }
      : { "rules.json": encode({ winCount: 5, speed: 300 }) }),
  };
  return { game, files };
}
export function create(dest, seed, response = {}, template = "collect") {
  const { game, files } = starterFiles(path.basename(dest), seed, template);
  publish(dest, { ...files, ...guidance(template) });
  snapshot(dest, response);
  return { game, entry: "index.html" };
}
function revision(files) {
  return hash(JSON.stringify(files));
}
export function snapshot(root, response = {}) {
  const files = {};
  const raw = read(path.join(root, "game.json"), "game.json");
  const game = parse(raw, "game.json");
  validateGame(game);
  const document = game.template === "prism" ? "scene" : "rules";
  const file = document + ".json";
  for (const name of Object.keys(runtime(game.template)))
    files[name] = read(path.join(root, name), name);
  files["game.json"] = raw;
  files[file] = read(path.join(root, file), file);
  response.revision = revision(files);
  if (document === "scene") {
    const scene = parse(files[file], file);
    return { files, file, document, game, scene, revision: response.revision };
  }
  const rules = parse(files["rules.json"], "rules.json");
  exact(rules, Object.keys(limits), "rules.json");
  for (const [key, n] of Object.entries(rules))
    requireValue(Number.isSafeInteger(n), "INVALID_INTEGER", {
      file: "rules.json",
      pointer: "/" + key,
    });
  return { files, file, document, game, rules, revision: response.revision };
}
function applyPatch(patch, current) {
  exact(patch, patchSchema.required, "patch");
  requireValue(
    patch.document === "rules" &&
      patch.schemaVersion === 1 &&
      Array.isArray(patch.operations) &&
      patch.operations.length >= 1 &&
      patch.operations.length <= 2,
    "INVALID_PATCH",
  );
  const next = { ...current.rules },
    seen = new Set();
  for (const op of patch.operations) {
    exact(op, ["op", "path", "value"], "operation");
    requireValue(
      op.op === "replace" &&
        typeof op.path === "string" &&
        op.path.startsWith("/") &&
        Object.hasOwn(limits, op.path.slice(1)) &&
        !seen.has(op.path),
      "INVALID_OPERATION",
    );
    seen.add(op.path);
    next[op.path.slice(1)] = op.value;
  }
  validate(next);
  return encode(next);
}
export function change(root, cmd, opts, response) {
  const dry = !!opts["dry-run"];
  const undo = cmd === "undo";
  requireValue(
    undo ? opts.revision : opts.file || opts.patchText !== undefined,
    "MISSING_CHANGE_INPUT",
  );
  const patch = undo
    ? null
    : parse(opts.patchText ?? read(opts.file, "patch"), "patch");
  const expected = undo ? opts.revision : patch?.baseRevision;
  requireValue(
    typeof expected === "string" && /^sha256:[0-9a-f]{64}$/.test(expected),
    "INVALID_REVISION",
  );
  const dir = dry ? safe(path.join(root, ".lumen")) : privateDir(root);
  function execute() {
    const current = snapshot(root, response);
    const { file, document } = current;
    const before = current.files[file];
    const journal = path.join(dir, "last.json");
    const last = fs.existsSync(safe(journal))
      ? parse(read(journal, "last.json", 512 * 1024), "last.json")
      : null;
    const digest = hash(JSON.stringify(patch));
    if (!undo && last?.id === response.requestId) {
      if (last.digest !== digest) fail(3, "REQUEST_ID_REUSED");
      if (last.after === current.revision) return { replayed: true };
    }
    if (expected !== current.revision)
      fail(3, "REVISION_CONFLICT", {
        remedy: "Inspect current rules and re-evaluate the patch",
      });
    if (
      undo &&
      (!last || last.after !== expected || typeof last.before !== "string")
    )
      fail(3, "UNDO_CONFLICT");
    const after = undo
      ? last.before
      : document === "scene"
        ? editScene(patch, current)
        : applyPatch(patch, current);
    const next = parse(after, file);
    if (document === "scene") {
      puzzle(next);
      requireValue(Buffer.byteLength(after) <= 65536, "SCENE_SIZE_LIMIT");
    } else {
      // Undo may restore a previously invalid range to allow exact recovery of a repair.
      exact(next, Object.keys(limits), "rules.json");
      if (
        Buffer.byteLength(after) > 65536 ||
        !Object.values(next).every(Number.isSafeInteger)
      )
        fail(4, "INVALID_RESTORE");
    }
    const nextRevision = revision({ ...current.files, [file]: after });
    const result = {
      dryRun: dry,
      diff: { file, before: current[document], after: next },
      nextRevision,
    };
    if (dry || after === before) return result;
    if (snapshot(root).revision !== expected) fail(3, "REVISION_CONFLICT");
    commit(
      dir,
      {
        id: response.requestId,
        digest,
        before,
        after: nextRevision,
        base: expected,
      },
      () => {
        if (snapshot(root).revision !== expected) fail(3, "REVISION_CONFLICT");
        atomic(path.join(root, file), after);
      },
    );
    response.revision = nextRevision;
    return result;
  }
  return dry ? execute() : writeLocked(dir, execute);
}
