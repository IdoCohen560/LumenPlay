import { inspectMovement, checkMovement } from "./adventure-input.mjs";
import {
  defaultMission,
  defaultQuality,
  defaultControls,
  movementCodes,
} from "../adventure/mission.js";
import fs from "node:fs";
import path from "node:path";
import {
  read,
  parse,
  hash,
  encode,
  requireValue,
  fail,
  safe,
  atomic,
  privateDir,
} from "./common.mjs";
import { check, record, id, color, string, array } from "./recipe.mjs";
import { cook } from "./cook.mjs";
import { threeFiles } from "./model.mjs";
import { binary, decodedSize } from "./assets.mjs";
import { assetRegistry } from "../dist/assets.js";

const pos = array({ type: "number", minimum: -25, maximum: 25 }, 2, 2);
const light = record({ name: string(14), position: pos, color });
light.properties.prompt = id;
const mission = record({
  badge: string(14),
  subtitle: string(36),
  intro: string(180),
  start: string(26),
  home: string(16),
  objective: string(14),
  pause: string(32),
  progress: string(26),
  routes: array(
    record({
      label: string(24),
      stops: array({ type: "integer", minimum: 0, maximum: 7 }, 8, 1),
      finish: { enum: ["home", "last"] },
      ending: string(40),
    }),
    2,
    2,
  ),
});
export const adventureSchema = record({
  schemaVersion: { const: 1 },
  title: string(36),
  level: string(128, "^([a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\\.json$"),
  actor: id,
  world: id,
  idle: id,
  walk: id,
  run: id,
  music: id,
  pickup: id,
  greeting: id,
  home: pos,
  radius: { type: "number", minimum: 1, maximum: 25 },
  lights: array(light, 8, 2),
});
adventureSchema.properties.mission = mission;
adventureSchema.properties.saveSlot = id;
adventureSchema.properties.quality = record({
  targetHz: { enum: [30, 60, 120] },
  resolution: { enum: ["auto", "full", "reduced"] },
  shadows: { enum: ["auto", "on", "off"] },
});
adventureSchema.properties.quality.properties.antialias = {
  enum: [true, false],
};
adventureSchema.properties.quality.properties.cacheScenery = {
  enum: [true, false],
};
const keyList = array({ enum: movementCodes }, 2, 1);
adventureSchema.properties.controls = record({
  up: keyList,
  left: keyList,
  down: keyList,
  right: keyList,
  run: keyList,
  gamepad: { enum: ["off", "standard"] },
});
function validate(game) {
  check(adventureSchema, game, "");
  if (game.controls) {
    const assigned = new Map();
    for (const [action, keys] of Object.entries(game.controls)) {
      if (action === "gamepad") continue;
      for (const [i, key] of keys.entries()) {
        const pointer = "/controls/" + action + "/" + i;
        requireValue(!assigned.has(key), "DUPLICATE_CONTROL", {
          pointer,
          key,
          conflict: assigned.get(key),
        });
        assigned.set(key, pointer);
      }
    }
  }
  if (game.mission) {
    const routes = game.mission.routes;
    requireValue(
      routes[0].label.trim() !== routes[1].label.trim(),
      "DUPLICATE_ROUTE_LABEL",
      { pointer: "/mission/routes/1/label" },
    );
    for (const [i, route] of routes.entries()) {
      const seen = new Set();
      for (const [j, stop] of route.stops.entries()) {
        const pointer = "/mission/routes/" + i + "/stops/" + j;
        requireValue(stop < game.lights.length, "UNKNOWN_ROUTE_STOP", {
          pointer,
          stop,
        });
        requireValue(!seen.has(stop), "DUPLICATE_ROUTE_STOP", {
          pointer,
          stop,
        });
        seen.add(stop);
      }
    }
  }
  const points = [game.home, ...game.lights.map((l) => l.position)];
  requireValue(
    new Set(game.lights.map((l) => l.name)).size === game.lights.length,
    "DUPLICATE_LIGHT",
  );
  for (const [i, [x, z]] of points.entries()) {
    requireValue(
      Math.hypot(x, z) <= game.radius &&
        points.slice(0, i).every(([u, v]) => Math.hypot(x - u, z - v) >= 0.85),
      "INVALID_WAYPOINT",
    );
  }
}
function runtime() {
  const files = {};
  threeFiles(files);
  for (const name of [
    "boot.js",
    "game.js",
    "style.css",
    "mission.js",
    "controls.js",
    "scenery.js",
    "travel.js",
  ])
    files[name] = fs.readFileSync(
      new URL("../adventure/" + name, import.meta.url),
    );
  for (const name of [
    "render.js",
    "motion.js",
    "assets.js",
    "visibility.js",
    "world.js",
    "player.js",
  ])
    files[name] = fs.readFileSync(new URL("../dist/" + name, import.meta.url));
  const key = hash(
    JSON.stringify(Object.entries(files).map(([k, v]) => [k, hash(v)])),
  ).slice(7);
  return { files, key };
}
function write(dir, name, data, create) {
  const file = safe(path.join(dir, name));
  if (!fs.existsSync(file) && create) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data, { flag: "wx" });
  } else if (!binary(file, 16 * 1024 * 1024).equals(Buffer.from(data)))
    fail(6, "ADVENTURE_MISMATCH", { file: name });
}
function readContent(dir, manifest) {
  const registry = assetRegistry(manifest, 128 * 1024 * 1024);
  requireValue(registry.all.bytes <= 128 * 1024 * 1024, "PACK_LIMIT");
  const items = new Map();
  for (const a of registry.all.assets) {
    requireValue(
      a.path === a.sha256 + "-" + a.id + path.extname(a.path),
      "INVALID_BLOB_NAME",
    );
    const data = binary(path.join(dir, a.path), a.bytes);
    if (
      hash(data).slice(7) !== a.sha256 ||
      data.length !== a.bytes ||
      decodedSize(data, path.extname(a.path)) !== a.decodedBytes
    )
      fail(6, "ASSET_MISMATCH");
    items.set(a.id, { file: a.path, data });
  }
  return items;
}
function checkBindings(game, items) {
  function get(id, ext) {
    const item = items.get(id);
    requireValue(item?.file.endsWith(ext), "MISSING_ADVENTURE_ASSET", { id });
    return item.data;
  }
  const level = parse(get("level", ".json").toString(), "level");
  requireValue(
    level.startup.includes("cues") && game.actor !== game.world,
    "INVALID_LEVEL_BINDINGS",
  );
  const cues = parse(get("cues", ".json").toString(), "cues");
  get(game.music, ".wav");
  get(game.pickup, ".wav");
  requireValue(
    cues.tracks?.[game.music]?.loop &&
      cues.tracks?.[game.pickup] &&
      !cues.tracks[game.pickup].loop,
    "INVALID_TRACK_BINDING",
  );
  for (const [i, id] of [
    game.greeting,
    ...game.lights.map((l) => l.prompt),
  ].entries()) {
    if (!id) continue;
    const lines = cues.dialogue.filter((l) => l.id === id);
    requireValue(
      lines.length > 0,
      i === 0 ? "INVALID_GREETING" : "INVALID_WAYPOINT_PROMPT",
      { pointer: i === 0 ? "/greeting" : "/lights/" + (i - 1) + "/prompt", id },
    );
    for (const line of lines) if (line.audio) get(line.audio, ".wav");
  }

  for (const tier of ["near", "far"]) {
    for (const id of [game.actor, game.world]) {
      const data = get(id + "_" + tier, ".glb");
      const doc = JSON.parse(
        data.toString("utf8", 20, 20 + data.readUInt32LE(12)),
      );
      if (id === game.actor)
        for (const name of [game.idle, game.walk, game.run])
          requireValue(
            doc.animations?.some((c) => c.name === name),
            "MISSING_CLIP",
            { name },
          );
      else
        for (const {
          center: [x, y, z],
          size: [w, h, d],
        } of doc.scenes[0].extras.collisions) {
          if (y + h / 2 < 0.05) continue;
          for (const [px, pz] of [
            game.home,
            ...game.lights.map((l) => l.position),
          ])
            requireValue(
              Math.abs(px - x) > w / 2 + 0.18 ||
                Math.abs(pz - z) > d / 2 + 0.18,
              "BLOCKED_WAYPOINT",
            );
        }
    }
  }
  return cues;
}
export async function adventure(root, cmd, v) {
  requireValue(
    ["build", "verify", "activate"].includes(cmd),
    "EXPECTED_ADVENTURE_COMMAND",
  );
  const out = v.out ?? "adventure-build";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(out), "INVALID_OUTPUT");
  const dir = safe(path.join(root, out));
  const create = cmd === "build";
  requireValue(
    (create || (!v.file && !v.speech)) && (cmd === "activate" || !v.revision),
    "UNEXPECTED_OPTION",
  );
  const marker = safe(path.join(dir, ".lumen-adventure"));
  if (fs.existsSync(dir)) {
    if (!fs.existsSync(marker) || read(marker, "marker") !== "1")
      fail(3, "UNMANAGED_ADVENTURE");
  } else if (!create) fail(2, "MISSING_ADVENTURE");
  const { files, key } = runtime();
  const index = safe(path.join(dir, "index.html"));
  let release, revision, items, pack;
  if (create) {
    const file = safe(v.file ?? path.join(root, "adventure.json"));
    const game = parse(read(file, "adventure"), "adventure");
    validate(game);
    const work = privateDir(root);
    pack = cook(work, {
      file: path.join(path.dirname(file), game.level),
      out: "adventure-pack",
      speech: v.speech,
    });
    const source = path.join(work, pack.output);
    const manifest = parse(
      read(path.join(source, pack.revision + ".json"), "manifest", 262144),
      "manifest",
    );
    release = encode({ game, manifest, runtime: key });
    revision = hash(release).slice(7);
    items = readContent(source, manifest);
  } else {
    revision =
      cmd === "activate"
        ? v.revision
        : read(index, "index").match(/data-revision="([a-f0-9]{64})"/)?.[1];
    requireValue(/^[a-f0-9]{64}$/.test(revision), "INVALID_REVISION");
    release = read(path.join(dir, revision + ".json"), "release", 262144);
    if (hash(release).slice(7) !== revision) fail(6, "RELEASE_MISMATCH");
    const r = parse(release, "release");
    if (r.runtime !== key) fail(4, "UNREVIEWED_SOURCE");
    validate(r.game);
    items = readContent(dir, r.manifest);
  }
  const { game } = parse(release, "release");
  const cues = checkBindings(game, items);
  const progress = game.saveSlot
    ? {
        slot: game.saveSlot,
        digest: hash(
          JSON.stringify({
            home: game.home,
            radius: game.radius,
            positions: game.lights.map((l) => l.position),
            routes: (game.mission ?? defaultMission(game)).routes.map((r) => [
              r.stops,
              r.finish,
            ]),
            world: ["near", "far"].map(
              (tier) => items.get(game.world + "_" + tier).file,
            ),
          }),
        ),
      }
    : undefined;
  const html = fs
    .readFileSync(new URL("../adventure/index.html", import.meta.url), "utf8")
    .replaceAll("RUNTIME", key)
    .replace(
      "<body>",
      progress ? '<body data-progress="' + progress.digest + '">' : "<body>",
    )
    .replace("REVISION", revision)
    .replace("LENGTH", String(Buffer.byteLength(release)));
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir);
    fs.writeFileSync(marker, "1", { flag: "wx" });
  }
  const routes = new Map([
    ["index.html", html],
    [revision + ".json", release],
  ]);
  for (const [name, data] of Object.entries(files))
    routes.set(key + "/" + name, data);
  for (const { file, data } of items.values()) routes.set(file, data);
  for (const [name, data] of routes)
    if (name !== "index.html") write(dir, name, data, create);
  if (cmd !== "verify") {
    atomic(index, html);
    fs.chmodSync(index, 0o644);
  } else write(dir, "index.html", html, false);
  const result = {
    ...(progress ? { progress } : {}),
    controls: game.controls ?? defaultControls,
    mission: (game.mission ?? defaultMission(game)).routes,
    quality: { ...defaultQuality, ...game.quality },
    output: out,
    revision,
    compiled: pack?.compiled,
    assets: items.size,
  };
  if (cmd === "verify")
    Object.assign(
      result,
      await verify(routes, game, v.observe, cues, items, progress),
    );
  return result;
}
async function verify(routes, game, observe, cues, items, progress) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 800, height: 680 },
      locale: "en-US",
      serviceWorkers: "block",
      hasTouch: true,
    });
    page.setDefaultTimeout(24000);
    const errors = [];
    let checkingEmbed = false;
    page.on("pageerror", () => errors.push("page"));
    await page.route("**/*", (route) => {
      const prefix = "https://lumen.test/games/post/";
      const url = route.request().url();
      if (checkingEmbed && url === "https://lumen.test/check.html")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><style>body{margin:0;height:300vh}iframe{display:block;width:100%;height:90vh;border:0}</style><iframe title="Game" src="/games/post/"></iframe>',
        });
      const file = url.slice(prefix.length) || "index.html";
      if (!url.startsWith(prefix) || !routes.has(file)) {
        errors.push("network");
        return route.abort();
      }
      return route.fulfill({
        contentType:
          {
            ".html": "text/html",
            ".js": "text/javascript",
            ".css": "text/css",
            ".json": "application/json",
          }[path.extname(file)] ?? "application/octet-stream",
        body:
          checkingEmbed && file.endsWith("/game.js")
            ? inspectMovement(routes.get(file).toString())
            : routes.get(file),
      });
    });
    // Fingerprint the WAV bytes entering the actual Web Audio decoder.
    // Only the isolated verifier page gets these hooks.
    const usedLines = new Set([
      game.greeting,
      ...game.lights.map((l) => l.prompt),
    ]);
    const voices = new Set(
      cues.dialogue
        .filter((l) => l.audio && usedLines.has(l.id))
        .map((l) => hash(items.get(l.audio).data)),
    );
    await page.addInitScript(() => {
      if (window !== top) return;
      const buffers = new WeakMap();
      const decode = BaseAudioContext.prototype.decodeAudioData;
      BaseAudioContext.prototype.decodeAudioData = async function (bytes) {
        const digest = crypto.subtle.digest("SHA-256", bytes);
        const result = await decode.call(this, bytes);
        const hex = Array.from(new Uint8Array(await digest), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("");
        buffers.set(result, "sha256:" + hex);
        return result;
      };
      window.playedBuffers = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = start.apply(this, args);
        window.playedBuffers.push(buffers.get(this.buffer));
        return result;
      };
    });
    const mission = game.mission ?? defaultMission(game);
    const runs = [];
    function english(id) {
      const lines = cues.dialogue.filter((l) => l.id === id);
      return (
        lines.find((l) => l.locale === "en-US") ??
        lines.find((l) => l.locale.split("-")[0] === "en") ??
        lines[0]
      );
    }
    async function checkLine(selector, line) {
      const expected = line ? line.speaker + " · " + line.text : "";
      const narration = (
        await page.evaluate(() => window.playedBuffers.splice(0))
      ).filter((key) => voices.has(key));
      if (
        (await page.locator(selector).textContent()) !== expected ||
        (await page.locator(selector).isVisible()) !== !!line ||
        narration.length !== (line?.audio ? 1 : 0) ||
        (line?.audio && narration[0] !== hash(items.get(line.audio).data))
      )
        fail(6, "ADVENTURE_DIALOGUE_MISMATCH", { id: line?.id });
    }
    async function openChoice() {
      await page.goto("https://lumen.test/games/post/");
      await page.locator("#begin").tap();
      await page.waitForFunction(
        () =>
          window.playedBuffers.length > 0 ||
          document.querySelector("#mute").textContent === "No audio",
      );
      if (
        (await page.evaluate(() => window.playedBuffers[0])) !==
        hash(items.get(game.music).data)
      )
        fail(6, "ADVENTURE_AUDIO_FAILED");
      await checkLine("#line", english(game.greeting));
    }
    if (progress) progress.checked = [];
    for (const [branch, route] of mission.routes.entries()) {
      if (branch) await page.setViewportSize({ width: 390, height: 844 });
      await openChoice();
      if (progress && (await page.locator("#continue").isVisible()))
        fail(6, "UNCLEARED_DELIVERY", { branch });
      const button = page.locator(branch ? "#reverse" : "#forward");
      if ((await button.textContent()) !== route.label)
        fail(6, "ADVENTURE_ROUTE_LABEL");
      await button.tap();
      await page.locator("#pause").tap();
      await page.locator("#resume").tap();
      if (branch) await page.locator("#view").tap();
      const count = route.stops.length;
      if ((await page.locator("#total").textContent()) !== String(count))
        fail(6, "ADVENTURE_ROUTE_LENGTH");
      const state = { branch, label: route.label, finish: route.finish };
      const prompts = [];
      await observe?.(page, "start", state);
      // Even a one-stop delivery that ends at the light can resume before arrival.
      const completed = route.finish === "last" && count === 1 ? 0 : 1;
      async function reopen() {
        await page.locator("#pause").tap();
        const bonus = await page.locator("#bonus").textContent();
        await openChoice();
        const resume = page.locator("#continue");
        if (
          !(await resume.isVisible()) ||
          !(await resume.textContent()).includes(route.label)
        )
          fail(6, "MISSING_DELIVERY", { branch, completed });
        await resume.tap();
        const next = route.stops[completed] ?? game.lights.length;
        if (
          (await page.locator("#count").textContent()) !== String(completed) ||
          (await page.locator("#points .next").getAttribute("data-stop")) !==
            String(next) ||
          (await page.locator("#bonus").textContent()) !== bonus
        )
          fail(6, "DELIVERY_RESUME_FAILED", { branch, completed, next });
        progress.checked.push({
          branch,
          completed,
          next,
          bonus,
          cleared: false,
        });
      }
      if (progress && !completed) await reopen();
      for (const [i, id] of route.stops.entries()) {
        const prompt = english(game.lights[id].prompt);
        await checkLine("#prompt", prompt);
        if (prompt) prompts.push({ id: prompt.id, voiced: !!prompt.audio });
        const next = page.locator("#points .next");
        if (
          (await next.getAttribute("data-stop")) !== String(id) ||
          (await next.textContent()) !== String(i + 1) ||
          (await page.locator("#points button:visible").count()) !== count - i
        )
          fail(6, "ADVENTURE_OBJECTIVE_MISMATCH", { branch, index: i });
        if (route.finish === "last" && i === count - 1)
          await observe?.(page, "delivery", { ...state, count: i });
        await next.tap();
        await page.waitForFunction(
          (n) => Number(document.querySelector("#count").textContent) === n,
          i + 1,
        );
        if (progress && i + 1 === completed) await reopen();
      }
      if (route.finish === "home") {
        await checkLine("#prompt", undefined);
        await observe?.(page, "delivery", { ...state, count });
        await page.locator("#home").tap();
      }
      await page.locator("#won").waitFor();
      if ((await page.locator("#won h2").textContent()) !== route.ending)
        fail(6, "ADVENTURE_ENDING_MISMATCH", { branch });
      await observe?.(page, "win", { ...state, count });
      await page.locator("#again").tap();
      await page.locator("#begin").waitFor();
      if (progress) {
        await page.reload();
        await page.waitForSelector("#begin:enabled");
        if (!(await page.locator("#continue").evaluate((el) => el.hidden)))
          fail(6, "UNCLEARED_DELIVERY", { branch });
        progress.checked.at(-1).cleared = true;
      }
      runs.push({
        ...state,
        stops: route.stops,
        ending: route.ending,
        prompts,
      });
    }
    checkingEmbed = true;
    const bindings = game.controls ?? defaultControls;
    const embedding = await checkEmbed(page, bindings).catch((error) => {
      if (error.exit) throw error;
      fail(6, "EMBED_CHECK_FAILED", {
        reason: error.name === "TimeoutError" ? "timeout" : "browser",
        remedy:
          "Check WebGL 2 and audio availability, then verify that scrolling away suspends drawing and sound.",
      });
    });
    if (errors.length) fail(6, "ADVENTURE_PAGE_ERRORS");
    return {
      embedding,
      input: {
        keyboard: true,
        tab: true,
        remap: true,
        gamepad: bindings.gamepad === "standard" ? "simulated" : "disabled",
      },
      runs,
      play: {
        win: true,
        restart: true,
        deliveries: mission.routes[0].stops.length,
        routes: 2,
      },
    };
  } finally {
    await browser.close();
  }
}

