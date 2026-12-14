import { galleryShell } from "./gallery.mjs";
import { fail } from "./common.mjs";

// Only called with an export already byte-checked by platform(). Serve a fresh
// host and unmodified game in a separate page on the real animation clock.
export async function checkEmbedding(browser, site) {
  const host = galleryShell({
    schemaVersion: 1,
    title: "Collection",
    games: [
      {
        id: "sample",
        title: "Sample",
        genre: "Platform",
        description: "Preview",
      },
    ],
  });
  for (const [name, data] of site) host["games/sample/" + name] = data;
  const origin = "https://lumen.invalid/portfolio/collection/";
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  page.setDefaultTimeout(6000);
  let phase = "load",
    requests = 0;
  const errors = [];
  try {
    page.on("pageerror", () => errors.push("script"));
    await page.route("**/*", (route) => {
      const url = route.request().url(),
        key = url.slice(origin.length) || "index.html";
      if (!url.startsWith(origin) || !Object.hasOwn(host, key)) {
        errors.push("network");
        return route.abort();
      }
      if (key.startsWith("games/")) requests++;
      return route.fulfill({
        body: host[key],
        contentType: {
          css: "text/css",
          html: "text/html",
          js: "text/javascript",
          json: "application/json",
        }[key.split(".").pop()],
      });
    });
    await page.addInitScript(() => {
      if (window === top) return;
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      window.paints = 0;
      CanvasRenderingContext2D.prototype.drawImage = function (...args) {
        if (this.canvas.isConnected) window.paints++;
        return draw.apply(this, args);
      };
      const resume = AudioContext.prototype.resume;
      AudioContext.prototype.resume = function (...args) {
        window.audio = this;
        return resume.apply(this, args);
      };
    });
    await page.goto(origin);
    const launch = page.locator("article button");
    await launch.focus();
    if (requests !== 0) fail(6, "EARLY_GAME_LOAD");
    phase = "open";
    await page.keyboard.press("Enter");
    const iframe = page.frameLocator("iframe");
    await page.waitForFunction(
      () => document.querySelector("iframe")?.contentWindow.paints > 1,
    );
    await iframe.locator("#sound").tap();
    await page.waitForFunction(() => {
      const w = document.querySelector("iframe").contentWindow;
      return (
        w.audio?.state === "running" &&
        w.paints > 2 &&
        w.document.activeElement.tagName === "CANVAS"
      );
    });
    phase = "offscreen";
    const index = await page.evaluate(() =>
      document.styleSheets[0].insertRule(
        "iframe {transform:translateY(200vh)}",
      ),
    );
    await page.waitForFunction(
      () =>
        document.querySelector("iframe").contentWindow.audio.state ===
        "suspended",
    );
    const stopped = await page.evaluate(async () => {
      const w = document.querySelector("iframe").contentWindow,
        n = w.paints;
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
      return n === w.paints ? n : -1;
    });
    if (stopped < 0) fail(6, "HIDDEN_GAME_RENDERING");
    phase = "resume";
    await page.evaluate(
      (index) => document.styleSheets[0].deleteRule(index),
      index,
    );
    await page.waitForFunction((n) => {
      const w = document.querySelector("iframe").contentWindow;
      return w.audio.state === "running" && w.paints > n;
    }, stopped);
    phase = "restart";
    const first = page.frames().find((f) => f !== page.mainFrame());
    await page.locator("#restart").tap();
    await page.waitForFunction(() => {
      const frames = document.querySelectorAll("iframe");
      const w = frames[0]?.contentWindow;
      return (
        frames.length === 1 &&
        w?.paints > 1 &&
        !w.audio &&
        w.document.body.dataset.stage === "0"
      );
    });
    if (!first.isDetached()) fail(6, "STALE_GAME_FRAME");
    phase = "return";
    await page.locator("#back").tap();
    await page.waitForFunction(
      () =>
        !document.querySelector("iframe") &&
        document.activeElement === document.querySelector("article button"),
    );
    if (errors.length) fail(6, "EMBED_ERRORS", { errors });
    return {
      deferred: true,
      offscreen: true,
      audioSuspended: true,
      resumed: true,
      remounted: true,
      focusRestored: true,
    };
  } catch (e) {
    if (e.exit) throw e;
    fail(6, "PLATFORM_EMBED", { phase, reason: e.name, errors });
  } finally {
    await page.close();
  }
}
