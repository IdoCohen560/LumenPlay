// Only consumes builds from the private release workspace and the installed CLI.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { zipSync, unzipSync } from "fflate";
import { encode, hash, readBytes } from "../cli/common.mjs";
import { checkGuide, digest, json } from "./contract.mjs";
import { installedCLI, installedGuide } from "./author.mjs";
import { reviewShowcase } from "./showcase.mjs";

export function checkSite(site, base, pin) {
  const receipt = "lumen-build.json";
  assert.equal(hash(site[receipt]), pin);
  const manifest = JSON.parse(Buffer.from(site[receipt]).toString());
  assert.equal(manifest.base, base);
  assert.ok(Object.hasOwn(manifest.hashes, "index.html"));
  assert.deepEqual(
    Object.keys(site).sort(),
    [receipt, ...Object.keys(manifest.hashes)].sort(),
  );
  for (const [name, expected] of Object.entries(manifest.hashes)) {
    assert.ok(
      name === ".lumen-adventure" ||
        name
          .split("/")
          .every((part) => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part)),
      name,
    );
    assert.equal(hash(site[name]), expected, name);
  }
}

function archive(files, prefix = "") {
  const entries = Object.entries(files).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const zip = zipSync(
    Object.fromEntries(entries.map(([k, v]) => [prefix + k, v])),
    { level: 6, mtime: new Date(2000, 0, 1) },
  );
  const restored = unzipSync(zip);
  assert.equal(Object.keys(restored).length, entries.length);
  for (const [key, value] of entries)
    assert.equal(hash(restored[prefix + key]), hash(value), key);
  return zip;
}

function starter(cli, root, kit, entry, title) {
  const { id } = entry,
    base = "/games/" + id + "/";
  const folder = path.join(root, title);
  const original = entry.create.split(" ")[1];
  const command = (action, ...extra) =>
    cli(
      ...entry[action]
        .split(" ")
        .map((word) => (word === original ? title : word)),
      ...extra,
    );
  const { revision } = command("create");
  assert.equal(command("inspect").revision, revision);
  assert.ok(cli("schema", entry.patchSchema).result.properties);
  assert.ok(command("validate").result.valid);
  const source = ["--revision", revision];
  const preview = command(
    "build",
    "--base",
    base,
    ...source,
    "--dry-run",
  ).result;
  assert.equal(preview.dryRun, true);
  assert.ok(!fs.existsSync(path.join(folder, "build")));
  const pins = [...source, "--digest", preview.manifestHash];
  const { manifestHash, bytes } = command(
    "build",
    "--base",
    base,
    ...pins,
  ).result;
  assert.equal(preview.manifestHash, manifestHash);
  assert.equal(preview.bytes, bytes);
  const verified = command("review", ...pins);
  assert.equal(verified.revision, revision);
  assert.equal(verified.result.manifestHash, manifestHash);
  const review = "reviews/" + id + "/";
  const report = json(path.join(folder, "screens/review.json"));
  assert.equal(report.manifestHash, manifestHash);
  assert.deepEqual(report.frames, verified.result.review.frames);
  kit[review + "review.json"] = Buffer.from(encode(report));
  kit[review + "verified.json"] = Buffer.from(encode(verified));
  for (const frame of report.frames) {
    assert.match(frame.file, /^(desktop|mobile)-[a-z0-9-]+\.png$/);
    const png = readBytes(
      path.join(folder, "screens", frame.file),
      4 * 1024 * 1024,
    );
    assert.equal(hash(png), frame.hash);
    assert.equal(frame.overflowX, 0);
    kit[review + frame.file] = png;
  }
  for (const layout of ["desktop", "mobile"])
    assert.ok(report.frames.filter((f) => f.layout === layout).length >= 2);
  fs.writeFileSync(
    path.join(root, "covers", id + ".png"),
    kit[review + "desktop-start.png"],
    { flag: "wx" },
  );
  const packed = cli(
    "handoff",
    "pack",
    "--project",
    title,
    "--base",
    base,
    "--revision",
    revision,
    "--zip",
  ).result;
  assert.equal(packed.build.manifestHash, manifestHash);
  const handoff = path.join(folder, "transfer/handoff.json");
  const document = readBytes(handoff, 1024 * 1024);
  const zip = readBytes(
    path.join(folder, "transfer/site.zip"),
    32 * 1024 * 1024,
  );
  assert.equal(hash(document), packed.digest);
  assert.equal(hash(zip), packed.site.hash);
  const files = unzipSync(zip);
  checkSite(files, base, manifestHash);
  const sizes = Object.entries(files)
    .map(([file, data]) => ({ file, bytes: data.byteLength }))
    .sort((a, b) => b.bytes - a.bytes || (a.file < b.file ? -1 : 1));
  assert.equal(preview.fileCount, sizes.length);
  assert.deepEqual(preview.largest, sizes.slice(0, 8));
  for (const [name, bytes] of Object.entries(files))
    assert.equal(
      hash(bytes),
      hash(readBytes(path.join(folder, "build", name), 32 * 1024 * 1024)),
      name,
    );
  kit["starters/" + id + "/handoff.json"] = document;
  kit["starters/" + id + "/site.zip"] = zip;
  const fresh = "rebuilt-" + id;
  cli(
    "handoff",
    "open",
    "--file",
    handoff,
    "--digest",
    packed.digest,
    "--out",
    fresh,
  );
  assert.equal(
    cli("build", "--project", fresh, "--base", base).result.manifestHash,
    manifestHash,
  );
  fs.renameSync(path.join(folder, "build"), path.join(root, "sites", id));
  return manifestHash;
}

