import { checkEmbedding } from "./platform-embed.mjs";
import { skinSchema, inspectSkin } from "./platform-skin.mjs";
import { scoreSchema, scoreCues } from "./platform-score.mjs";
import { audioReviewScript } from "./platform-audio.mjs";
import { capturePlan } from "./platform-capture.mjs";
import fs from "node:fs";
import path from "node:path";
import { solvePlatform, timingReport } from "./platform-search.mjs";
import { platformer } from "../dist/platform.js";
import {
  read,
  readBytes,
  parse,
  requireValue,
  safe,
  fail,
  hash,
  encode,
} from "./common.mjs";
import { publish } from "./project.mjs";
import { check, record, array, integer, string, id } from "./recipe.mjs";
import { checked } from "./export.mjs";
export const platformSchema = record({
  schemaVersion: { const: 1 },
  title: string(24),
  levels: array(
    record({
      name: string(24),
      speed: integer(8, 40),
      jump: integer(32, 76),
      rows: array(string(24, "^[.S#=*!CE]{24}$"), 13, 13),
    }),
    12,
    1,
  ),
});
platformSchema.properties.saveSlot = id;
platformSchema.properties.score = scoreSchema;
platformSchema.properties.skin = skinSchema;
export const inputsSchema = record({
  schemaVersion: { const: 1 },
  routes: array(
    array(
      record({
        direction: integer(-1, 1),
        jump: { enum: [true, false] },
        ticks: integer(1, 300),
      }),
      128,
      1,
    ),
    12,
    1,
  ),
});
function validate(schema, value, name) {
  try {
    check(schema, value, "");
  } catch (error) {
    if (error.diagnostic)
      error.diagnostic.remedy =
        "Run schema " + name + " --json and inspect the indicated field.";
    throw error;
  }
}
export function preview(recipe, inputs, requireWin = false) {
  validate(platformSchema, recipe, "platform");
  if (recipe.skin) inspectSkin(recipe);
  if (recipe.score)
    requireValue(
      [1, recipe.levels.length].includes(recipe.score.patterns.length),
      "SCORE_PATTERN_COUNT",
      {
        pointer: "/score/patterns",
        remedy: "Use one shared pattern or one per level.",
      },
    );
  if (inputs !== undefined) {
    validate(inputsSchema, inputs, "inputs");
    requireValue(inputs.routes.length === recipe.levels.length, "ROUTE_COUNT");
  }
  let total = 0;
  return recipe.levels.map((level, i) => {
    let game;
    try {
      game = platformer(level);
    } catch (e) {
      fail(2, e.message, { pointer: "/levels/" + i + "/rows" });
    }
    const frames = [];
    let ticks = 0;
    for (const [j, action] of (inputs?.routes[i] ?? []).entries()) {
      total += action.ticks;
      requireValue(total <= 18000, "PLATFORM_TICK_LIMIT");
      const events = [];
      for (let k = 0; k < action.ticks; k++) {
        if (game.state().won)
          fail(2, "AFTER_FINISH", { pointer: "/routes/" + i + "/" + j, ticks });
        const signals = game.step(action);
        ticks++;
        if (signals.length) events.push({ tick: ticks, signals });
      }
      frames.push({ ticks, ...game.state(), events });
    }
    const state = game.state();
    if (requireWin && !state.won)
      fail(6, "ROUTE_INCOMPLETE", {
        pointer: "/routes/" + i,
        ticks,
        state,
        remedy:
          "Run platform --dry-run with the same routes and inspect the positions.",
      });
    return {
      level: level.name,
      bells: game.total,
      ticks,
      state,
      ...(inputs ? { frames } : {}),
    };
  });
}
export async function platform(root, v, response = { artifacts: [] }) {
  requireValue(
    (v.soundtrack || v.capture !== undefined || v.baseline === undefined) &&
      (!(v.soundtrack || v.capture !== undefined) ||
        (v.build !== undefined && v.out !== undefined)),
    "INVALID_CAPTURE_OPTIONS",
    {
      remedy:
        "Use --capture FILE or --soundtrack and --out NEW_DIRECTORY with --build and a route. Add --baseline FILE to compare.",
    },
  );
  requireValue(
    !v.timing || v.solve || v.routes !== undefined,
    "INVALID_ROUTE_OPTIONS",
    { remedy: "Use --timing with --solve or --routes FILE." },
  );
  const name = v.build ?? v.out ?? "platform-site";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(name), "INVALID_OUTPUT");
  requireValue(!(v.solve && v.routes !== undefined), "INVALID_ROUTE_OPTIONS", {
    remedy: "Choose --solve or --routes FILE.",
  });
  requireValue(
    v.build === undefined ||
      ((v.out === undefined || v.capture !== undefined || v.soundtrack) &&
        !v["dry-run"] &&
        (v.routes !== undefined || v.solve)),
    "INVALID_BUILD_OPTIONS",
    {
      remedy:
        "Use --build NAME with --solve or --routes FILE for verification.",
    },
  );
  const recipe = parse(
    read(v.file ?? path.join(root, "platform.json"), "platform", 524288),
    "platform",
  );
  if (v.skin !== undefined) {
    validate(platformSchema, recipe, "platform");
    requireValue(!recipe.skin, "DUPLICATE_SKIN");
    recipe.skin = parse(read(v.skin, "skin", 196608), "skin");
    validate(skinSchema, recipe.skin, "skin");
  }
  if (v.score !== undefined) {
    validate(platformSchema, recipe, "platform");
    requireValue(!recipe.score, "DUPLICATE_SCORE");
    recipe.score = parse(read(v.score, "score", 196608), "score");
    validate(scoreSchema, recipe.score, "score");
  }
  if (v.solve) preview(recipe);
  const plan = v.solve ? solvePlatform(recipe) : undefined;
  const inputs =
    v.routes !== undefined
      ? parse(read(v.routes, "routes", 196608), "routes")
      : plan?.inputs;
  const levels = preview(
    recipe,
    inputs,
    v.timing || !!plan || v.build !== undefined,
  );
  const result = {
    output: name,
    ...(recipe.saveSlot
      ? {
          progress: {
            slot: recipe.saveSlot,
            digest: hash(
              JSON.stringify(
                recipe.levels.map(({ rows, speed, jump }) => [
                  rows,
                  speed,
                  jump,
                ]),
              ),
            ),
          },
        }
      : {}),
    ...(recipe.skin
      ? { skin: { ...inspectSkin(recipe), digest: hash(encode(recipe.skin)) } }
      : {}),
    ...(recipe.score
      ? {
          score: {
            digest: hash(encode(recipe.score)),
            patterns: recipe.score.patterns.length,
            levels: levels.map((l, i) => {
              const cues = scoreCues(recipe.score, i, l);
              return {
                music: cues.filter((c) => c.kind === "music").length,
                effects: cues.filter((c) => c.kind === "effect").length,
                preview: cues.slice(0, 12),
              };
            }),
          },
        }
      : {}),
    ...plan,
    ...(v.timing ? { timing: timingReport(recipe, inputs, levels) } : {}),
    levels,
    dryRun: !!v["dry-run"],
    digest: hash(encode(recipe)),
  };
  if (result.dryRun) return result;
  const dir = safe(path.join(root, name));
  const files = { "game.json": encode(recipe) };
  for (const item of [
    "platform/index.html",
    "platform/game.css",
    "platform/art.js",
    "platform/game.js",
    "dist/visibility.js",
    "dist/platform.js",
    ...(recipe.saveSlot ? ["platform/progress.js", "dist/player.js"] : []),
    "dist/sequencer.js",
    "LICENSE",
  ])
    files[path.basename(item)] = fs.readFileSync(
      new URL("../" + item, import.meta.url),
    );
  if (result.progress)
    files["index.html"] = files["index.html"]
      .toString()
      .replace(
        "<body>",
        '<body data-progress="' + result.progress.digest + '">',
      );
  if (v.build !== undefined) {
    // Verify previous reviewed player/art pairs together. Never accept a skin
    // on an earlier player that cannot render it.
    if (
      !recipe.saveSlot &&
      fs.existsSync(path.join(dir, "game.js")) &&
      fs.existsSync(path.join(dir, "art.js"))
    ) {
      const player = readBytes(path.join(dir, "game.js"), 32768, "game.js");
      const digest = hash(player);
      const original =
        !recipe.skin &&
        !recipe.score &&
        digest ===
          "sha256:32401062e4e003d6f9c16e9e43d82bd8b599d89a17309e81ec333d0a60d330dd";
      const scored =
        !recipe.skin &&
        digest ===
          "sha256:7b788966a4fcb4dfe3ccd7dd2b4969b310ab18f5dfb9756128c5345430c30a12";
      const skinned =
        digest ===
        "sha256:460e7c6d47b812938308e29cdeead5811a466736251e38617204a7f608f87652";
      if (original || scored || skinned) {
        const physics = readBytes(
          path.join(dir, "platform.js"),
          32768,
          "platform.js",
        );
        const art = readBytes(path.join(dir, "art.js"), 32768, "art.js");
        const expectedArt = skinned
          ? hash(files["art.js"])
          : "sha256:cc0aee9b705c52d5ac28efcec39cb1827dcfebc17d6296a66b9d46f490ac00bb";
        if (
          hash(physics) ===
            "sha256:dcd01c5bff00a895c2370cbd178e866ea03173dd351ee1f412cef4990cccbae8" &&
          hash(art) === expectedArt
        ) {
          files["game.js"] = player;
          files["platform.js"] = physics;
          files["art.js"] = art;
          if (original) delete files["sequencer.js"];
        }
      }
    }
    const site = checked(dir, files);
    const capture =
      v.capture === undefined && !v.soundtrack
        ? null
        : capturePlan(root, v, recipe, inputs, levels);
    Object.assign(
      result,
      await verify(site, levels, inputs, capture, v.observe, result.progress),
    );
    if (capture) result.capture = capture.save(site, response);
  } else publish(dir, files);
  return result;
}

