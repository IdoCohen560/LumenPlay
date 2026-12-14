import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { conversation } from "../dist/dialogue.js";
import { dialogue } from "../cli/dialogue.mjs";
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-dialogue-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const recipe = () => JSON.parse(fs.readFileSync("recipes/radio.json"));
test("DL01 choices, gated flags, locale fallback and checked history", () => {
  const data = recipe();
  const graph = {
    ...data,
    revision: "1",
    lines: data.media.dialogue.map((l) => ({
      ...l,
      audio: l.locale === "en" ? l.id : null,
    })),
  };
  const s = conversation(graph);
  s.choose("clear");
  assert.throws(() => s.choose("east"));
  const save = s.save();
  const loaded = conversation(graph, JSON.parse(JSON.stringify(save)));
  assert.deepEqual(loaded.view().flags, ["signal"]);
  loaded.language("es-MX");
  assert.equal(loaded.view().locale, "es");
  assert.equal(loaded.view().audio, null);
  loaded.language("de");
  assert.equal(loaded.view().locale, "en");
  assert.equal(loaded.view().audio, "weather");
  loaded.skip();
  assert.equal(loaded.view().audio, null);
  loaded.choose("light");
  assert.equal(loaded.view().audio, "light");
  for (const bad of [
    { revision: "0" },
    { history: ["repeat", "light"] },
    { history: ["clear", "east"] },
    { history: Array(257).fill("clear") },
    { locale: "../" },
  ])
    assert.throws(() => conversation(graph, { ...save, ...bad }));
});
test("DL01 refuse invalid targets, dead ends, inaccessible choices and cycles without exits", (t) => {
  const root = fixture(t),
    file = path.join(root, "dialogue.json");
  for (const [change, code] of [
    [(r) => (r.nodes[0].choices[0].to = "missing"), /INVALID_CHOICE/],
    [(r) => (r.nodes[1].choices[0].requires = ["lost"]), /LOCKED_BRANCH/],
    [(r) => (r.nodes[2].choices[2].requires = ["lost"]), /UNREACHABLE_BRANCH/],
    [(r) => (r.nodes[1].choices[0].to = "relay"), /TRAPPED_BRANCH/],
    [(r) => delete r.nodes[0].choices[0].labels.en, /INVALID_CHOICE/],
  ]) {
    const story = recipe();
    change(story);
    fs.writeFileSync(file, JSON.stringify(story));
    assert.throws(() => dialogue(root, {}), code);
  }
  assert.deepEqual(fs.readdirSync(root), ["dialogue.json"]);
});
test("DL01 exported dialogue audio, language switch, skip, missing WAV, reload and choice restore", async (t) => {
  const root = fixture(t);
  const flite = spawnSync("/usr/bin/ffmpeg", ["-filters"], {
    encoding: "utf8",
  }).stdout?.includes("flite");
  const run = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [
        "cli/lumen.mjs",
        "dialogue",
        "--file",
        "recipes/radio.json",
        "--project",
        root,
        "--json",
        ...(flite ? ["--speech"] : []),
        ...args,
      ]),
    ).result;
  const preview = run("--dry-run");
  assert.deepEqual(fs.readdirSync(root), []);
  const result = run();
  assert.deepEqual(result, { ...preview, dryRun: false });
  assert.equal(result.states, 8);
  assert.equal(result.voices, flite ? 6 : 0);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 680, height: 680 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (
      u.origin !== "https://test.invalid" ||
      !/^\/site\/(audio\/)?[\w.-]+$/.test(u.pathname)
    )
      return route.abort();
    if (u.pathname.endsWith("voice_weather_en.wav"))
      return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      path: path.join(root, result.output, u.pathname.slice(6)),
    });
  });
  await page.addInitScript(() => {
    const stop = AudioBufferSourceNode.prototype.stop;
    window.stops = 0;
    AudioBufferSourceNode.prototype.stop = function (...args) {
      window.stops++;
      return stop.apply(this, args);
    };
  });
  await page.goto("https://test.invalid/site/index.html");
  const wait = (label) =>
    page.waitForFunction(
      (text) => document.querySelector("#sound").textContent === text,
      label,
      { timeout: 5000 },
    );
  await page.click("#listen");
  if (flite) {
    await wait("Voice");
    await page.click("#skip");
    await wait("Skipped");
    assert.equal(await page.evaluate(() => window.stops), 1);
    await page.click("#reset");
    await wait("Voice");
  }
  await page.selectOption("#locale", "es");
  await wait("Captions only");
  if (flite) assert.equal(await page.evaluate(() => window.stops), 2);
  await page.getByText("Repite, por favor").click();
  await page.getByText("Mucho mejor").click();
  await page.click("#save");
  await page.reload();
  await page.click("#restore");
  assert.equal(await page.inputValue("#locale"), "es");
  assert.match(await page.textContent("output"), /relay/);
  assert.equal(await page.locator("nav button").count(), 2);
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({
      path: path.join(process.env.LUMEN_CAPTURE, "dialogue.png"),
    });
  await page.selectOption("#locale", "en");
  await page.click("#listen");
  await wait("Captions only");
  assert.match(await page.textContent("#caption"), /fog/);
  await page.getByText("East relay log").click();
  assert.equal(await page.textContent("#node"), "log");
  assert.deepEqual(errors, []);
});
