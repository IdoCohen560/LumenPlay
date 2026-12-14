import path from "node:path";
import { chromium } from "playwright";
import { defaultQuality, defaultMission } from "../adventure/mission.js";
import { encode, fail, hash, parse, requireValue } from "./common.mjs";
import { report } from "./profile.mjs";

// Only the fresh, trusted compiler output reaches this browser. Keep all
// measurement code out of the deployed runtime and its content hashes.
function instrument(source) {
  const begin = "const dt = Math.min(0.07, seconds);",
    end = "screen.draw();";
  requireValue(
    [begin, end, "update(dt);"].every(
      (text) => source.split(text).length === 2,
    ),
    "PROFILE_HOOK_MISSING",
  );
  return source
    .replace(begin, "const started=performance.now();" + begin)
    .replace("update(dt);", "update(dt);const updated=performance.now();")
    .replace(
      end,
      end +
        `
      if (window.recordDraw) {
        const now=performance.now();
        window.recordDraw({elapsedMs:seconds*1000,updateMs:updated-started,
          drawMs:now-updated,droppedMs:(seconds-dt)*1000,
          width:canvas.width,height:canvas.height,scale,shadows,
          scenery:backdrop?(backdrop.refreshed?"refresh":"reuse"):"direct"},
          now, stage, index, player.position.x, player.position.z, Boolean(music && audio.state==="running"));
      }`,
    );
}

// Runs in the intercepted browser copy only. Exclude automation waits between
// stops. A leg begins at the actual marker click and ends on the arrival draw.
function observeRoute({ home, routeMode }) {
  const trace = (window.trace = {
    samples: [],
    legs: [],
    start: performance.now(),
  });
  let x = home[0],
    z = home[1],
    active;
  if (routeMode)
    document.querySelector("#points").addEventListener(
      "click",
      (event) => {
        const marker = event.target.closest("button.next");
        if (!marker) return;
        active = {
          stop: Number(marker.dataset.stop),
          firstFrame: trace.samples.length,
          meters: 0,
          clicked: performance.now(),
        };
        trace.legs.push(active);
      },
      true,
    );
  window.recordDraw = (sample, now, stage, index, u, v, audio) => {
    const meters = Math.hypot(u - x, v - z);
    x = u;
    z = v;
    if (!routeMode) {
      if (
        stage === "play" &&
        now - sample.updateMs - sample.drawMs - trace.start >= 4000 &&
        trace.samples.length < 120
      )
        trace.samples.push(sample);
      return;
    }
    if (!active || trace.error) return;
    if (trace.samples.length >= 4096 || !audio) {
      trace.error = audio ? "PROFILE_FRAME_LIMIT" : "PROFILE_AUDIO_INACTIVE";
      return;
    }
    sample.leg = trace.legs.length - 1;
    sample.meters = meters;
    active.meters += meters;
    if (meters > 0) active.inputToDrawMs ??= now - active.clicked;
    trace.samples.push(sample);
    if (index > sample.leg || stage === "won") {
      active.lastFrame = trace.samples.length - 1;
      active.durationMs = now - active.clicked;
      delete active.clicked;
      active = undefined;
      trace.won = stage === "won";
    }
  };
}

async function runRoute(page, game, branch) {
  const route = (game.mission ?? defaultMission(game)).routes[branch];
  const stops = [...route.stops];
  if (route.finish === "home") stops.push(game.lights.length);
  await page.waitForFunction(
    () => performance.now() - window.trace.start >= 4000,
  );
  for (const [leg, stop] of stops.entries()) {
    const marker = page.locator("#points .next");
    if ((await marker.getAttribute("data-stop")) !== String(stop))
      fail(6, "PROFILE_ROUTE_MISMATCH", { leg });
    await marker.tap({ timeout: 10000 });
    await page
      .waitForFunction(
        (i) =>
          window.trace.error || window.trace.legs[i]?.lastFrame !== undefined,
        leg,
        { timeout: 15000, polling: 100 },
      )
      .catch(() => fail(6, "PROFILE_ROUTE_STALLED", { leg, stop }));
    const error = await page.evaluate(() => window.trace.error);
    if (error) fail(6, error, { leg, stop });
  }
  const { legs, won } = await page.evaluate(() => ({
    legs: window.trace.legs,
    won: window.trace.won,
  }));
  if (
    !won ||
    legs.length !== stops.length ||
    legs.some((s, i) => s.stop !== stops[i] || !(s.meters > 0)) ||
    (await page.locator("#won h2").textContent()) !== route.ending
  )
    fail(6, "PROFILE_ROUTE_MISMATCH");
  return { branch, finish: route.finish, won, legs };
}

