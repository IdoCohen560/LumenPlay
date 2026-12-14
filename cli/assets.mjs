import { checkModel } from "./model.mjs";
import { crc32, inflateSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { bc1Texture } from "../dist/texture.js";
import { assetRegistry } from "../dist/assets.js";
import {
  atomic,
  writeNew,
  encode,
  exact,
  fail,
  hash,
  parse,
  read,
  readBytes,
  requireValue,
  safe,
} from "./common.mjs";

const budget = 128 * 1024 * 1024;
export function binary(file, limit) {
  return readBytes(file, limit);
}

export function decodedSize(data, ext) {
  if (ext === ".ktx") {
    try {
      return bc1Texture(data).decodedBytes;
    } catch {
      fail(2, "INVALID_KTX");
    }
  }
  if (ext === ".glb") return checkModel(data);
  if (ext === ".png") {
    requireValue(
      data.length >= 45 &&
        data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
        data.toString("ascii", 12, 16) === "IHDR" &&
        data.readUInt32BE(8) === 13,
      "INVALID_PNG",
    );
    const width = data.readUInt32BE(16),
      height = data.readUInt32BE(20);
    requireValue(
      width > 0 && width <= 8192 && height > 0 && height <= 8192,
      "INVALID_DIMENSIONS",
    );
    const channels = data[25] === 6 ? 4 : data[25] === 2 ? 3 : 0;
    requireValue(
      channels &&
        data[24] === 8 &&
        data[26] === 0 &&
        data[27] === 0 &&
        data[28] === 0,
      "UNSUPPORTED_PNG",
    );
    requireValue(width * height * 4 <= budget, "INVALID_DIMENSIONS");
    const parts = [];
    let ended = false;
    for (let i = 8; i < data.length; ) {
      requireValue(
        i + 12 <= data.length && !ended && parts.length < 8192,
        "INVALID_PNG",
      );
      const end = i + 8 + data.readUInt32BE(i);
      requireValue(
        end + 4 <= data.length &&
          data.readUInt32BE(end) === crc32(data.subarray(i + 4, end)),
        "INVALID_PNG",
      );
      const type = data.toString("latin1", i + 4, i + 8);
      if (i === 8) requireValue(type === "IHDR", "INVALID_PNG");
      else if (type === "IDAT") parts.push(data.subarray(i + 8, end));
      else if (type === "IEND" && end === i + 8) ended = true;
      else
        requireValue(
          !parts.length && ["sRGB", "pHYs", "gAMA", "cHRM"].includes(type),
          "UNSUPPORTED_PNG_CHUNK",
        );
      i = end + 4;
    }
    requireValue(ended && parts.length, "INVALID_PNG");
    const stride = width * channels + 1;
    const compressed = Buffer.concat(parts);
    let result;
    try {
      result = inflateSync(compressed, {
        maxOutputLength: height * stride,
        info: true,
      });
    } catch {
      fail(2, "INVALID_PNG_STREAM");
    }
    requireValue(
      result.engine.bytesWritten === compressed.length &&
        result.buffer.length === height * stride,
      "INVALID_PNG_STREAM",
    );
    for (let i = 0; i < result.buffer.length; i += stride)
      requireValue(result.buffer[i] <= 4, "INVALID_PNG_FILTER");
    return width * height * 4;
  }
  if (ext === ".wav") {
    requireValue(
      data.toString("ascii", 0, 4) === "RIFF" &&
        data.toString("ascii", 8, 12) === "WAVE" &&
        data.readUInt32LE(4) + 8 === data.length,
      "INVALID_WAV",
    );
    let rate = 0,
      alignment = 0,
      decoded = 0,
      offset = 12;
    while (offset < data.length) {
      const i = offset;
      requireValue(i + 8 <= data.length, "INVALID_WAV");
      const type = data.toString("ascii", i, i + 4),
        size = data.readUInt32LE(i + 4);
      const start = i + 8;
      requireValue(start + size <= data.length, "INVALID_WAV");
      if (type === "fmt ") {
        requireValue(
          !rate &&
            size >= 16 &&
            data.readUInt16LE(start) === 1 &&
            [1, 2].includes(data.readUInt16LE(start + 2)) &&
            data.readUInt16LE(start + 14) === 16,
          "EXPECTED_PCM16",
        );
        rate = data.readUInt32LE(start + 4);
        alignment = data.readUInt16LE(start + 2) * 2;
        requireValue(
          data.readUInt16LE(start + 12) === alignment &&
            data.readUInt32LE(start + 8) === rate * alignment,
          "INVALID_WAV_ALIGNMENT",
        );
        requireValue(rate >= 8000 && rate <= 192000, "INVALID_SAMPLE_RATE");
      }
      if (type === "data") {
        requireValue(
          !decoded && rate && size > 0 && size % alignment === 0,
          "INVALID_WAV_DATA",
        );
        decoded =
          Math.ceil((size / alignment) * Math.max(1, 48000 / rate)) *
          alignment *
          2;
      }
      offset = start + size + (size % 2);
    }
    requireValue(decoded && offset === data.length, "INVALID_WAV");
    return decoded;
  }
  if (ext === ".json") {
    requireValue(data.length <= 65536, "JSON_SIZE_LIMIT");
    parse(data.toString("utf8"), "asset");
    return data.length * 4;
  }
  fail(2, "UNSUPPORTED_ASSET_FORMAT");
}

function checked(manifest) {
  try {
    return assetRegistry(manifest, budget);
  } catch (error) {
    fail(2, "INVALID_ASSET_REGISTRY", { reason: error.message });
  }
}
function index(root) {
  const config = parse(
    read(path.join(root, "assets.json"), "assets.json"),
    "assets.json",
  );
  exact(config, ["schemaVersion", "assets"], "assets.json");
  requireValue(
    config.schemaVersion === 1 &&
      Array.isArray(config.assets) &&
      config.assets.length <= 256,
    "INVALID_CATALOG",
  );
  // Check all paths and IDs before opening any asset.
  const draft = config.assets.map((item) => {
    exact(
      item,
      ["id", "path", "license", "origin", "dependencies"],
      "assets.json",
    );
    return { ...item, bytes: 1, decodedBytes: 1, sha256: "0".repeat(64) };
  });
  checked({ schemaVersion: 1, assets: draft });
  const blobs = new Map();
  let remaining = budget;
  for (const item of draft) {
    const ext = path.extname(item.path);
    const data = binary(path.join(root, item.path), remaining);
    remaining -= data.length;
    item.bytes = data.length;
    item.decodedBytes = decodedSize(data, ext);
    item.sha256 = hash(data).slice(7);
    item.path = item.sha256 + "-" + item.id + ext;
    blobs.set(item.path, data);
  }
  const manifest = { schemaVersion: 1, assets: draft };
  const registry = checked(manifest);
  return { manifest, blobs, registry };
}
function writeOnce(file, bytes) {
  safe(file);
  if (fs.existsSync(file)) {
    if (!binary(file, budget).equals(bytes)) fail(3, "IMMUTABLE_FILE_CONFLICT");
    return false;
  }
  writeNew(file, bytes, 0o666);
  return true;
}

export function assets(root, command, v, source = root) {
  requireValue(
    ["index", "pack", "activate"].includes(command),
    "EXPECTED_ASSET_COMMAND",
  );
  const name = v.out ?? "asset-pack";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(name), "INVALID_OUTPUT");
  const out = safe(path.join(root, name));
  const current = path.join(out, "current.json");
  const marker = safe(path.join(out, ".lumen-pack"));
  if (command === "activate") {
    if (!fs.existsSync(marker) || read(marker, "marker") !== "1")
      fail(3, "UNMANAGED_PACK");
    requireValue(/^[0-9a-f]{64}$/.test(v.revision), "INVALID_REVISION");
    const text = read(
      path.join(out, v.revision + ".json"),
      "manifest",
      256 * 1024,
    );
    if (hash(text).slice(7) !== v.revision) fail(6, "MANIFEST_MISMATCH");
    const registry = checked(parse(text, "manifest"));
    if (registry.all.bytes > budget) fail(4, "UNSAFE_ASSET");
    for (const item of registry.all.assets) {
      const buf = binary(path.join(out, item.path), budget);
      if (
        buf.length !== item.bytes ||
        hash(buf).slice(7) !== item.sha256 ||
        decodedSize(buf, path.extname(item.path)) !== item.decodedBytes
      )
        fail(6, "ASSET_MISMATCH");
    }
    safe(current);
    if (!fs.existsSync(current)) fail(3, "UNMANAGED_PACK");
    atomic(current, text);
    return { output: name, revision: v.revision };
  }
  const { manifest, blobs, registry } = index(source);
  const { bytes, decodedBytes } = registry.all;
  const text = encode(manifest),
    revision = hash(text).slice(7);
  if (command === "index") return { manifest, revision, bytes, decodedBytes };
  if (!fs.existsSync(out)) fs.mkdirSync(out);
  else if (!fs.lstatSync(out).isDirectory()) fail(3, "INVALID_OUTPUT");
  if (
    fs.readdirSync(out).length &&
    (!fs.existsSync(marker) || read(marker, "marker") !== "1")
  )
    fail(3, "UNMANAGED_PACK");
  writeOnce(marker, Buffer.from("1"));
  let written = 0;
  for (const [file, buf] of blobs)
    if (writeOnce(path.join(out, file), buf)) written++;
  writeOnce(path.join(out, revision + ".json"), Buffer.from(text));
  safe(current);
  atomic(current, text);
  return {
    output: name,
    revision,
    written,
    reused: manifest.assets.length - written,
    bytes,
    decodedBytes,
  };
}
