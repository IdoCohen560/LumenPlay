import test from "node:test";
import assert from "node:assert/strict";
import { checkpoints, messages } from "../dist/player.js";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

test("UX03 migrate, retain prior saves on corrupt data or quota failure and reject newer versions", () => {
  const store = new Map();
  let full = false;
  const io = {
    getItem: (key) => store.get(key),
    setItem: (key, raw) => {
      if (full) throw new Error("quota");
      store.set(key, raw);
    },
  };
  checkpoints(io, "slot", 1, Number.isInteger).save(7);
  const save = checkpoints(
    io,
    "slot",
    2,
    (d) => Number.isInteger(d?.level),
    (n) => ({ level: n }),
  );
  assert.deepEqual(save.load(), { level: 7 });
  save.save({ level: 8 });
  full = true;
  assert.throws(() => save.save({ level: 9 }), /quota/);
  assert.deepEqual(save.load(), { level: 8 });
  store.set("slot:1", "truncated");
  assert.deepEqual(save.load(), { level: 7 });
  store.set(
    "slot:1",
    JSON.stringify({ sequence: 2, version: 3, data: { level: 9 } }),
  );
  assert.throws(() => save.load(), /newer/);
});
test("UX02 locale variants fall back per key", () => {
  const t = messages(
    { jump: "Jump", move: "Move" },
    { es: { jump: "Saltar" } },
  );
  assert.equal(t("es-MX", "jump"), "Saltar");
  assert.equal(t("es-MX", "move"), "Move");
});
test("UX01 keyboard remapping, gamepad, simultaneous touches and focus loss", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage({ hasTouch: true });
  await p.route("**/*", (r) =>
    r.request().url().endsWith("player.js")
      ? r.fulfill({
          body: readFileSync(new URL("../dist/player.js", import.meta.url)),
          contentType: "text/javascript",
        })
      : r.fulfill({
          contentType: "text/html",
          body: '<canvas tabindex="0"></canvas><div id="buttons" style="position:absolute;top:0;left:0;display:flex"><button style="width:100px;height:80px;touch-action:none">A</button><button style="width:100px;height:80px;touch-action:none">B</button></div>',
        }),
  );
  await p.goto("https://input.invalid/");
  await p.evaluate(async () => {
    const { actions } = await import("./player.js");
    const c = document.querySelector("canvas");
    c.focus();
    const a = (window.a = actions(
      c,
      { jump: { keys: ["KeyA"] }, move: {} },
      () => {},
    ));
    a.rebind("jump", { keys: ["Space"], buttons: [0] });
    const [l, r] = document.querySelectorAll("button");
    a.bindTouch(l, "jump");
    a.bindTouch(r, "move");
  });
  await p.keyboard.down("KeyA");
  assert.equal(await p.evaluate(() => a.down("jump")), false);
  await p.keyboard.down("Space");
  assert.equal(await p.evaluate(() => a.down("jump")), true);
  await p.keyboard.up("Space");
  assert.equal(
    await p.evaluate(() => {
      a.poll({ buttons: [{ pressed: true }] });
      return a.down("jump");
    }),
    true,
  );
  await p.evaluate(() => a.poll(null));
  const dev = await p.context().newCDPSession(p);
  await dev.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: 22, y: 22, id: 1 },
      { x: 150, y: 22, id: 2 },
    ],
  });
  assert.ok(await p.evaluate(() => a.down("jump") && a.down("move")));
  await p.evaluate(() => window.dispatchEvent(new Event("blur")));
  assert.ok(await p.evaluate(() => !a.down("jump") && !a.down("move")));
  await p.evaluate(() => a.destroy());
});

test("Adventure controls release held keys when tabbing back to the host and survive denied gamepad access", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const files = {
    "/controls.js": "adventure/controls.js",
    "/mission.js": "adventure/mission.js",
    "/player.js": "dist/player.js",
    "/style.css": "adventure/style.css",
  };
  await page.route("**/*", (route) => {
    const name = new URL(route.request().url()).pathname;
    if (Object.hasOwn(files, name)) return route.fulfill({ path: files[name] });
    if (name === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<button id="before">Before</button><iframe src="/game" style="width:360px;height:690px"></iframe><input id="after">',
      });
    if (name === "/game")
      return route.fulfill({
        contentType: "text/html",
        body: readFileSync("adventure/index.html", "utf8")
          .replace("./RUNTIME/style.css", "/style.css")
          .replace(/<script[^>]*><\/script>/, ""),
      });
    return route.abort();
  });
  await page.goto("https://controls.invalid/");
  const child = page.frames().find((f) => f.url().endsWith("/game"));
  await child.evaluate(async () => {
    const { movement } = await import("/controls.js");
    Object.defineProperty(navigator, "getGamepads", {
      value() {
        throw new DOMException("Access denied", "SecurityError");
      },
    });
    const canvas = document.querySelector("canvas");
    canvas.tabIndex = 0;
    document.querySelector("#intro").hidden = true;
    window.control = movement(canvas);
    control.enable(true);
  });
  const canvas = child.locator("canvas");
  await canvas.focus();
  await page.keyboard.down("KeyD");
  const read = () => child.evaluate(() => control.read());
  assert.deepEqual(await read(), { x: 1, z: 0, run: false });
  assert.equal(await child.locator("#pad").isChecked(), false);
  assert.match(
    await child.locator("#binding-status").textContent(),
    /unavailable/,
  );
  await page.keyboard.press("Tab");
  assert.equal(await child.evaluate(() => document.activeElement.id), "view");
  assert.equal((await read()).x, 0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.id), "after");
  await page.keyboard.up("KeyD");
  await page.keyboard.type("wasd");
  assert.equal(await page.locator("#after").inputValue(), "wasd");
  await canvas.focus();
  assert.equal((await read()).x, 0);
  await child.evaluate(() => {
    control.enable(false);
    document.querySelector("#paused").hidden = false;
    document.querySelector("#controls").open = true;
  });
  const right = child.locator("#bind-right-1");
  await right.selectOption("");
  await right.selectOption("KeyW");
  assert.equal(await right.inputValue(), "");
  assert.match(
    await child.locator("#binding-status").innerText(),
    /already controls up/,
  );
  await right.selectOption("KeyL");
  await child.evaluate(() => control.enable(true));
  await canvas.focus();
  await page.keyboard.down("KeyL");
  assert.equal((await read()).x, 1);
  await child.evaluate(() => {
    control.enable(false);
    control.enable(true);
  });
  assert.equal((await read()).x, 0);
  await page.keyboard.up("KeyL");
  assert.ok(
    await child.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
});
