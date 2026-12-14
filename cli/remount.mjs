// Diagnose the trusted two-game fixture in fresh browser contexts. Keep heap
// contents in memory and return only totals for fixed V8 categories.

import fs from "node:fs";
import path from "node:path";
import { checkDesktopBrowser, desktopOptions } from "./device.mjs";
import { fail, hash, requireValue, safe, encode } from "./common.mjs";
import { embed } from "../release/embed.mjs";
import {
  checkpoints,
  calibrationMethod,
  displayMethod,
  memoryTrends,
  fixtureDigest,
  memoryBaseline,
  compareMemory,
} from "../release/memory.mjs";
import { serveFixture } from "../release/serve.mjs";

const categories = [
  "code",
  "object shape",
  "object",
  "closure",
  "array",
  "string",
  "native",
  "other",
];
// Count only exact native labels. Snapshot strings can contain private content.
// These are subsets of the native total, never deductions from a memory gate.
const nativeLabels = new Map([
  ["blink::NetworkResourcesData::ResourceData", "networkRecords"],
  ["PerformanceResourceTiming", "resourceTimings"],
  ["<iframe>", "iframeElements"],
]);
export function summarizeHeap(data) {
  const meta = data.snapshot?.meta;
  const fields = meta?.node_fields;
  const nodes = data.nodes;
  requireValue(
    Array.isArray(fields) &&
      fields.length >= 2 &&
      Array.isArray(nodes) &&
      nodes.length === fields.length * data.snapshot.node_count,
    "INVALID_HEAP_LAYOUT",
  );
  const name = fields.indexOf("name"),
    type = fields.indexOf("type"),
    size = fields.indexOf("self_size");
  const types = meta.node_types?.[type];
  requireValue(
    type >= 0 && size >= 0 && Array.isArray(types),
    "INVALID_HEAP_LAYOUT",
  );
  const nativeDetails = Object.fromEntries(
    Array.from(nativeLabels.values(), (k) => [k, { count: 0, bytes: 0 }]),
  );
  const totals = Object.fromEntries(categories.map((c) => [c, 0]));
  for (let i = 0; i < nodes.length; i += fields.length) {
    const key = types[nodes[i + type]],
      bytes = nodes[i + size];
    requireValue(
      typeof key === "string" && Number.isSafeInteger(bytes) && bytes >= 0,
      "INVALID_HEAP_NODE",
    );
    totals[categories.includes(key) ? key : "other"] += bytes;
    if (key === "native") {
      const label = data.strings?.[nodes[i + name]];
      requireValue(name >= 0 && typeof label === "string", "INVALID_HEAP_NODE");
      const tag = nativeLabels.get(label);
      if (tag) {
        nativeDetails[tag].count++;
        nativeDetails[tag].bytes += bytes;
      }
    }
  }
  return { totals, nativeDetails };
}
async function sizes(session) {
  const parts = [];
  let bytes = 0;
  function chunk({ chunk }) {
    bytes += Buffer.byteLength(chunk);
    if (bytes <= 32 * 1024 * 1024) parts.push(chunk);
  }
  session.on("HeapProfiler.addHeapSnapshotChunk", chunk);
  try {
    await session.send("HeapProfiler.takeHeapSnapshot", {
      reportProgress: false,
    });
    if (bytes > 32 * 1024 * 1024) fail(6, "HEAP_SNAPSHOT_LIMIT");
    return summarizeHeap(JSON.parse(parts.join("")));
  } finally {
    session.off("HeapProfiler.addHeapSnapshotChunk", chunk);
    parts.length = 0;
  }
}
// Only fixed expressions on the trusted loopback fixture. Reading the display
// via Playwright on every cycle changes the heap being measured.
async function evaluate(session, expression) {
  const { result, exceptionDetails } = await session.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
  });
  if (exceptionDetails) fail(6, "REMOUNT_FAILED");
  return result.value;
}
export async function watchDisplay(session) {
  await evaluate(
    session,
    `(() => {
   window.interrupted = document.hidden;
   const stop = () => { window.interrupted = true; };
   document.addEventListener("visibilitychange", stop);
   window.addEventListener("resize", stop);
 })()`,
  );
  let first;
  return async (cycle) => {
    const current = await evaluate(
      session,
      "document.hidden || window.interrupted ? null : [innerWidth, innerHeight, devicePixelRatio]",
    );
    first ??= current;
    requireValue(
      current && current.every((n, i) => n === first[i]),
      "INTERRUPTED_MEASUREMENT",
      { cycle },
    );
    return current;
  };
}
async function runBatch(session, cycle) {
  let timer;
  try {
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), 90000);
    });
    const response = await Promise.race([
      session.send("Runtime.evaluate", {
        expression:
          'document.querySelector("#batch").onclick().then(()=>document.querySelector("#progress").textContent)',
        awaitPromise: true,
        returnByValue: true,
      }),
      timeout,
    ]);
    if (!response) fail(6, "REMOUNT_TIMEOUT", { cycle });
    const { result, exceptionDetails } = response;
    if (exceptionDetails || typeof result.value !== "string")
      fail(6, "REMOUNT_FAILED", { cycle });
    // Synchronize removal events before reading the Playwright frame list.
    const { result: children } = await session.send("Runtime.evaluate", {
      expression: "window.frames.length",
      returnByValue: true,
    });
    if (children.value !== 0) fail(6, "REMOUNT_FAILED", { cycle });
    return result.value;
  } finally {
    clearTimeout(timer);
  }
}
export async function measureRemounts(
  browser,
  origin,
  profile,
  desktopChannel,
) {
  const page = await browser.newPage({
    viewport: desktopChannel ? null : { width: 1366, height: 768 },
    serviceWorkers: "block",
  });
  const samples = [],
    snapshots = [];
  let scriptErrors = 0,
    blockedRequests = 0;
  try {
    page.on("pageerror", () => scriptErrors++);
    await page.route("**/*", (r) => {
      if (
        r
          .request()
          .url()
          .startsWith(origin + "/games/")
      )
        return r.continue();
      blockedRequests++;
      return r.abort();
    });
    const session = await page.context().newCDPSession(page);
    await page.goto(origin + "/games/index.html");
    let display, readDisplay;
    if (desktopChannel) {
      checkDesktopBrowser(
        desktopChannel,
        await evaluate(session, "navigator.userAgent"),
      );
      readDisplay = await watchDisplay(session);
    }
    for (const cycle of checkpoints) {
      // Await the trusted host handler once. Repeated locator polling creates
      // observable heap growth even on a host without child frames.
      const progress = await runBatch(session, cycle);
      const frames = page.frames().length;
      if (
        scriptErrors ||
        blockedRequests ||
        frames !== 1 ||
        !progress.startsWith(cycle + " / 20 · Record")
      ) {
        const status = progress.includes("did not start muted")
          ? "audio"
          : progress.includes("did not become ready")
            ? "startup"
            : progress.includes("Interrupted")
              ? "interrupted"
              : progress.includes("game frame remained")
                ? "removal"
                : progress.startsWith(cycle + " / 20 · Record")
                  ? "record"
                  : "unexpected";
        fail(6, "REMOUNT_INCOMPLETE", {
          cycle,
          phase: profile ? "snapshot" : "counters",
          status,
          scriptErrors,
          blockedRequests,
          frames,
        });
      }
      if (readDisplay) display = await readDisplay(cycle);
      await session.send("HeapProfiler.collectGarbage");
      if (profile) {
        if (cycle === 0 || cycle === 20) snapshots.push(await sizes(session));
      } else {
        const { documents, nodes, jsEventListeners } = await session.send(
          "Memory.getDOMCounters",
        );
        const { usedSize, embedderHeapUsedSize } = await session.send(
          "Runtime.getHeapUsage",
        );
        samples.push({
          cycle,
          bytes: usedSize,
          documents,
          nodes,
          listeners: jsEventListeners,
          embedderHeapUsedSize,
        });
      }
    }
    if (!profile)
      return {
        samples,
        warnings: memoryTrends(samples),
        ...(display ? { display } : {}),
      };
    const [before, after] = snapshots.map((s) => s.totals);
    return {
      before,
      after,
      nativeDetails: {
        before: snapshots[0].nativeDetails,
        after: snapshots[1].nativeDetails,
      },
      delta: Object.fromEntries(
        categories.map((k) => [k, after[k] - before[k]]),
      ),
    };
  } finally {
    await page.close();
  }
}

