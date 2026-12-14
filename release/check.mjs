// Candidate preparation only. No registry publication or external deployment.
import fs from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { zipSync, unzipSync } from "fflate";
import {
  digest,
  json,
  checkAPI,
  checkPackage,
  dependencies,
  notices,
} from "./contract.mjs";
import { rehearseCache } from "./cache.mjs";
import { packAuthor } from "./author.mjs";
import { safe } from "../cli/common.mjs";

const kit = process.argv[2] === "--kit";
assert.equal(
  process.argv.length,
  kit ? 3 : 2,
  "Expected release/check.mjs [--kit]",
);
const pkg = json("package.json"),
  lock = json("package-lock.json");
const dest = safe(".local-play");
fs.mkdirSync(dest, { recursive: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), "lp-candidate-"));
const stage = fs.mkdtempSync(path.join(dest, "preparing-"));
function run(cmd, args, cwd = process.cwd()) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    timeout: 600000,
  });
}
const npm = (...args) => JSON.parse(run("npm", args));
const save = (file, data) =>
  fs.writeFileSync(
    path.join(stage, file),
    typeof data === "string" || data instanceof Uint8Array
      ? data
      : JSON.stringify(data, null, 2) + "\n",
    { flag: "wx" },
  );
function archive() {
  const names = json("release/source.json");
  assert.equal(new Set(names).size, names.length);
  const files = {};
  for (const name of names) {
    assert.match(name, /^[a-zA-Z0-9._/-]+$/);
    assert.ok(
      name
        .split("/")
        .every(
          (n) =>
            n &&
            ![
              ".",
              "..",
              ".git",
              ".local-play",
              ".lumen",
              "node_modules",
            ].includes(n),
        ),
    );
    assert.ok(!path.isAbsolute(name));
    const file = safe(name);
    assert.ok(fs.lstatSync(file).isFile());
    const bytes = fs.readFileSync(file);
    if (!/\.(png|wav)$/.test(name))
      assert.ok(
        !/-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-proj-)[a-zA-Z0-9_-]{24,}/.test(
          bytes.toString(),
        ),
        "Credential pattern in " + name,
      );
    files["LumenPlay/" + name] = [bytes, { mtime: new Date(2000, 0, 1) }];
  }
  const zip = zipSync(files);
  save("LumenPlay-source.zip", zip);
  const restored = unzipSync(zip);
  assert.deepEqual(Object.keys(restored).sort(), Object.keys(files).sort());
  for (const [name, data] of Object.entries(restored)) {
    assert.equal(digest(data), digest(files[name][0]));
    const file = path.join(work, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data, { flag: "wx" });
  }
  return names.length;
}
function consumer(tar) {
  const cwd = path.join(work, "consumer");
  fs.mkdirSync(cwd);
  fs.writeFileSync(
    path.join(cwd, "package.json"),
    '{"private":true,"type":"module"}',
  );
  run(
    "npm",
    [
      "install",
      "--ignore-scripts",
      "--offline",
      "--no-audit",
      "--no-fund",
      tar,
    ],
    cwd,
  );
  const imports = Object.keys(pkg.exports)
    .map(
      (key, i) =>
        "import * as entry" +
        i +
        ' from "lumenplay' +
        key.slice(1) +
        '";\nconsole.log(Object.keys(entry' +
        i +
        ").sort());",
    )
    .join("\n");
  fs.writeFileSync(path.join(cwd, "consumer.ts"), imports);
  run(
    process.execPath,
    [
      path.resolve("node_modules/typescript/bin/tsc"),
      "--target",
      "ES2022",
      "--module",
      "NodeNext",
      "--strict",
      "consumer.ts",
    ],
    cwd,
  );
  run(process.execPath, ["consumer.js"], cwd);
}
try {
  assert.equal(process.versions.node.split(".")[0], "22");
  checkAPI(pkg, json("release/api.json"));
  const coreGzipBytes = ["dist/index.js", "dist/world.js"].reduce(
    (sum, file) => sum + gzipSync(fs.readFileSync(file)).length,
    0,
  );
  assert.ok(coreGzipBytes <= 50 * 1024, "Core exceeds 50 KiB gzip");
  const list = dependencies(pkg, lock);
  const audit = npm("audit", "--json", "--ignore-scripts");
  assert.equal(audit.metadata.vulnerabilities.total, 0);
  save("audit.json", audit);
  save("THIRD-PARTY-NOTICES.txt", notices(list));
  for (const runtime of [false, true]) {
    const sbom = npm(
      "sbom",
      "--sbom-format",
      "cyclonedx",
      "--package-lock-only",
      "--offline",
      ...(runtime ? ["--omit=dev"] : []),
    );
    assert.equal(sbom.metadata.component.version, pkg.version);
    assert.deepEqual(
      sbom.components.map((c) => c.name + "@" + c.version).sort(),
      runtime ? [] : list.map((p) => p.name + "@" + p.version).sort(),
    );
    save(runtime ? "runtime.cdx.json" : "development.cdx.json", sbom);
  }
  const [packed] = npm(
    "pack",
    "--ignore-scripts",
    "--json",
    "--pack-destination",
    stage,
  );
  checkPackage(pkg, packed.files);
  for (const file of packed.files)
    assert.ok(fs.lstatSync(safe(file.path)).isFile());
  consumer(path.join(stage, packed.filename));
  const sourceFiles = archive();
  const cwd = path.join(work, "LumenPlay");
  run(
    "npm",
    ["ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund"],
    cwd,
  );
  // Require the compiler to recreate every distributed module from the archived source.
  fs.rmSync(path.join(cwd, "dist"), { recursive: true });
  console.log("Running the clean archive test suite");
  process.env.LUMEN_WEBKIT ||= "1";
  let log;
  try {
    log = run("npm", ["test"], cwd);
  } catch (error) {
    const output = String(error.stdout ?? "");
    const failures = output.match(/^not ok [^]*?^  \.\.\.$/gm);
    console.error((failures?.join("\n") || output).slice(-12000));
    throw error;
  }
  const profiles = log
    .split("\n")
    .filter((l) => l.startsWith('# {"engine":'))
    .map((l) => JSON.parse(l.slice(2)));
  assert.deepEqual(profiles.map((p) => p.engine).sort(), [
    "chromium",
    "firefox",
    "webkit",
  ]);
  save("embed.json", profiles);
  const count = (key) =>
    Number(log.match(new RegExp("^# " + key + " (\\d+)$", "m"))?.[1]);
  const passed = count("pass");
  assert.ok(
    passed > 0 &&
      count("fail") === 0 &&
      count("cancelled") === 0 &&
      count("skipped") === 0,
    "Release suite incomplete",
  );
  const [repack] = JSON.parse(
    run("npm", ["pack", "--ignore-scripts", "--json"], cwd),
  );
  assert.equal(
    repack.integrity,
    packed.integrity,
    "Rebuilt archive differs from packed runtime",
  );
  console.log("Testing offline CLI installation and exported games");
  const author = packAuthor(cwd, work, stage);
  save(
    "cache.json",
    await rehearseCache(
      path.join(work, "game projects", "Orchard"),
      author.cachePins,
    ),
  );
  const hashes = Object.fromEntries(
    fs
      .readdirSync(stage)
      .sort()
      .map((f) => [f, digest(fs.readFileSync(path.join(stage, f)))]),
  );
  const report = {
    version: pkg.version,
    node: process.version,
    npm: run("npm", ["--version"]).trim(),
    tests: passed,
    author,
    sourceFiles,
    coreGzipBytes,
    packageFiles: packed.files.length,
    entries: Object.keys(pkg.exports).length,
    locked: list.length,
    installed: list.filter((p) => p.installed).length,
    sha256: hashes,
  };
  if (kit) {
    const { buildKit } = await import("./kit.mjs");
    const archives = await buildKit(cwd, work, stage, report);
    for (const [name, bytes] of Object.entries(archives)) {
      save(name, bytes);
      hashes[name] = digest(bytes);
    }
  }
  save("report.json", report);
  const output = path.join(
    dest,
    "candidate-" + pkg.version + "-" + path.basename(stage).slice(-6),
  );
  fs.renameSync(stage, output);
  console.log(JSON.stringify({ output, ...report }));
} finally {
  fs.rmSync(work, { recursive: true, force: true });
  fs.rmSync(stage, { recursive: true, force: true });
}
