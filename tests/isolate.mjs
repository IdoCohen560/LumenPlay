import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { isolate } from "../cli/isolate.mjs";
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-isolate-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const supported =
  process.platform === "linux" &&
  process.arch === "x64" &&
  fs.existsSync("/usr/bin/bwrap");
test("SEC02 missing worker or unsupported environment refuses execution", async (t) => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root, "cli"));
  for (const file of [
    "isolate.mjs",
    "tools.mjs",
    "recipe.mjs",
    "common.mjs",
    "project.mjs",
  ]) {
    const src = path.resolve("cli", file);
    if (file === "isolate.mjs")
      fs.copyFileSync(src, path.join(root, "cli", file));
    else fs.symlinkSync(src, path.join(root, "cli", file));
  }
  const { isolate: broken } = await import(
    pathToFileURL(path.join(root, "cli/isolate.mjs"))
  );
  assert.throws(
    () => broken(root, { file: "recipes/orbits.js" }),
    (e) => e.exit === 5 && e.diagnostic.code === "ISOLATION_UNAVAILABLE",
  );
  assert.deepEqual(fs.readdirSync(root), ["cli"]);
});
test(
  "SEC02 guest has no host files, environment, network or execution bridges",
  { skip: !supported },
  async (t) => {
    const root = fixture(t),
      file = path.join(root, "extension.js");
    const secret = path.join(root, "private.txt");
    fs.writeFileSync(secret, "host-only");
    let requests = 0;
    const sentinel = createServer((req, res) => {
      requests++;
      res.end();
    }).listen(0, "127.0.0.1");
    await once(sentinel, "listening");
    t.after(() => sentinel.close());
    const url = "http://127.0.0.1:" + sentinel.address().port + "/";
    for (const expression of [
      'require("node:fs").readFileSync(' + JSON.stringify(secret) + ")",
      "process.env.HOME",
      "fetch(" + JSON.stringify(url) + ")",
      "new WebSocket(" + JSON.stringify(url.replace("http", "ws")) + ")",
      'new Worker("extension.js")',
      'document.createElement("canvas")',
    ]) {
      fs.writeFileSync(file, "function frame(){" + expression + ";return []}");
      assert.throws(
        () => isolate(root, {}),
        (e) => e.exit === 6 && e.message === "EXTENSION_REJECTED",
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(requests, 0);
    assert.equal(fs.readFileSync(secret, "utf8"), "host-only");
    assert.deepEqual(fs.readdirSync(root).sort(), [
      "extension.js",
      "private.txt",
    ]);
  },
);
test(
  "SEC02 CPU, memory, result and drawing bounds prevent output publication",
  { skip: !supported },
  (t) => {
    const root = fixture(t);
    for (const [body, codes] of [
      ["while(true){}", ["EXTENSION_REJECTED"]],
      ["return new Uint8Array(32*1024*1024)", ["EXTENSION_REJECTED"]],
      ['return "v".repeat(90000)', ["EXTENSION_OUTPUT_LIMIT"]],
      [
        'return [{kind:"html",x:0,y:0,color:"#000000",size:1}]',
        ["INVALID_RECIPE"],
      ],
      [
        'return [{kind:"box",x:0,y:0,color:"#000000",size:1,script:"hello"}]',
        ["INVALID_RECIPE"],
      ],
    ]) {
      fs.writeFileSync(
        path.join(root, "extension.js"),
        "function frame(){" + body + "}",
      );
      const start = Date.now();
      assert.throws(
        () => isolate(root, { ticks: 1 }),
        (e) => codes.includes(e.message),
      );
      assert.ok(Date.now() - start < 6000);
      assert.deepEqual(fs.readdirSync(root), ["extension.js"]);
    }
  },
);
test(
  "SEC02 only validated frames cross into a static preview",
  { skip: !supported },
  async (t) => {
    const dir = fixture(t);
    const result = spawnSync(
      process.execPath,
      [
        "cli/lumen.mjs",
        "isolate",
        "--file",
        "recipes/orbits.js",
        "--project",
        dir,
        "--json",
      ],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stdout);
    const { output, digest, shapes } = JSON.parse(result.stdout).result;
    assert.equal(shapes, 360);
    assert.equal(
      isolate(dir, { file: "recipes/orbits.js", "dry-run": true }).digest,
      digest,
    );
    const site = path.join(dir, output);
    assert.deepEqual(fs.readdirSync(site).sort(), [
      "LICENSE",
      "frames.json",
      "index.html",
      "preview.js",
      "style.css",
    ]);
    assert.equal(
      fs.readFileSync(path.join(site, "preview.js"), "utf8"),
      fs.readFileSync("isolate-preview/preview.js", "utf8"),
    );
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (
        u.origin !== "https://preview.test" ||
        !/^\/[\w.-]+$/.test(u.pathname)
      )
        return route.abort();
      return route.fulfill({
        path: path.join(site, path.basename(u.pathname)),
      });
    });
    await page.goto("https://preview.test/index.html");
    await page.waitForFunction(
      () => document.querySelector("output").value === "1 / 60",
    );
    const pixel = () =>
      page.evaluate(() =>
        Array.from(
          document
            .querySelector("canvas")
            .getContext("2d")
            .getImageData(364, 224, 1, 1).data,
        ),
      );
    assert.deepEqual(await pixel(), [104, 226, 204, 255]);
    await page.locator("input").evaluate((el) => {
      el.value = 6;
      el.dispatchEvent(new Event("input"));
    });
    assert.equal((await pixel())[3], 0);
  },
);
