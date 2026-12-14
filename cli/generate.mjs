import fs from "node:fs";
import path from "node:path";
import {
  encode,
  fail,
  hash,
  parse,
  read,
  safe,
  requireValue,
} from "./common.mjs";
import { planRecipe, voiceId, voiceLanguage } from "./recipe.mjs";
import { encodeBC1 } from "./texture.mjs";
import { atlas, material } from "./artwork.mjs";
import { synth, speechTool, narrate } from "./sound.mjs";
import { publish } from "./project.mjs";
import { binary, decodedSize } from "./assets.mjs";

function render(recipe, tool, compress, memo) {
  const blobs = new Map(),
    cues = { sprites: {}, materials: {}, tracks: {}, dialogue: [] };
  for (const sprite of recipe.sprites) {
    const { image, clip } = memo("sprite:" + sprite.id, sprite, () =>
      atlas(sprite),
    );
    blobs.set(sprite.id, image);
    cues.sprites[sprite.id] = clip;
  }
  for (const m of recipe.materials) {
    const maps = memo("material:" + m.id, [m, recipe.seed, !!compress], () =>
      material(
        m,
        recipe.seed ^ parseInt(hash(m.id).slice(7, 15), 16),
        0.7,
        compress ? encodeBC1 : undefined,
      ),
    );
    const names = {};
    for (const [key, bytes] of Object.entries(maps)) {
      names[key] = m.id + "_" + key;
      blobs.set(names[key], bytes);
    }
    cues.materials[m.id] = names;
  }
  for (const track of recipe.tracks) {
    const { wav, cue } = memo("track:" + track.id, track, () => synth(track));
    blobs.set(track.id, wav);
    cues.tracks[track.id] = cue;
  }
  for (const line of recipe.dialogue) {
    let audio = null,
      duration = Math.max(1.5, line.text.length / 14);
    const language = voiceLanguage(recipe, line);
    let peak = null;
    if (tool && language) {
      const voice = memo(
        "voice:" + voiceId(line),
        [tool.digest, language, line.text],
        () => narrate(tool, line.text, language),
      );
      audio = voiceId(line);
      blobs.set(audio, voice.wav);
      duration = voice.duration;
      peak = voice.peak;
    }
    cues.dialogue.push({
      id: line.id,
      locale: line.locale,
      speaker: line.speaker,
      text: line.text,
      audio,
      ...(audio ? { peak } : {}),
      duration,
    });
  }
  blobs.set("cues", Buffer.from(encode(cues)));
  return blobs;
}
function canonical(data) {
  return JSON.stringify(data, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, value[k]]),
        )
      : value,
  );
}
export function generate(root, v, memo = (_label, _input, build) => build()) {
  const recipe = parse(
    read(v.file ?? path.join(root, "recipe.json"), "recipe"),
    "recipe",
  );
  const paths = planRecipe(recipe, v.speech);
  if (v.bc1)
    for (const material of recipe.materials) {
      const id = material.id + "_albedo_bc1";
      requireValue(!paths.has(id), "DUPLICATE_OUTPUT", { id });
      paths.set(id, id + ".ktx");
    }
  const tool = v.speech ? speechTool(recipe.voice) : null;
  const outputs = [...paths.values()];
  const inputs = {
    recipeHash: hash(canonical(recipe)),
    provider: "local-v1",
    ...(v.bc1 ? { compression: "bc1-v1" } : {}),
    costUSD: 0,
    node: process.version,
    zlib: process.versions.zlib,
    speech: tool
      ? {
          voice: tool.provider ?? "flite-slt",
          executableHash: tool.digest,
          rights: recipe.voice ?? null,
          version: 2,
        }
      : null,
  };
  const revision = hash(canonical(inputs)).slice(7);
  const output = v.out ?? "generated-" + revision.slice(0, 16);
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  const dest = safe(path.join(root, output));
  const preview = {
    ...inputs,
    revision,
    output,
    outputs,
    license: recipe.license,
    seed: recipe.seed,
  };
  if (v["dry-run"]) return { ...preview, dryRun: true };
  const voices = new Set(
    recipe.dialogue.filter((line) => voiceLanguage(recipe, line)).map(voiceId),
  );
  const assets = Array.from(paths, ([id, file]) => ({
    id,
    path: file,
    origin:
      voices.has(id) && tool && recipe.voice
        ? recipe.voice.source
        : "LumenPlay local-v1 " + revision,
    license:
      voices.has(id) && tool && recipe.voice
        ? recipe.voice.license
        : recipe.license,
    dependencies: [],
  }));
  const catalog = encode({ schemaVersion: 1, assets });
  requireValue(Buffer.byteLength(catalog) <= 65536, "CATALOG_SIZE_LIMIT");
  const cached = fs.existsSync(dest);
  const files = { "assets.json": catalog };
  const hashes = {};
  if (cached) {
    const lock = parse(
      read(path.join(dest, "recipe.lock.json"), "recipe.lock.json"),
      "recipe.lock.json",
    );
    if (
      lock?.revision !== revision ||
      Object.entries(inputs).some(
        ([key, value]) => canonical(lock[key]) !== canonical(value),
      )
    )
      fail(3, "GENERATION_INPUT_CONFLICT", {
        remedy: "Choose a fresh --out directory.",
      });
    if (read(path.join(dest, "assets.json"), "assets.json") !== catalog)
      fail(6, "GENERATION_CACHE_MISMATCH");
    for (const file of outputs) {
      const bytes = binary(path.join(dest, file), 10 * 1024 * 1024);
      if (hash(bytes) !== lock.hashes?.[file])
        fail(6, "GENERATION_CACHE_MISMATCH", { file });
      decodedSize(bytes, path.extname(file));
      hashes[file] = hash(bytes);
    }
  } else {
    const blobs = render(recipe, tool, v.bc1, memo);
    for (const [id, file] of paths) {
      const buf = blobs.get(id);
      decodedSize(buf, path.extname(file));
      files[file] = buf;
      hashes[file] = hash(buf);
    }
    files["recipe.lock.json"] = encode({ ...inputs, revision, hashes });
    publish(dest, files);
  }
  return {
    ...preview,
    cached,
    assets: assets.map((a) => ({
      id: a.id,
      file: a.path,
      hash: hashes[a.path],
    })),
  };
}
