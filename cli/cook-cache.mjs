import fs from "node:fs";
import path from "node:path";
import {
  atomic,
  hash,
  parse,
  privateDir,
  requireValue,
  safe,
} from "./common.mjs";
import { binary } from "./assets.mjs";

// A local memo for trusted compiler outputs. The packer independently checks
// every candidate, including full GLB reconstruction, before activation.
export function cookCache(root, dryRun) {
  const dir = dryRun
    ? safe(path.join(root, ".lumen", "cook"))
    : safe(path.join(privateDir(root), "cook"));
  if (!dryRun && !fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  // npm omits package-lock.json from tarballs. The standalone CLI records
  // the digest from its clean install to keep both toolchains identical.
  const metadata = JSON.parse(
    fs.readFileSync(new URL("../package.json", import.meta.url)),
  );
  const lockHash =
    metadata.name === "lumenplay-cli"
      ? metadata.sourceLockHash
      : hash(fs.readFileSync(new URL("../package-lock.json", import.meta.url)));
  requireValue(
    /^sha256:[0-9a-f]{64}$/.test(lockHash),
    "MISSING_TOOLCHAIN_HASH",
  );
  const toolchain = [
    process.version,
    process.versions.zlib,
    ...[
      "cook-cache.mjs",
      "artwork.mjs",
      "texture.mjs",
      "model.mjs",
      "generate.mjs",
      "sound.mjs",
      "../dist/world.js",
    ].map((name) => hash(fs.readFileSync(new URL(name, import.meta.url)))),
    lockHash,
  ];
  const compiled = [],
    reused = [];
  function memo(label, inputs, build) {
    const key = hash(JSON.stringify([toolchain, label, inputs])).slice(7);
    const file = safe(path.join(dir, key + ".bin"));
    if (fs.existsSync(file)) {
      const data = binary(file, 16 * 1024 * 1024);
      const valid = (ok) =>
        requireValue(ok, "INVALID_COOK_CACHE", {
          remedy: "Remove the damaged .lumen/cook cache and rebuild.",
        });
      valid(
        data.length >= 68 &&
          hash(data.subarray(64)).slice(7) === data.toString("hex", 0, 32) &&
          key === data.toString("hex", 32, 64),
      );
      const end = 68 + data.readUInt32LE(64);
      valid(end <= data.length && end <= 65536);
      const fields = parse(data.toString("utf8", 68, end), "cache");
      let offset = end;
      for (const field of Object.keys(fields)) {
        const value = fields[field];
        if (
          value &&
          typeof value === "object" &&
          Object.hasOwn(value, "blobBytes")
        ) {
          valid(
            Number.isSafeInteger(value.blobBytes) &&
              value.blobBytes > 0 &&
              offset + value.blobBytes <= data.length,
          );
          fields[field] = data.subarray(offset, offset + value.blobBytes);
          offset += value.blobBytes;
        }
      }
      valid(offset === data.length);
      reused.push(label);
      return fields;
    }
    const result = build();
    compiled.push(label);
    if (!dryRun) {
      const fields = {},
        parts = [];
      for (const [name, value] of Object.entries(result)) {
        if (Buffer.isBuffer(value)) {
          fields[name] = { blobBytes: value.length };
          parts.push(value);
        } else fields[name] = value;
      }
      const header = Buffer.from(JSON.stringify(fields));
      const length = Buffer.alloc(4);
      length.writeUInt32LE(header.length);
      const body = Buffer.concat([length, header, ...parts]);
      requireValue(
        body.length + 64 <= 16 * 1024 * 1024 && header.length + 68 <= 65536,
        "COOK_CACHE_LIMIT",
      );
      atomic(
        file,
        Buffer.concat([Buffer.from(hash(body).slice(7) + key, "hex"), body]),
      );
    }
    return result;
  }
  return { memo, compiled, reused };
}
