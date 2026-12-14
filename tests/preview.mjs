import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { create } from "../cli/project.mjs";

test(
  "CORE08 preview retains progress on valid edits, preserves last good scene on errors and stops cleanly",
  { timeout: 18000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), "preview-"));
    const dest = join(root, "Puzzle");
    const file = join(dest, "scene.json");
    create(dest, 1, {}, "prism");
    const child = spawn(process.execPath, [
      "cli/lumen.mjs",
      "preview",
      "--project",
      dest,
      "--seconds",
      "15",
      "--json",
    ]);
    t.after(() => {
      child.kill();
      rmSync(root, { recursive: true, force: true });
    });
    const {
      result: { url },
    } = JSON.parse((await once(child.stdout, "data"))[0]);
    assert.equal((await fetch(url + ".lumen/last.json")).status, 404);
    assert.equal((await fetch(new URL("/", url))).status, 404);
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const p = await browser.newPage();
    p.setDefaultTimeout(4000);
    await p.goto(url);
    await p.getByText(/^Live ·/).waitFor();
    await p.focus("summary");
    await p.keyboard.press("Enter");
    await p.keyboard.press("Tab");
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("Tab");
    await p.keyboard.press("Space");
    await p.keyboard.press("Tab");
    await p.keyboard.press("Space");
    assert.equal(await p.locator("#key-Up").count(), 1);
    await p.selectOption("#key-Up", "KeyI");
    assert.ok(
      await p
        .locator("#key-Down option[value=KeyI]")
        .evaluate((option) => option.disabled),
    );
    await p.focus("canvas");
    await p.keyboard.press("w");
    assert.equal(await p.innerText("output"), "00");
    await p.keyboard.press("i");
    assert.equal(await p.innerText("#cue"), "[Paso]");
    await p.setViewportSize({ width: 390, height: 844 });
    await p.reload();
    await p.getByText(/^Live ·/).waitFor();
    assert.equal(await p.getAttribute("html", "lang"), "es");
    assert.equal(await p.innerText("output"), "01");
    assert.equal(await p.inputValue("#key-Up"), "KeyI");
    assert.ok(await p.isChecked("#motion"));
    assert.ok(await p.isChecked("#captions"));
    assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));

    const scene = JSON.parse(readFileSync(file, "utf8"));
    const revision = await p.locator("main > small").textContent();
    const picture = () =>
      p.evaluate(() => document.querySelector("canvas").toDataURL());
    const before = await picture();
    scene.entities = scene.entities.filter((e) => e.id !== "wall0");
    writeFileSync(file, JSON.stringify(scene));
    await p.waitForFunction(
      (r) => document.querySelector("main > small").textContent !== r,
      revision,
    );
    const edited = await picture();
    assert.notEqual(edited, before);
    assert.equal(await p.innerText("output"), "01");
    writeFileSync(file, "{");
    await p.getByText(/INVALID_JSON/).waitFor();
    assert.equal(await picture(), edited);
    writeFileSync(file, JSON.stringify(scene));
    await p.getByText(/^Live ·/).waitFor();
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    assert.equal((await exited)[0], 0);
    await assert.rejects(fetch(url));
  },
);

test("Prism migrates version one on write, survives an interrupted write and rejects duplicate keys", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "prism-upgrade-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dest = join(root, "Prism");
  create(dest, 1, {}, "prism");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 320, height: 700 } });
  p.setDefaultTimeout(4500);
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  await p.addInitScript(() =>
    Object.defineProperty(navigator, "getGamepads", {
      value() {
        throw new DOMException("blocked", "SecurityError");
      },
    }),
  );
  const base = "https://test.invalid/games/prism/";
  await p.route("**/*", (route) => {
    const url = route.request().url();
    const file = url.slice(base.length) || "index.html";
    return url.startsWith(base) && /^(engine\/)?[\w.-]+$/.test(file)
      ? route.fulfill({ path: join(dest, file) })
      : route.abort();
  });
  const open = async () => {
    await p.goto(base);
    await p.waitForSelector("canvas[data-state=playing]");
  };
  await open();
  const key = "lumen.prism./games/prism/.Prism:";
  const old = JSON.stringify({
    version: 1,
    sequence: 7,
    data: {
      moves: ["Up"],
      board: JSON.stringify(
        JSON.parse(readFileSync(join(dest, "scene.json"), "utf8")),
      ),
      lang: "es",
      motion: true,
      captions: true,
    },
  });
  await p.evaluate(
    ([key, old]) => localStorage.setItem(key + "0", old),
    [key, old],
  );
  const records = () =>
    p.evaluate(
      (key) => [
        localStorage.getItem(key + "0"),
        localStorage.getItem(key + "1"),
      ],
      key,
    );
  await open();
  assert.equal(await p.innerText("output"), "01");
  assert.equal(await p.inputValue("#key-Up"), "KeyW");
  assert.equal(await p.innerText("#undo"), "Deshacer");
  assert.deepEqual(await records(), [old, null]);
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await p.click("summary");
  await p.selectOption("#key-Up", "KeyI");
  assert.equal(
    await p.innerText("#saveError"),
    "No se pudo guardar la partida.",
  );
  assert.deepEqual(await records(), [old, null]);
  await open();
  assert.equal(await p.innerText("output"), "01");
  await p.click("summary");
  await p.selectOption("#key-Up", "KeyI");
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  const [first, latest] = await records();
  assert.equal(first, old);
  const entry = JSON.parse(latest);
  assert.equal(entry.version, 2);
  assert.equal(entry.sequence, 8);
  assert.equal(entry.data.keys.Up, "KeyI");
  entry.data.keys.Down = "KeyI";
  await p.evaluate(
    ([key, bad]) => localStorage.setItem(key + "1", JSON.stringify(bad)),
    [key, entry],
  );
  await open();
  assert.equal(await p.inputValue("#key-Up"), "KeyW");
  assert.equal(await p.innerText("output"), "01");
  await p.click("summary");
  await p.selectOption("#key-Up", "KeyI");
  await p.click("#defaults");
  await open();
  assert.equal(await p.inputValue("#key-Up"), "KeyW");
  assert.equal(await p.innerText("output"), "01");
  assert.deepEqual(errors, []);
});