// Observe real WebGL submissions and audio state only in the evaluator's iframe.
async function checkEmbed(page, bindings) {
  await page.addInitScript(() => {
    if (window === top) return;
    window.clears = 0;
    const gl = WebGL2RenderingContext.prototype;
    const clear = gl.clear;
    gl.clear = function (...args) {
      window.clears++;
      return clear.apply(this, args);
    };
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = function (...args) {
      window.soundContext = this;
      return resume.apply(this, args);
    };
  });
  await page.goto("https://lumen.test/check.html");
  const embedded = page.frameLocator("iframe");
  await embedded.locator("#begin").tap();
  await embedded.locator("#forward").tap();
  const running = async (prior) =>
    page.waitForFunction((n) => {
      const w = document.querySelector("iframe").contentWindow;
      return w.soundContext?.state === "running" && w.clears > n;
    }, prior);
  const stopped = async () => {
    await page.waitForFunction(
      () =>
        document.querySelector("iframe").contentWindow.soundContext?.state ===
        "suspended",
    );
    const [before, after] = await page.evaluate(async () => {
      const w = document.querySelector("iframe").contentWindow;
      const n = w.clears;
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
      return [n, w.clears];
    });
    if (before !== after) fail(6, "HIDDEN_GAME_RENDERING", { before, after });
    return after;
  };
  await running(0);
  await checkMovement(page, embedded, bindings);
  // Resume is asynchronous. Confirm a fresh rendered frame and live audio
  // before measuring the next transition to offscreen suspension.
  await running(
    await page.evaluate(
      () => document.querySelector("iframe").contentWindow.clears,
    ),
  );
  await page.evaluate(() => scrollTo(0, innerHeight * 2));
  const count = await stopped();
  await page.evaluate(() => scrollTo(0, 0));
  await running(count);
  await embedded.locator("#pause").tap();
  await stopped();
  await page.evaluate(() => scrollTo(0, innerHeight * 2));
  await stopped();
  await page.evaluate(() => scrollTo(0, 0));
  const paused = await stopped();
  await embedded.locator("#resume").tap();
  await running(paused);
  return {
    offscreen: true,
    audioSuspended: true,
    manualPausePreserved: true,
    resumed: true,
  };
}
