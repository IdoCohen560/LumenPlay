import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { initialize, authorProject } from "../cli/author-project.mjs";

test("DATA03 nested website recovers startup failures and keeps captions and available audio", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lp-download-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const project = join(dir, "Island");
  initialize(project, "adventure", {});
  const speech = !!spawnSync("/usr/bin/ffmpeg", ["-filters"], {
    encoding: "utf8",
  }).stdout?.includes(" flite ");
  await authorProject(
    project,
    "build",
    undefined,
    { speech, base: "/portfolio/game/" },
    { artifacts: [] },
  );
  const site = join(project, "build"),
    { hashes } = JSON.parse(readFileSync(join(site, "lumen-build.json")));
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
    locale: "en-US",
  });
  const origin = "https://example.test/portfolio/game/";
  const errors = [],
    attempts = {};
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.played = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const result = start.apply(this, args);
      window.played.push(this.loop);
      return result;
    };
  });
  await page.route("**/*", (route) => {
    const url = route.request().url(),
      key = url.slice(origin.length) || "index.html";
    if (!url.startsWith(origin) || !Object.hasOwn(hashes, key)) {
      errors.push("network");
      return route.abort();
    }
    function request(name) {
      return (attempts[name] = (attempts[name] ?? 0) + 1);
    }
    if (key === "index.html") request("page");
    if (key.endsWith("/game.js") && request("module") === 1)
      return route.fulfill({ status: 404, body: "missing" });
    if (key.endsWith("-cues.json") && request("cues") === 1) {
      const damaged = readFileSync(join(site, key));
      damaged[0] ^= 1;
      return route.fulfill({ body: damaged });
    }
    if (key.endsWith("-courier_far.glb") && request("actor") === 1)
      return route.fulfill({ status: 503, body: "busy" });
    if (key.endsWith(speech ? "-voice_welcome_en.wav" : "-garden.wav")) {
      request("optional");
      return route.fulfill({ status: 404, body: "missing" });
    }
    return route.fulfill({ path: join(site, key) });
  });
  await page.goto(origin);
  for (const n of [1, 2]) {
    const retry = page.getByRole("button", { name: "Try again" });
    await retry.waitFor();
    assert.equal(attempts.page, n);
    assert.equal(await page.locator("h1").textContent(), "Game unavailable");
    if (n === 2) assert.equal(attempts.cues, 1);
    await Promise.all([page.waitForEvent("domcontentloaded"), retry.tap()]);
  }
  await page.locator("#begin").tap();
  await page.waitForFunction(() =>
    document.querySelector("#mute").title.includes("Captions"),
  );
  assert.equal(attempts.page, 3);
  assert.equal(attempts.actor, 2);
  assert.equal(attempts.cues, 2);
  assert.match(await page.locator("#line").textContent(), /Follow the lights/);
  if (speech) {
    assert.equal(attempts.optional, 1);
    assert.deepEqual(await page.evaluate(() => window.played), [true]);
  }
  await page.tap("#forward");
  await page.tap("#points .next");
  await page.waitForFunction(
    () => document.querySelector("#count").textContent === "1",
  );
  assert.ok(await page.evaluate(() => window.played.includes(false)));
  assert.deepEqual(errors, []);
});
