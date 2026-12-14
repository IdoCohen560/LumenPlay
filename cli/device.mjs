import {
  blankRemount,
  manualFixture,
  fixtureDigest,
  desktopProfile,
  recheckCalibration,
} from "../release/memory.mjs";
export { desktopProfile };
import { browserOptions } from "./tools.mjs";
import { publish } from "./project.mjs";
import { matrix, profiles, exercises, traceFiles } from "../release/matrix.mjs";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import {
  safe,
  fail,
  requireValue,
  parse,
  read,
  encode,
  hash,
} from "./common.mjs";
import { embed } from "../release/embed.mjs";
import { readReports, summarizeTraces } from "../release/device-report.mjs";
import { serveFixture } from "../release/serve.mjs";
import { duration } from "../release/trace.js";
// Sample the CLI host outside the browser. Keep these counters out of the
// game and of the device gate, which also accepts manually captured traces.
function hostSample() {
  const cpus = os.cpus();
  let total = 0,
    idle = 0;
  for (const { times: t } of cpus) {
    total += t.user + t.nice + t.sys + t.irq + t.idle;
    idle += t.idle;
  }
  return {
    at: performance.now(),
    count: cpus.length,
    total,
    idle,
    load1m: process.platform === "win32" ? null : os.loadavg()[0],
  };
}
export function hostInterval(before, after) {
  const total = after.total - before.total;
  const idle = after.idle - before.idle;
  return {
    durationMs: Math.round(after.at - before.at),
    busyPercent:
      before.count === after.count && total > 0 && idle >= 0 && idle <= total
        ? Math.round(1000 * (1 - idle / total)) / 10
        : null,
    load1m: after.load1m,
  };
}
// A desktop run requires an explicit installed channel and an operator profile.
// Never accept command lines, executable locations or profile directories.
export function desktopOptions(browser) {
  return {
    channel: browser,
    headless: false,
    chromiumSandbox: true,
    ignoreDefaultArgs: [
      "--disable-backgrounding-occluded-windows",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
    ],
  };
}
export function checkDesktopBrowser(browser, ua) {
  requireValue(
    typeof ua === "string" &&
      !/Headless|Android|iPhone|iPad|iPod/i.test(ua) &&
      /Chrome\//.test(ua) &&
      (browser === "msedge"
        ? /Edg\//.test(ua)
        : browser === "chrome" && !/Edg\//.test(ua)),
    "WRONG_DESKTOP_BROWSER",
  );
}
// Wait outside the measurement. Never restart a run after sampling begins.
export async function settleViewport(page, expected, timeout = 10000) {
  const deadline = performance.now() + timeout;
  let previous, since, current;
  do {
    current = await page.evaluate(() =>
      document.hidden ? null : [innerWidth, innerHeight, devicePixelRatio],
    );
    const now = performance.now();
    if (!current || !previous || current.some((n, i) => n !== previous[i]))
      since = now;
    else if (
      now - since >= 750 &&
      (!expected || current.every((n, i) => n === expected[i]))
    )
      return current;
    previous = current;
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (performance.now() < deadline);
  fail(6, "UNSTABLE_VIEWPORT", {
    expected,
    current,
    remedy:
      "Keep the window visible at its original size and display scale. Preserve prior traces and use a new output directory.",
  });
}
export async function captureHost(page, run, desktop) {
  const first = hostSample();
  let last = first;
  const intervals = [];
  function sample() {
    const current = hostSample();
    intervals.push(hostInterval(last, current));
    last = current;
  }
  const timer = setInterval(sample, 15000);
  try {
    await page.click("form button");
    if (desktop)
      await page
        .locator("#fixture iframe, #save:enabled")
        .first()
        .scrollIntoViewIfNeeded({ timeout: 10000 });
    const { warmup, record } = duration(run);
    await page.waitForSelector("#save:enabled", {
      timeout: warmup + record + 70000,
    });
  } finally {
    clearInterval(timer);
  }
  sample();
  return {
    logicalCPUs: first.count,
    availableParallelism: os.availableParallelism(),
    intervals,
  };
}

export async function device(root, command, v, response) {
  if (["remount", "resilience", "graphics"].includes(command)) {
    requireValue(
      !["file", "project", "out", "pairs"].some((k) => Object.hasOwn(v, k)) &&
        (v.run === undefined ||
          (command !== "remount" && ["lab", "visible"].includes(v.run))),
      "UNEXPECTED_OPTION",
    );
    if (command !== "remount")
      return (await import("./resilience.mjs")).resilience(
        v.browser ?? "chromium",
        { graphics: command === "graphics", visible: v.run === "visible" },
      );
    return (await import("./remount.mjs")).remount(v.browser ?? "chromium");
  }
  requireValue(
    [
      "build",
      "touch",
      "measure",
      "desktop",
      "calibrate",
      "inspect",
      "prepare",
      "gate",
      "matrix",
    ].includes(command),
    "EXPECTED_DEVICE_COMMAND",
  );
  const { browser = "chromium", run = "smoke" } = v;
  const calibration = command === "calibrate";
  const desktop = command === "desktop" || (calibration && run === "desktop");
  const pairs = Number(v.pairs ?? (desktop && run === "full" ? 3 : 1));
  if (command !== "measure" && !desktop && !calibration)
    requireValue(
      !["browser", "run", "pairs"].some((k) => Object.hasOwn(v, k)),
      "UNEXPECTED_OPTION",
    );
  if (command === "inspect") {
    requireValue(v.file && !v.out, "EXPECTED_TRACE");
    return readReports([v.file]);
  }
  if (command === "gate" || command === "matrix") {
    requireValue(v.project && !v.file && !v.out, "EXPECTED_DEVICE_DIRECTORY");
    requireValue(
      fs.lstatSync(root, { throwIfNoEntry: false })?.isDirectory(),
      "INVALID_DIRECTORY",
    );
    if (command === "gate") {
      const files = traceFiles(root);
      requireValue(files.length, "MISSING_TRACES");
      response.result = await readReports(files, root);
      if (!response.result.readyForHardwareReview)
        fail(6, "DEVICE_GATE_FAILED", {
          remedy:
            "Check result.blockers and result.paired against the raw runs.",
        });
    } else {
      response.result = await matrix(root);
      if (!response.result.readyForReview)
        fail(6, "DEVICE_MATRIX_FAILED", {
          remedy: "Inspect result.results for each profile's missing evidence.",
        });
    }
    return response.result;
  }
  if (calibration && run === "recheck") {
    requireValue(
      v.project &&
        !["browser", "file", "out", "pairs"].some((k) => Object.hasOwn(v, k)),
      "EXPECTED_DEVICE_DIRECTORY",
    );
    return calibrationResult(response, await recheckCalibration(root));
  }
  const output =
    v.out ??
    {
      build: "device-site",
      touch: "touch-site",
      prepare: "device-results",
      measure: "device-samples",
      desktop: "desktop-samples",
      calibrate: "memory-samples",
    }[command];
  requireValue(
    (desktop || !v.file) && /^[a-z0-9_-]{1,64}$/i.test(output),
    "INVALID_OUTPUT",
  );
  const dest = safe(path.join(root, output));
  if (fs.existsSync(dest)) fail(3, "DESTINATION_EXISTS");
  if (command === "touch") {
    const entry = "touch.html";
    const files = [entry, "touch.js", "host.css"];
    publish(
      dest,
      Object.fromEntries(
        files.map((file) => [
          file,
          fs.readFileSync(new URL("../release/" + file, import.meta.url)),
        ]),
      ),
    );
    return {
      output,
      entry,
      target: "#target",
      report: "#report",
      deviceVerified: false,
    };
  }
  if (command === "prepare") {
    const review = encode({
      operator: "",
      browserBuild: "",
      osVersion: "",
      deviceModel: "",
      memoryEvidence: "",
      remount: blankRemount(),
      manualMemory: {
        fixture: await manualFixture(),
        references: Array.from({ length: 3 }, () => ({
          started: "",
          samples: blankRemount().samples,
        })),
        candidateStarted: "",
      },
      checks: Object.fromEntries(exercises.map((k) => [k, false])),
    });
    publish(
      dest,
      Object.fromEntries(
        profiles.map((slot) => [slot + "/review.json", review]),
      ),
    );
    return { output, profiles, exercises, deviceVerified: false };
  }
  if (command === "build") {
    const site = await embed(dest, { manual: true });
    return {
      output,
      entry: "games/device.html",
      manualFixture: fixtureDigest(site),
      host: "games/index.html",
      fixture: JSON.parse(site["fixture.json"]),
    };
  }
  if (calibration) {
    requireValue(
      !Object.hasOwn(v, "pairs") &&
        (desktop
          ? ["chrome", "msedge"].includes(browser)
          : (v.run ?? "lab") === "lab" &&
            ["chromium", "chrome", "msedge"].includes(browser)),
      "INVALID_BENCHMARK",
    );
    if (desktop) requireValue(v.file, "EXPECTED_DESKTOP_PROFILE");
    const profile = desktop
      ? desktopProfile(parse(read(v.file, "profile", 2048), "profile"))
      : null;
    const { calibrate } = await import("./remount.mjs");
    return calibrationResult(
      response,
      await calibrate(browser, profile, dest, output),
    );
  }
  requireValue(
    (desktop
      ? ["chrome", "msedge"]
      : ["chromium", "firefox", "webkit"]
    ).includes(browser) &&
      ["full", "smoke"].includes(run) &&
      Number.isInteger(pairs) &&
      pairs >= 1 &&
      pairs <= 3,
    "INVALID_BENCHMARK",
  );
  if (desktop) requireValue(v.file, "EXPECTED_DESKTOP_PROFILE");
  const profile = desktop
    ? desktopProfile(parse(read(v.file, "profile", 2048), "profile"))
    : null;
  const site = await embed(),
    fixture = JSON.parse(site["fixture.json"]);
  const engine = (await import("playwright"))[desktop ? "chromium" : browser];
  const server = await serveFixture(site, true);
  const begin = Date.now();
  let stage = "launch";
  let instance;
  try {
    try {
      instance = await engine.launch(
        desktop ? desktopOptions(browser) : browserOptions(browser),
      );
    } catch {
      fail(5, "BROWSER_UNAVAILABLE", { browser });
    }
    stage = "identify";
    let installed;
    if (desktop) {
      const session = await instance.newBrowserCDPSession();
      const { userAgent } = await session.send("Browser.getVersion");
      checkDesktopBrowser(browser, userAgent);
      const { gpu } = await session.send("SystemInfo.getInfo");
      installed = {
        channel: browser,
        version: instance.version(),
        graphics: {
          renderer: gpu.auxAttributes?.glRenderer ?? null,
          canvas: gpu.featureStatus?.canvas ?? null,
        },
      };
      await session.detach();
    }
    fs.mkdirSync(dest, { mode: 0o700 });
    if (desktop)
      fs.mkdirSync(safe(path.join(dest, "observations")), { mode: 0o700 });
    let viewport;
    const traces = [],
      requests = [];
    for (let i = 1; i <= pairs + 1; i++) {
      const meter = i <= pairs ? "on" : "off";
      stage = "load";
      const page = await instance.newPage({
        viewport: desktop ? null : { width: 1366, height: 900 },
        serviceWorkers: "block",
      });
      const problems = [];
      page.on("pageerror", () => problems.push("script"));
      page.on("request", (r) => {
        if (
          !r.url().startsWith(server.origin + "/") &&
          !r.url().startsWith("blob:")
        )
          problems.push("external");
      });
      await page.goto(server.origin + "/games/device.html");
      if (desktop) {
        checkDesktopBrowser(
          browser,
          await page.evaluate(() => navigator.userAgent),
        );
        await page.selectOption("[name=kind]", "desktop");
        for (const name of ["device", "power", "gpu", "refreshHz"])
          await page.fill("[name=" + name + "]", String(profile[name]));
      } else
        await page.fill(
          "[name=device]",
          process.platform +
            " " +
            process.arch +
            " · headless " +
            browser +
            " " +
            instance.version(),
        );
      await page.selectOption("[name=run]", run);
      await page.selectOption("[name=meter]", meter);
      for (const cache of ["cold", "warm"]) {
        await page.selectOption("[name=cache]", cache);
        stage = "viewport";
        viewport = await settleViewport(page, viewport);
        const from = server.requests.length;
        stage = "record";
        const host = await captureHost(page, run, desktop);
        stage = "download";
        const [file] = await Promise.all([
          page.waitForEvent("download"),
          page.click("#save"),
        ]);
        stage = "save";
        const bytes = read(await file.path(), "download", 12 * 1024 * 1024);
        const name = i + "-" + cache + "-" + meter + ".json";
        fs.writeFileSync(safe(path.join(dest, name)), bytes, { flag: "wx" });
        const observation = {
          name,
          host,
          requests: server.requests.slice(from),
        };
        if (desktop) {
          fs.writeFileSync(
            safe(path.join(dest, "observations", name)),
            encode({
              ...observation,
              installed,
              traceHash: hash(bytes),
              deviceVerified: false,
            }),
            { flag: "wx", mode: 0o600 },
          );
        }
        requireValue(!problems.length, "PAGE_ERRORS");
        const trace = parse(bytes, "trace");
        if (trace.interruptions.length)
          fail(2, "INTERRUPTED_MEASUREMENT", {
            name,
            output,
            reasons: trace.interruptions,
          });
        const actual = [...trace.profile.viewport, trace.profile.dpr];
        if (viewport.some((n, i) => actual[i] !== n))
          fail(6, "UNSTABLE_VIEWPORT", {
            name,
            output,
            expected: viewport,
            current: actual,
          });
        if (desktop) {
          const p = trace.profile;
          checkDesktopBrowser(browser, p.ua);
          requireValue(
            p.kind === "desktop" &&
              Object.keys(profile).every((k) => p[k] === profile[k]),
            "PROFILE_MISMATCH",
          );
        }
        traces.push(trace);
        requests.push(observation);
      }
      await page.close();
    }
    stage = "summarize";
    const summary = {
      output,
      elapsedSeconds: Math.round((Date.now() - begin) / 1000),
      requests,
      ...(desktop ? { installed } : {}),
      ...summarizeTraces(
        traces,
        fixture,
        desktop ? requests.map((o) => o.requests) : undefined,
      ),
    };
    fs.writeFileSync(safe(path.join(dest, "summary.json")), encode(summary), {
      flag: "wx",
    });
    return summary;
  } catch (error) {
    if (error.exit) throw error;
    fail(6, "DEVICE_RUN_FAILED", { reason: error.name, stage, output });
  } finally {
    server.close();
    await instance?.close();
  }
}

function calibrationResult(response, report) {
  response.result = report;
  if (report.blockers.length)
    fail(6, "MEMORY_CALIBRATION_FAILED", {
      remedy:
        "Review reference and candidate readings in the output directory. Preserve all warnings.",
    });
  return report;
}
