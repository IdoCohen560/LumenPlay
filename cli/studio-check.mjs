import { gameRules } from "../studio/rules.js";
import { checked } from "./export.mjs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fail } from "./common.mjs";

export async function checkPlayer(root, expected, doc, result, observe) {
  const site = checked(root, expected);
  const origin = "https://lumen.invalid/scene/";
  const mime = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".png": "image/png",
    ".wav": "audio/wav",
  };
  let browser;
  try {
    const { chromium } = await import("playwright");
    browser = await chromium.launch({ timeout: 10000 });
  } catch {
    fail(5, "BROWSER_UNAVAILABLE");
  }
  try {
    const page = await browser.newPage({
      serviceWorkers: "block",
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", () => errors.push("PAGE_ERROR"));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push("CONSOLE_ERROR");
    });
    await page.route("**/*", (route) => {
      const url = route.request().url();
      const file = url.slice(origin.length) || "index.html";
      if (!url.startsWith(origin) || !site.has(file)) {
        errors.push("UNEXPECTED_REQUEST");
        return route.abort();
      }
      return route.fulfill({
        contentType: mime[path.extname(file)],
        body: site.get(file),
      });
    });
    await page.goto(origin);
    if (result.game) {
      const routes = await checkRoutes(
        page,
        JSON.parse(site.get("rules.json")),
        result,
        observe,
      );
      if (errors.length) fail(6, "PAGE_ERRORS", { errors: errors.slice(0, 5) });
      return {
        base: "/scene/",
        routes,
        ...(result.game.progress
          ? { progress: { resume: true, restart: true } }
          : {}),
        decodedVoices: result.speech?.lines ?? 0,
        consoleErrors: 0,
      };
    }
    await page.waitForSelector("canvas[data-frame]");
    if (result.speech) {
      await page.tap("#voice");
      await page.waitForSelector("#voice:enabled");
      if ((await page.textContent("#voiceState")) !== "Voice ready")
        fail(6, "VOICE_DECODE_FAILED");
    }
    const observed = await page.evaluate(
      ({ probes, lines, branches }) => {
        const input = document.querySelector("#time");
        const frame = () =>
          JSON.parse(document.querySelector("canvas").dataset.frame);
        function seek(t) {
          input.value = t;
          input.dispatchEvent(new Event("input"));
        }
        const samples = probes.map((t) => {
          seek(t);
          return {
            frame: frame(),
            caption: document.querySelector("#caption").textContent,
          };
        });
        const routes = branches.map(({ from, label }) => {
          seek(lines.find((l) => l.audio === from).at);
          const button = Array.from(
            document.querySelectorAll("#choices button"),
          ).find((b) => b.textContent === label);
          if (!button) return null;
          button.click();
          return frame().audio;
        });
        seek(0);
        return {
          samples,
          routes,
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      },
      { probes: doc.probes, lines: doc.sequence.lines, branches: doc.branches },
    );
    for (const [i, s] of observed.samples.entries()) {
      if (
        !isDeepStrictEqual(s.frame, result.samples[i]) ||
        s.caption !== s.frame.subtitle
      )
        fail(6, "STUDIO_SAMPLE_MISMATCH", { pointer: "/probes/" + i });
    }
    for (const [i, dest] of observed.routes.entries())
      if (dest !== doc.branches[i].to)
        fail(6, "STUDIO_BRANCH_MISMATCH", { pointer: "/branches/" + i });
    if (observe) {
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 1280, height: 820 },
      ]) {
        await page.setViewportSize(viewport);
        for (const [checkpoint, at] of [
          ["start", 0],
          ["middle", doc.sequence.duration / 2],
          ["end", doc.sequence.duration],
        ]) {
          const state = await page.evaluate((t) => {
            const input = document.querySelector("#time");
            input.value = t;
            input.dispatchEvent(new Event("input"));
            return { seconds: Number(input.value) };
          }, at);
          await observe(page, checkpoint, state);
        }
      }
    }
    if (observed.overflow) fail(6, "PLAYER_OVERFLOW");
    if (errors.length) fail(6, "PAGE_ERRORS", { errors: errors.slice(0, 5) });
    return {
      base: "/scene/",
      samples: observed.samples.length,
      choices: observed.routes.length,
      decodedVoices: result.speech?.lines ?? 0,
      consoleErrors: 0,
    };
  } catch (e) {
    if (e.exit) throw e;
    fail(6, "BROWSER_CHECK_FAILED", { reason: e.name });
  } finally {
    await browser.close();
  }
}