export async function profileAdventure(
  root,
  site,
  state,
  response,
  baseline,
  workload = "island-idle",
  speech = false,
) {
  const routeMode = workload !== "island-idle",
    branch = workload === "island-route-2" ? 1 : 0;
  const origin = "https://lumen.invalid/profile/";
  const game = parse(state.files["adventure.json"], "adventure.json");
  const { quality = defaultQuality, ...scene } = game;
  const inputs = hash(encode({ ...state.files, "adventure.json": scene }));
  const browser = await chromium
    .launch({ args: ["--enable-unsafe-swiftshader"], timeout: 15000 })
    .catch(() => fail(5, "BROWSER_UNAVAILABLE"));
  try {
    const page = await browser.newPage({
      viewport: branch
        ? { width: 390, height: 844 }
        : { width: 960, height: 680 },
      hasTouch: routeMode,
      serviceWorkers: "block",
    });
    const errors = [];
    page.on("pageerror", () => errors.push("page"));
    const scripts = Object.keys(site).filter((k) => k.endsWith("/game.js"));
    requireValue(scripts.length === 1, "PROFILE_HOOK_MISSING");
    const player = instrument(site[scripts[0]].toString());
    await page.route("**/*", (route) => {
      const url = route.request().url(),
        key = url.slice(origin.length) || "index.html";
      if (!url.startsWith(origin) || !Object.hasOwn(site, key)) {
        errors.push("network");
        return route.abort();
      }
      return route.fulfill({
        body: key === scripts[0] ? player : site[key],
        contentType:
          {
            ".html": "text/html",
            ".css": "text/css",
            ".js": "text/javascript",
            ".json": "application/json",
          }[path.extname(key)] ?? "application/octet-stream",
      });
    });
    await page.goto(origin);
    await page.click("#begin");
    await page.click(branch ? "#reverse" : "#forward");
    await page.waitForSelector("#points .next:visible");
    await page.evaluate(observeRoute, { home: game.home, routeMode });
    let route;
    if (routeMode) route = await runRoute(page, game, branch);
    else
      await page.waitForFunction(
        () => window.trace.samples.length === 120,
        null,
        { timeout: 60000, polling: 100 },
      );
    if (errors.length) fail(6, "PAGE_ERRORS", { errors: errors.slice(0, 5) });
    const data = await page.evaluate(() => {
      const canvas = document.querySelector("canvas"),
        gl = canvas.getContext("webgl2");
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        samples: window.trace.samples,
        device: {
          userAgent: navigator.userAgent,
          width: innerWidth,
          height: innerHeight,
          pixelRatio: devicePixelRatio,
          backend: "webgl2",
          threads: navigator.hardwareConcurrency,
          renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null,
        },
        loadMs: performance.getEntriesByType("navigation")[0].loadEventEnd,
        antialiasActive: gl.getContextAttributes().antialias,
        gpuMs: null,
        memoryBytes: performance.memory?.usedJSHeapSize ?? null,
      };
    });
    const { samples } = data;
    const levels = samples.flatMap(({ width, height, scale, shadows }, i) => {
      const prev = samples[i - 1];
      return prev &&
        prev.width === width &&
        prev.height === height &&
        prev.scale === scale &&
        prev.shadows === shadows
        ? []
        : [{ frame: i, width, height, scale, shadows }];
    });
    const scenery = { direct: 0, refresh: 0, reuse: 0 };
    for (const sample of samples) scenery[sample.scenery]++;
    data.device.targetHz = quality.targetHz;
    if (speech) data.device.speech = true;
    return report(
      root,
      {
        ...data,
        workload,
        route,
        warmupMs: 4000,
        quality: { ...defaultQuality, ...quality },
        levels,
        scenery,
      },
      state,
      response,
      baseline,
      inputs,
    );
  } catch (e) {
    if (e.exit) throw e;
    fail(6, "BROWSER_CHECK_FAILED", { reason: e.name });
  } finally {
    await browser.close();
  }
}
