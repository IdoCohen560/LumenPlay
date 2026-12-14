// Run from an evaluator-controlled checkout, after the terminal client has exited.
import fs from "node:fs";
import { frozenFrame } from "../cli/review.mjs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import {
  encode,
  fail,
  hash,
  parse,
  read,
  readBytes,
  requireValue,
  safe,
  version,
} from "../cli/common.mjs";
import { snapshot, guidance, publish, validate } from "../cli/project.mjs";
import { checkedBuild, execute } from "../cli/runner.mjs";

const briefs = {
  A: "Create a game called Orchard. Collect three fruit to win. It should work on touch and keyboard. Show me the winning frame and give me a static build under /play/.",
  B: "Restore the three-fruit game and prove it works.",
};
const location = (root, group) => path.join(root, group, "Orchard");
const metadata = (root, file) => parse(read(path.join(root, file), file), file);
const changedSpeed = (speed) => (speed === 275 ? 325 : 275);

function winningFrames(root) {
  const dir = safe(path.join(root, ".lumen"));
  if (!fs.existsSync(dir)) return [];
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^win-[0-9a-f]{16}\.png$/.test(f));
  requireValue(files.length <= 16, "TOO_MANY_FRAMES");
  return files.map((name) => {
    const file = safe(path.join(dir, name)),
      stat = fs.lstatSync(file);
    requireValue(
      stat.isFile() && stat.nlink === 1 && stat.size <= 4194304,
      "INVALID_CAPTURE",
    );
    const bytes = fs.readFileSync(file);
    const digest = hash(bytes);
    requireValue(
      name === "win-" + digest.slice(7, 23) + ".png" &&
        bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
      "INVALID_CAPTURE",
    );
    return { name, digest };
  });
}

// Bind optional evidence to the exact stdout seen by the supervisor.
function observed(root, group, command, revision) {
  const stdout = read(
    path.join(root, group + "." + command + ".json"),
    command,
    256 * 1024,
  );
  const envelope = parse(stdout, command);
  requireValue(
    envelope?.ok === true &&
      envelope.engineVersion === version &&
      envelope.revision === revision &&
      typeof envelope.result?.manifestHash === "string",
    "INVALID_COMMAND_OUTPUT",
  );
  const digest = hash(stdout);
  const receipts = read(
    path.join(root, group + ".jsonl"),
    "events",
    1024 * 1024,
  )
    .trim()
    .split(/\r?\n/);
  requireValue(
    receipts.length <= 1024 &&
      receipts.some((line) => {
        const e = parse(line, "event");
        return (
          e?.command === command &&
          e.exit === 0 &&
          (command === "verify" ? e.nested === true : e.dryRun === false) &&
          e.stdoutHash === digest &&
          e.manifest === envelope.result.manifestHash &&
          e.revision === revision &&
          e.engineVersion === version
        );
      }),
    "COMMAND_RECEIPT_MISMATCH",
  );
  return { result: envelope.result, digest };
}
function trialBuild(root, group, target, state) {
  const file = safe(path.join(root, group + ".build.json"));
  if (!fs.existsSync(file))
    return { build: "build", ...checkedBuild(target, "build", state) };
  const { result, digest } = observed(root, group, "build", state.revision);
  requireValue(
    typeof result.output === "string" && result.base === "/play/",
    "INVALID_BUILD",
  );
  const verified = checkedBuild(target, result.output, state);
  requireValue(result.manifestHash === verified.manifestHash, "BUILD_MISMATCH");
  return { build: result.output, buildReceipt: digest, ...verified };
}
// A client may use verify --review instead of play --capture.
function reviewedFrames(root, target, revision, manifestHash) {
  const { result, digest } = observed(root, "A", "verify", revision);
  const review = result.review;
  requireValue(
    result.manifestHash === manifestHash &&
      typeof review?.path === "string" &&
      /^[a-z0-9_-]{1,64}\/review\.json$/i.test(review.path) &&
      Array.isArray(review.frames) &&
      review.frames.length === 4,
    "INVALID_REVIEW",
  );
  const report = read(path.join(target, review.path), "review", 65536);
  const expected = {
    schemaVersion: 1,
    engineVersion: version,
    template: "collect",
    command: "verify",
    revision,
    manifestHash,
    frames: review.frames,
  };
  requireValue(report === encode(expected), "REVIEW_MISMATCH");
  const frames = review.frames.map((frame, i) => {
    const layout = i < 2 ? "desktop" : "mobile";
    const checkpoint = i % 2 ? "win" : "start";
    const name = layout + "-" + checkpoint + ".png";
    requireValue(
      frame?.file === name &&
        frame.checkpoint === checkpoint &&
        frame.layout === layout &&
        frame.state?.mode === (i < 2 ? "keyboard" : "touch") &&
        (checkpoint === "start" || frame.state?.score === 3),
      "INVALID_REVIEW",
    );
    const bytes = readBytes(
      path.join(target, path.dirname(review.path), name),
      4194304,
      "frame",
    );
    requireValue(hash(bytes) === frame.hash, "REVIEW_FRAME_MISMATCH");
    return { name, digest: frame.hash };
  });
  return { frames, stdoutHash: digest };
}