export async function buildKit(source, work, stage, report) {
  const root = path.join(work, "kit projects");
  fs.mkdirSync(root);
  const cli = installedCLI(work, root, report.version);
  const kit = {};
  for (const [name, expected] of Object.entries(report.sha256)) {
    const bytes = fs.readFileSync(path.join(stage, name));
    assert.equal(digest(bytes), expected);
    kit[name] = bytes;
  }
  kit["report.json"] = Buffer.from(encode(report));
  kit.LICENSE = fs.readFileSync(path.join(source, "LICENSE"));
  kit["README.md"] = fs.readFileSync(path.join(source, "release/starter.md"));
  kit["installed.md"] = Buffer.from(installedGuide(source));
  const checks = {};
  for (const [name, tool] of Object.entries(cli("capabilities").result.tools)) {
    assert.equal(tool.checked, false);
    const probe = cli(...tool.probe.split(" ")).result;
    assert.equal(probe.tool, name);
    assert.ok(probe.checked);
    checks[name] = probe;
  }
  kit["host-checks.json"] = Buffer.from(encode(checks));
  assert.deepEqual(fs.readdirSync(root), []);
  const catalog = path.join(source, "release/starters.json");
  kit["catalog.json"] = fs.readFileSync(catalog);
  const { games } = json(catalog);
  const templates = cli("templates").result;
  assert.deepEqual(
    games.map((g) => g.id).sort(),
    templates.map((t) => t.id).sort(),
  );
  for (const dir of ["sites", "covers"]) fs.mkdirSync(path.join(root, dir));
  const manifests = {};
  for (const { id, title } of games) {
    assert.match(title, /^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,23}$/);
    console.log("Packaging starter", id);
    manifests[id] = starter(
      cli,
      root,
      kit,
      templates.find((t) => t.id === id),
      title,
    );
  }
  const args = [
    "gallery",
    "--file",
    catalog,
    "--sites",
    "sites",
    "--covers",
    "covers",
  ];
  const preview = cli(...args, "--dry-run").result;
  const built = cli(...args, "--out", "showcase").result;
  const gallery = cli(...args, "--build", "showcase").result;
  assert.ok(gallery.verified);
  assert.equal(preview.digest, gallery.digest);
  assert.equal(built.digest, gallery.digest);
  kit["gallery-report.json"] = Buffer.from(encode(gallery));
  const site = {};
  for (const { name, hash: expected } of gallery.inventory) {
    const bytes = readBytes(
      path.join(root, "showcase", name),
      32 * 1024 * 1024,
    );
    assert.equal(hash(bytes), expected);
    site[name] = kit["showcase/" + name] = bytes;
  }
  for (const { id } of games) {
    const prefix = "games/" + id + "/";
    const files = Object.fromEntries(
      Object.entries(site)
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => [k.slice(prefix.length), v]),
    );
    checkSite(files, "/" + prefix, manifests[id]);
  }
  const showcase = archive(site);
  const playback = await reviewShowcase(unzipSync(showcase), games, kit);
  kit["showcase-check.json"] = Buffer.from(encode(playback));
  const inventory = new Set(Object.keys(kit));
  for (const file of ["README.md", "installed.md"])
    checkGuide(file, kit[file].toString(), inventory);
  kit.SHA256SUMS = Buffer.from(
    Object.keys(kit)
      .sort()
      .map((name) => digest(kit[name]) + "  " + name + "\n")
      .join(""),
  );
  return {
    "LumenPlay-showcase.zip": showcase,
    "LumenPlay-starter-kit.zip": archive(kit, "LumenPlay-starter-kit/"),
  };
}
