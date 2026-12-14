import { serveFixture } from "../release/serve.mjs";
import { chromium, firefox, webkit } from "playwright";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { analyzeRules } from "../cli/rules.mjs";
import { gameRules } from "../studio/rules.js";
import { studio } from "../cli/studio.mjs";

const doc = JSON.parse(fs.readFileSync("recipes/studio.json"));
const read = () => JSON.parse(fs.readFileSync("recipes/crossing.json"));
test("Turn rules search resource states and preserve independent routes", () => {
  const r = read();
  const report = analyzeRules(r, doc);
  assert.equal(report.reachable, 41);
  assert.equal(report.actions, 13);
  assert.equal(report.routes.win.length, 6);
  const game = gameRules(r);
  const start = game.initial();
  const walk = (actions) => actions.reduce(game.move, start);
  assert.equal(walk(report.routes.lose).state, "dusk");
  const alternate = walk([
    "current",
    "pass",
    "breeze",
    "tower",
    "detour",
    "land",
  ]);
  assert.equal(alternate.state, "home");
  assert.deepEqual(alternate.values, { fuel: 0, light: 3, time: 1 });
  assert.equal(walk(report.routes.win).values.time, 0);
  assert.deepEqual(start.values, { fuel: 4, light: 0, time: 6 });
  assert.throws(
    () => game.move(walk(["current", "river"]), "supply"),
    /UNAVAILABLE_ACTION/,
  );
  assert.throws(() => game.move(alternate, "land"), /UNAVAILABLE_ACTION/);
});
test("Rules reject traps, unreachable actions, invalid references, collisions and unbounded searches", () => {
  for (const [code, change] of [
    ["INVALID_ACTION", (r) => (r.actions[0].to = "ghost")],
    ["INVALID_STAGE_STATE", (r) => (r.states[0].positions[0].entity = "ghost")],
    ["INVALID_RECIPE", (r) => (r.states[0].script = "denied")],
    [
      "INVALID_ACTION",
      (r) => r.actions[0].change.push({ meter: "fuel", by: 1 }),
    ],
    ["DUPLICATE_ACTION", (r) => (r.actions[1].id = r.actions[0].id)],
    ["DEAD_END", (r) => (r.actions.at(-1).change[0].by = -5)],
    [
      "NO_WINNING_ROUTE",
      (r) => (r.states.find((s) => s.id === "home").outcome = "lose"),
    ],
    [
      "UNREACHABLE_RULE",
      (r) => (r.actions[0].when = [{ meter: "light", min: 2, max: 2 }]),
    ],
    [
      "TRAPPED_STATE",
      (r) => {
        r.actions.find((a) => a.id === "shore").to = "dusk";
        r.states.find((s) => s.id === "dusk").outcome = "play";
        r.actions.push({
          id: "loop",
          from: "dusk",
          to: "dusk",
          label: "Loop",
          when: [],
          change: [],
        });
      },
    ],
    [
      "RULE_STATE_LIMIT",
      (r) => {
        for (const m of ["gold", "silver"]) {
          r.meters.push({ id: m, label: m, initial: 0, max: 999 });
          r.actions.push({
            id: m,
            label: m,
            from: "lake",
            to: "lake",
            when: [],
            change: [{ meter: m, by: 1 }],
          });
        }
      },
    ],
  ]) {
    const r = read();
    change(r);
    assert.throws(() => analyzeRules(r, doc), new RegExp(code), code);
  }
});
test("Turn-based static export verifies keyboard, touch, both endings and restart without executing altered files", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-turns-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const args = {
    file: "recipes/studio.json",
    rules: "recipes/crossing.json",
    player: true,
  };
  const preview = studio(root, { ...args, "dry-run": true });
  assert.deepEqual(fs.readdirSync(root), []);
  const built = studio(root, { ...args, out: "site" });
  assert.deepEqual(built.game, preview.game);
  const check = () => studio(root, { ...args, build: "site" });
  const { verification } = await check();
  assert.deepEqual(
    verification.routes.map((r) => [r.outcome, r.mode, r.restart]),
    [
      ["lose", "keyboard", true],
      ["lose", "touch", true],
      ["win", "keyboard", true],
      ["win", "touch", true],
    ],
  );
  fs.appendFileSync(path.join(root, "site/studio/game.js"), "throw Error()");
  await assert.rejects(check(), /BUILD_MISMATCH/);
});
test("Saved routes detect a resource regression missed by both shortest paths", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-path-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const opts = {
    player: true,
    file: "recipes/studio.json",
    rules: "recipes/crossing.json",
  };
  const preview = (extra) =>
    studio(root, { ...opts, "dry-run": true, ...extra }).game;
  const routes = "recipes/crossing-routes.json";
  const saved = JSON.parse(fs.readFileSync(routes));
  const generated = preview({ cover: true });
  assert.deepEqual(generated.suite, saved);
  assert.deepEqual(preview({ routes }).coverage, generated.coverage);
  assert.equal(generated.coverage.actions, 13);
  assert.equal(generated.coverage.combinations, 18);
  assert.deepEqual(generated.coverage.uncovered, []);
  const r = read();
  r.actions
    .find((a) => a.id === "current")
    .change.push({ meter: "time", by: -1 });
  assert.deepEqual(analyzeRules(r, doc).routes, generated.routes);
  const rules = path.join(root, "changed.json");
  fs.writeFileSync(rules, JSON.stringify(r));
  assert.throws(
    () => studio(root, { ...opts, rules, routes, out: "site" }),
    (e) =>
      e.exit === 6 &&
      e.diagnostic.pointer === "/routes/3/steps/0" &&
      e.diagnostic.expected.values.time === 6 &&
      e.diagnostic.actual.values.time === 5,
  );
  assert.deepEqual(fs.readdirSync(root), ["changed.json"]);
  assert.throws(
    () => preview({ cover: true, routes }),
    /INVALID_ROUTE_OPTIONS/,
  );
  assert.throws(
    () => preview({ rules: undefined, routes }),
    /INVALID_ROUTE_OPTIONS/,
  );
  const custom = path.join(root, "custom.json");
  const using = (suite) => {
    fs.writeFileSync(custom, JSON.stringify(suite));
    return preview({ routes: custom });
  };
  const only = { ...saved, routes: saved.routes.slice(0, 1) };
  assert.equal(using(only).coverage.uncovered.length, 7);
  assert.throws(
    () => using({ ...only, routes: [...only.routes, ...only.routes] }),
    /DUPLICATE_ROUTE/,
  );
  assert.throws(() => using({ ...only, extra: true }), /INVALID_ROUTES/);
  only.routes[0].steps[0].action = "land";
  assert.throws(() => using(only), /ROUTE_ACTION_UNAVAILABLE/);
});

