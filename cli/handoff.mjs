import fs from "node:fs";
import { zipSync } from "fflate";
import os from "node:os";
import path from "node:path";
import {
  encode,
  exact,
  fail,
  hash,
  parse,
  readBytes,
  requireValue,
  safe,
  version,
} from "./common.mjs";
import * as recipe from "./author-project.mjs";
import * as starter from "./project.mjs";
import { execute } from "./runner.mjs";
import { puzzle } from "./scene.mjs";

const limit = 1024 * 1024;
const classic = (t) => t === "collect" || t === "prism";
const digest = (h) => typeof h === "string" && /^sha256:[a-f0-9]{64}$/.test(h);
function documents(template) {
  requireValue(typeof template === "string", "UNSUPPORTED_PROJECT");
  return classic(template)
    ? ["game.json", template === "collect" ? "rules.json" : "scene.json"]
    : recipe.projectFiles(template);
}
function source(root) {
  const isRecipe = fs.lstatSync(path.join(root, "lumen.json"), {
    throwIfNoEntry: false,
  });
  requireValue(
    !isRecipe ||
      !fs.lstatSync(path.join(root, "game.json"), { throwIfNoEntry: false }),
    "AMBIGUOUS_PROJECT",
  );
  const current = (isRecipe ? recipe : starter).snapshot(root);
  if (!isRecipe)
    for (const [name, content] of Object.entries(
      starter.runtime(current.game.template),
    ))
      if (current.files[name] !== content)
        fail(4, "UNREVIEWED_SOURCE", { file: name });
  return current;
}

function assemble(data, pack) {
  exact(
    data,
    [
      "schemaVersion",
      "engineVersion",
      "template",
      "revision",
      "base",
      "speech",
      "manifestHash",
      "documents",
    ],
    "handoff",
  );
  requireValue(
    data.schemaVersion === 1 && data.engineVersion === version,
    "INCOMPATIBLE_HANDOFF",
    { expected: version },
  );
  requireValue(
    digest(data.revision) &&
      (pack || digest(data.manifestHash)) &&
      typeof data.speech === "boolean" &&
      typeof data.base === "string" &&
      data.base.length <= 256 &&
      /^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(data.base),
    "INVALID_HANDOFF",
  );
  const names = documents(data.template);
  exact(data.documents, names, "documents");
  const files = {};
  // Never take output paths, executable bytes or agent guidance from a sender.
  for (const name of names) {
    const text = data.documents[name];
    requireValue(
      typeof text === "string" &&
        Buffer.byteLength(text) <= 65536 &&
        Buffer.from(text).toString() === text,
      "INVALID_HANDOFF_DOCUMENT",
      { file: name },
    );
    const parsed = parse(text, name);
    if (name === names[0])
      requireValue(
        parsed?.template === data.template,
        "HANDOFF_TEMPLATE_MISMATCH",
      );
    files[name] = text;
  }
  if (classic(data.template))
    return {
      ...files,
      ...starter.runtime(data.template),
      ...starter.guidance(data.template),
    };
  return { ...files, ...recipe.guidance(data.template) };
}

function website(dir, expected) {
  const root = path.join(dir, "build");
  const receipt = fs.readFileSync(path.join(root, "lumen-build.json"));
  requireValue(hash(receipt) === expected, "HANDOFF_BUILD_MISMATCH");
  const site = { "lumen-build.json": receipt };
  // Read only the compiler's own receipt from this private build.
  const { hashes } = JSON.parse(receipt);
  for (const name of Object.keys(hashes).sort()) {
    const bytes = fs.readFileSync(path.join(root, name));
    requireValue(hash(bytes) === hashes[name], "HANDOFF_BUILD_MISMATCH");
    site[name] = bytes;
  }
  return Buffer.from(zipSync(site, { level: 6, mtime: new Date(2000, 0, 1) }));
}

