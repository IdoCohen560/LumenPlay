import test from "node:test";
import assert from "node:assert/strict";
import {
  checkAPI,
  checkPackage,
  json,
  dependencies,
} from "../release/contract.mjs";
test("REL01 API, package boundary and dependency checks reject drift", () => {
  const pkg = json("package.json"),
    expected = json("release/api.json"),
    lock = json("package-lock.json");
  checkAPI(pkg, expected);
  dependencies(pkg, lock);
  const files = [
    "package.json",
    "README.md",
    "LICENSE",
    "dist/world.js",
    "dist/world.d.ts",
    ...Object.values(pkg.exports).flatMap((entry) =>
      Object.values(entry).map((n) => n.slice(2)),
    ),
  ].map((path) => ({ path }));
  checkPackage(pkg, files);
  assert.throws(() => checkPackage(pkg, [...files, { path: ".env" }]));
  assert.throws(() => checkPackage(pkg, files.slice(1)));
  expected.declarations["scene.d.ts"] = "changed";
  assert.throws(() => checkAPI(pkg, expected));
  delete lock.packages["node_modules/three"].integrity;
  assert.throws(() => dependencies(pkg, lock));
  assert.throws(() =>
    dependencies(
      { ...pkg, dependencies: { extra: "1.0.0" } },
      json("package-lock.json"),
    ),
  );
});

test("REL03 starter website must exactly match the reviewed file set and pinned manifest", async () => {
  const { checkSite } = await import("../release/kit.mjs");
  const { hash } = await import("../cli/common.mjs");
  const html = Buffer.from("<main>Play</main>");
  const manifest = Buffer.from(
    JSON.stringify({
      base: "/games/example/",
      hashes: { "index.html": hash(html) },
    }),
  );
  const site = { "index.html": html, "lumen-build.json": manifest };
  const check = (files, base = "/games/example/", pin = hash(manifest)) =>
    checkSite(files, base, pin);
  check(site);
  assert.throws(() => check({ ...site, "AGENTS.md": Buffer.from("private") }));
  assert.throws(() => check({ ...site, "index.html": Buffer.from("changed") }));
  assert.throws(() => check({ "lumen-build.json": manifest }));
  assert.throws(() => check(site, "/wrong/"));
  assert.throws(() => check(site, "/games/example/", hash(html)));
  const escape = Buffer.from(
    JSON.stringify({
      base: "/games/example/",
      hashes: { "../index.html": hash(html) },
    }),
  );
  assert.throws(() =>
    check(
      { "lumen-build.json": escape, "../index.html": html },
      "/games/example/",
      hash(escape),
    ),
  );
});

test("REL03 source guides link to archived paths and standalone CLI directions travel with the package", async () => {
  const { checkGuide } = await import("../release/contract.mjs");
  const { installedGuide } = await import("../release/author.mjs");
  const fs = await import("node:fs");
  const paths = new Set(json("release/source.json"));
  for (const name of paths) {
    // The starter README is checked against its generated files in buildKit.
    if (name.endsWith(".md") && name !== "release/starter.md")
      checkGuide(name, fs.readFileSync(name, "utf8"), paths);
  }
  const standalone = installedGuide(".");
  assert.match(standalone, /LumenPlay\/docs\/projects\.md/);
  checkGuide("README.md", standalone, new Set(["README.md"]));
  assert.throws(
    () =>
      checkGuide(
        "docs/plan/evidence/candidate.md",
        "[Guide](../docs/cli.md)",
        paths,
      ),
    /missing/,
  );
  assert.throws(
    () => checkGuide("README.md", "[Guide](missing.md#section)", paths),
    /missing/,
  );
});

test("REL03 require warm cache evidence, a changed goal and a rollback on the same URL", async () => {
  const { checkVisits } = await import("../release/cache.mjs");
  const names = [
    "index.html",
    "game.js",
    "game.json",
    "rules.json",
    "style.css",
    "engine/index.js",
    "engine/world.js",
  ];
  const visits = [0, 0, 1, 1, 0].map((revision, i) => ({
    revision,
    text: revision ? "0 / 3" : "0 / 5",
    requests: names.map((name) => ({
      name,
      status: i && !name.endsWith(".json") ? 304 : 200,
      conditional: !!i && !name.endsWith(".json"),
    })),
  }));
  const check = () => checkVisits({ engine: "test", visits });
  check();
  visits[2].text = "0 / 5";
  assert.throws(check, /stale game/);
  visits[2].text = "0 / 3";
  const rules = visits[4].requests.find((r) => r.name === "rules.json");
  rules.status = 304;
  rules.conditional = true;
  assert.throws(check, /stale rules/);
  rules.status = 200;
  visits[1].requests.forEach((r) => (r.status = 200));
  assert.throws(check, /no cache revalidation/);
});
