import { frozenFrame } from "./review.mjs";
import { readReplay, replay } from "./replay.mjs";
import { puzzle } from "./scene.mjs";
import { report } from "./profile.mjs";
import fs from "node:fs";
import path from "node:path";
import {
  fail,
  hash,
  privateDir,
  read,
  requireValue,
  safe,
  encode,
  parse,
} from "./common.mjs";
import { snapshot as current, runtime } from "./project.mjs";
import { buildSite, checked, checkDigest, checkPins } from "./export.mjs";

function output(root, name) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) fail(4, "INVALID_OUTPUT");
  return safe(path.join(root, name));
}
function checkBase(base) {
  requireValue(
    /^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base) && base.length <= 256,
    "INVALID_BASE",
  );
}
export function distribution(files, base) {
  checkBase(base);
  const hashes = Object.fromEntries(
    Object.entries(files).map(([k, v]) => [k, hash(v)]),
  );
  return { ...files, "lumen-build.json": encode({ base, hashes }) };
}
function checkSource(snapshot) {
  for (const [name, data] of Object.entries(runtime(snapshot.game.template))) {
    if (snapshot.files[name] !== data)
      fail(4, "UNREVIEWED_SOURCE", {
        file: name,
        remedy: "Use the matching clean template for automated play or export",
      });
  }
}
// Recheck a saved trial without launching a browser or trusting the manifest.
export function checkedBuild(root, name, snapshot) {
  checkSource(snapshot);
  const dir = output(root, name);
  const manifest = parse(
    read(path.join(dir, "lumen-build.json"), "lumen-build.json"),
    "lumen-build.json",
  );
  const base = manifest?.base;
  requireValue(typeof base === "string", "INVALID_BASE");
  const expected = distribution(snapshot.files, base);
  checked(dir, expected);
  return {
    base,
    files: expected,
    manifestHash: hash(expected["lumen-build.json"]),
  };
}
export async function execute(cmd, root, v, snapshot, response) {
  if (cmd === "build" || cmd === "verify") checkPins(v, snapshot.revision);
  function checkCurrent() {
    if (current(root).revision !== snapshot.revision)
      fail(3, "REVISION_CONFLICT");
  }
  const verifying =
    cmd === "verify" || (cmd === "replay" && v.build !== undefined);
  if (!verifying) checkSource(snapshot);
  const prism = snapshot.game.template === "prism";
  let files = snapshot.files,
    base = v.base ?? "/";
  if (cmd === "preview")
    return (await import("./preview.mjs")).preview(
      root,
      files,
      Number(v.seconds ?? 300),
    );
  if (cmd === "build") {
    const name = v.out ?? "build";
    return buildSite(
      root,
      name,
      base,
      distribution(files, base),
      v,
      checkCurrent,
    );
  }
  let manifestHash;
  if (verifying) {
    ({ base, files, manifestHash } = checkedBuild(
      root,
      v.build ?? "build",
      snapshot,
    ));
  }
  if (cmd === "verify") checkDigest(v, manifestHash);
  if (prism && cmd === "profile") fail(2, "PROFILE_REQUIRES_COLLECT");
  const script =
    cmd === "replay" ? readReplay(snapshot.game.template, v.file) : null;
  const profile = cmd === "profile";
  const target = snapshot.rules?.winCount;
  const scenario =
    v.case ??
    (prism
      ? "solve"
      : profile
        ? "hold-right"
        : target === 3
          ? "collect-three"
          : "collect-" + target);
  if (prism || profile) {
    requireValue(scenario === (prism ? "solve" : "hold-right"), "UNKNOWN_CASE");
  } else {
    requireValue(
      scenario === "collect-three" ||
        /^collect-([1-9][0-9]?|100)$/.test(scenario),
      "UNKNOWN_CASE",
      {
        remedy:
          "Use collect-N with an integer from 1 to 100 or omit --case to follow the current rules.",
      },
    );
    const expected =
      scenario === "collect-three" ? 3 : Number(scenario.slice(8));
    if (expected !== target)
      fail(6, "CASE_WIN_TARGET", {
        file: "rules.json",
        pointer: "/winCount",
        expected,
        actual: target,
        remedy:
          "Compare the authored rules with the intended target before changing the test or project.",
      });
  }
  requireValue(
    v.capture === undefined || v.capture === (script ? "final" : "win"),
    "UNKNOWN_CAPTURE",
  );
  const timeoutMs = Number(v["timeout-ms"] ?? 20000);
  requireValue(
    Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 60000,
    "INVALID_TIMEOUT",
  );
  if (script && v["dry-run"]) return { ...script.summary, base, dryRun: true };
  const plan = prism && !script ? puzzle(snapshot.scene).solve() : null;
  if (plan && !plan.actions) fail(6, plan.reason, { visited: plan.visited });
  let browser;
  try {
    const { chromium } = await import("playwright");
    // Freeze raster choices for exact PNG comparisons. Partial repaint can
    // change border rounding, and LCD antialiasing can vary by text layer.
    browser = await chromium.launch({
      timeout: 10000,
      ...(v.capture || v.observe
        ? {
            args: ["--disable-partial-raster", "--disable-lcd-text"],
          }
        : {}),
    });
  } catch {
    fail(5, "BROWSER_UNAVAILABLE", {
      remedy:
        "Run doctor and install the Playwright Chromium browser and its system dependencies",
    });
  }
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Timeout")), timeoutMs);
    });
    const result = await Promise.race([
      run(browser, files, {
        base,
        profile,
        capture: v.capture,
        observe: v.observe,
        plan,
        scenario,
        script,
        prism,
      }),
      timeout,
    ]);
    if (cmd === "verify") {
      checked(output(root, v.build ?? "build"), files);
      checkCurrent();
      result.manifestHash = manifestHash;
    }
    if (profile) return report(root, result, snapshot, response, v.baseline);
    // Verification remains read-only when an evaluator requests capture comparison.
    if (result.png && cmd === "verify") {
      result.captureDigest = hash(result.png);
      delete result.png;
    }
    if (result.png) {
      const file =
        (script ? "replay-" : "win-") + hash(result.png).slice(7, 23) + ".png";
      const dest = path.join(privateDir(root), file);
      if (!fs.existsSync(safe(dest)))
        fs.writeFileSync(dest, result.png, { flag: "wx" });
      else if (
        !fs.lstatSync(dest).isFile() ||
        fs.lstatSync(dest).size !== result.png.length ||
        !fs.readFileSync(dest).equals(result.png)
      )
        fail(4, "ARTIFACT_CONFLICT");
      response.artifacts.push({
        path: ".lumen/" + file,
        hash: hash(result.png),
      });
      delete result.png;
    }
    return result;
  } catch (e) {
    if (e.exit) throw e;
    fail(6, "BROWSER_CHECK_FAILED", {
      reason: e.message === "Timeout" ? "timeout" : e.name,
    });
  } finally {
    clearTimeout(timer);
    await browser.close();
  }
}