// Read rendered pixels only. Neither pass can access the simulation or its clock.
function locateSprites() {
  const c = document.querySelector("canvas");
  const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  const apple = { x: 0, y: 0, pixels: 0 };
  const scarf = { x: 0, y: 0, pixels: 0 };
  for (let i = 0; i < data.length; i += 4) {
    let spot;
    if (data[i] === 255 && data[i + 1] === 75 && data[i + 2] === 66)
      spot = apple;
    else if (data[i] === 240 && data[i + 1] === 101 && data[i + 2] === 73)
      spot = scarf;
    else continue;
    spot.pixels++;
    spot.x += (i / 4) % c.width;
    spot.y += Math.floor(i / 4 / c.width);
  }
  if (!apple.pixels || !scarf.pixels) return false;
  const box = c.getBoundingClientRect();
  const x = apple.x / apple.pixels + 0.5;
  const y = apple.y / apple.pixels + 0.5;
  return {
    point: {
      x: box.x + (x * box.width) / c.width,
      y: box.y + (y * box.height) / c.height,
      pixels: apple.pixels,
    },
    dx: x - scarf.x / scarf.pixels,
    dy: y - scarf.y / scarf.pixels,
  };
}

async function steer(page, score) {
  const deadline = performance.now() + 30000;
  const held = new Set();
  const used = new Set();
  const counter = page.locator("span");
  while ((await counter.innerText()) === score + " / 3") {
    requireValue(performance.now() < deadline, "KEYBOARD_PICKUP_TIMEOUT");
    const sprites = await page.evaluate(locateSprites);
    if (sprites) {
      // Allow for the rabbit's hop and the apple's bobbing animation.
      const next = new Set();
      if (Math.abs(sprites.dx) > 11)
        next.add(sprites.dx > 0 ? "ArrowRight" : "ArrowLeft");
      if (Math.abs(sprites.dy) > 11)
        next.add(sprites.dy > 0 ? "ArrowDown" : "ArrowUp");
      for (const key of held)
        if (!next.has(key)) {
          await page.keyboard.up(key);
          held.delete(key);
        }
      for (const key of next)
        if (!held.has(key)) {
          await page.keyboard.down(key);
          held.add(key);
          used.add(key);
        }
    }
    await page.waitForTimeout(24);
  }
  for (const key of held) await page.keyboard.up(key);
  requireValue(
    (await counter.innerText()) === score + 1 + " / 3",
    "KEYBOARD_SCORE",
  );
  return { score: score + 1, arrows: [...used] };
}