async function verify(site, levels, inputs, capture, observe, progress) {
  const { chromium } = await import("playwright");
  const browser = await chromium
    .launch({ timeout: 10000 })
    .catch(() => fail(5, "BROWSER_UNAVAILABLE"));
  const origin = "https://lumen.invalid/play/platform/";
  const runs = [];
  try {
    for (const mode of ["keyboard", "touch"]) {
      const touch = mode === "touch";
      const page = await browser.newPage({
        hasTouch: true,
        serviceWorkers: "block",
        viewport: touch
          ? { width: 390, height: 844 }
          : { width: 1280, height: 820 },
      });
      const errors = [];
      page.on("pageerror", () => errors.push("script"));
      await page.route("**/*", (route) => {
        const url = route.request().url(),
          key = url.slice(origin.length) || "index.html";
        if (!url.startsWith(origin) || !site.has(key)) {
          errors.push("network");
          return route.abort();
        }
        const body = site.get(key);
        return route.fulfill({
          body:
            key === "game.js"
              ? body.toString() +
                "\nwindow.readGame = () => current; window.readCheckpoint = () => game.saveCheckpoint(); window.readPose = () => render.pose;" +
                (capture?.reviewAudio ? audioReviewScript : "")
              : body,
          contentType: {
            ".js": "text/javascript",
            ".css": "text/css",
            ".json": "application/json",
            ".html": "text/html",
          }[path.extname(key)],
        });
      });
      // Advance one fixed tick at a time using the same callback as the export.
      await page.addInitScript(() => {
        let time = 0,
          id = 0;
        const queue = new Map();
        window.requestAnimationFrame = (fn) => {
          queue.set(++id, fn);
          return id;
        };
        window.cancelAnimationFrame = (id) => queue.delete(id);
        window.ready = () => queue.size === 1 && window.readGame !== undefined;
        window.advance = (n) => {
          for (let i = 0; i < n; i++) {
            if (queue.size !== 1) throw Error("Missing or duplicate frame");
            const [key, fn] = queue.entries().next().value;
            queue.delete(key);
            fn(time);
            time += 1000 / 60;
          }
          return window.readGame();
        };
      });
      await page.goto(origin);
      // Omit the browser tap flash, which fades on wall time outside the game clock.
      if (capture && touch)
        await page.evaluate(() => {
          const sheet = document.styleSheets[0];
          sheet.insertRule(
            "button { -webkit-tap-highlight-color: transparent }",
          );
          // Touch :active and synthesized hover may lag behind fast replay.
          for (const rule of sheet.cssRules)
            if (rule.selectorText?.match(/:(active|hover)/))
              rule.selectorText = rule.selectorText.replace(
                /:(active|hover)/g,
                "[data-held]",
              );
        });
      const cdp = touch ? await page.context().newCDPSession(page) : null;
      const contacts = async (points) =>
        cdp.send("Input.dispatchTouchEvent", {
          type: points.length ? "touchStart" : "touchEnd",
          touchPoints: points,
        });
      const point = async (id) =>
        page.evaluate((id) => {
          const r = document.getElementById(id).getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }, id);
      const tap = async (ids) => {
        const points = [];
        for (const id of ids) {
          points.push({ ...(await point(id)), id: points.length + 1 });
          await contacts(points);
        }
      };
      for (const [i, route] of inputs.routes.entries()) {
        await page.waitForFunction(() => window.ready(), null, {
          timeout: 6000,
          polling: 20,
        });
        const start = await page.evaluate(() => window.advance(1));
        if (i === 0) await observe?.(page, "start", { mode, level: i });
        const pending = capture?.points[i] ?? [];
        if (pending[0]?.tick === 0)
          await capture.take(page, mode, pending[0], start);
        let elapsed = 0;
        for (const [j, a] of route.entries()) {
          const names = [
            ...(a.direction ? [a.direction < 0 ? "left" : "right"] : []),
            ...(a.jump ? ["jump"] : []),
          ];
          const keys = names.map(
            (id) =>
              ({ left: "ArrowLeft", right: "ArrowRight", jump: "Space" })[id],
          );
          if (touch) await tap(names);
          else for (const k of keys) await page.keyboard.down(k);
          const limit = elapsed + a.ticks;
          let actual;
          for (const point of pending) {
            if (point.tick <= elapsed || point.tick > limit) continue;
            actual = await page.evaluate(
              (n) => window.advance(n),
              point.tick - elapsed,
            );
            elapsed = point.tick;
            await capture.take(page, mode, point, actual, names);
          }
          if (elapsed < limit)
            actual = await page.evaluate(
              (n) => window.advance(n),
              limit - elapsed,
            );
          elapsed = limit;
          if (touch && names.length) await contacts([]);
          else if (!touch) for (const k of keys) await page.keyboard.up(k);
          const { ticks, events, ...expected } = levels[i].frames[j];
          if (JSON.stringify(actual) !== JSON.stringify(expected))
            fail(6, "PLATFORM_DIVERGENCE", {
              mode,
              pointer: "/routes/" + i + "/" + j,
              ticks,
              actual,
              expected,
            });
        }
        const visible = await page.evaluate(
          () =>
            !document.getElementById("card").hidden &&
            document.documentElement.scrollWidth <= innerWidth &&
            document.getElementById("next") === document.activeElement,
        );
        if (i === levels.length - 1)
          await observe?.(page, "win", { mode, level: i, ticks: elapsed });
        if (!visible) fail(6, "PLATFORM_LAYOUT", { mode, level: i });
        if (touch) {
          await tap(["next"]);
          await contacts([]);
        } else await page.keyboard.press("Enter");
        if (
          (await page.evaluate(() => document.body.dataset.stage)) !==
          String((i + 1) % levels.length)
        )
          fail(6, "NEXT_LEVEL", { mode, level: i });
      }
      if (await page.evaluate(() => window.readGame().won))
        fail(6, "PLATFORM_PLAYER_ERROR", { mode });
      if (capture?.reviewAudio)
        await capture.reviewAudio(page, mode, async () => {
          if (touch) {
            await tap(["sound"]);
            await contacts([]);
          } else {
            await page.focus("#sound");
            await page.keyboard.press("Enter");
          }
        });
      if (progress && !touch)
        progress.checked = await checkProgress(page, site, levels, inputs);
      if (errors.length) fail(6, "PLATFORM_PLAYER_ERROR", { mode, errors });
      runs.push({ mode, levels: levels.length, restart: true });
      await page.close();
    }
    return {
      verification: runs,
      embedding: await checkEmbedding(browser, site),
    };
  } catch (e) {
    if (e.exit) throw e;
    fail(6, "PLATFORM_BROWSER_CHECK", { reason: e.name });
  } finally {
    await browser.close();
  }
}

