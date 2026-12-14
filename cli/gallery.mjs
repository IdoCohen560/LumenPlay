import fs from "node:fs";
import path from "node:path";
import { record, array, string, id, check } from "./recipe.mjs";
import {
  parse,
  read,
  readBytes,
  safe,
  encode,
  hash,
  requireValue,
} from "./common.mjs";
import { publish } from "./project.mjs";
import { checked } from "./export.mjs";

export const gallerySchema = record({
  schemaVersion: { const: 1 },
  title: string(64),
  games: array(
    record({
      id,
      title: string(64),
      genre: string(28),
      description: string(180),
    }),
    24,
    1,
  ),
});
export function galleryShell(recipe, covers = false) {
  const files = { "collection.json": encode({ ...recipe, covers }) };
  for (const name of [
    "gallery/index.html",
    "gallery/gallery.js",
    "gallery/gallery.css",
    "dist/embed.js",
    "LICENSE",
  ])
    files[path.basename(name)] = fs.readFileSync(
      new URL("../" + name, import.meta.url),
    );
  return files;
}
export function gallery(root, v) {
  requireValue(
    v.sites !== undefined &&
      (v.build === undefined || (v.out === undefined && !v["dry-run"])),
    "INVALID_GALLERY_OPTIONS",
    { remedy: "Use --sites DIR with --out NAME or --build NAME." },
  );
  const output = v.build ?? v.out ?? "gallery";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  const recipe = parse(
    read(v.file ?? path.join(root, "gallery.json"), "gallery"),
    "gallery",
  );
  check(gallerySchema, recipe, "");
  requireValue(
    new Set(recipe.games.map((g) => g.id)).size === recipe.games.length,
    "DUPLICATE_GAME",
  );
  const files = galleryShell(recipe, v.covers !== undefined);
  let bytes = 0,
    entries = 0;
  const names = new Set();
  function add(file, name, limit) {
    const key = name.toLowerCase();
    requireValue(!names.has(key), "GALLERY_PATH_COLLISION");
    names.add(key);
    const data = readBytes(
      file,
      Math.min(limit, 128 * 1024 * 1024 - bytes),
      "gallery asset",
    );
    bytes += data.length;
    files[name] = data;
    return data;
  }
  function copy(dir, prefix, depth) {
    requireValue(
      depth <= 12 &&
        fs.lstatSync(safe(dir), { throwIfNoEntry: false })?.isDirectory(),
      "INVALID_GAME_FOLDER",
      { folder: prefix },
    );
    const handle = fs.opendirSync(dir);
    try {
      let item;
      while ((item = handle.readSync())) {
        requireValue(++entries <= 2048, "GALLERY_FILE_LIMIT");
        const part = item.name;
        const name = prefix + "/" + part;
        if (depth === 0 && part === ".lumen-adventure") {
          requireValue(
            add(path.join(dir, part), name, 1).toString() === "1",
            "INVALID_ADVENTURE_MARKER",
          );
          continue;
        }
        requireValue(
          /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,159}$/.test(part) &&
            !/^(node_modules|package(-lock)?\.json|credentials\.json|secrets?\.json)$/i.test(
              part,
            ) &&
            !part.endsWith(".") &&
            !item.isSymbolicLink(),
          "INVALID_GALLERY_PATH",
          { folder: prefix },
        );
        const src = path.join(dir, part);
        if (item.isDirectory()) copy(src, name, depth + 1);
        else {
          requireValue(
            item.isFile() &&
              (part === "LICENSE" ||
                /\.(html|css|m?js|json|txt|png|webp|jpe?g|gif|ico|woff2?|wav|ogg|mp3|m4a|mp4|webm|glb|gltf|bin|ktx2?|wasm)$/i.test(
                  part,
                )),
            "UNSUPPORTED_GALLERY_FILE",
            { file: name },
          );
          add(src, name, 32 * 1024 * 1024);
        }
      }
    } finally {
      handle.close();
    }
  }
  for (const { id } of recipe.games) {
    const prefix = "games/" + id;
    copy(path.join(v.sites, id), prefix, 0);
    requireValue(files[prefix + "/index.html"]?.length, "MISSING_GAME_INDEX", {
      id,
    });
    if (v.covers !== undefined) {
      const data = add(
        path.join(v.covers, id + ".png"),
        "covers/" + id + ".png",
        4 * 1024 * 1024,
      );
      requireValue(
        data.length >= 33 &&
          data.subarray(0, 16).toString("hex") ===
            "89504e470d0a1a0a0000000d49484452" &&
          data.readUInt32BE(16) > 0 &&
          data.readUInt32BE(20) > 0 &&
          data.readUInt32BE(16) * data.readUInt32BE(20) <= 16777216,
        "INVALID_COVER",
        { id },
      );
    }
  }
  const dest = safe(path.join(root, output));
  const inventory = Object.keys(files)
    .sort()
    .map((name) => ({
      name,
      bytes: Buffer.byteLength(files[name]),
      hash: hash(files[name]),
    }));
  if (v.build !== undefined) checked(dest, files);
  else if (!v["dry-run"]) publish(dest, files);
  return {
    output,
    verified: v.build !== undefined,
    dryRun: !!v["dry-run"],
    games: recipe.games.length,
    bytes: inventory.reduce((n, i) => n + i.bytes, 0),
    digest: hash(encode(inventory)),
    inventory,
  };
}
