import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { navigation } from "../dist/navigation.js";
import { observer, behavior, actions, senses } from "../dist/behavior.js";
const config = () => JSON.parse(fs.readFileSync("recipes/nav.json"));
function solve(job, budget = 2) {
  let n = 0;
  while (job.state === "pending") {
    assert.ok(job.step(budget).work <= budget);
    assert.ok(++n < 5000);
  }
  return job.path();
}
test("AI01 seeded rectangular mesh routes agree with an independent flood fill", () => {
  let seed = 89;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let test = 0; test < 100; test++) {
    const rows = Array.from({ length: 12 }, () =>
      Array.from({ length: 15 }, () => (random() < 0.33 ? "#" : ".")).join(""),
    );
    const mesh = navigation(rows);
    const start = [1, 1],
      goal = [13, 10],
      seen = new Set(),
      queue = [start];
    for (const [x, y] of queue) {
      if (rows[y]?.[x] !== "." || seen.has(y * 15 + x)) continue;
      seen.add(y * 15 + x);
      queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    const job = mesh.search(start, goal);
    const path = solve(job);
    const exists = seen.has(163);
    assert.equal(job.state, exists ? "found" : "unreachable");
    if (!exists) {
      assert.deepEqual(path, []);
      continue;
    }
    assert.deepEqual(path.at(-1), goal);
    let [x, y] = start;
    for (const [u, v] of path) {
      while (x !== u || y !== v) {
        if (x !== u) x += Math.sign(u - x);
        else y += Math.sign(v - y);
        assert.equal(rows[y][x], ".");
      }
    }
  }
});
test("AI01 portal revisions, signal cancellation, moving gates and unreachable destinations", () => {
  const mesh = navigation(["..+..", "..#..", "..+.."]);
  assert.equal(mesh.faces.length, 4);
  const search = () => mesh.search([0, 1], [4, 1]);
  mesh.obstacles([[2, 2]]);
  const first = search();
  assert.ok(solve(first).some(([x, y]) => x === 2 && y === 0));
  const stale = search();
  stale.step(1);
  mesh.obstacles([[2, 0]]);
  for (const job of [first, stale]) {
    assert.equal(job.state, "cancelled");
    assert.deepEqual(job.path(), []);
  }
  assert.ok(solve(search()).some(([x, y]) => x === 2 && y === 2));
  const abort = new AbortController(),
    job = mesh.search([0, 1], [4, 1], abort.signal);
  abort.abort();
  assert.equal(job.step(1).status, "cancelled");
  mesh.obstacles([
    [2, 0],
    [2, 2],
  ]);
  const shut = search();
  solve(shut);
  assert.equal(shut.state, "unreachable");
  assert.throws(() => mesh.obstacles([[3, 0]]));
  assert.equal(mesh.visible([0, 0], [4, 0]), false);
  assert.equal(navigation([".#", ".."]).visible([0, 0], [1, 1]), false);
});
test("AI02 replay, sound memory, goal changes and decision limits", () => {
  const data = config();
  function replay() {
    const agent = observer(data);
    return data.frames.map((f) => agent.step(f));
  }
  const a = replay();
  assert.deepEqual(a, replay());
  assert.deepEqual(a[0].facts, ["heard", "remembered"]);
  assert.equal(a[2].cancelled, true);
  assert.equal(a[4].action, "pursue");
  assert.equal(a[4].interrupted, "investigate");
  assert.equal(a[8].interrupted, "pursue");
  assert.ok(a.some((s) => s.action === "return"));
  const limited = observer({ ...data, nodeBudget: 2 }).step(data.frames[0]);
  assert.ok(limited.limited);
  assert.deepEqual(limited.before, limited.position);
  assert.equal(limited.trace.length, 2);
  const slow = observer({ ...data, searchBudget: 1 });
  assert.equal(slow.step(data.frames[0]).route, "pending");
  assert.equal(slow.step(data.frames[2]).cancelled, true);
  data.tree.nodes.at(-1).key = "execute";
  assert.throws(
    () => behavior(data.tree, senses, actions),
    /UNKNOWN_OPERATION/,
  );
  data.tree.nodes[0].children = ["root"];
  assert.throws(() => behavior(data.tree, senses, actions), /INVALID_TREE/);
});
test("AI02 headless nav and static browser replay agree for all ticks", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-nav-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [
        "cli/lumen.mjs",
        "nav",
        "--file",
        "recipes/nav.json",
        "--project",
        dir,
        "--json",
        ...args,
      ]),
    ).result;
  const dry = run("--dry-run");
  assert.deepEqual(fs.readdirSync(dir), []);
  const report = run();
  assert.equal(dry.digest, report.digest);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 740, height: 780 } });
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== "https://fixture.test" || !/^\/[\w.-]+$/.test(u.pathname))
      return r.abort();
    return r.fulfill({
      path: path.join(dir, report.output, path.basename(u.pathname)),
    });
  });
  await page.goto("https://fixture.test/index.html");
  await page.waitForSelector("canvas[data-state]", { timeout: 5000 });
  const trace = await page.evaluate(() => {
    const s = document.querySelector("input");
    return Array.from({ length: +s.max + 1 }, (_, i) => {
      s.value = i;
      s.dispatchEvent(new Event("input"));
      return JSON.parse(document.querySelector("canvas").dataset.state);
    });
  });
  assert.deepEqual(trace, report.trace);
  await page.click("#prev");
  await page.click("#reset");
  await page.click('[data-node="pursue"]');
  await page.click("#visit");
  assert.equal(await page.inputValue("input"), "4");
  assert.deepEqual(
    await page
      .locator("[data-order]")
      .evaluateAll((nodes) =>
        nodes
          .sort((a, b) => a.dataset.order - b.dataset.order)
          .map((b) => b.dataset.node),
      ),
    report.trace[4].trace,
  );
  await page.selectOption("#rule", "wait");
  await page.click("#apply");
  assert.equal(await page.innerText("article h2"), "wait");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#save"),
  ]);
  fs.writeFileSync(
    path.join(dir, "nav.json"),
    fs.readFileSync(await download.path()),
  );
  const edited = JSON.parse(
    execFileSync(process.execPath, [
      "cli/lumen.mjs",
      "nav",
      "--project",
      dir,
      "--dry-run",
      "--json",
    ]),
  ).result;
  assert.deepEqual(
    edited.trace[4],
    JSON.parse(await page.locator("canvas").getAttribute("data-state")),
  );
  assert.notEqual(edited.digest, report.digest);
  await page.click("#reset");
  assert.deepEqual(
    JSON.parse(await page.locator("canvas").getAttribute("data-state")),
    report.trace[0],
  );
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({
      path: path.join(process.env.LUMEN_CAPTURE, "nav.png"),
    });
});
test("ED04 headless debugger refuses unknown nodes, cycles and excess evaluation", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-tree-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [mutate, code] of [
    [(d) => (d.tree.nodes[0].op = "script"), "INVALID_RECIPE"],
    [(d) => (d.tree.nodes.at(-1).key = "script"), "INVALID_NAV"],
    [(d) => (d.tree.nodes[0].children = ["root"]), "INVALID_NAV"],
    [(d) => (d.nodeBudget = 1), "DECISION_LIMIT"],
  ]) {
    const d = config();
    mutate(d);
    fs.writeFileSync(path.join(dir, "nav.json"), JSON.stringify(d));
    const r = spawnSync(
      process.execPath,
      ["cli/lumen.mjs", "nav", "--project", dir, "--json"],
      { timeout: 5000 },
    );
    assert.equal(r.status, 2);
    assert.equal(JSON.parse(r.stdout).diagnostics[0].code, code);
    assert.deepEqual(fs.readdirSync(dir), ["nav.json"]);
  }
});