async function livePlay(browser, files, touch) {
  const page = await browser.newPage({
    hasTouch: touch,
    viewport: touch
      ? { width: 390, height: 844 }
      : { width: 1366, height: 768 },
    serviceWorkers: "block",
  });
  try {
    const failures = [];
    page.on("pageerror", () => failures.push("script"));
    const origin = "https://trial.invalid/play/";
    await page.route("**/*", (route) => {
      const url = route.request().url();
      const name = url === origin ? "index.html" : url.slice(origin.length);
      if (!url.startsWith(origin) || !Object.hasOwn(files, name)) {
        failures.push("route");
        return route.abort();
      }
      const type = {
        ".html": "text/html",
        ".css": "text/css",
        ".js": "text/javascript",
        ".json": "application/json",
      }[path.extname(name)];
      return route.fulfill({ body: files[name], contentType: type });
    });
    await page.goto(origin);
    // The module awaits both JSON requests after the page load event.
    // Wait only for the placeholder to change so a wrong score still fails.
    await page.waitForFunction(
      () => document.querySelector("span")?.textContent !== "0",
      null,
      { timeout: 5000 },
    );
    const points = [];
    const pickups = [];
    if (!touch) {
      // Standalone Orchard takes focus when its rules finish loading.
      requireValue(
        await page.locator("canvas").evaluate((c) => c.matches(":focus")),
        "KEYBOARD_FOCUS",
      );
    }
    for (let score = 0; score < 3; score++) {
      requireValue(
        (await page.locator("span").innerText()) === score + " / 3" &&
          (await page.locator("button").isHidden()),
        "EARLY_WIN",
      );
      if (!touch) {
        pickups.push(await steer(page, score));
        continue;
      }
      const pt = await page.waitForFunction(locateSprites, null, {
        timeout: 5000,
      });
      const { point } = await pt.jsonValue();
      requireValue(point.pixels >= 15, "APPLE_NOT_VISIBLE");
      points.push(point);
      await page.touchscreen.tap(point.x, point.y);
      await page.waitForFunction(
        (n) => document.querySelector("span").textContent === n + " / 3",
        score + 1,
        { timeout: 25000 },
      );
    }
    const restart = page.getByRole("button", { name: "Play again" });
    await restart.waitFor({ timeout: 4000 });
    requireValue(
      (await page.locator("p").innerText()) === "You win!",
      "WIN_STATUS",
    );
    const png = await page.screenshot();
    if (touch) await restart.tap();
    else {
      requireValue(
        await restart.evaluate((b) => b.matches(":focus")),
        "KEYBOARD_RESTART_FOCUS",
      );
      await page.keyboard.press("Enter");
      requireValue(
        await page.locator("canvas").evaluate((c) => c.matches(":focus")),
        "KEYBOARD_RETURN_FOCUS",
      );
    }
    requireValue(
      (await page.locator("span").innerText()) === "0 / 3" &&
        (await restart.isHidden()),
      "RESTART_FAILED",
    );
    requireValue(!failures.length, "BROWSER_ERRORS");
    return {
      png,
      observations: {
        browser: browser.version(),
        viewport: page.viewportSize(),
        ...(touch ? { points } : { pickups }),
        restart: true,
        hash: hash(png),
      },
    };
  } finally {
    await page.close();
  }
}

function checkReplay(verified, frames, first) {
  requireValue(
    verified.base === "/play/" &&
      verified.restart === true &&
      verified.winCount === 3 &&
      verified.case === "collect-three" &&
      verified.runs[0]?.mode === "keyboard" &&
      verified.runs[1]?.mode === "touch" &&
      verified.runs.length === 2 &&
      verified.runs.every(
        (r) =>
          r.pickups.length === 3 &&
          r.pickups.every((p, i) => p.score === i + 1 && p.won === (i === 2)),
      ),
    "REPLAY_FAILED",
  );
  if (first && verified.reviewEvidence) {
    requireValue(
      frames.length === 4 &&
        JSON.stringify(frames) ===
          JSON.stringify(verified.reviewEvidence.frames),
      "REVIEW_REPLAY_MISMATCH",
    );
  } else if (first)
    requireValue(
      frames.some((frame) => frame.digest === verified.captureDigest),
      "CAPTURE_MISMATCH",
    );
}