async function rebuild(data, files, play, strict, zip, target) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-handoff-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      const dest = path.join(dir, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, text, { flag: "wx" });
    }
    const state = source(dir);
    if (state.revision !== data.revision) fail(6, "HANDOFF_REVISION_MISMATCH");
    const run = (cmd, opts) => {
      if (!classic(data.template))
        return recipe.authorProject(
          dir,
          cmd,
          undefined,
          { ...opts, speech: data.speech },
          {},
        );
      if (state.scene !== undefined) puzzle(state.scene);
      else starter.validate(state.rules);
      return execute(cmd, dir, opts, state, { artifacts: [] });
    };
    const built = await run("build", { base: data.base });
    if (strict && built.manifestHash !== data.manifestHash)
      fail(6, "HANDOFF_BUILD_MISMATCH", {
        expected: data.manifestHash,
        actual: built.manifestHash,
        remedy:
          "Check the CLI and speech tool versions. For an intentional player update, preview handoff rebuild with a trusted --digest and --dry-run.",
      });
    // Approve the exact new transfer before spending time on browser playback.
    if (!strict) data.manifestHash = built.manifestHash;
    if (target !== undefined && target !== hash(encode(data)))
      fail(6, "HANDOFF_TARGET_MISMATCH", {
        remedy:
          "Repeat the dry run and review its digest and build before applying.",
      });
    if (play) await run("verify", { build: "build" });
    return {
      build: { manifestHash: built.manifestHash, bytes: built.bytes },
      archive: zip ? website(dir, built.manifestHash) : undefined,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function handoff(root, cmd, v, response) {
  const pack = cmd === "pack",
    update = cmd === "rebuild",
    open = cmd === "open",
    inspect = cmd === "inspect";
  requireValue(update || v.target === undefined, "INVALID_HANDOFF_OPTIONS");
  requireValue(
    (update &&
      v.file !== undefined &&
      v.out !== undefined &&
      v.base === undefined &&
      v.revision === undefined) ||
      (pack && v.file === undefined && v.digest === undefined) ||
      ((open || inspect) &&
        !v.zip &&
        v.file !== undefined &&
        v.base === undefined &&
        v.revision === undefined &&
        (open ? v.out !== undefined : v.out === undefined)),
    "INVALID_HANDOFF_OPTIONS",
    {
      remedy:
        "Run help handoff --json for pack, inspect, open and rebuild options.",
    },
  );
  const out = v.out ?? "transfer";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(out), "INVALID_OUTPUT");
  const dryRun = !!v["dry-run"] || inspect;
  if (update) {
    requireValue(digest(v.digest), "MISSING_HANDOFF_DIGEST", {
      remedy: "Supply the original --digest from a trusted record.",
    });
    if (!dryRun || v.target !== undefined)
      requireValue(digest(v.target), "MISSING_HANDOFF_TARGET", {
        remedy:
          "Preview with --dry-run and supply that result.digest as --target.",
      });
  }
  const dest = dryRun ? null : safe(path.join(root, out));
  if (!dryRun && fs.existsSync(dest)) fail(3, "DESTINATION_EXISTS");
  let data, bytes;
  if (pack) {
    const state = source(root);
    response.revision = state.revision;
    if (v.revision !== undefined && v.revision !== state.revision)
      fail(3, "REVISION_CONFLICT");
    const template = state.game.template;
    data = {
      schemaVersion: 1,
      engineVersion: version,
      template,
      revision: state.revision,
      base: v.base ?? "/",
      speech: !!v.speech,
      manifestHash: null,
      documents: Object.fromEntries(
        documents(template).map((k) => [k, state.files[k]]),
      ),
    };
  } else {
    bytes = readBytes(v.file, limit, "handoff");
    if (v.digest !== undefined && v.digest !== hash(bytes))
      fail(6, "HANDOFF_DIGEST_MISMATCH");
    let text;
    try {
      text = new TextDecoder("utf8", { fatal: true }).decode(bytes);
    } catch {
      fail(2, "INVALID_ENCODING", { file: "handoff" });
    }
    data = parse(text, "handoff");
  }
  const files = assemble(data, pack);
  requireValue(
    !data.speech || ["turns", "studio", "adventure"].includes(data.template),
    "UNEXPECTED_OPTION",
  );
  requireValue(!!v.speech === data.speech, "HANDOFF_SPEECH_OPTION", {
    remedy: data.speech
      ? "Review the sources and explicitly enable --speech to rebuild narration."
      : "Omit --speech for this handoff.",
  });
  const backup = update ? bytes : null;
  const previous = update
    ? { digest: hash(backup), manifestHash: data.manifestHash }
    : undefined;
  const played = !!v.play || (update && !dryRun);
  const { build: built, archive } = await rebuild(
    data,
    files,
    played,
    open || inspect,
    v.zip,
    v.target,
  );
  if (pack || update) {
    bytes = Buffer.from(encode(data));
    requireValue(bytes.length <= limit, "HANDOFF_SIZE_LIMIT");
    if (pack && source(root).revision !== data.revision)
      fail(3, "REVISION_CONFLICT");
  }
  response.revision = data.revision;
  const result = {
    previous,
    template: data.template,
    engineVersion: version,
    base: data.base,
    speech: data.speech,
    dryRun,
    output: inspect ? null : out,
    digest: hash(bytes),
    bytes: bytes.length,
    documents: documents(data.template).map((name) => ({
      name,
      hash: hash(data.documents[name]),
      bytes: Buffer.byteLength(data.documents[name]),
    })),
    build: built,
    site: archive ? { hash: hash(archive), bytes: archive.length } : null,
    played,
  };
  if (!dryRun) {
    const transfer = { "handoff.json": bytes };
    if (archive) transfer["site.zip"] = archive;
    if (update) {
      if (hash(readBytes(v.file, limit, "handoff")) !== previous.digest)
        fail(6, "HANDOFF_DIGEST_MISMATCH");
      transfer["backup/handoff.json"] = backup;
      transfer["migration.json"] = encode({
        ...result,
        revision: data.revision,
      });
      for (const [name, body] of Object.entries(files))
        transfer["project/" + name] = body;
    }
    starter.publish(dest, open ? files : transfer);
    if (pack || update)
      for (const [name, body] of Object.entries(transfer))
        response.artifacts.push({ path: out + "/" + name, hash: hash(body) });
  }
  return result;
}
