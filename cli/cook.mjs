import { cookCache } from "./cook-cache.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { encode, parse, read, requireValue, safe, hash } from "./common.mjs";
import { record, array, string, check } from "./recipe.mjs";
import { model } from "./model.mjs";
import { generate } from "./generate.mjs";
import { assets } from "./assets.mjs";

const source = string(180, "^([a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\\.json$");
const name = string(63, "^[a-z][a-z0-9_-]*$");
export const cookSchema = record({
  schemaVersion: { const: 1 },
  license: string(160),
  media: source,
  models: array(source, 12),
  startup: array(name, 128, 1),
  background: array(name, 128),
});
// Only fixed compilers run here. Source recipes are resolved relative to the level file.
export function cook(root, v) {
  const file = safe(v.file ?? path.join(root, "level.json"));
  const level = parse(read(file, "level"), "level");
  check(cookSchema, level, "");
  const resolve = (name) => safe(path.join(path.dirname(file), name));
  const requests = [...level.startup, ...level.background];
  requireValue(new Set(requests).size === requests.length, "DUPLICATE_REQUEST");
  requireValue(
    new Set(level.models).size === level.models.length,
    "DUPLICATE_MODEL",
  );
  const cache = cookCache(root, v["dry-run"]);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-cook-"));
  try {
    const catalog = [],
      ids = new Set(["level"]);
    function collect(dir) {
      const entries = parse(
        read(path.join(dir, "assets.json"), "catalog"),
        "catalog",
      ).assets;
      for (const entry of entries) {
        requireValue(!ids.has(entry.id), "DUPLICATE_OUTPUT", { id: entry.id });
        ids.add(entry.id);
        fs.renameSync(
          path.join(dir, entry.path),
          path.join(staging, entry.path),
        );
        catalog.push(entry);
      }
      return entries.map((a) => a.id);
    }
    const media = generate(
      staging,
      { file: resolve(level.media), out: "media", bc1: true, speech: v.speech },
      cache.memo,
    );
    const mediaIds = collect(path.join(staging, media.output));
    for (const [i, name] of level.models.entries()) {
      const dir = model(
        staging,
        { file: resolve(name), out: "model-" + i },
        cache.memo,
      ).output;
      collect(path.join(staging, dir));
    }
    for (const id of requests)
      requireValue(id !== "level" && ids.has(id), "UNKNOWN_LEVEL_ASSET", {
        id,
      });
    const descriptor = {
      schemaVersion: 1,
      startup: level.startup,
      background: level.background,
      media: mediaIds,
    };
    fs.writeFileSync(path.join(staging, "level.json"), encode(descriptor));
    catalog.push({
      id: "level",
      path: "level.json",
      origin: "LumenPlay cook-v1 " + hash(encode(level)),
      license: level.license,
      dependencies: level.startup,
    });
    fs.writeFileSync(
      path.join(staging, "assets.json"),
      encode({ schemaVersion: 1, assets: catalog }),
    );
    const result = assets(root, v["dry-run"] ? "index" : "pack", v, staging);
    return {
      ...result,
      compiled: cache.compiled,
      cacheHits: cache.reused,
      startup: level.startup,
      background: level.background,
      mediaRevision: media.revision,
      dryRun: !!v["dry-run"],
    };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}
