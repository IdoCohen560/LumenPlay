import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, firefox, webkit } from "playwright";
import { visibleLoop } from "../dist/visibility.js";

test("Stopping and restarting within a frame cannot duplicate the next animation callback", () => {
  const clock = new EventTarget();
  const doc = new EventTarget();
  doc.defaultView = clock;
  const queue = new Map();
  let ticket = 0;
  clock.requestAnimationFrame = (f) => {
    queue.set(ticket, f);
    return ticket++;
  };
  clock.cancelAnimationFrame = (id) => queue.delete(id);
  function advance(now) {
    assert.equal(queue.size, 1);
    const [key, f] = queue.entries().next().value;
    queue.delete(key);
    f(now);
  }
  const elapsed = [];
  const loop = visibleLoop({ ownerDocument: doc }, (dt) => {
    elapsed.push(dt);
    if (elapsed.length === 1) {
      loop.pause();
      loop.start();
    }
  });
  loop.start();
  advance(5);
  advance(30);
  advance(60);
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(queue.size, 0);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  advance(10000);
  assert.deepEqual(elapsed, [0, 0, 0.03, 0]);
  loop.destroy();
  loop.start();
  assert.equal(queue.size, 0);
});
const engines = [chromium, firefox];
if (process.env.LUMEN_WEBKIT) engines.push(webkit);
for (const engine of engines)
  test(
    "Visible loop sleeps outside the host viewport in " + engine.name(),
    async (t) => {
      const browser = await engine.launch(
        engine === webkit && process.env.LUMEN_WEBKIT !== "1"
          ? { executablePath: process.env.LUMEN_WEBKIT }
          : {},
      );
      t.after(() => browser.close());
      const page = await browser.newPage({
        viewport: { width: 600, height: 480 },
      });
      page.setDefaultTimeout(6000);
      const files = new Map([
        [
          "/",
          '<style>body{margin:0;height:300vh}iframe{margin-top:150vh;display:block;width:300px;height:180px;border:none}</style><iframe src="/game"></iframe>',
        ],
        [
          "/game",
          `<body style="margin:0"><canvas></canvas><script type="module">
   import { visibleLoop } from "/visibility.js";
   const canvas=document.querySelector("canvas");
   const events=parent.events=[];
   let waking;
   parent.framesSeen=0;
   parent.game=visibleLoop(canvas,dt=>{
     if(waking) events.push(dt);
     waking=false;
     parent.framesSeen++;
   },active=>{events.push(active);waking=active});
   parent.game.start();
   </script>`,
        ],
        ["/visibility.js", fs.readFileSync("dist/visibility.js")],
      ]);
      await page.route("**/*", (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== "https://game.test" || !files.has(u.pathname))
          return route.abort();
        return route.fulfill({
          contentType: u.pathname.endsWith(".js")
            ? "text/javascript"
            : "text/html",
          body: files.get(u.pathname),
        });
      });
      await page.goto("https://game.test/");
      const settle = () =>
        page.evaluate(async () => {
          for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
        });
      await settle();
      assert.equal(await page.evaluate(() => framesSeen), 0);
      await page.evaluate(() => scrollTo(0, 720));
      await page.waitForFunction(() => framesSeen >= 3);
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForFunction(() => !game.active);
      const count = await page.evaluate(() => framesSeen);
      await settle();
      assert.equal(await page.evaluate(() => framesSeen), count);
      await page.evaluate(() => {
        game.pause();
        scrollTo(0, 720);
      });
      await settle();
      assert.equal(await page.evaluate(() => framesSeen), count);
      await page.evaluate(() => game.start());
      await page.waitForFunction((n) => framesSeen > n, count);
      assert.deepEqual(await page.evaluate(() => events), [
        true,
        0,
        false,
        true,
        0,
      ]);
      await page.evaluate(
        () =>
          (document
            .querySelector("iframe")
            .contentDocument.querySelector("canvas").style.width = "0px"),
      );
      await page.waitForFunction(() => !game.active);
      await page.evaluate(
        () =>
          (document
            .querySelector("iframe")
            .contentDocument.querySelector("canvas").style.width = "200px"),
      );
      await page.waitForFunction(() => game.active && events.at(-1) === 0);
      await page.evaluate(() => {
        const w = document.querySelector("iframe").contentWindow;
        w.dispatchEvent(
          new w.PageTransitionEvent("pagehide", { persisted: true }),
        );
      });
      assert.equal(await page.evaluate(() => game.active), false);
      await page.evaluate(() => {
        const w = document.querySelector("iframe").contentWindow;
        w.dispatchEvent(
          new w.PageTransitionEvent("pageshow", { persisted: true }),
        );
      });
      await page.waitForFunction(() => game.active && events.at(-1) === 0);
      await page.evaluate(() => {
        game.destroy();
        game.destroy();
        game.start();
      });
      await settle();
      assert.equal(await page.evaluate(() => game.active), false);
    },
  );
