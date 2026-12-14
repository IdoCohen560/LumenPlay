// Exercise only the bundled exports. Fault injection stays in a fresh context.
import fs from "node:fs";
import { fail, requireValue, hash } from "./common.mjs";
import { browserOptions } from "./tools.mjs";
import { embed } from "../release/embed.mjs";
import { serveFixture } from "../release/serve.mjs";

export async function resilience(
  channel,
  { graphics = false, visible = false } = {},
) {
  const installed = channel === "chrome" || channel === "msedge";
  requireValue(
    installed || ["chromium", "firefox", "webkit"].includes(channel),
    "INVALID_BENCHMARK",
  );
  const engine = (await import("playwright"))[installed ? "chromium" : channel];
  const site = graphics
    ? (await import("./landscape.mjs")).landscapeFiles(
        JSON.parse(
          fs.readFileSync(
            new URL("../recipes/forest.json", import.meta.url),
            "utf8",
          ),
        ),
      )
    : await embed();
  const options = installed
    ? { channel, chromiumSandbox: true }
    : browserOptions(channel);
  const server = await serveFixture(site);
  let browser,
    stage = "launch";
  const check = (ok) => {
    if (!ok) fail(6, "RESILIENCE_FAILED", { stage });
  };
  try {
    browser = await engine
      .launch({ ...options, headless: !visible })
      .catch(() => fail(5, "BROWSER_UNAVAILABLE", { browser: channel }));
    if (graphics) {
      stage = "webgl";
      const result = await checkGraphics(browser, server.origin);
      return {
        channel,
        version: browser.version(),
        headless: !visible,
        deviceVerified: false,
        fixture: hash(
          JSON.stringify(
            Object.entries(site).map(([name, bytes]) => [name, hash(bytes)]),
          ),
        ),
        ...result,
      };
    }
    stage = "setup";
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(10000);
    let errors = 0,
      missing = 0,
      drop = true;
    page.on("pageerror", () => errors++);
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (!url.startsWith(server.origin + "/games/")) {
        errors++;
        return route.abort();
      }
      if (drop && url === server.origin + "/games/Prism/scene.json") {
        missing++;
        return route.fulfill({
          status: 404,
          contentType: "text/plain",
          body: "Missing",
        });
      }
      return route.continue();
    });
    await page.goto(server.origin + "/games/index.html");
    const board = page.frameLocator('iframe[title="Prism"]'),
      orchard = page.frameLocator('iframe[title="Orchard"]');
    const mount = async () => {
      await page.click("#mount");
      await orchard.getByText("0 / 3").waitFor();
      check(
        await page
          .locator("#notes")
          .evaluate((el) => document.activeElement === el),
      );
    };
    const remove = async () => {
      await page.click("#remove");
      await page.locator("iframe").first().waitFor({ state: "detached" });
      check(page.frames().length === 1);
    };
    stage = "missingScene";
    await mount();
    await board.getByText("Board unavailable.", { exact: false }).waitFor();
    check(missing === 1);
    stage = "siblingInput";
    await orchard.locator("canvas").focus();
    await page.keyboard.down("ArrowRight");
    try {
      await orchard.getByText("1 / 3").waitFor();
    } finally {
      await page.keyboard.up("ArrowRight");
    }
    stage = "highDpi";
    const surface = await orchard.locator("canvas").evaluate((el) => ({
      dpr: devicePixelRatio,
      css: [el.clientWidth, el.clientHeight],
      pixels: [el.width, el.height],
    }));
    check(
      surface.dpr === 2 &&
        surface.css.every((n, i) => n > 0 && n * 2 === surface.pixels[i]),
    );
    await remove();
    drop = false;
    stage = "restoreScene";
    await mount();
    const canvas = board.locator("canvas[data-state]");
    await canvas.waitFor();
    stage = "reducedMotion";
    check(await board.locator("#motion").isChecked());
    await canvas.evaluate((el) => {
      const animate = el.animate;
      el.animate = function (...args) {
        el.dataset.animated = "true";
        return animate.apply(this, args);
      };
    });
    stage = "quotaExceeded";
    await canvas.evaluate((el) => {
      Storage.prototype.setItem = () => {
        el.dataset.failedWrite = "true";
        throw new DOMException("Test quota", "QuotaExceededError");
      };
    });
    await board.locator('[data-move="Up"]').click();
    await board.getByText("Progress could not be saved.").waitFor();
    check((await board.locator("output").innerText()) === "01");
    check((await canvas.getAttribute("data-failed-write")) === "true");
    check((await canvas.getAttribute("data-animated")) === null);
    await board.locator("#undo").click();
    check((await board.locator("output").innerText()) === "00");
    stage = "motionControl";
    await board.locator("summary").click();
    await board.locator("#motion").uncheck();
    await board.locator('[data-move="Up"]').click();
    check((await canvas.getAttribute("data-animated")) === "true");
    await remove();
    stage = "storageRecovery";
    await mount();
    await canvas.waitFor();
    check((await board.locator("output").innerText()) === "00");
    check(await board.locator("#motion").isChecked());
    await board.locator('[data-move="Up"]').click();
    check((await board.locator("#saveError").textContent()) === "");
    await remove();
    await mount();
    await canvas.waitFor();
    check((await board.locator("output").innerText()) === "01");
    stage = "corruptCheckpoint";
    // Keep a one-move backup. Undo writes a distinguishable newer checkpoint.
    await board.locator("#undo").click();
    check((await board.locator("output").innerText()) === "00");
    const slot = await canvas.evaluate(() => {
      const key = "lumen.prism." + location.pathname + "." + document.title;
      const backup = localStorage.getItem(key + ":0");
      const latest = localStorage.getItem(key + ":1");
      if (
        JSON.parse(backup)?.sequence !== 1 ||
        JSON.parse(latest)?.sequence !== 2
      )
        return null;
      localStorage.setItem(key + ":1", "{");
      return { key, backup };
    });
    check(slot);
    await remove();
    await mount();
    await canvas.waitFor();
    const fallbackMoves = await board.locator("output").innerText();
    check(fallbackMoves === "01");
    stage = "repairCheckpoint";
    await board.locator("#undo").click();
    check(
      await canvas.evaluate(
        (_, { key, backup }) =>
          localStorage.getItem(key + ":0") === backup &&
          JSON.parse(localStorage.getItem(key + ":1"))?.sequence === 2,
        slot,
      ),
    );
    await remove();
    await mount();
    await canvas.waitFor();
    const repairedMoves = await board.locator("output").innerText();
    check(repairedMoves === "00");
    check((await board.locator("#saveError").textContent()) === "");
    await remove();
    stage = "hostInput";
    await page.focus("#notes");
    await page.keyboard.type("back");
    check((await page.inputValue("#notes")) === "back" && errors === 0);
    return {
      channel,
      version: browser.version(),
      headless: !visible,
      deviceVerified: false,
      scene404: missing,
      siblingPickups: 1,
      surface,
      reducedMotion: true,
      motionRestored: true,
      undoWithoutStorage: true,
      restoredMoves: 1,
      checkpointRecovery: {
        fallbackMoves: Number(fallbackMoves),
        repairedMoves: Number(repairedMoves),
      },
      hostInput: true,
    };
  } catch (error) {
    if (error.exit) throw error;
    fail(6, graphics ? "GRAPHICS_RECOVERY_FAILED" : "RESILIENCE_FAILED", {
      stage,
      reason: error.name,
    });
  } finally {
    server.close();
    await browser?.close();
  }
}

