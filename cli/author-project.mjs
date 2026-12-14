import {
  defaultMission,
  defaultQuality,
  defaultControls,
} from "../adventure/mission.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  version,
  parse,
  read,
  safe,
  encode,
  hash,
  requireValue,
  fail,
  exact,
  atomic,
  privateDir,
} from "./common.mjs";
import { publish } from "./project.mjs";
import {
  buildDetails,
  buildSite,
  checked,
  checkDigest,
  checkPins,
} from "./export.mjs";
import { commit, writeLocked, recover, journalLimit } from "./transactions.mjs";
import { sourceSchema } from "./source-schemas.mjs";
import { issues, record, array, string } from "./recipe.mjs";

// Scope names and filenames are fixed by the CLI. Projects cannot nominate
// executable files, compilers, output paths or additional filesystem inputs.
const sources = {
  platform: {
    platform: ["bellrise", "platform"],
    skin: ["bellrise-skin", "skin"],
    score: ["bellrise-score", "score"],
  },
  turns: { studio: ["studio", "studio"], rules: ["crossing", "rules"] },
  studio: { studio: ["studio", "studio"] },
  adventure: {
    adventure: ["post", "adventure"],
    level: ["level", "cook"],
    firefly: ["firefly", "recipe"],
    courier: ["courier", "model"],
    grove: ["grove", "model"],
  },
};
const manifest = "lumen.json";
const scopeLimit = 65536;
const fieldPath = string(256, "^(/[A-Za-z0-9_-]+)+$");
export const sourcePatchSchema = record({
  schemaVersion: { const: 1 },
  document: {
    enum: [...new Set(Object.values(sources).flatMap((s) => Object.keys(s)))],
  },
  baseRevision: string(71, "^sha256:[0-9a-f]{64}$"),
  operations: array(
    {
      oneOf: [
        record({
          op: { enum: ["replace", "add"] },
          path: fieldPath,
          value: {},
        }),
        record({ op: { const: "remove" }, path: fieldPath }),
      ],
    },
    32,
    1,
  ),
});
const { document, operations, baseRevision, schemaVersion } =
  sourcePatchSchema.properties;
