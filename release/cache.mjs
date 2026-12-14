// Release rehearsal for the two Orchard builds from the installed CLI.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import path from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { browserOptions } from "../cli/tools.mjs";
import { hash, readBytes } from "../cli/common.mjs";
import { checkSite } from "./kit.mjs";

const base = "/play/";
const assets = [
  "index.html",
  "game.js",
  "game.json",
  "rules.json",
  "style.css",
  "engine/index.js",
  "engine/world.js",
];
const names = [...assets, "engine/LICENSE", "lumen-build.json"];
const sequence = [0, 0, 1, 1, 0];

export function checkVisits({ engine, visits }) {
  assert.deepEqual(
    visits.map((v) => v.revision),
    sequence,
    engine,
  );
  for (const [i, { revision, text, requests }] of visits.entries()) {
    const label = engine + " visit " + (i + 1);
    assert.equal(text, revision ? "0 / 3" : "0 / 5", label + " stale game");
    assert.deepEqual(
      requests.map((r) => r.name).sort(),
      [...assets].sort(),
      label + " unexpected requests",
    );
    for (const { name, status, conditional } of requests) {
      if (!i || (name === "rules.json" && revision !== sequence[i - 1]))
        assert.equal(status, 200, label + " stale " + name);
      else
        assert.ok(
          status === 200 || (status === 304 && conditional),
          label + " invalid response",
        );
    }
    // WebKit can refetch JSON outright. Require proof of cache reuse on
    // unchanged resources without dictating which ones the browser stores.
    if (i)
      assert.ok(
        requests.some(
          (r) => r.status === 304 && r.conditional && r.name !== "rules.json",
        ),
        label + " no cache revalidation",
      );
  }
}
function load(dir, pin) {
  const site = Object.fromEntries(
    names.map((name) => [name, readBytes(path.join(dir, name), 1024 * 1024)]),
  );
  checkSite(site, base, pin);
  return site;
}

export async function rehearseCache(root, pins) {
  const sites = [
    load(path.join(root, "previous"), pins.previous),
    load(path.join(root, "build"), pins.build),
  ];
  assert.deepEqual(
    names.filter((name) => !sites[0][name].equals(sites[1][name])),
    ["rules.json", "lumen-build.json"],
  );
  const results = [];
  let current = sites[0],
    requests = [];
  const server = createServer((req, res) => {
    // Serve from the two checked in-memory maps only. Browser request routing
    // would disable the HTTP cache that this rehearsal needs to exercise.
    const name = req.url.slice(base.length);
    if (
      req.method !== "GET" ||
      req.headers.host !== "127.0.0.1:" + req.socket.localPort ||
      !req.url.startsWith(base) ||
      !Object.hasOwn(current, name)
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    const bytes = current[name];
    const tag = '"' + hash(bytes) + '"';
    const prior = req.headers["if-none-match"];
    const status = prior === tag ? 304 : 200;
    const mime =
      {
        ".html": "text/html",
        ".css": "text/css",
        ".js": "text/javascript",
        ".json": "application/json",
      }[path.extname(name)] ?? "text/plain";
    requests.push({ name, status, conditional: !!prior });
    res.writeHead(status, {
      "Content-Type": mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache",
      ETag: tag,
      "Content-Security-Policy":
        "default-src 'self'; object-src 'none'; base-uri 'none'",
    });
    res.end(status === 304 ? undefined : bytes);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const origin = "http://127.0.0.1:" + server.address().port;
    for (const engine of [chromium, firefox, webkit]) {
      const browser = await engine.launch(browserOptions(engine.name()));
      try {
        const page = await browser.newPage({ serviceWorkers: "block" });
        const errors = [],
          visits = [];
        page.on("pageerror", () => errors.push("script"));
        page.on("request", (r) => {
          if (!r.url().startsWith(origin + base)) errors.push("outside base");
        });
        for (const revision of sequence) {
          await page.goto("about:blank");
          current = sites[revision];
          requests = [];
          await page.goto(origin + base + "index.html");
          const counter = page.locator("header span");
          await counter.filter({ hasText: "/" }).waitFor({ timeout: 10000 });
          const text = await counter.innerText();
          assert.deepEqual(errors, []);
          visits.push({ revision, text, requests });
        }
        const report = {
          engine: engine.name(),
          version: browser.version(),
          visits,
        };
        checkVisits(report);
        results.push(report);
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
  return { base, pins, results };
}
