import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serveFixture } from "./serve.mjs";
export async function reviewShowcase(site, games, kit) {
  const { origin, close } = await serveFixture(site);
  let browser;
  try {
    browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
    const selectors = {
      adventure: "#begin:enabled",
      prism: "canvas[data-state=playing]",
      platform: "body[data-stage]",
      studio: "canvas[data-frame]",
      turns: "body[data-state]",
      collect: "header span:text-matches('/')",
    };
    const results = [];
    for (const viewport of [
      { width: 1366, height: 1000 },
      { width: 390, height: 844 },
    ]) {
      const page = await browser.newPage({
        viewport,
        hasTouch: true,
        serviceWorkers: "block",
      });
      const errors = [],
        requests = [];
      page.setDefaultTimeout(16000);
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400) errors.push(new URL(r.url()).pathname);
      });
      await page.route("**/*", (r) => {
        const url = new URL(r.request().url());
        if (
          url.origin === origin ||
          url.protocol === "blob:" ||
          url.protocol === "data:"
        ) {
          requests.push(url.pathname);
          return r.continue();
        }
        errors.push("external");
        return r.abort();
      });
      await page.goto(origin + "/games/index.html");
      await page.waitForSelector("article:nth-child(" + games.length + ")");
      await page.evaluate(async () => {
        await Promise.all(
          [...document.images].map((img) => {
            img.loading = "eager";
            return img.decode();
          }),
        );
      });
      assert.equal(
        requests.filter((n) => n.startsWith("/games/games/")).length,
        0,
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      kit["gallery-" + viewport.width + ".png"] = await page.screenshot({
        fullPage: true,
      });
      for (const [i, g] of games.entries()) {
        const card = page.locator("article button").nth(i);
        const open = viewport.width < 600 ? "tap" : "click";
        await card[open]();
        const frame = page.frameLocator("iframe");
        await frame.locator(selectors[g.id]).waitFor();
        assert.equal(await page.locator("iframe").count(), 1);
        if (g.id === "adventure") {
          await frame.locator("#begin")[open]();
          await frame.locator("#forward")[open]();
          await frame.locator("#points .next").waitFor();
        } else if (g.id === "prism") {
          await frame.locator("[data-move=Up]")[open]();
          assert.equal(await frame.locator("output").innerText(), "01");
        }
        await page.locator("#back")[open]();
        await page.waitForSelector("iframe", { state: "detached" });
        assert.ok(await card.evaluate((e) => document.activeElement === e));
        assert.equal(page.frames().length, 1);
      }
      assert.deepEqual(errors, []);
      results.push({
        viewport,
        opened: games.map((g) => g.id),
        noInitialGameRequests: true,
        restoredFocus: true,
        errors,
      });
      await page.close();
    }

    return { browser: browser.version(), results };
  } finally {
    close();
    await browser?.close();
  }
}
