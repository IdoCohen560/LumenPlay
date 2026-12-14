import fs from "node:fs";
import path from "node:path";
import {
  safe,
  read,
  parse,
  hash,
  fail,
  requireValue,
  version,
  encode,
} from "./common.mjs";
import {
  runtime,
  validate,
  validateGame,
  publish,
  guidance,
} from "./project.mjs";
import { puzzle } from "./scene.mjs";

// Reviewed starter snapshots. Never infer executable trust from the project version.
const approved = {
  earlyPrism020:
    "sha256:0833c1656b42acf4e6ecd246a177b1d34ad38bed39485b8ce720bec3cee854e9",
  earlyCollect020:
    "sha256:58190e2bc8088de1350b5f31368b45fc116097770d27b64e2da501624a0a0930",
  collect:
    "sha256:b59ca74de97feeb2032e080b98816caf93ee068cfad48f84b1d9762336849396",
  prism:
    "sha256:46022ac916293daf55c21cf4b12b1c027d7478a7e4f50057e5c1534ebab8d3ea",
  earlyPrism:
    "sha256:4b7a8272a5dcdfb2dff42d250ba830479942f65260e2cad96ebd873eaa0df8ba",
};
// Before custom replay was introduced, both starters shipped these instructions.
const priorInstructions = {
  collect:
    "sha256:c5f7aaa7eee3d4355518bead334a022148186890423432300f7c0e35fe6c55c9",
  prism:
    "sha256:4b73a585c4cd1389f572c0d9f208b6b56d36654ecc467761818b3ba9a3b14f33",
};
function source(root) {
  for (const name of ["writer.lock", "pending.json"])
    if (fs.existsSync(safe(path.join(root, ".lumen", name))))
      fail(3, "RECOVERY_REQUIRED");
  const get = (name) => read(path.join(root, name), name);
  const raw = get("game.json"),
    game = parse(raw, "game.json");
  const priorCandidate = game?.engineVersion === "0.2.0";
  validateGame(game, priorCandidate ? "0.2.0" : "0.1.0");
  const { template } = game;
  const early =
    template === "prism" &&
    !fs.existsSync(safe(path.join(root, "engine/player.js")));
  const names = Object.keys(runtime(template))
    .sort()
    .filter((n) => !early || n !== "engine/player.js");
  const original = Object.fromEntries(names.map((n) => [n, get(n)]));
  const snapshot = priorCandidate
    ? template === "prism"
      ? "earlyPrism020"
      : "earlyCollect020"
    : early
      ? "earlyPrism"
      : template;
  if (hash(JSON.stringify(original)) !== approved[snapshot])
    fail(4, "UNREVIEWED_RUNTIME");
  const file = template === "prism" ? "scene.json" : "rules.json";
  const data = get(file),
    doc = parse(data, file);
  if (template === "prism") puzzle(doc);
  else validate(doc);
  const files = { ...original, "game.json": raw, [file]: data };
  for (const [name, expected] of Object.entries(guidance(template))) {
    if (fs.existsSync(safe(path.join(root, name)))) {
      const original = get(name);
      if (
        original !== expected &&
        !(
          name === "AGENTS.md" && hash(original) === priorInstructions[template]
        )
      )
        fail(4, "CUSTOM_GUIDANCE", { file: name });
      files[name] = original;
    }
  }
  return { game, snapshot, file, files, revision: hash(JSON.stringify(files)) };
}
export function migrate(cmd, root, v) {
  requireValue(
    v.project &&
      v.out &&
      /^[a-zA-Z0-9_-]{1,64}$/.test(v.out) &&
      path.dirname(root) !== root,
    "INVALID_OUTPUT",
  );
  const output = safe(path.join(path.dirname(root), v.out));
  if (fs.existsSync(output)) fail(3, "DESTINATION_EXISTS");
  const { game, snapshot, file, files, revision } = source(root);
  const dryRun = !!v["dry-run"];
  if (!dryRun && !v.revision) fail(2, "MISSING_REVISION");
  if (v.revision !== undefined && revision !== v.revision)
    fail(3, "REVISION_CONFLICT");
  const report = {
    dryRun,
    output: v.out,
    revision,
    snapshot,
    template: game.template,
    from: game.engineVersion,
    to: cmd === "restore" ? game.engineVersion : version,
    document: file,
    documentHash: hash(files[file]),
    included: Object.keys(files),
  };
  if (cmd === "restore") {
    if (!dryRun) publish(output, files);
    return report;
  }
  const next = {
    ...runtime(game.template),
    ...guidance(game.template),
    "game.json": encode({ ...game, engineVersion: version }),
    [file]: files[file],
  };
  const changed = Object.keys(next).filter((n) => next[n] !== files[n]);
  const manifest = { ...report, changed };
  if (!dryRun) {
    const bundle = { "migration.json": encode(manifest) };
    for (const [dir, items] of [
      ["backup", files],
      ["project", next],
    ])
      for (const [name, value] of Object.entries(items))
        bundle[dir + "/" + name] = value;
    publish(output, bundle);
  }
  return manifest;
}