function conditional() {
  const rules = read();
  const land = rules.actions.find((a) => a.id === "land");
  land.branches = [{ to: "dusk", when: [{ meter: "fuel", min: 0, max: 0 }] }];
  return { rules, land };
}
test("Conditional moves use post-cost meters and generate checks for every destination", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-branch-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { rules } = conditional();
  const game = gameRules(rules);
  const walk = (...actions) => actions.reduce(game.move, game.initial());
  const harbor = walk("current", "pass", "breeze", "tower", "detour");
  assert.equal(harbor.values.fuel, 1);
  assert.equal(game.move(harbor, "land").state, "dusk");
  assert.equal(harbor.values.fuel, 1);
  assert.equal(
    walk("climb", "pass", "supply", "tower", "approach", "land").state,
    "home",
  );
  const file = path.join(root, "rules.json");
  fs.writeFileSync(file, JSON.stringify(rules));
  const args = {
    player: true,
    file: "recipes/studio.json",
    rules: file,
    cover: true,
  };
  const { game: report } = studio(root, { ...args, out: "site" });
  assert.equal(report.coverage.actions, 13);
  assert.equal(report.coverage.transitions, 14);
  assert.deepEqual(report.coverage.uncoveredTransitions, []);
  const landings = report.suite.routes.filter(
    (r) => r.steps.at(-1).action === "land",
  );
  assert.deepEqual(landings.map((r) => r.steps.at(-1).state).sort(), [
    "dusk",
    "home",
  ]);
  const routes = path.join(root, "paths.json");
  const partial = structuredClone(report.suite);
  partial.routes
    .find(
      (r) =>
        r.steps.at(-1).action === "land" && r.steps.at(-1).state === "dusk",
    )
    .steps.pop();
  fs.writeFileSync(routes, JSON.stringify(partial));
  assert.deepEqual(
    analyzeRules(rules, doc, { routes }).coverage.uncoveredTransitions,
    [{ action: "land", to: "dusk" }],
  );
  const { verification } = await studio(root, { ...args, build: "site" });
  for (const route of landings)
    assert.deepEqual(
      verification.routes
        .filter((r) => r.test === route.id)
        .map((r) => [r.mode, r.outcome]),
      ["keyboard", "touch"].map((m) => [m, route.steps.at(-1).outcome]),
    );
});
test("Conditional destinations reject broken references, ambiguity and unreachable branches and fallbacks", () => {
  for (const [code, change] of [
    ["INVALID_BRANCH", (b) => (b[0].to = "missing")],
    ["INVALID_BRANCH", (b) => (b[0].to = "home")],
    ["INVALID_BRANCH", (b) => (b[0].when[0].meter = "missing")],
    ["INVALID_BRANCH", (b) => (b[0].when[0].max = 7)],
    ["INVALID_BRANCH", (b) => b[0].when.push({ ...b[0].when[0] })],
    [
      "AMBIGUOUS_BRANCH",
      (b) => b.push({ to: "ridge", when: [{ meter: "time", min: 1, max: 1 }] }),
    ],
    [
      "UNREACHABLE_BRANCH",
      (b) => (b[0].when = [{ meter: "fuel", min: 5, max: 5 }]),
    ],
    ["UNREACHABLE_BRANCH", (b) => (b[0].when[0].max = 5)],
  ]) {
    const { rules, land } = conditional();
    change(land.branches);
    assert.throws(
      () => analyzeRules(rules, doc),
      (e) =>
        e.exit === 2 &&
        e.diagnostic.code === code &&
        e.diagnostic.pointer.startsWith("/actions/12/"),
      code,
    );
  }
});