// Compare raw frame buffers on the same adapter. A restored event by itself
// does not establish that the scene repopulated its GPU resources.
async function checkGraphics(browser, origin) {
  const page = await browser.newPage({
    viewport: { width: 960, height: 640 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(15000);
  let errors = 0;
  page.on("pageerror", () => errors++);
  await page.route("**/*", (r) => {
    if (
      r
        .request()
        .url()
        .startsWith(origin + "/games/")
    )
      return r.continue();
    errors++;
    return r.abort();
  });
  const available = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    return !!gl?.getExtension("WEBGL_lose_context");
  });
  if (!available) fail(5, "WEBGL_RECOVERY_UNAVAILABLE");
  await page.goto(origin + "/games/index.html");
  const canvas = page.locator("canvas[data-report]");
  await canvas.waitFor();
  const result = await canvas.evaluate(async (el) => {
    const gl = el.getContext("webgl2");
    const ext = gl.getExtension("WEBGL_lose_context");
    if (!ext) return { failure: "extension" };
    const { width, height } = el;
    const pixels = async () => {
      if (gl.isContextLost() || el.width !== width || el.height !== height)
        throw Error("Invalid graphics surface");
      const data = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      const colors = new Uint32Array(data.buffer);
      if (gl.getError() !== gl.NO_ERROR || colors.every((v) => v === colors[0]))
        throw Error("Empty frame");
      const digest = await crypto.subtle.digest("SHA-256", data);
      return (
        "sha256:" +
        Array.from(new Uint8Array(digest), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("")
      );
    };
    function transition(event, action) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("Context event timed out")),
          8000,
        );
        el.addEventListener(
          event,
          () => {
            clearTimeout(timer);
            // Finish dispatch before restoration, including the renderer listener.
            setTimeout(resolve, 50);
          },
          { once: true },
        );
        action();
      });
    }
    const before = await pixels();
    const state = () => JSON.parse(el.dataset.report);
    const first = state();
    await transition("webglcontextlost", () => ext.loseContext());
    if (!gl.isContextLost()) return { failure: "loss" };
    await transition("webglcontextrestored", () => ext.restoreContext());
    const restored = await pixels();
    if (before !== restored || first.step !== state().step)
      return { failure: "restore" };
    document.querySelector("#next").click();
    const moved = await pixels();
    if (moved === restored || state().step !== first.step + 1)
      return { failure: "advance" };
    return {
      width,
      height,
      before,
      restored,
      moved,
      step: state().step,
      contextRestored: true,
    };
  });
  if (result.failure || errors)
    fail(6, "GRAPHICS_RECOVERY_FAILED", { stage: result.failure ?? "page" });
  return result;
}