async function run(
  browser,
  files,
  { base, profile, capture, plan, scenario, script, prism, observe },
) {
  const page = await browser.newPage({
    hasTouch: true,
    viewport: { width: 900, height: 650 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", () => errors.push("PAGE_ERROR"));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("CONSOLE_ERROR");
  });
  const origin = "https://lumen.invalid" + base;
  const mime = {
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".html": "text/html",
  };
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    const name = url === origin ? "index.html" : url.slice(origin.length);
    if (!url.startsWith(origin) || !Object.hasOwn(files, name)) {
      errors.push("UNEXPECTED_REQUEST");
      return route.abort();
    }
    let body = files[name];
    // Add measurements only to the in-memory profiling copy.
    if (profile && name === "game.js")
      body = body.replace(
        "loop(update, draw)",
        "loop(update, draw, undefined, 60, s=>window.samples.push(s))",
      );
    // Read simulation coordinates only inside this reviewed test copy. Artwork can change independently.
    if (!profile && !prism && name === "game.js")
      body +=
        "\nwindow.positions = () => ({fruit:[fruit.x+9,fruit.y+9],player:[player.x+16,player.y+16]});";
    await route.fulfill({ body, contentType: mime[path.extname(name)] });
  });
  if (profile)
    await page.addInitScript(() => {
      window.samples = [];
    });
  else if (!prism)
    await page.addInitScript(() => {
      // Step only the game's RAF. Browser input events and canvas rendering stay real.
      let now = 0,
        frame;
      window.requestAnimationFrame = (cb) => {
        frame = cb;
        return 1;
      };
      window.step = (count, score) => {
        for (let i = 0; i < count; i++) {
          frame((now++ * 1000) / 60);
          if (
            score !== undefined &&
            parseInt(document.querySelector("span").textContent) !== score
          )
            break;
        }
        return {
          tick: now - 1,
          score: parseInt(document.querySelector("span").textContent),
          ...window.positions(),
          won: !document.querySelector("button").hidden,
        };
      };
    });
  await page.goto(origin);
  if (script) {
    const result = await replay(page, script, base, capture);
    if (errors.length) fail(6, "PAGE_ERRORS", { errors: errors.slice(0, 5) });
    return { ...result, consoleErrors: 0 };
  }
  if (plan) {
    await page.waitForSelector("canvas[data-state=playing]");
    let png;
    const resumedAt = Math.max(1, Math.floor(plan.actions.length / 2));
    const keys = { Up: "KeyI", Left: "KeyJ", Down: "KeyK", Right: "KeyL" };
    for (const mode of ["keyboard", "touch"]) {
      const keyboard = mode === "keyboard";
      if (!keyboard) await page.setViewportSize({ width: 390, height: 844 });
      await page.click("summary");
      if (keyboard) {
        for (const [dir, key] of Object.entries(keys))
          await page.selectOption("#key-" + dir, key);
        await page.check("#motion");
      } else {
        await page.selectOption("#language", "es");
        await page.check("#captions");
      }
      await page.click("summary");
      const locale = keyboard ? "en" : "es";
      await page.evaluate(() => window.scrollTo(0, 0));
      await observe?.(page, "start", { mode, locale });
      await page.focus("canvas");
      for (const [i, direction] of plan.actions.entries()) {
        if (keyboard) await page.keyboard.press(keys[direction]);
        else await page.tap('[data-move="' + direction + '"]');
        if (i + 1 === resumedAt) {
          await page.reload();
          await page.waitForSelector("canvas[data-state]");
          if (
            Number(await page.innerText("output")) !== resumedAt ||
            (await page.getAttribute("html", "lang")) !== locale ||
            !(await page.isChecked("#motion")) ||
            (!keyboard && !(await page.isChecked("#captions"))) ||
            !(await page.evaluate(
              (keys) =>
                Object.entries(keys).every(
                  ([dir, key]) =>
                    document.getElementById("key-" + dir).value === key,
                ),
              keys,
            ))
          )
            fail(6, "PRISM_RESUME_FAILED", { mode, resumedAt });
          await page.focus("canvas");
        }
      }
      if (
        (await page.innerText("p[role=status]")) !==
        (keyboard
          ? "All crystals aligned. Puzzle solved!"
          : "¡Todos los cristales en su sitio!")
      )
        fail(6, "PRISM_TRANSLATION_FAILED", { locale });
      if (
        (await page.getAttribute("canvas", "data-state")) !== "won" ||
        Number(await page.innerText("output")) !== plan.actions.length
      )
        fail(6, "SOLUTION_FAILED", { mode });
      await observe?.(page, "win", {
        mode,
        locale,
        moves: plan.actions.length,
      });
      if (capture && !png) png = await page.screenshot();
      await page.click("#undo");
      if ((await page.getAttribute("canvas", "data-state")) !== "playing")
        fail(6, "UNDO_FAILED");
      await page.click("#reset");
      if (Number(await page.innerText("output")) !== 0)
        fail(6, "RESTART_FAILED");
    }
    if (errors.length) fail(6, "PAGE_ERRORS", { errors: errors.slice(0, 5) });
    return {
      case: "solve",
      base,
      moves: plan.actions.length,
      locales: ["en", "es"],
      remapped: true,
      resumedAt,
      modes: ["keyboard", "touch"],
      restart: true,
      consoleErrors: 0,
      png,
    };
  }
  await page.waitForFunction(
    () => document.querySelector("span").textContent.includes("/"),
    null,
    { polling: 30 },
  );
  // Give Chromium a separate layer for the rounded restart button before it
  // appears. Otherwise its focused edge can rasterize differently across tiles.
  if (!profile && (capture || observe))
    await page.locator("button").evaluate((button) => {
      button.style.willChange = "transform";
    });
  let result;
  if (profile) {
    await page.keyboard.down("ArrowRight");
    await page.waitForFunction(() => window.samples.length >= 121, null, {
      timeout: 15000,
    });
    result = await page.evaluate(() => {
      const samples = window.samples.slice(1, 121);
      return {
        samples,
        workload: "hold-right",
        device: {
          userAgent: navigator.userAgent,
          width: innerWidth,
          height: innerHeight,
          pixelRatio: devicePixelRatio,
          backend: "canvas2d",
          threads: navigator.hardwareConcurrency,
        },
        loadMs: performance.getEntriesByType("navigation")[0].loadEventEnd,
        gpuMs: null,
        memoryBytes: performance.memory?.usedJSHeapSize ?? null,
      };
    });
  } else {
    const step = (n, score) =>
      page.evaluate(([n, s]) => window.step(n, s), [n, score]);

    const { winCount, speed } = JSON.parse(files["rules.json"]);
    const runs = [];
    for (const mode of ["keyboard", "touch"]) {
      if (observe && mode === "touch")
        await page.setViewportSize({ width: 390, height: 844 });
      // The surface ResizeObserver clears the backing store. Finish its
      // delivery before stepping the paused game clock for a screenshot.
      if (observe || capture)
        await page.evaluate(
          () =>
            new Promise((resolve) => {
              const ready = new ResizeObserver(() => {
                ready.disconnect();
                resolve();
              });
              ready.observe(document.querySelector("canvas"));
            }),
        );
      const box = await page.locator("canvas").boundingBox();
      let state = await step(2, 0);
      await observe?.(
        page,
        "start",
        { mode, tick: state.tick },
        { frozen: true },
      );
      const pickups = [];
      if (state.score !== 0 || state.won) fail(6, "START_ASSERTION", { mode });
      for (let score = 0; score < winCount; score++) {
        if (mode === "touch") {
          await page.touchscreen.tap(
            box.x + (state.fruit[0] * box.width) / 800,
            box.y + (state.fruit[1] * box.height) / 450,
          );
          state = await step(1300, score);
        } else {
          for (let i = 0; i < 2000 && state.score === score; i++) {
            const dx = state.fruit[0] - state.player[0],
              dy = state.fruit[1] - state.player[1];
            const axis = Math.abs(dx) > Math.abs(dy);
            const key = axis
              ? dx > 0
                ? "ArrowRight"
                : "ArrowLeft"
              : dy > 0
                ? "ArrowDown"
                : "ArrowUp";
            await page.keyboard.down(key);
            state = await step(
              Math.max(1, Math.floor((Math.abs(axis ? dx : dy) * 60) / speed)),
              score,
            );
            await page.keyboard.up(key);
          }
        }
        if (state.score !== score + 1 || state.won !== (score + 1 === winCount))
          fail(6, "PICKUP_ASSERTION", { mode, score, tick: state.tick });
        pickups.push({ tick: state.tick, score: state.score, won: state.won });
      }
      await observe?.(
        page,
        "win",
        {
          mode,
          tick: state.tick,
          score: state.score,
        },
        { frozen: true },
      );
      runs.push({ mode, pickups });
      if (mode === "touch" && capture)
        result = { png: await frozenFrame(page, { timeout: 3000 }) };
      if (mode === "touch") await page.locator("button").tap();
      else await page.keyboard.press("Enter");
      const reset = await step(1, 0);
      if (reset.score !== 0 || reset.won) fail(6, "RESTART_FAILED", { mode });
    }
    result = { ...result, case: scenario, winCount, base, runs, restart: true };
  }
  if (errors.length) fail(6, "PAGE_ERRORS", { errors: errors.slice(0, 5) });
  return { ...result, consoleErrors: 0 };
}