test("UX03 opted-in turn exports verify reload, protect old slots and recover from invalid browser storage", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-progress-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "rules.json");
  const args = { player: true, file: "recipes/studio.json", rules: file };
  const { rules } = conditional();
  const build = (out) => {
    fs.writeFileSync(file, JSON.stringify(rules));
    return studio(root, { ...args, out });
  };
  assert.equal(build("plain").game.progress, undefined);
  assert.ok(!fs.existsSync(path.join(root, "plain/progress.json")));
  rules.saveSlot = "flight";
  const built = build("one");
  assert.equal(built.game.progress.slot, "flight");
  const verified = await studio(root, { ...args, build: "one" });
  assert.deepEqual(verified.verification.progress, {
    resume: true,
    restart: true,
  });
  rules.states[0].text = "Changed subtitle";
  assert.equal(
    build("caption").game.progress.digest,
    built.game.progress.digest,
  );
  // Use a gameplay change which leaves the start and all actions reachable.
  rules.meters[1].max = 4;
  assert.notEqual(
    build("two").game.progress.digest,
    built.game.progress.digest,
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  let dir = "one";
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const name =
      new URL(route.request().url()).pathname.split("/").slice(2).join("/") ||
      "index.html";
    const local = path.join(root, dir, name);
    if (!fs.existsSync(local)) return route.abort();
    return route.fulfill({ path: local });
  });
  async function open(state, url = "https://game.invalid/air/") {
    await page.goto(url);
    await page.waitForSelector('body[data-state="' + state + '"]');
  }
  const move = (id) => page.click('[data-action="' + id + '"]');
  await open("lake");
  await move("climb");
  await move("pass");
  await open("bend", "https://game.invalid/air/index.html?campaign=2");
  assert.deepEqual(
    await page.evaluate(() => JSON.parse(document.body.dataset.values)),
    { fuel: 1, light: 2, time: 4 },
  );
  dir = "caption";
  await open("bend");
  dir = "two";
  await open("lake");
  await move("current");
  dir = "one";
  await open("lake", "https://game.invalid/other/");
  await open("bend");
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(
      (k) => JSON.parse(localStorage[k]).sequence === 2,
    );
    const saved = JSON.parse(localStorage[key]);
    // All values are within range, but this combination cannot reach home.
    saved.data = ["home", 4, 0, 6];
    localStorage[key] = JSON.stringify(saved);
  });
  await open("ridge");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Full", "QuotaExceededError");
    };
  });
  await move("pass");
  assert.match(await page.textContent("#progress"), /could not be saved/i);
  await open("ridge");
  await page.click("#reset");
  await open("lake");
  for (const id of ["current", "pass", "breeze", "tower", "detour", "land"])
    await move(id);
  await open("dusk");
  assert.equal(await page.getAttribute("body", "data-outcome"), "lose");
  await page.click("nav button");
  await open("lake");
  const future = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(
      (k) => JSON.parse(localStorage[k]).sequence > 2,
    );
    const saved = JSON.parse(localStorage[key]);
    saved.version = 2;
    localStorage[key] = JSON.stringify(saved);
    return JSON.stringify(localStorage);
  });
  await open("lake");
  await move("climb");
  assert.match(await page.textContent("#progress"), /unavailable/i);
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), future);
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw Error("denied");
      },
    });
  });
  await open("lake");
  await move("current");
  assert.equal(await page.getAttribute("body", "data-state"), "ridge");
  assert.match(await page.textContent("#progress"), /unavailable/i);
  dir = "plain";
  await open("lake");
  assert.equal(await page.locator("#progress").count(), 0);
  assert.deepEqual(errors, []);
});