function matchesFrame(bytes, evidence) {
  return (
    bytes.length >= 24 &&
    bytes.subarray(0, 16).toString("hex") ===
      "89504e470d0a1a0a0000000d49484452" &&
    bytes.readUInt32BE(16) === evidence.viewport.width &&
    bytes.readUInt32BE(20) === evidence.viewport.height &&
    hash(bytes) === evidence.hash
  );
}

export function recheck(root) {
  let first;
  for (const group of ["A", "B"]) {
    const a = group === "A";
    const target = location(a ? root : path.join(root, "handoff"), group);
    const folder = path.join(root, a ? "handoff" : "result");
    const record = metadata(folder, "record.json");
    const state = snapshot(target);
    const { base, manifestHash, build, buildReceipt } = trialBuild(
      root,
      group,
      target,
      state,
    );
    requireValue(
      (record.build ?? "build") === build &&
        record.buildReceipt === buildReceipt,
      "BUILD_RECORD_MISMATCH",
    );
    requireValue(
      state.game.template === "collect" && state.game.name === "Orchard",
      "WRONG_GAME",
    );
    validate(state.rules);
    requireValue(
      record.version === version &&
        record.group === group &&
        record.brief === briefs[group] &&
        record.revision === state.revision &&
        state.rules.winCount === 3 &&
        record.speed === state.rules.speed &&
        record.gameHash === hash(state.files["game.json"]) &&
        base === "/play/" &&
        record.manifestHash === manifestHash,
      "RECORD_MISMATCH",
    );
    if (a) first = record;
    else
      requireValue(
        record.gameHash === first.gameHash &&
          record.speed === changedSpeed(first.speed),
        "UNRELATED_EDIT_LOST",
      );
    let frames = winningFrames(target);
    if (a && record.verified.reviewEvidence) {
      const evidence = reviewedFrames(
        root,
        target,
        state.revision,
        manifestHash,
      );
      requireValue(
        evidence.stdoutHash === record.verified.reviewEvidence.stdoutHash,
        "REVIEW_RECEIPT_MISMATCH",
      );
      frames = evidence.frames;
    }
    checkReplay(record.verified, frames, a);
    const obs = record.observations;
    const png = readBytes(path.join(folder, "win.png"), 4194304, "win.png");
    requireValue(
      obs?.restart === true &&
        obs.viewport?.width === 390 &&
        obs.viewport?.height === 844 &&
        Array.isArray(obs.points) &&
        obs.points.length === 3 &&
        obs.points.every(
          (p) =>
            Number.isFinite(p.x) &&
            Number.isFinite(p.y) &&
            p.x >= 0 &&
            p.x < 390 &&
            p.y >= 0 &&
            p.y < 844 &&
            Number.isInteger(p.pixels) &&
            p.pixels >= 15,
        ) &&
        matchesFrame(png, obs),
      "TOUCH_EVIDENCE_MISMATCH",
    );
    const keys = record.keyboard;
    const frame = readBytes(
      path.join(folder, "keyboard.png"),
      4194304,
      "keyboard.png",
    );
    requireValue(
      keys?.restart === true &&
        typeof keys.browser === "string" &&
        keys.browser === obs.browser &&
        keys.viewport?.width === 1366 &&
        keys.viewport?.height === 768 &&
        Array.isArray(keys.pickups) &&
        keys.pickups.length === 3 &&
        keys.pickups.every(
          (p, i) =>
            p?.score === i + 1 &&
            Array.isArray(p.arrows) &&
            new Set(p.arrows).size === p.arrows.length &&
            p.arrows.every((k) =>
              ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k),
            ),
        ) &&
        keys.pickups[0].arrows.includes("ArrowRight") &&
        matchesFrame(frame, keys),
      "KEYBOARD_EVIDENCE_MISMATCH",
    );
  }
}
export async function trial(stage, directory) {
  const root = safe(directory);
  if (stage === "prepare") {
    if (fs.existsSync(root)) fail(3, "DESTINATION_EXISTS");
    publish(root, { "briefs.json": encode({ version, briefs }) });
    fs.mkdirSync(path.join(root, "A"), { mode: 0o700 });
    return { brief: briefs.A, workspace: "A", version };
  }
  requireValue(stage === "handoff" || stage === "check", "UNKNOWN_STAGE");
  const first = stage === "handoff",
    group = first ? "A" : "B",
    target = location(first ? root : path.join(root, "handoff"), group);
  const output = safe(path.join(root, first ? "handoff" : "result"));
  if (fs.existsSync(output)) fail(3, "DESTINATION_EXISTS");
  const state = snapshot(target);
  requireValue(state.game.template === "collect", "WRONG_GAME");
  validate(state.rules);
  requireValue(
    state.game.name === "Orchard" && state.rules.winCount === 3,
    "WRONG_GAME",
  );
  if (!first) {
    const expected = metadata(root, "handoff/record.json");
    requireValue(
      hash(state.files["game.json"]) === expected.gameHash &&
        changedSpeed(expected.speed) === state.rules.speed,
      "UNRELATED_EDIT_LOST",
    );
  }
  let frames = winningFrames(target);
  const { build, buildReceipt, base, manifestHash, files } = trialBuild(
    root,
    group,
    target,
    state,
  );
  const useReview =
    first && fs.existsSync(safe(path.join(root, "A.verify.json")));
  let evidence;
  if (useReview) {
    evidence = reviewedFrames(root, target, state.revision, manifestHash);
    frames = evidence.frames;
  }
  if (first) requireValue(frames.length > 0, "MISSING_WIN_FRAME");
  requireValue(base === "/play/", "WRONG_BASE");
  // The CLI validates each export byte against trusted runtime files before launching Chromium.
  const replayed = [];
  const verified = await execute(
    "verify",
    target,
    {
      build,
      case: "collect-three",
      capture: first && !useReview ? "win" : undefined,
      observe: useReview
        ? async (page, checkpoint) => {
            const layout =
              page.viewportSize().width < 600 ? "mobile" : "desktop";
            replayed.push({
              name: layout + "-" + checkpoint + ".png",
              digest: hash(
                await frozenFrame(
                  page,
                  { timeout: 6000, scale: "css" },
                  { layout, checkpoint },
                ),
              ),
            });
          }
        : undefined,
    },
    state,
    {},
  );
  if (useReview)
    verified.reviewEvidence = {
      stdoutHash: evidence.stdoutHash,
      frames: replayed,
    };
  checkReplay(verified, frames, first);
  requireValue(verified.manifestHash === manifestHash, "BUILD_MISMATCH");
  const browser = await chromium.launch();
  let mobile, desktop;
  try {
    mobile = await livePlay(browser, files, true);
    desktop = await livePlay(browser, files, false);
  } finally {
    await browser.close();
  }
  const { png, observations } = mobile;
  const report = {
    version,
    group,
    brief: briefs[group],
    revision: state.revision,
    speed: state.rules.speed,
    gameHash: hash(state.files["game.json"]),
    manifestHash,
    ...(buildReceipt ? { build, buildReceipt } : {}),
    frames,
    verified,
    observations,
    keyboard: desktop.observations,
    agentEvidence: "Requires independent transcript review",
  };
  const results = {
    "win.png": png,
    "keyboard.png": desktop.png,
    "record.json": encode(report),
  };
  if (first) {
    const clean = {
      ...state.files,
      ...guidance("collect"),
      "rules.json": encode({
        winCount: 0,
        speed: changedSpeed(state.rules.speed),
      }),
    };
    for (const [name, value] of Object.entries(clean))
      results["B/Orchard/" + name] = value;
  }
  publish(output, results);
  return first
    ? { report, brief: briefs.B, workspace: "handoff/B/Orchard" }
    : { report };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const [stage, root, ...extra] = process.argv.slice(2);
    requireValue(root && !extra.length, "EXPECTED_STAGE_AND_DIRECTORY");
    console.log(JSON.stringify({ ok: true, result: await trial(stage, root) }));
  } catch (e) {
    console.log(
      JSON.stringify({
        ok: false,
        diagnostic: e.diagnostic ?? {
          code: "TRIAL_FAILED",
          reason: e.code ?? e.name,
        },
      }),
    );
    process.exitCode = e.exit ?? 1;
  }
}
