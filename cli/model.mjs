import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  record,
  array,
  integer,
  fraction,
  string,
  id,
  color,
  check,
} from "./recipe.mjs";
import { material } from "./artwork.mjs";
import { read, parse, requireValue, hash, encode } from "./common.mjs";
import { publish } from "./project.mjs";
const require = createRequire(import.meta.url);
const number = (minimum, maximum) => ({ type: "number", minimum, maximum });
const triple = (min, max) => array(number(min, max), 3, 3);
const center = triple(-100, 100),
  size = triple(0.002, 100);
export const modelSchema = record({
  schemaVersion: { const: 1 },
  id,
  license: string(160),
  seed: integer(0, 4294967295),
  units: { const: "meters" },
  materials: array(
    record({ id, color, roughness: fraction, metallic: fraction }),
    12,
    1,
  ),
  joints: array(record({ id, parent: string(32), pivot: center }), 48),
  parts: array(
    record({
      shape: { enum: ["box", "sphere", "cylinder", "cone"] },
      center,
      size,
      material: id,
      joint: string(32),
      detail: { enum: ["both", "near"] },
    }),
    128,
    1,
  ),
  clips: array(
    record({
      id,
      duration: number(0.05, 60),
      tracks: array(
        record({ joint: id, angles: array(triple(-180, 180), 64, 2) }),
        48,
        1,
      ),
    }),
    16,
  ),
  collisions: array(record({ center, size }), 32, 1),
});
function validate(r) {
  check(modelSchema, r, "");
  const ids = (list) => new Set(list.map((v) => v.id));
  const joints = ids(r.joints),
    mats = ids(r.materials);
  for (const group of [r.joints, r.materials, r.clips])
    requireValue(ids(group).size === group.length, "DUPLICATE_ID");
  const bound = new Set();
  for (const j of r.joints) {
    requireValue(
      bound.size ? bound.has(j.parent) : j.parent === "-",
      "INVALID_PARENT",
      { joint: j.id },
    );
    bound.add(j.id);
  }
  for (const p of r.parts) {
    requireValue(mats.has(p.material), "UNKNOWN_MATERIAL");
    requireValue(
      joints.size ? joints.has(p.joint) : p.joint === "-",
      "INVALID_BINDING",
      { joint: p.joint },
    );
  }
  requireValue(
    r.parts.some((p) => p.detail === "both"),
    "EMPTY_LOD",
  );
  for (const clip of r.clips) {
    const seen = new Set();
    for (const track of clip.tracks) {
      requireValue(
        joints.has(track.joint) && !seen.has(track.joint),
        "INVALID_TRACK",
        { joint: track.joint },
      );
      seen.add(track.joint);
    }
  }
  requireValue(
    r.clips.reduce((sum, c) => sum + c.tracks.length, 0) <= 96,
    "TRACK_LIMIT",
  );
}
// Rebuild using only the embedded recipe before accepting binary data into a pack.
export function checkModel(bytes) {
  requireValue(
    bytes.length >= 28 &&
      bytes.length <= 12 * 1024 * 1024 &&
      bytes.toString("latin1", 0, 4) === "glTF",
    "INVALID_MODEL",
  );
  const length = bytes.readUInt32LE(12);
  requireValue(
    length <= 512 * 1024 && length <= bytes.length - 20,
    "INVALID_MODEL",
  );
  const source = parse(bytes.toString("utf8", 20, 20 + length), "model")?.asset
    ?.extras;
  requireValue(
    source && ["near", "far"].includes(source.level),
    "EXPECTED_LOCAL_MODEL",
  );
  validate(source.recipe);
  const { data, decodedBytes } = compile(source.recipe, source.level);
  requireValue(bytes.equals(data), "MODEL_MISMATCH");
  return decodedBytes;
}
function padded(buf, fill = 0) {
  const padding = (4 - (buf.length % 4)) % 4;
  return padding ? Buffer.concat([buf, Buffer.alloc(padding, fill)]) : buf;
}
function compile(r, level) {
  const T = require("three");
  const far = level === "far";
  const doc = {
    asset: {
      version: "2.0",
      generator: "LumenPlay model-v1",
      copyright: r.license,
      extras: { level, recipe: r },
    },
    scene: 0,
    scenes: [
      {
        nodes: [],
        extras: { collisions: r.collisions, units: r.units, level },
      },
    ],
    nodes: [],
    meshes: [{ primitives: [] }],
    materials: [],
    textures: [],
    images: [],
    accessors: [],
    bufferViews: [],
  };
  const chunks = [];
  let offset = 0,
    triangles = 0;
  function view(data) {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const index =
      doc.bufferViews.push({
        buffer: 0,
        byteOffset: offset,
        byteLength: bytes.length,
      }) - 1;
    const chunk = padded(bytes);
    chunks.push(chunk);
    offset += chunk.length;
    return index;
  }
  function accessor(type, values, width, range = false) {
    const data =
      values instanceof Uint16Array ? values : new Float32Array(values);
    const a = {
      type,
      componentType: data instanceof Uint16Array ? 5123 : 5126,
      count: data.length / width,
      bufferView: view(data),
    };
    if (range) {
      a.min = Array(width).fill(Infinity);
      a.max = Array(width).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        const j = i % width;
        a.min[j] = Math.min(a.min[j], data[i]);
        a.max[j] = Math.max(a.max[j], data[i]);
      }
    }
    return doc.accessors.push(a) - 1;
  }
  const lookup = new Map(r.joints.map((j, i) => [j.id, i]));
  if (r.joints.length) {
    const inverses = [];
    for (const [i, j] of r.joints.entries()) {
      const parent = lookup.get(j.parent);
      const translation = j.pivot.map(
        (x, k) => x - (r.joints[parent]?.pivot[k] ?? 0),
      );
      doc.nodes.push({ name: j.id, translation });
      if (i) (doc.nodes[parent].children ??= []).push(i);
      inverses.push(
        ...new T.Matrix4().makeTranslation(...j.pivot.map((x) => -x)).elements,
      );
    }
    doc.skins = [
      {
        skeleton: 0,
        joints: [...lookup.values()],
        inverseBindMatrices: accessor("MAT4", inverses, 16),
      },
    ];
    doc.scenes[0].nodes.push(0);
  }
  doc.scenes[0].nodes.push(
    doc.nodes.push({ mesh: 0, ...(lookup.size ? { skin: 0 } : {}) }) - 1,
  );
  const resolution = far ? 16 : 64;
  function texture(bytes) {
    const source =
      doc.images.push({ bufferView: view(bytes), mimeType: "image/png" }) - 1;
    return { index: doc.textures.push({ source }) - 1 };
  }
  for (const [index, m] of r.materials.entries()) {
    const parts = r.parts.filter(
      (p) => p.material === m.id && (!far || p.detail === "both"),
    );
    if (!parts.length) continue;
    const maps = material({ ...m, size: resolution }, r.seed + index, 0.2);
    const mat =
      doc.materials.push({
        name: m.id,
        pbrMetallicRoughness: {
          baseColorTexture: texture(maps.albedo),
          roughnessFactor: m.roughness,
          metallicFactor: m.metallic,
        },
        ...(!far
          ? { normalTexture: { ...texture(maps.normal), scale: 0.24 } }
          : {}),
      }) - 1;
    const positions = [],
      tangents = [],
      normals = [],
      uv = [],
      joints = [],
      weights = [],
      indices = [];
    for (const part of parts) {
      const n = far ? 6 : 16;
      let g;
      switch (part.shape) {
        case "sphere":
          g = new T.SphereGeometry(0.5, n, n / 2);
          break;
        case "cone":
          g = new T.ConeGeometry(0.5, 1, n);
          break;
        case "cylinder":
          g = new T.CylinderGeometry(0.5, 0.5, 1, n);
          break;
        case "box":
          g = new T.BoxGeometry();
          break;
      }
      g.scale(...part.size);
      g.translate(...part.center);
      if (!far) g.computeTangents();
      // Primitives can contain unreferenced seam vertices without valid tangents.
      const used = new Map();
      for (const i of g.index.array) {
        if (!used.has(i)) {
          used.set(i, positions.length / 3);
          const copy = (target, attr) =>
            target.push(
              ...attr.array.subarray(
                i * attr.itemSize,
                (i + 1) * attr.itemSize,
              ),
            );
          copy(positions, g.attributes.position);
          copy(normals, g.attributes.normal);
          copy(uv, g.attributes.uv);
          if (!far) copy(tangents, g.attributes.tangent);
          if (lookup.size) {
            joints.push(lookup.get(part.joint), 0, 0, 0);
            weights.push(1, 0, 0, 0);
          }
        }
        indices.push(used.get(i));
      }
      g.dispose();
    }
    const attributes = {
      POSITION: accessor("VEC3", positions, 3, true),
      NORMAL: accessor("VEC3", normals, 3),
      TEXCOORD_0: accessor("VEC2", uv, 2),
    };
    if (!far) attributes.TANGENT = accessor("VEC4", tangents, 4);
    if (lookup.size) {
      attributes.JOINTS_0 = accessor("VEC4", new Uint16Array(joints), 4);
      attributes.WEIGHTS_0 = accessor("VEC4", weights, 4);
    }
    triangles += indices.length / 3;
    for (const attribute of Object.values(attributes))
      doc.bufferViews[doc.accessors[attribute].bufferView].target = 34962;
    const indexAccessor = accessor("SCALAR", new Uint16Array(indices), 1);
    doc.bufferViews[doc.accessors[indexAccessor].bufferView].target = 34963;
    doc.meshes[0].primitives.push({
      attributes,
      indices: indexAccessor,
      material: mat,
    });
  }
  if (r.clips.length)
    doc.animations = r.clips.map((clip) => {
      const channels = [],
        samplers = [];
      for (const { joint, angles } of clip.tracks) {
        const input = accessor(
          "SCALAR",
          angles.map((_, i) => (i * clip.duration) / (angles.length - 1)),
          1,
          true,
        );
        const rotations = angles.flatMap((a) =>
          new T.Quaternion()
            .setFromEuler(new T.Euler(...a.map(T.MathUtils.degToRad)))
            .toArray(),
        );
        const output = accessor("VEC4", rotations, 4);
        channels.push({
          sampler: samplers.length,
          target: { node: lookup.get(joint), path: "rotation" },
        });
        samplers.push({ input, output, interpolation: "LINEAR" });
      }
      return { name: clip.id, channels, samplers };
    });
  doc.buffers = [{ byteLength: offset }];
  const json = padded(Buffer.from(JSON.stringify(doc)), 32);
  const words = (...values) => {
    const buf = Buffer.alloc(4 * values.length);
    values.forEach((x, i) => buf.writeUInt32LE(x, i * 4));
    return buf;
  };
  const data = Buffer.concat([
    words(0x46546c67, 2, 28 + json.length + offset, json.length, 0x4e4f534a),
    json,
    words(offset, 0x004e4942),
    ...chunks,
  ]);
  return {
    data,
    triangles,
    decodedBytes:
      data.length * 3 + doc.images.length * resolution * resolution * 6,
  };
}
function viewer(files, ids, assets) {
  for (const file of [
    "index.html",
    "style.css",
    "viewer.js",
    "../dist/assets.js",
    "../dist/render.js",
  ]) {
    files[path.basename(file)] = fs.readFileSync(
      new URL("../viewer/" + file, import.meta.url),
    );
  }
  threeFiles(files);
  files["models.json"] = encode({
    ids,
    manifest: { schemaVersion: 1, assets },
  });
}
export function threeFiles(files, loaders = true) {
  const three = new URL("../node_modules/three/", import.meta.url);
  for (const file of ["three.module.min.js", "three.core.min.js"])
    files[file] = fs.readFileSync(new URL("build/" + file, three));
  if (loaders)
    for (const file of [
      "loaders/GLTFLoader.js",
      "utils/BufferGeometryUtils.js",
      "utils/SkeletonUtils.js",
    ]) {
      files[file] = fs
        .readFileSync(new URL("examples/jsm/" + file, three), "utf8")
        .replaceAll("from 'three'", "from '../three.module.min.js'");
    }
  files["THREE-LICENSE.txt"] = fs.readFileSync(new URL("LICENSE", three));
  files["LICENSE.txt"] = fs.readFileSync(
    new URL("../LICENSE", import.meta.url),
  );
}
export function model(root, v, memo = (_label, _input, build) => build()) {
  const recipes = [v.file ?? path.join(root, "model.json")];
  if (v.environment) {
    requireValue(v.viewer, "EXPECTED_VIEWER");
    recipes.push(v.environment);
  }
  const sources = recipes.map((file) => parse(read(file, "model"), "model"));
  for (const r of sources) validate(r);
  const ids = sources.map((r) => r.id);
  requireValue(new Set(ids).size === ids.length, "DUPLICATE_MODEL");
  const recipe = sources[0];
  const output = v.out ?? recipe.id + "-models";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  const files = {},
    assets = [],
    variants = [],
    manifest = [];
  for (const r of sources)
    for (const level of ["near", "far"]) {
      const { data, triangles, decodedBytes } = memo(
        "model:" + r.id + "_" + level,
        r,
        () => compile(r, level),
      );
      const id = r.id + "_" + level,
        file = id + ".glb";
      files[file] = data;
      const asset = {
        id,
        path: file,
        origin: "LumenPlay model-v1 " + hash(JSON.stringify(r)),
        license: r.license,
        dependencies: [],
      };
      assets.push(asset);
      variants.push({
        id,
        file,
        triangles,
        decodedBytes,
        hash: hash(data),
        bytes: data.length,
      });
      manifest.push({
        ...asset,
        sha256: hash(data).slice(7),
        decodedBytes,
        bytes: data.length,
      });
    }
  files["assets.json"] = encode({ schemaVersion: 1, assets });
  if (v.viewer) viewer(files, ids, manifest);
  if (!v["dry-run"]) publish(path.join(root, output), files);
  return {
    output,
    variants,
    viewer: !!v.viewer,
    dryRun: !!v["dry-run"],
    joints: recipe.joints.length,
    clips: recipe.clips.map((c) => c.id),
    license: recipe.license,
  };
}