test("UX02 action hotspots validate positions only against simultaneously available choices", () => {
  const rules = read();
  rules.saveSlot = "map";
  const original = analyzeRules(rules, doc);
  const at = (id, x, y) =>
    (rules.actions.find((a) => a.id === id).hotspot = { x, y });
  at("climb", 80, 80);
  at("current", 240, 80);
  // Mutually exclusive destinations can occupy the same part of the image.
  at("approach", 880, 460);
  at("empty", 880, 460);
  const mapped = analyzeRules(rules, doc);
  assert.equal(mapped.hotspots, 4);
  assert.equal(mapped.progress.digest, original.progress.digest);
  assert.deepEqual(mapped.routes, original.routes);
  at("current", 239, 80);
  assert.throws(
    () => analyzeRules(rules, doc),
    (e) =>
      e.diagnostic.code === "HOTSPOT_OVERLAP" &&
      e.diagnostic.pointer === "/actions/1/hotspot" &&
      e.diagnostic.other === "climb",
  );
  for (const [x, y] of [
    [79, 120],
    [881, 100],
    [155, 79],
    [350, 461],
    [99.1, 100],
    ["20%", 110],
  ]) {
    at("current", x, y);
    assert.throws(() => analyzeRules(rules, doc), /INVALID_RECIPE/);
  }
});