export async function remount(channel) {
  requireValue(
    ["chromium", "chrome", "msedge"].includes(channel),
    "INVALID_BENCHMARK",
  );
  const files = await embed();
  const server = await serveFixture(files, true);
  let browser;
  try {
    try {
      const { chromium } = await import("playwright");
      browser = await chromium.launch(
        channel === "chromium" ? {} : { channel, chromiumSandbox: true },
      );
    } catch {
      fail(5, "BROWSER_UNAVAILABLE", { browser: channel });
    }
    const counters = await measureRemounts(browser, server.origin, false);
    const shallowBytes = await measureRemounts(browser, server.origin, true);
    return {
      channel,
      version: browser.version(),
      headless: true,
      deviceVerified: false,
      fixture: fixtureDigest(files),
      driver: "cdp-batch",
      ...counters,
      shallowBytes,
    };
  } catch (error) {
    if (error.exit) throw error;
    fail(6, "REMOUNT_FAILED");
  } finally {
    server.close();
    await browser?.close();
  }
}

export async function calibrate(channel, profile, dest, output) {
  const { chromium } = await import("playwright");
  const files = await embed();
  const fixture = fixtureDigest(files);
  const references = [],
    digests = [];
  function write(name, record) {
    const data = encode(record);
    fs.writeFileSync(safe(path.join(dest, name + ".json")), data, {
      flag: "wx",
      mode: 0o600,
    });
    return hash(data);
  }
  fs.mkdirSync(safe(dest), { mode: 0o700 });
  const server = await serveFixture(files, true);
  let identity, baseline, baselineHash;
  let run = 0;
  try {
    for (run = 1; run <= 4; run++) {
      const started = new Date().toISOString();
      const browser = await chromium
        .launch(
          profile
            ? desktopOptions(channel)
            : channel === "chromium"
              ? {}
              : { channel, chromiumSandbox: true },
        )
        .catch(() => fail(5, "BROWSER_UNAVAILABLE", { browser: channel, run }));
      let result;
      try {
        result = await measureRemounts(
          browser,
          server.origin,
          false,
          profile ? channel : null,
        );
      } finally {
        await browser.close();
      }
      const current = {
        driver: profile ? "cdp-display" : "cdp-batch",
        channel,
        version: browser.version(),
        fixture,
        headless: !profile,
        platform: process.platform,
        profile,
        display: result.display ?? [1366, 768, 1],
      };
      const digest = write(run === 4 ? "candidate" : "reference-" + run, {
        run,
        started,
        ...current,
        ...result,
      });
      identity ??= current;
      requireValue(encode(current) === encode(identity), "PROFILE_MISMATCH", {
        run,
      });
      if (run === 4) {
        const summary = {
          output,
          ...identity,
          baseline,
          baselineHash,
          candidateHash: digest,
          ...compareMemory(baseline, result.samples),
        };
        write("summary", summary);
        return summary;
      }
      references.push(result.samples);
      digests.push(digest);
      if (run === 3) {
        baseline = memoryBaseline(
          references,
          profile ? displayMethod : calibrationMethod,
        );
        baselineHash = write("baseline", {
          ...identity,
          ...baseline,
          referenceHashes: digests,
        });
      }
    }
  } catch (error) {
    if (error.exit) throw error;
    fail(6, "REMOUNT_FAILED", { run, output });
  } finally {
    server.close();
  }
}
