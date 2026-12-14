import { parseJSON } from "../studio/json.js";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
export const version = JSON.parse(
  fs.readFileSync(new URL("../package.json", import.meta.url)),
).version;
export const hash = (bytes) =>
  "sha256:" + createHash("sha256").update(bytes).digest("hex");
export const encode = (x) => JSON.stringify(x, null, 2) + "\n";
export function fail(exit, code, details = {}) {
  throw Object.assign(new Error(code), {
    exit,
    diagnostic: { code, ...details },
  });
}
export function requireValue(condition, code, details) {
  if (!condition) fail(2, code, details);
}
// Walk every existing component before reading input. Never follow a project link.
export function safe(file) {
  if (!file) fail(4, "PATH_DENIED");
  const absolute = path.resolve(file);
  let cur = path.parse(absolute).root;
  for (const part of absolute.slice(cur.length).split(path.sep)) {
    cur = path.join(cur, part);
    if (fs.lstatSync(cur, { throwIfNoEntry: false })?.isSymbolicLink())
      fail(4, "LINK_DENIED");
  }
  return absolute;
}
// Open the exact absolute path we inspected. Compare the descriptor with
// the original directory entry before allocating and after the bounded read.
export function readBytes(file, limit, label) {
  const checked = safe(file);
  const info = fs.lstatSync(checked, { throwIfNoEntry: false });
  const asset = label === undefined;
  const details = asset ? {} : { file: label };
  if (!info && !asset) fail(2, "MISSING_FILE", details);
  if (
    !info?.isFile() ||
    info.nlink !== 1 ||
    info.size > limit ||
    (asset && !info.size)
  )
    fail(4, asset ? "UNSAFE_ASSET" : "UNSAFE_FILE", details);
  const changed = () =>
    fail(3, asset ? "ASSET_CHANGED" : "FILE_CHANGED", details);
  const fd = fs.openSync(
    checked,
    fs.constants.O_RDONLY |
      (fs.constants.O_NOFOLLOW ?? 0) |
      (fs.constants.O_NONBLOCK ?? 0),
  );
  function verify() {
    const stat = fs.fstatSync(fd);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.dev !== info.dev ||
      stat.ino !== info.ino ||
      stat.size !== info.size ||
      stat.ctimeMs !== info.ctimeMs
    )
      changed();
  }
  try {
    verify();
    const buf = Buffer.alloc(info.size);
    let length = 0;
    while (length < buf.length) {
      const count = fs.readSync(fd, buf, length, buf.length - length, null);
      if (!count) changed();
      length += count;
    }
    verify();
    return buf;
  } finally {
    fs.closeSync(fd);
  }
}
export function read(file, label, limit = 65536) {
  return decode(readBytes(file, limit, label), label);
}
export function decode(buf, label) {
  try {
    return new TextDecoder("utf8", { fatal: true }).decode(buf);
  } catch {
    fail(2, "INVALID_ENCODING", { file: label });
  }
}
// Consume a single patch before taking a snapshot or acquiring a writer lock.
export async function pipedPatch(limit) {
  const input = process.stdin;
  requireValue(!input.isTTY, "EXPECTED_PIPE", {
    remedy: "Pipe a UTF-8 patch to edit --stdin or use edit --file PATH.",
  });
  const timer = setTimeout(() => input.destroy(new Error("timeout")), 10000);
  const bytes = Buffer.alloc(limit);
  let length = 0;
  try {
    for await (const chunk of input) {
      if (length + chunk.length > limit)
        fail(4, "PATCH_TOO_LARGE", { file: "patch", limit });
      length += chunk.copy(bytes, length);
    }
  } catch (error) {
    if (error.diagnostic) throw error;
    fail(2, "PATCH_INPUT_FAILED", {
      remedy: "Send one patch and close stdin within 10 seconds.",
    });
  } finally {
    clearTimeout(timer);
  }
  return decode(bytes.subarray(0, length), "patch");
}
export function parse(text, file) {
  return parseJSON(text, file, fail);
}
export function exact(data, keys, file) {
  requireValue(
    data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      Object.keys(data).length === keys.length &&
      keys.every((k) => Object.hasOwn(data, k)),
    "INVALID_FIELDS",
    { file, expected: keys },
  );
}
export function privateDir(root) {
  const dir = safe(path.join(root, ".lumen"));
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  if (!fs.lstatSync(dir).isDirectory()) fail(4, "UNSAFE_DIRECTORY");
  return dir;
}
// Acquire ownership before entering cleanup. An existing lock or pack
// belongs to someone else and must survive a failed exclusive open.
export function writeNew(file, data, mode = 0o600) {
  const fd = fs.openSync(file, "wx", mode);
  try {
    try {
      fs.writeFileSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    fs.rmSync(file, { force: true });
    throw error;
  }
}
export function atomic(file, text) {
  const tmp = file + "." + randomUUID();
  writeNew(tmp, text);
  try {
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
