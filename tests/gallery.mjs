import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { chromium, firefox, webkit } from "playwright";
import { gallery } from "../cli/gallery.mjs";
import { checkEmbedding } from "../cli/platform-embed.mjs";
import { platform } from "../cli/platform.mjs";
import { serveFixture } from "../release/serve.mjs";

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-gallery-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "catalog.json");
  const recipe = JSON.parse(fs.readFileSync("recipes/gallery.json"));
  recipe.games[1].genre = "Puzzle";
  recipe.games[0].title = "<b>one</b>";
  fs.writeFileSync(file, JSON.stringify(recipe));
  for (const { id } of recipe.games) {
    fs.mkdirSync(path.join(root, id));
    fs.writeFileSync(
      path.join(root, id, "index.html"),
      "<!doctype html><title>" + id + "</title><button>Go</button>",
    );
  }
  return { root, opts: { file, sites: root }, recipe };
}

test("Gallery stages trusted sites, checks every byte and rejects unsafe inputs", (t) => {
  const { root, opts, recipe } = setup(t);
  const preview = gallery(root, { ...opts, "dry-run": true });
  assert.ok(!fs.existsSync(path.join(root, "gallery")));
  const built = gallery(root, opts);
  assert.equal(built.digest, preview.digest);
  const verify = () => gallery(root, { ...opts, build: "gallery" });
  assert.equal(verify().digest, built.digest);
  assert.throws(() => gallery(root, opts), /DESTINATION_EXISTS/);
  fs.appendFileSync(path.join(root, "gallery/games/bells/index.html"), "!");
  assert.throws(verify, /BUILD_MISMATCH/);
  const invalid = () => gallery(root, { ...opts, out: "bad" });
  for (const name of [".env", "package.json", "secret.json", "run.sh"]) {
    const target = path.join(root, "bells", name);
    fs.writeFileSync(target, "x");
    assert.throws(invalid, /INVALID_GALLERY_PATH|UNSUPPORTED_GALLERY_FILE/);
    fs.unlinkSync(target);
  }
  const link = path.join(root, "bells/asset.js");
  fs.symlinkSync(opts.file, link);
  assert.throws(invalid, /INVALID_GALLERY_PATH/);
  fs.unlinkSync(link);
  fs.writeFileSync(path.join(root, "bells.png"), "not an image");
  assert.throws(
    () => gallery(root, { ...opts, covers: root, out: "bad" }),
    /INVALID_COVER/,
  );
  for (const id of ["../outside", "https://other.test", "bells"]) {
    recipe.games[1].id = id;
    fs.writeFileSync(opts.file, JSON.stringify(recipe));
    assert.throws(invalid, /INVALID_RECIPE|DUPLICATE_GAME/);
  }
  assert.ok(!fs.existsSync(path.join(root, "bad")));
});

test("Gallery filters, escapes titles and restores focus. Slot rejects external URLs and preserves siblings", async (t) => {
  const { root, opts } = setup(t);
  const result = gallery(root, opts);
  const { origin, requests, close } = await serveFixture(
    Object.fromEntries(
      result.inventory.map(({ name }) => [
        name,
        fs.readFileSync(path.join(root, "gallery", name)),
      ]),
    ),
  );
  t.after(close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 720 } });
  page.setDefaultTimeout(5000);
  await page.goto(origin + "/games/index.html");
  await page.waitForSelector("article");
  assert.ok(!requests.some((n) => n.startsWith("games/")));
  assert.equal(await page.locator("article b").count(), 0);
  assert.equal(
    await page.locator("article strong").first().textContent(),
    "<b>one</b>",
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByRole("button", { name: "Puzzle" }).click();
  assert.equal(await page.locator("article:visible").count(), 1);
  await page.locator("article:visible button").click();
  const inner = page.frameLocator("iframe");
  await inner.locator("button").click();
  await page.keyboard.press("Escape");
  await page.waitForSelector("iframe", { state: "detached" });
  assert.equal(
    await page.evaluate(() =>
      document.activeElement.getAttribute("aria-label"),
    ),
    "Play Bellrise · Sunbird",
  );
  const result2 = await page.evaluate(async () => {
    const { gameSlot } = await import("./embed.js");
    const host = document.createElement("div");
    host.textContent = "Keep";
    document.body.append(host);
    const slot = gameSlot(host);
    const valid = slot.open("games/bells", "Bells");
    for (const folder of [
      "//remote",
      "javascript:1",
      "../game",
      "a%2fb",
      "a?x",
      "a\\b",
    ]) {
      try {
        slot.open(folder, "A");
        return false;
      } catch {}
      if (slot.frame !== valid) return false;
    }
    slot.open("games/scored", "Second");
    if (valid.isConnected || host.children.length !== 1) return false;
    slot.destroy();
    slot.destroy();
    try {
      slot.open("games/bells", "again");
      return false;
    } catch {}
    return (
      host.textContent === "Keep" && !slot.frame && host.childElementCount === 0
    );
  });
  assert.equal(result2, true);
});

for (const engine of process.env.LUMEN_WEBKIT ? [firefox, webkit] : [firefox])
  test("Real platform gallery lifecycle in " + engine.name(), async (t) => {
    const { root } = setup(t);
    await platform(root, { file: "recipes/bellrise.json", out: "site" });
    const folder = path.join(root, "site");
    const site = new Map(
      fs
        .readdirSync(folder)
        .map((name) => [name, fs.readFileSync(path.join(folder, name))]),
    );
    const browser = await engine.launch(
      engine === webkit && process.env.LUMEN_WEBKIT !== "1"
        ? { executablePath: process.env.LUMEN_WEBKIT }
        : {},
    );
    t.after(() => browser.close());
    const check = await checkEmbedding(browser, site);
    assert.ok(
      check.audioSuspended &&
        check.offscreen &&
        check.focusRestored &&
        check.remounted &&
        check.resumed &&
        check.deferred,
    );
  });
