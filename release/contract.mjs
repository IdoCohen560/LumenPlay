import fs from "node:fs";
import { posix } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
export const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
export function contract(pkg) {
  const declarations = {};
  for (const file of fs
    .readdirSync("dist")
    .filter((n) => n.endsWith(".d.ts"))
    .sort())
    declarations[file] = digest(fs.readFileSync("dist/" + file));
  return { version: pkg.version, exports: pkg.exports, declarations };
}
export function checkAPI(pkg, expected) {
  assert.deepEqual(
    contract(pkg),
    expected,
    "Public API changed. Review the declaration diff and export map before updating release/api.json.",
  );
}
export function checkPackage(pkg, files) {
  const paths = [
    "package.json",
    "LICENSE",
    "README.md",
    "dist/world.js",
    "dist/world.d.ts",
  ];
  for (const entry of Object.values(pkg.exports)) {
    paths.push(entry.types.slice(2), entry.import.slice(2));
  }
  assert.deepEqual(
    files.map((f) => f.path).sort(),
    paths.sort(),
    "Unexpected runtime package contents",
  );
}
export function dependencies(pkg, lock) {
  assert.equal(pkg.private, true);
  assert.equal(pkg.license, "MIT");
  assert.equal(lock.lockfileVersion, 3);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
  assert.deepEqual(lock.packages[""].devDependencies, pkg.devDependencies);
  for (const type of [
    "dependencies",
    "optionalDependencies",
    "peerDependencies",
    "bundledDependencies",
  ])
    assert.equal(pkg[type], undefined);
  for (const [name, v] of Object.entries(pkg.devDependencies))
    assert.equal(lock.packages["node_modules/" + name].version, v);
  const result = [];
  for (const [dir, entry] of Object.entries(lock.packages)) {
    if (!dir) continue;
    assert.match(dir, /^node_modules\/(?:@[a-z0-9-]+\/)?[a-z0-9.-]+$/);
    assert.equal(entry.dev, true);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//);
    assert.match(entry.integrity, /^sha512-[a-zA-Z0-9+/]{86}==$/);
    assert.ok(["MIT", "Apache-2.0", "BSD-3-Clause"].includes(entry.license));
    const name = dir.slice(13);
    const installed = fs.existsSync(dir);
    if (!installed)
      assert.ok(
        entry.optional && entry.os && !entry.os.includes(process.platform),
      );
    else {
      const actual = json(dir + "/package.json");
      assert.equal(actual.name, name);
      assert.equal(actual.version, entry.version);
      assert.equal(actual.license, entry.license);
    }
    result.push({
      dir,
      name,
      version: entry.version,
      license: entry.license,
      installed,
    });
  }
  return result;
}
export function notices(list) {
  const text = ["LumenPlay development tools. Runtime dependencies: none.\n"];
  for (const { dir, name, version, license, installed } of list) {
    text.push(name + "@" + version + " · " + license);
    if (!installed) {
      text.push(
        "Optional dependency absent on this platform. No package files included.",
      );
      continue;
    }
    const documents = fs
      .readdirSync(dir)
      .filter((n) =>
        /^(licen[sc]e|notices?|third[-]?party[-]?notice[s]?(text)?)(\.(txt|md))?$/i.test(
          n,
        ),
      )
      .sort();
    if (!documents.length) {
      assert.match(name, /^@dimforge\/rapier[23]d-compat$/);
      assert.equal(license, "Apache-2.0");
      text.push(
        "Rapier · https://github.com/dimforge/rapier.js\nApache License 2.0 text follows (shared license text from TypeScript).",
        fs.readFileSync("node_modules/typescript/LICENSE.txt", "utf8"),
      );
    }
    for (const doc of documents) {
      const body = fs.readFileSync(dir + "/" + doc, "utf8");
      assert.ok(body.trim());
      text.push(doc, body);
    }
  }
  return text.join("\n\n");
}

// Check inline file links against the distributed inventory without fetching URLs.
export function checkGuide(file, text, inventory) {
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const name = posix.join(posix.dirname(file), target.split("#")[0]);
    assert.ok(
      !target.startsWith("/") &&
        !name.startsWith("../") &&
        (inventory.has(name) ||
          [...inventory].some((entry) =>
            entry.startsWith(name.replace(/\/$/, "") + "/"),
          )),
      file + " links to missing " + target,
    );
  }
}