// Reopen the real export between passes. Keep these extra input ticks outside
// the screenshot and soundtrack runs so their timelines remain unchanged.
async function checkProgress(page, site, levels, inputs) {
  const recipe = JSON.parse(site.get("game.json"));
  async function reload(expectedStage, expected) {
    await page.reload();
    await page.waitForFunction(() => window.ready(), null, {
      polling: 20,
      timeout: 6000,
    });
    const actual = await page.evaluate(() => ({
      stage: Number(document.body.dataset.stage),
      state: window.advance(1),
      point: window.readCheckpoint(),
      status: document.getElementById("progress")?.textContent,
    }));
    if (
      actual.stage !== expectedStage ||
      JSON.stringify(actual.state) !== JSON.stringify(expected.state()) ||
      JSON.stringify(actual.point) !==
        JSON.stringify(expected.saveCheckpoint()) ||
      !actual.status ||
      /unavailable|could not/.test(actual.status)
    )
      fail(6, "PLATFORM_RESUME_FAILED", {
        expectedStage,
        expected: expected.state(),
        actual,
      });
  }
  async function play(stage, ticks, model) {
    for (const a of inputs.routes[stage]) {
      if (!ticks) break;
      const keys = [
        ...(a.direction
          ? [a.direction === 1 ? "ArrowRight" : "ArrowLeft"]
          : []),
        ...(a.jump ? ["Space"] : []),
      ];
      for (const key of keys) await page.keyboard.down(key);
      const n = Math.min(ticks, a.ticks);
      await page.evaluate((n) => window.advance(n), n);
      if (model) for (let k = 0; k < n; k++) model.step(a);
      for (const key of keys) await page.keyboard.up(key);
      ticks -= n;
    }
  }
  const checked = [];
  await reload(0, platformer(recipe.levels[0]));
  for (const [stage, level] of levels.entries()) {
    const events = level.frames
      .flatMap((f) => f.events)
      .filter((e) => e.tick < level.ticks);
    const sample =
      events.find((e) => e.signals.includes("checkpoint")) ??
      events.find((e) => e.signals.some((s) => s === "bell" || s === "fall"));
    const tick = sample?.tick ?? 0;
    const model = platformer(recipe.levels[stage]);
    if (tick) {
      await play(stage, tick, model);
      model.restoreCheckpoint(model.saveCheckpoint());
      await reload(stage, model);
    }
    await page.keyboard.press("r");
    await reload(stage, platformer(recipe.levels[stage]));
    await play(stage, level.ticks);
    if (
      !(await page.evaluate(
        () =>
          window.readGame().won &&
          document.getElementById("progress")?.textContent ===
            "Saved on this device.",
      ))
    )
      fail(6, "PLATFORM_FINISH_SAVE_FAILED", { stage });
    const nextStage = (stage + 1) % levels.length;
    await reload(nextStage, platformer(recipe.levels[nextStage]));
    checked.push({
      stage,
      tick,
      bells: model.state().collected,
      checkpoint: sample?.signals.includes("checkpoint") ?? false,
      retry: true,
      nextStage,
    });
  }
  return checked;
}