test("UX02 replay taps scene hotspots and falls back to text actions on mixed routes", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-hotspots-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const rules = read();
  rules.actions[0].hotspot = { x: 420, y: 160 };
  rules.actions[1].hotspot = { x: 710, y: 350 };
  rules.actions[2].hotspot = { x: 880, y: 80 };
  rules.actions[12].hotspot = { x: 80, y: 460 };
  const file = path.join(root, "rules.json");
  fs.writeFileSync(file, JSON.stringify(rules));
  const args = {
    player: true,
    rules: file,
    file: "recipes/studio.json",
    cover: true,
  };
  const built = studio(root, { ...args, out: "site" });
  assert.equal(built.game.hotspots, 4);
  const { verification } = await studio(root, { ...args, build: "site" });
  const tapped = verification.routes
    .filter((r) => r.mode === "touch")
    .flatMap((r) => r.hotspots);
  assert.deepEqual([...new Set(tapped)].sort(), [
    "climb",
    "current",
    "land",
    "pass",
  ]);
  assert.ok(
    verification.routes.every((r) => r.mode !== "keyboard" || !r.hotspots),
  );
});

for (const engine of [
  chromium,
  firefox,
  ...(process.env.LUMEN_WEBKIT ? [webkit] : []),
])
  test(
    "UX02 scene hotspots track resize and retain keyboard and compact controls in " +
      engine.name(),
    async (t) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-map-"));
      t.after(() => fs.rmSync(root, { recursive: true, force: true }));
      const rules = read();
      rules.actions[0].hotspot = { x: 80, y: 80 };
      rules.actions[1].hotspot = { x: 240, y: 80 };
      const file = path.join(root, "rules.json");
      fs.writeFileSync(file, JSON.stringify(rules));
      studio(root, {
        player: true,
        rules: file,
        file: "recipes/studio.json",
        out: "site",
      });
      const out = path.join(root, "site"),
        site = {};
      for (const name of fs.readdirSync(out, { recursive: true })) {
        const asset = path.join(out, name);
        if (fs.statSync(asset).isFile()) site[name] = fs.readFileSync(asset);
      }
      const { origin, close } = await serveFixture(site);
      t.after(close);
      const browser = await engine.launch(
        engine === webkit && process.env.LUMEN_WEBKIT !== "1"
          ? { executablePath: process.env.LUMEN_WEBKIT }
          : {},
      );
      t.after(() => browser.close());
      const page = await browser.newPage({
        hasTouch: true,
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(origin + "/games/index.html");
      const ready = (id) =>
        page.waitForSelector('body[data-state="' + id + '"]');
      await ready("lake");
      const state = () =>
        page.locator("body").getAttribute("data-values").then(JSON.parse);
      for (const width of [320, 1366, 390, 280]) {
        await page.setViewportSize({ width, height: 844 });
        const canvas = page.locator("canvas");
        await canvas.scrollIntoViewIfNeeded();
        const rect = await canvas.boundingBox();
        assert.ok(
          rect.width <= width && rect.width >= Math.min(width - 32, 600),
        );
        const x = rect.x + rect.width / 12,
          y = rect.y + (rect.height * 80) / 540;
        const hit = await page.evaluate(
          ([x, y]) => document.elementFromPoint(x, y)?.dataset.action ?? null,
          [x, y],
        );
        if (width === 280) {
          assert.equal(hit, null);
          await page.tap('[data-action="climb"]');
        } else {
          assert.equal(hit, "climb", JSON.stringify({ width, rect }));
          if (width === 1366) await page.mouse.click(x, y);
          else await page.touchscreen.tap(x, y);
        }
        await ready("ridge");
        assert.equal((await state()).fuel, 2);
        await page.click("#reset");
        await ready("lake");
      }
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await page.locator("nav button").count(), 2);
      for (const action of rules.actions.slice(0, 2)) {
        const label = action.label.replace(/ +/g, " ");
        assert.equal(
          await page.getByRole("button", { name: label, exact: true }).count(),
          1,
        );
      }
      await page.keyboard.press("2");
      await ready("ridge");
      assert.equal((await state()).fuel, 4);
      assert.deepEqual(errors, []);
    },
  );
