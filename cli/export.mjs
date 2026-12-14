import fs from "node:fs";
import path from "node:path";
import { fail, hash, requireValue, safe, readBytes } from "./common.mjs";
import { publish } from "./project.mjs";

// Only visit expected directories. Never execute local or imported project scripts.
export function checked(root, expected) {
  const site = new Map();
  const dirs = new Set([""]);
  for (const name of Object.keys(expected)) {
    const parts = name.split("/");
    let prefix = "";
    for (const part of parts.slice(0, -1)) {
      prefix += part + "/";
      dirs.add(prefix);
    }
  }
  for (const prefix of dirs) {
    const dir = safe(path.join(root, prefix));
    if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory())
      fail(6, "BUILD_MISMATCH", { file: prefix });
    for (const part of fs.readdirSync(dir)) {
      const name = prefix + part;
      if (dirs.has(name + "/")) continue;
      if (!Object.hasOwn(expected, name)) fail(6, "UNEXPECTED_BUILD_FILE");
      const wanted = Buffer.from(expected[name]);
      const file = safe(path.join(root, name));
      if (fs.lstatSync(file).size !== wanted.length)
        fail(6, "BUILD_MISMATCH", { file: name });
      const bytes = readBytes(file, wanted.length);
      if (!bytes.equals(wanted)) fail(6, "BUILD_MISMATCH", { file: name });
      site.set(name, bytes);
    }
  }
  for (const file of Object.keys(expected))
    if (!site.has(file)) fail(6, "BUILD_MISMATCH", { file });
  return site;
}

export function checkPins(options, revision) {
  for (const key of ["revision", "digest"]) {
    if (options[key] !== undefined)
      requireValue(
        /^sha256:[a-f0-9]{64}$/.test(options[key]),
        "INVALID_" + key.toUpperCase(),
      );
  }
  if (options.revision !== undefined && options.revision !== revision)
    fail(3, "REVISION_CONFLICT");
}

export function checkDigest(options, manifestHash) {
  if (options.digest !== undefined && options.digest !== manifestHash)
    fail(6, "BUILD_DIGEST_MISMATCH", {
      expected: options.digest,
      actual: manifestHash,
      remedy:
        "Review the build preview, base path, CLI version and speech settings before accepting a different manifest.",
    });
}

export function buildDetails(output, base, site) {
  return {
    output,
    base,
    manifestHash: hash(site["lumen-build.json"]),
    bytes: Object.values(site).reduce(
      (sum, data) => sum + Buffer.byteLength(data),
      0,
    ),
  };
}

// Compile once. Preview and publication use the same bytes and manifest.
export function buildSite(root, output, base, site, options, checkCurrent) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(output)) fail(4, "INVALID_OUTPUT");
  const dest = safe(path.join(root, output));
  const result = buildDetails(output, base, site);
  checkDigest(options, result.manifestHash);
  if (options["dry-run"]) {
    if (fs.existsSync(dest)) fail(3, "DESTINATION_EXISTS");
    checkCurrent();
    const entries = Object.entries(site);
    const largest = entries
      .map(([file, data]) => ({ file, bytes: Buffer.byteLength(data) }))
      .sort((a, b) => b.bytes - a.bytes || (a.file < b.file ? -1 : 1))
      .slice(0, 8);
    return { ...result, dryRun: true, fileCount: entries.length, largest };
  }
  publish(dest, site, (stage) => {
    checked(stage, site);
    checkCurrent();
  });
  return result;
}