const changeSchema = record({ document, operations });
export const sourceBatchSchema = record({
  schemaVersion,
  baseRevision,
  changes: array(changeSchema, 5, 2),
});
function guide(template) {
  const fields = Object.entries(sources[template])
    .map(
      ([scope, [, schema]]) =>
        "- " + scope + ".json uses lumen schema " + schema + " --json",
    )
    .join("\n");
  return `# LumenPlay ${template} project

Use the installed lumen CLI from this folder. Keep credentials and generated output out of source data. Only the named JSON documents are compiled.

${fields}

1. Run lumen inspect --json. Save the top-level revision. Use lumen inspect SCOPE --json for one source, without the .json suffix.
2. Run lumen schema source-patch --json. Use a source scope as document, the revision as baseRevision and replace operations on existing fields. Use add with a value for absent object fields or remove without a value for existing object fields. Check diagnostics for document, schema, pointer and expected constraints. Revalidate after repairs. Replace a whole array to add or remove entries.
${template === "studio" ? "" : "For linked changes run lumen schema source-batch --json. Use one baseRevision with changes containing document and operations for each affected source. Preview the entire batch together."}
3. Run lumen edit --file patch.json --dry-run --json before applying the same command without --dry-run. Use lumen undo --revision HASH --json to reverse the latest edit with the current revision.
4. Run lumen validate --json and lumen play --json. Check diagnostics and the browser results. Use lumen preview --seconds 90 --json for a local preview.
5. Run lumen build --out build --json and lumen verify --build build --json. Choose another fresh directory for each export. Serve only the verified output.

${template === "platform" ? "Set /saveSlot in platform to a stable ID to retain checkpoints and bells after reload. Verify reports result.progress.checked for each level. Play and verify search for a winning path. To use your own, pass --routes FILE with the inputs schema." : "For local narration use --speech on both build and verify. Check the local voice with lumen doctor --probe flite --json first. Use --probe espeak-ng for an adventure recipe that selects eSpeak NG."}
${template === "adventure" ? "Set /saveSlot to a stable ID in adventure for local mission saves. Inspect result.progress.checked after verify. Edit /controls in the adventure document to change movement keys. Each action needs one or two unique codes. Use the adventure schema for allowed keys. Edit /mission/routes in the adventure document. Use two labeled routes, each with unique zero-based light indices and finish set to home or last. Replace /lights to assign optional prompt IDs from firefly dialogue. Run lumen verify --review screens for both routes. Use lumen profile --case island-route-1 for desktop play, island-route-2 for mobile play or island-idle for a stationary comparison before and after edits to /quality. Check result.budget, result.levels and result.scenery. To test cached scenery replace /quality with targetHz 60, resolution full, antialias false, shadows off and cacheScenery true. Compare against the same settings with cacheScenery false." : ""}
${template === "turns" ? "Set /saveSlot in rules to a stable ID to enable local progress. Verify checks reload and restart. Add an optional hotspot with integer x (80 to 880) and y (80 to 460) on an action to make the scene clickable. Keep active markers at least 160 units apart. An action can include branches with to and when. They test meters after change. Keep action.to as a reachable fallback. Play and verify cover each action and destination. Inspect result.game.coverage.uncoveredTransitions. Pass --routes FILE with the routes schema to replay saved paths." : ""}
`;
}
function describe(game) {
  return {
    game,
    documents: Object.entries(sources[game.template]).map(
      ([scope, [, schema]]) => ({ scope, file: scope + ".json", schema }),
    ),
    patch: "source-patch",
    ...(Object.keys(sources[game.template]).length > 1
      ? { batch: "source-batch" }
      : {}),
    commands: [
      "inspect",
      "edit",
      "undo",
      "recover",
      "handoff",
      "validate",
      "play",
      "preview",
      ...(game.template === "adventure" ? ["profile"] : []),
      "build",
      "verify",
    ],
  };
}
const revision = (files) => hash(JSON.stringify(files));
export function projectFiles(template) {
  requireValue(Object.hasOwn(sources, template), "UNSUPPORTED_PROJECT");
  return [
    manifest,
    ...Object.keys(sources[template]).map((name) => name + ".json"),
  ];
}
export function guidance(template) {
  return { "AGENTS.md": guide(template), ".gitignore": ".lumen/\nbuild/\n" };
}
export function initialize(dest, template, response) {
  requireValue(
    Object.hasOwn(sources, template),
    "EXPECTED_TEMPLATE_DESTINATION",
  );
  const name = path.basename(dest);
  requireValue(/^[\p{L}\p{N} _.-]{1,80}$/u.test(name), "INVALID_NAME");
  const game = { schemaVersion: 1, template, name, engineVersion: version };
  const files = { [manifest]: encode(game) };
  for (const [scope, [source]] of Object.entries(sources[template])) {
    const data = JSON.parse(
      fs.readFileSync(
        new URL("../recipes/" + source + ".json", import.meta.url),
        "utf8",
      ),
    );
    if (
      ["platform", "studio", "adventure"].includes(scope) &&
      name.length <= 24 &&
      name.trim()
    )
      data.title = name;
    if (scope === "adventure") {
      data.mission ??= defaultMission(data);
      data.quality ??= defaultQuality;
      data.controls ??= defaultControls;
    }
    files[scope + ".json"] = encode(data);
  }
  publish(dest, { ...files, ...guidance(template) });
  response.revision = revision(files);
  return describe(game);
}
// Readers cannot compile, export or transfer a half-applied group of files.
// Re-read to catch a writer that both started and finished during the first read.
export function snapshot(root, response = {}) {
  const pending = safe(path.join(root, ".lumen", "pending.json"));
  if (fs.existsSync(pending)) fail(3, "RECOVERY_REQUIRED");
  const current = readSnapshot(root, response);
  if (fs.existsSync(pending)) fail(3, "RECOVERY_REQUIRED");
  if (readSnapshot(root).revision !== current.revision)
    fail(3, "REVISION_CONFLICT");
  return current;
}
function readSnapshot(root, response = {}) {
  const files = { [manifest]: read(path.join(root, manifest), manifest) };
  const game = parse(files[manifest], manifest);
  exact(game, ["schemaVersion", "template", "name", "engineVersion"], manifest);
  requireValue(
    game.schemaVersion === 1 &&
      game.engineVersion === version &&
      typeof game.template === "string" &&
      Object.hasOwn(sources, game.template) &&
      typeof game.name === "string" &&
      /^[\p{L}\p{N} _.-]{1,80}$/u.test(game.name),
    "UNSUPPORTED_PROJECT",
    { file: manifest },
  );
  for (const file of projectFiles(game.template).slice(1)) {
    files[file] = read(path.join(root, file), file, scopeLimit);
  }
  response.revision = revision(files);
  return { game, files, revision: response.revision };
}
function collect(dir) {
  const files = {};
  for (const file of fs.readdirSync(dir, { recursive: true })) {
    const entry = path.join(dir, file);
    if (fs.lstatSync(entry).isFile())
      files[file.split(path.sep).join("/")] = fs.readFileSync(entry);
  }
  return files;
}
async function checkSources({ game, files }) {
  const diagnostics = [];
  for (const [document, [, schema]] of Object.entries(sources[game.template])) {
    const file = document + ".json";
    const doc = parse(files[file], file);
    if (diagnostics.at(-1)?.truncated) continue;
    for (const issue of issues(await sourceSchema(schema), doc, "")) {
      if (diagnostics.length === 16) {
        diagnostics.at(-1).truncated = true;
        break;
      }
      diagnostics.push({
        ...issue,
        file,
        document,
        schema,
        remedy:
          "Compare inspect " +
          document +
          " --json with schema " +
          schema +
          " --json.",
      });
    }
  }
  if (diagnostics.length)
    throw Object.assign(new Error(diagnostics[0].code), {
      exit: 2,
      diagnostic: diagnostics[0],
      diagnostics,
    });
}
// Compile from a private immutable input copy, including during verification.
// No project JavaScript enters the temporary browser or preview server.
async function compile(state, action, { speech, routes, observe } = {}) {
  await checkSources(state);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-author-"));
  try {
    for (const [name, raw] of Object.entries(state.files))
      fs.writeFileSync(path.join(temp, name), raw);
    const { template } = state.game;
    const file = (scope) => path.join(temp, scope + ".json");
    const out = "site";
    let play;
    if (template === "platform") {
      const { platform } = await import("./platform.mjs");
      const options = {
        file: file("platform"),
        skin: file("skin"),
        score: file("score"),
      };
      await platform(temp, { ...options, out });
      play = () =>
        platform(temp, {
          ...options,
          build: out,
          observe,
          ...(routes === undefined ? { solve: true } : { routes }),
        });
    } else if (template === "adventure") {
      const { adventure } = await import("./adventure.mjs");
      await adventure(temp, "build", { file: file("adventure"), out, speech });
      play = () => adventure(temp, "verify", { out, observe });
    } else {
      const { studio } = await import("./studio.mjs");
      const options = {
        file: file("studio"),
        player: true,
        speech,
        ...(template === "turns"
          ? {
              rules: file("rules"),
              ...(routes === undefined ? { cover: true } : { routes }),
            }
          : {}),
      };
      await studio(temp, { ...options, out });
      play = () => studio(temp, { ...options, build: out, observe });
    }
    return await action(collect(path.join(temp, out)), play);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
function applyOperations(doc, ops) {
  requireValue(
    Array.isArray(ops) && ops.length >= 1 && ops.length <= 32,
    "INVALID_PATCH",
  );
  const diff = [];
  const paths = [];
  for (const op of ops) {
    exact(
      op,
      op?.op === "remove" ? ["op", "path"] : ["op", "path", "value"],
      "operation",
    );
    requireValue(
      ["replace", "add", "remove"].includes(op.op) &&
        typeof op.path === "string" &&
        op.path.length <= 256 &&
        /^(\/[A-Za-z0-9_-]+)+$/.test(op.path),
      "INVALID_OPERATION",
    );
    requireValue(
      !paths.some(
        (p) =>
          op.path === p ||
          op.path.startsWith(p + "/") ||
          p.startsWith(op.path + "/"),
      ),
      "OVERLAPPING_OPERATIONS",
      { pointer: op.path },
    );
    paths.push(op.path);
    const parts = op.path.slice(1).split("/");
    let node = doc;
    for (const [i, key] of parts.entries()) {
      const last = i === parts.length - 1;
      requireValue(
        !["constructor", "prototype", "__proto__"].includes(key) &&
          node &&
          typeof node === "object" &&
          (last && op.op === "add"
            ? !Object.hasOwn(node, key)
            : Object.hasOwn(node, key)) &&
          (!last || op.op === "replace" || !Array.isArray(node)) &&
          (!Array.isArray(node) || /^(0|[1-9][0-9]*)$/.test(key)),
        "INVALID_OPERATION",
        { pointer: op.path },
      );
      if (last && op.op === "remove") {
        diff.push({ op: "remove", path: op.path, before: node[key] });
        delete node[key];
      } else if (last && op.op === "add") {
        diff.push({ op: "add", path: op.path, after: op.value });
        node[key] = op.value;
      } else if (last) {
        diff.push({ path: op.path, before: node[key], after: op.value });
        node[key] = op.value;
      } else node = node[key];
    }
  }
  return diff;
}
function sourceFile(state, scope) {
  requireValue(
    typeof scope === "string" &&
      Object.hasOwn(sources[state.game.template], scope),
    "INVALID_SCOPE",
  );
  return scope + ".json";
}
// A step digest covers every source, including untouched files. Only an exact
// prefix of the recorded writes can be rolled back. Check all steps up front.
function planRollback(root, state, record) {
  const rows = record.before;
  if (rows.length < 2 || rows.length > 5 || rows.at(-1)?.step !== record.after)
    return;
  const end = rows.findIndex((row) => row?.step === state.revision);
  if (end < 0) return;
  const restore = [],
    files = { ...state.files };
  for (let i = end; i >= 0; i--) {
    const row = rows[i];
    exact(row, ["scope", "text", "step"], "pending.json");
    const file = sourceFile(state, row.scope);
    if (
      typeof row.text !== "string" ||
      Buffer.byteLength(row.text) > scopeLimit ||
      restore.some((x) => x.file === file)
    )
      return;
    parse(row.text, file);
    files[file] = row.text;
    const previous = i === 0 ? record.base : rows[i - 1]?.step;
    if (revision(files) !== previous) return;
    restore.push({ file, ...row });
  }
  return {
    base: record.base,
    files: restore.map((x) => x.file),
    apply() {
      for (const { file, text, step } of restore) {
        if (readSnapshot(root).revision !== step) fail(3, "RECOVERY_CONFLICT");
        atomic(path.join(root, file), text);
      }
      if (readSnapshot(root).revision !== record.base)
        fail(3, "RECOVERY_CONFLICT");
    },
  };
}

async function change(root, state, cmd, v, response) {
  const dryRun = !!v["dry-run"],
    undo = cmd === "undo";
  requireValue(
    undo ? v.revision : v.file || v.patchText !== undefined,
    "MISSING_CHANGE_INPUT",
  );
  const dir = safe(path.join(root, ".lumen"));
  const journal = safe(path.join(dir, "last.json"));
  const last = fs.existsSync(journal)
    ? parse(read(journal, "last.json", journalLimit), "last.json")
    : null;
  const patch = undo
    ? null
    : parse(v.patchText ?? read(v.file, "patch", 131072), "patch");
  const digest = hash(JSON.stringify(patch));
  if (!undo && last?.id === response.requestId) {
    if (last.digest !== digest) fail(3, "REQUEST_ID_REUSED");
    if (last.after === state.revision) return { replayed: true };
  }
  const expected = undo ? v.revision : patch?.baseRevision;
  requireValue(
    typeof expected === "string" && /^sha256:[0-9a-f]{64}$/.test(expected),
    "INVALID_REVISION",
  );
  if (expected !== state.revision)
    fail(3, "REVISION_CONFLICT", {
      remedy:
        "Run inspect --json and review the current document before retrying.",
    });
  const batch = undo
    ? Array.isArray(last?.before)
    : Object.hasOwn(patch, "changes");
  if (undo) {
    if (last?.after !== expected || !last.before) fail(3, "UNDO_CONFLICT");
  } else {
    exact(
      patch,
      (batch ? sourceBatchSchema : sourcePatchSchema).required,
      "patch",
    );
    requireValue(patch.schemaVersion === 1, "INVALID_PATCH");
  }
  const entries = undo
    ? batch
      ? last.before
      : [last.before]
    : batch
      ? patch.changes
      : [patch];
  requireValue(
    Array.isArray(entries) &&
      (!batch || (entries.length >= 2 && entries.length <= 5)),
    "INVALID_PATCH",
  );
  const files = { ...state.files },
    changes = [],
    before = [];
  for (const entry of entries) {
    if (!undo && batch) exact(entry, changeSchema.required, "change");
    const scope = undo ? entry?.scope : entry.document;
    const file = sourceFile(state, scope);
    requireValue(!changes.some((c) => c.file === file), "DUPLICATE_DOCUMENT", {
      file,
    });
    if (undo && typeof entry.text !== "string") fail(3, "UNDO_CONFLICT");
    const text = files[file],
      next = parse(text, file);
    const diff = undo
      ? [{ path: "", before: next, after: parse(entry.text, file) }]
      : applyOperations(next, entry.operations);
    const after = undo ? entry.text : encode(next);
    requireValue(Buffer.byteLength(after) <= scopeLimit, "SOURCE_SIZE_LIMIT", {
      file,
    });
    changes.push({ file, diff });
    if (after === text) continue;
    files[file] = after;
    before.push({ scope, text, step: revision(files) });
  }
  const nextRevision = revision(files);
  if (undo && last.base !== nextRevision) fail(3, "UNDO_CONFLICT");
  await compile({ ...state, files }, () => {});
  const result = {
    ...(batch ? { changes } : changes[0]),
    dryRun,
    nextRevision,
  };
  if (dryRun || !before.length) return result;
  writeLocked(privateDir(root), () => {
    if (snapshot(root).revision !== expected) fail(3, "REVISION_CONFLICT");
    const inverse =
      before.length === 1
        ? { scope: before[0].scope, text: before[0].text }
        : before;
    commit(
      dir,
      {
        id: response.requestId,
        digest,
        before: inverse,
        after: nextRevision,
        base: expected,
      },
      () => {
        let current = expected;
        for (const { scope, step } of before) {
          if (readSnapshot(root).revision !== current)
            fail(3, "REVISION_CONFLICT");
          const file = scope + ".json";
          atomic(path.join(root, file), files[file]);
          current = step;
        }
        if (readSnapshot(root).revision !== nextRevision)
          fail(3, "REVISION_CONFLICT");
      },
    );
  });
  response.revision = nextRevision;
  return result;
}

export async function authorProject(root, cmd, arg, v, response) {
  if (cmd === "recover")
    return recover(root, v, response, readSnapshot, planRollback);
  const state =
    cmd === "inspect" ? readSnapshot(root, response) : snapshot(root, response);
  const { game, files } = state;
  if (cmd === "inspect") {
    if (arg === undefined) return describe(game);
    if (arg === "game") return game;
    requireValue(Object.hasOwn(sources[game.template], arg), "INVALID_SCOPE", {
      scopes: ["game", ...Object.keys(sources[game.template])],
    });
    return parse(files[arg + ".json"], arg + ".json");
  }
  if (cmd === "profile" && game.template === "adventure") {
    requireValue(
      v.case === undefined ||
        ["island-idle", "island-route-1", "island-route-2"].includes(v.case),
      "UNKNOWN_CASE",
    );
    return compile(
      state,
      async (site) =>
        (await import("./adventure-profile.mjs")).profileAdventure(
          root,
          site,
          state,
          response,
          v.baseline,
          v.case,
          !!v.speech,
        ),
      { speech: v.speech },
    );
  }
  if (cmd === "edit" || cmd === "undo")
    return change(root, state, cmd, v, response);
  requireValue(
    ["validate", "preview", "play", "build", "verify"].includes(cmd),
    "UNSUPPORTED_PROJECT_COMMAND",
    { remedy: "Run inspect --json to see supported commands." },
  );
  requireValue(
    !["case", "capture", "timeout-ms"].some((k) => v[k] !== undefined),
    "UNEXPECTED_OPTION",
    {
      remedy: "Use play or verify without scenario options for this template.",
    },
  );
  if (cmd === "build" || cmd === "verify") checkPins(v, state.revision);
  function checkCurrent() {
    if (snapshot(root).revision !== state.revision)
      fail(3, "REVISION_CONFLICT");
  }
  const output = v.out ?? v.build ?? "build";
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(output)) fail(4, "INVALID_OUTPUT");
  const dir = path.join(root, output);
  requireValue(!v.speech || game.template !== "platform", "UNEXPECTED_OPTION");
  requireValue(
    v.routes === undefined || ["turns", "platform"].includes(game.template),
    "UNEXPECTED_OPTION",
  );
  return compile(
    state,
    async (site, play) => {
      if (cmd === "validate")
        return {
          valid: true,
          template: game.template,
          files: Object.keys(site).length,
        };
      if (cmd === "preview")
        return (await import("./preview.mjs")).preview(
          root,
          site,
          Number(v.seconds ?? 300),
        );
      if (cmd === "play") {
        const { output: _, ...check } = await play();
        return check;
      }
      let base = v.base ?? "/";
      if (cmd === "verify")
        base = parse(
          read(path.join(dir, "lumen-build.json"), "lumen-build.json", 262144),
          "lumen-build.json",
        )?.base;
      requireValue(
        typeof base === "string" &&
          base.length <= 256 &&
          /^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base),
        "INVALID_BASE",
      );
      const hashes = Object.fromEntries(
        Object.keys(site)
          .sort()
          .map((k) => [k, hash(site[k])]),
      );
      const receipt = encode({
        base,
        template: game.template,
        speech: !!v.speech,
        revision: state.revision,
        hashes,
      });
      site["lumen-build.json"] = receipt;
      if (cmd === "build")
        return buildSite(root, output, base, site, v, checkCurrent);
      const result = buildDetails(output, base, site);
      checkDigest(v, result.manifestHash);
      checked(dir, site);
      const { output: _, ...verified } = await play();
      checked(dir, site);
      checkCurrent();
      return { ...verified, ...result };
    },
    v,
  );
}