async function checkRoutes(page, rules, result, observe) {
  await page.waitForSelector("body[data-state]");
  const game = gameRules(rules);
  if (result.speech) {
    const ok = await page.evaluate(
      async (ids) => {
        const ctx = new OfflineAudioContext(1, 1, 24000);
        for (const id of ids) {
          const res = await fetch("voice/" + id + ".wav", {
            redirect: "error",
          });
          const clip = await ctx.decodeAudioData(await res.arrayBuffer());
          if (!clip.duration) return false;
        }
        return true;
      },
      rules.states.map((s) => s.id),
    );
    if (!ok) fail(6, "VOICE_DECODE_FAILED");
  }
  async function compare(turn) {
    const actual = await page.evaluate(() => ({
      state: document.body.dataset.state,
      values: JSON.parse(document.body.dataset.values),
      outcome: document.body.dataset.outcome,
      title: document.querySelector("h2").textContent,
      meters: Array.from(
        document.querySelectorAll("#meters b"),
        (e) => e.textContent,
      ),
      message: document.querySelector("#message").textContent,
      actions: Array.from(
        document.querySelectorAll("nav button[data-action]"),
        (b) => b.dataset.action,
      ),
      overflow: document.documentElement.scrollWidth > innerWidth,
    }));
    const s = game.state(turn);
    if (
      !isDeepStrictEqual(actual, {
        ...turn,
        outcome: s.outcome,
        title: s.title,
        meters: rules.meters.map((m) => turn.values[m.id] + " / " + m.max),
        message: s.text,
        actions: game.options(turn).map((a) => a.id),
        overflow: false,
      })
    )
      fail(6, "GAME_STATE_MISMATCH", { expected: turn, actual });
  }
  if (rules.saveSlot) {
    // A shortest win starts with a real change, even if the first listed
    // action would loop back to the initial turn.
    const action = result.game.routes.win[0];
    await page.click('nav [data-action="' + action + '"]');
    const next = game.move(game.initial(), action);
    await compare(next);
    await page.reload();
    await page.waitForSelector("body[data-state]");
    await compare(next);
    await page.click("#reset");
    await page.reload();
    await page.waitForSelector("body[data-state]");
    await compare(game.initial());
  }
  const runs = [];
  const defaults = Object.entries(result.game.routes).map(
    ([outcome, actions]) => ({ outcome, actions }),
  );
  for (const { test, outcome, actions } of [
    ...defaults,
    ...(result.game.tests ?? []),
  ]) {
    for (const mode of ["keyboard", "touch"]) {
      if (observe && !test)
        await page.setViewportSize(
          mode === "keyboard"
            ? { width: 1280, height: 820 }
            : { width: 390, height: 844 },
        );
      const hotspots = [];
      let turn = game.initial();
      if (observe && runs.length < 2)
        await observe(page, "start", { mode, ...turn });
      await compare(turn);
      for (const action of actions) {
        const available = game.options(turn);
        const index = available.findIndex((a) => a.id === action);
        const marker = available[index]?.hotspot;
        if (mode === "touch" && marker) {
          const canvas = page.locator("canvas");
          await canvas.scrollIntoViewIfNeeded();
          const box = await canvas.boundingBox();
          const x = box.x + (box.width * marker.x) / 960,
            y = box.y + (box.height * marker.y) / 540;
          const hit = await page.evaluate(
            ([x, y]) => document.elementFromPoint(x, y)?.dataset.action,
            [x, y],
          );
          if (hit !== action) fail(6, "HOTSPOT_MISMATCH", { action, turn });
          await page.touchscreen.tap(x, y);
          hotspots.push(action);
        } else if (mode === "touch")
          await page.tap('nav [data-action="' + action + '"]');
        else await page.keyboard.press(String(index + 1));
        turn = game.move(turn, action);
        await compare(turn);
      }
      if (game.state(turn).outcome !== outcome) fail(6, "WRONG_ENDING");
      if (observe && !test && (outcome === "win" || outcome === "lose"))
        await observe(page, outcome, { mode, ...turn });
      if (outcome === "play") {
        if (mode === "touch") await page.tap("#reset");
        else {
          await page.focus("#reset");
          await page.keyboard.press("Enter");
        }
      } else if (mode === "touch") await page.tap("nav button");
      else await page.keyboard.press("Enter");
      await compare(game.initial());
      runs.push({
        ...(test ? { test } : {}),
        outcome,
        mode,
        ...(hotspots.length ? { hotspots } : {}),
        turns: actions.length,
        restart: true,
      });
    }
  }
  return runs;
}
