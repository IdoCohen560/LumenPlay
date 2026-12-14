import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { unzipSync } from "fflate";
import { apply, replay } from "../studio/document.js";
import { hash } from "../cli/common.mjs";
const initial = JSON.parse(fs.readFileSync("recipes/studio.json"));
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-studio-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  function run(...args) {
    const r = spawnSync(process.execPath, [
      "cli/lumen.mjs",
      "studio",
      "--project",
      dir,
      "--file",
      "recipes/studio.json",
      "--json",
      ...args,
    ]);
    const data = JSON.parse(r.stdout);
    assert.equal(data.ok, r.status === 0);
    return data;
  }
  return { dir, run };
}
test("Studio validates revisions, branches, transforms, overlapping dialogue and edit budgets before publishing", (t) => {
  const { dir, run } = fixture(t);
  const base = run("--dry-run").result.digest;
  assert.deepEqual(fs.readdirSync(dir), []);
  const file = path.join(dir, "edits.json");
  function submit(ops, revision = base) {
    fs.writeFileSync(file, JSON.stringify({ base: revision, ops }));
    return run("--changes", file);
  }
  assert.equal(submit([], "old").diagnostics[0].code, "STALE_PROJECT");
  for (const op of [
    { op: "branch", from: "wind", to: "missing", label: "Go" },
    { op: "transform", id: "voyager", matrix: [0, 0, 0, 0, 1, 1] },
    { op: "line", id: "extra", at: 2, duration: 1, text: "overlap" },
    { op: "key", at: 4, light: 1, camera: [0, 0, 0], pose: 0, cut: true },
    { op: "parent", id: "voyager", parent: "voyager" },
    { op: "place", asset: "balloon", id: "constructor", x: 0, y: 0 },
    { op: "remove", id: "voyager", script: true },
    { op: "script" },
  ])
    assert.equal(submit([op]).diagnostics[0].code, "INVALID_STUDIO_EDIT");
  assert.throws(() => replay(initial, Array(129).fill({})), /EDIT_LIMIT/);
  const child = apply(initial, { op: "parent", id: "voyager", parent: "pine" });
  const root = apply(child, { op: "parent", id: "voyager", parent: null });
  assert.equal(root.scene.entities.at(-1).parent, undefined);
  assert.ok(
    !apply(child, { op: "remove", id: "pine" }).scene.entities.some(
      (e) => e.id === "voyager",
    ),
  );
  assert.deepEqual(fs.readdirSync(dir), ["edits.json"]);
});
async function openStudio(t) {
  const { dir, run } = fixture(t);
  const out = run().result;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let zip;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const [, prefix, ...rest] = url.pathname.split("/");
    const file = rest.join("/");
    const type =
      file === "LICENSE"
        ? "text/plain"
        : {
            js: "text/javascript",
            html: "text/html",
            css: "text/css",
            json: "application/json",
            png: "image/png",
          }[file.split(".").at(-1)];
    if (
      url.origin !== "https://studio.test" ||
      !type ||
      !["draft", "site"].includes(prefix) ||
      (file !== "LICENSE" && !/^[-a-z0-9/]+\.[a-z]+$/i.test(file))
    ) {
      errors.push(url.href);
      return route.abort();
    }
    return route.fulfill({
      contentType: type,
      body:
        prefix === "draft"
          ? fs.readFileSync(path.join(dir, out.output, file))
          : Buffer.from(zip[file]),
    });
  });
  await page.goto("https://studio.test/draft/index.html");
  const el = (id) => page.locator("#" + id);
  await el("selected").getByText("voyager").waitFor();
  async function download(id) {
    const [d] = await Promise.all([
      page.waitForEvent("download"),
      el(id).click(),
    ]);
    return fs.readFileSync(await d.path());
  }
  return {
    page,
    dir,
    run,
    out,
    el,
    errors,
    download,
    setZip(value) {
      zip = value;
    },
  };
}
test("ED01 ED02 drag, transform, reparent, undo, cut, dialogue and nested ZIP player agree with CLI", async (t) => {
  const { page, dir, run, out, el, errors, download, setZip } =
    await openStudio(t);
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({
      path: path.join(process.env.LUMEN_CAPTURE, "studio.png"),
    });
  const canvas = page.locator(".screen canvas");
  await page
    .getByRole("button", { name: "crystal", exact: true })
    .dragTo(canvas);
  assert.equal(await el("selected").innerText(), "crystal_1");
  await el("x").fill("360");
  await el("angle").fill("30");
  await el("update").click();
  await el("parent").selectOption("voyager");
  await el("undo").click();
  assert.equal(await el("parent").inputValue(), "");
  await el("redo").click();
  assert.equal(await el("parent").inputValue(), "voyager");
  await el("shots").getByText("4s").click();
  await el("cx").fill("25");
  await el("pose").fill("0.5");
  await el("cut").check();
  await el("set").click();
  await el("talk").click();
  await el("label").fill("To the ridge");
  await el("branch").click();
  async function seek(t) {
    await el("time").evaluate((e, t) => {
      e.value = t;
      e.dispatchEvent(new Event("input"));
    }, t);
    return JSON.parse(await canvas.getAttribute("data-frame"));
  }
  await seek(6);
  await el("line").fill("end");
  await el("text").fill("Land here.");
  await el("write").click();
  const project = await download("save");
  fs.writeFileSync(path.join(dir, "edits.json"), await download("edits"));
  const replayed = run(
    "--changes",
    path.join(dir, "edits.json"),
    "--out",
    "copy",
  );
  assert.ok(replayed.ok, JSON.stringify(replayed.diagnostics));
  assert.equal(replayed.result.edits, 6);
  assert.equal(replayed.result.digest, hash(project));
  assert.equal(replayed.result.samples[3].camera[0], 0);
  assert.equal(replayed.result.samples[4].camera[0], 25);
  assert.equal(replayed.result.samples[6].subtitle, "Land here.");
  const entity = replayed.result.entities.at(-1);
  assert.equal(entity.parent, "voyager");
  assert.ok(Math.abs(entity.world[4] - 360) < 1e-6);
  await el("preview").click();
  async function compare() {
    for (const sample of replayed.result.samples)
      assert.deepEqual(await seek(sample.time), sample);
    await seek(0.95);
    await el("play").click();
    await page.getByText("To the ridge", { exact: true }).click();
    assert.equal(
      await el("caption").textContent(),
      "Follow the ridge to the west.",
    );
  }
  await compare();
  const zip = unzipSync(await download("zip"));
  setZip(zip);
  assert.deepEqual(Buffer.from(zip["project.json"]), project);
  assert.ok(!zip["studio/editor.js"] && !zip["studio/zip.js"]);
  await page.goto("https://studio.test/site/index.html");
  await compare();
  assert.deepEqual(errors, []);
});

test("ED05 browser and CLI review the same edits, keep provenance, reject stale imports and undo atomically", async (t) => {
  const { page, dir, run, el, errors, download, out } = await openStudio(t);
  await el("catalog").click();
  const templates = JSON.parse(
    spawnSync(process.execPath, ["cli/lumen.mjs", "templates", "--json"], {
      encoding: "utf8",
    }).stdout,
  ).result;
  assert.deepEqual(templates.map((t) => t.id).sort(), [
    "adventure",
    "collect",
    "platform",
    "prism",
    "studio",
    "turns",
  ]);
  assert.deepEqual(
    await el("starters").locator("code").allTextContents(),
    templates.map((t) => "node cli/lumen.mjs " + t.create + " --json"),
  );
  await el("catalog").click();
  const original = await download("save");
  const proposal = JSON.parse(fs.readFileSync("recipes/crossing-edits.json"));
  const file = path.join(dir, "proposed.json");
  function submit(data) {
    fs.writeFileSync(file, JSON.stringify(data));
    return run("--changes", file, "--dry-run");
  }
  async function upload(data) {
    await el("proposal").setInputFiles({
      name: "proposal.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        typeof data === "string" ? data : JSON.stringify(data),
      ),
    });
  }
  const example = submit(proposal).result;
  assert.equal(example.review.reportedCostUsdMicros, 0);
  assert.equal(example.review.diff[0].id, "beacon");
  assert.equal(example.revision, out.digest);
  await upload(proposal);
  await el("discard").click();
  assert.deepEqual(await download("save"), original);
  assert.ok(await el("undo").isDisabled());
  proposal.sources[0].author = "<img src=x>";
  proposal.sources[0].costUsdMicros = 12040;
  const terminal = submit(proposal).result;
  await upload(proposal);
  await el("accept").waitFor();
  assert.deepEqual(
    JSON.parse(await el("diff").textContent()).report,
    terminal.review,
  );
  assert.match(await el("summary").textContent(), /0.012040/);
  assert.equal(await el("summary").locator("img").count(), 0);
  assert.ok(await page.locator("header").evaluate((h) => h.inert));
  await el("accept").click();
  assert.equal(hash(await download("save")), terminal.digest);
  assert.deepEqual(JSON.parse(await download("edits")), proposal);
  await upload(proposal);
  await el("status")
    .getByText(/STALE_PROJECT/)
    .waitFor();
  assert.equal(
    await el("tree")
      .getByText(/beacon/)
      .count(),
    1,
  );
  await el("undo").click();
  assert.deepEqual(await download("save"), original);
  await el("redo").click();
  assert.equal(hash(await download("save")), terminal.digest);
  const next = {
    base: terminal.digest,
    ops: [{ op: "remove", id: "beacon" }],
    sources: [{ ...proposal.sources[0], count: 1, costUsdMicros: null }],
  };
  await upload(next);
  await el("accept").click();
  const combined = JSON.parse(await download("edits"));
  assert.equal(combined.sources[1].start, 2);
  const combinedReport = submit(combined).result;
  assert.equal(combinedReport.review.reportedCostUsdMicros, null);
  assert.equal(hash(await download("save")), combinedReport.digest);
  await el("undo").click();
  await el("undo").click();
  for (const [bad, code] of [
    ['{"base":1,"b\\u0061se":2}', "DUPLICATE_KEY"],
    ['{"__proto__":true}', "UNSAFE_KEY"],
    ["a".repeat(65537), "UNSAFE_FILE"],
    [
      { ...proposal, sources: [{ ...proposal.sources[0], costUsdMicros: -1 }] },
      "INVALID_COST",
    ],
    [
      { ...proposal, sources: [...proposal.sources, ...proposal.sources] },
      "INVALID_SOURCE",
    ],
  ]) {
    await upload(bad);
    await el("status").getByText(new RegExp(code)).waitFor();
    assert.ok(await el("undo").isDisabled());
    assert.equal(
      await el("tree")
        .getByText(/beacon/)
        .count(),
      0,
    );
  }
  assert.deepEqual(await download("save"), original);
  assert.deepEqual(errors, []);
});

test("Studio player exports an editor-free site, checks probes and refuses modified bytes and extra files", (t) => {
  const { run, dir } = fixture(t);
  const args = ["--player", "--changes", "recipes/crossing-edits.json"];
  assert.equal(run("--speech").diagnostics[0].code, "PLAYER_REQUIRED");
  const preview = run(...args, "--dry-run");
  assert.equal(preview.result.mode, "player");
  assert.deepEqual(fs.readdirSync(dir), []);
  const built = run(...args, "--out", "export").result;
  const site = path.join(dir, "export");
  assert.equal(built.digest, preview.result.digest);
  for (const name of [
    "studio/editor.js",
    "studio/zip.js",
    "studio/voice.js",
    "templates.json",
    "voice",
  ])
    assert.equal(fs.existsSync(path.join(site, name)), false);
  const verify = () => run(...args, "--build", "export");
  const checked = verify();
  assert.equal(checked.result.siteHash, built.siteHash);
  assert.deepEqual(checked.result.verification, {
    base: "/scene/",
    samples: 9,
    choices: 1,
    decodedVoices: 0,
    consoleErrors: 0,
  });
  fs.writeFileSync(path.join(site, "unwanted.txt"), "local");
  assert.equal(verify().diagnostics[0].code, "UNEXPECTED_BUILD_FILE");
  fs.unlinkSync(path.join(site, "unwanted.txt"));
  const player = path.join(site, "studio/player.js");
  const bytes = fs.readFileSync(player);
  bytes[0] ^= 1;
  fs.writeFileSync(player, bytes);
  assert.equal(verify().diagnostics[0].code, "BUILD_MISMATCH");
});
const flite = spawnSync(
  process.env.LUMEN_FFMPEG ?? "/usr/bin/ffmpeg",
  ["-filters"],
  { encoding: "utf8" },
).stdout?.includes(" flite ");
test(
  "Studio refuses long speech before publishing a partial player",
  { skip: !flite },
  (t) => {
    const { dir } = fixture(t);
    const doc = structuredClone(initial);
    doc.sequence.lines[0].duration = 0.05;
    const file = path.join(dir, "short.json");
    fs.writeFileSync(file, JSON.stringify(doc));
    const r = spawnSync(process.execPath, [
      "cli/lumen.mjs",
      "studio",
      "--project",
      dir,
      "--file",
      file,
      "--player",
      "--speech",
      "--json",
    ]);
    assert.equal(r.status, 2);
    const issue = JSON.parse(r.stdout).diagnostics[0];
    assert.equal(issue.code, "SPEECH_TOO_LONG");
    assert.equal(issue.pointer, "/sequence/lines/0/duration");
    assert.ok(issue.duration > issue.available);
    assert.deepEqual(fs.readdirSync(dir), ["short.json"]);
  },
);
test(
  "Studio speech playback follows choices, cancels old audio, mutes and survives missing clips",
  { skip: !flite },
  async (t) => {
    const { run, dir } = fixture(t);
    const args = [
      "--player",
      "--speech",
      "--changes",
      "recipes/crossing-edits.json",
    ];
    const preview = run(...args, "--dry-run");
    assert.equal(preview.result.speech.lines, 2);
    assert.deepEqual(fs.readdirSync(dir), []);
    const made = run(...args, "--out", "export");
    assert.ok(made.ok, JSON.stringify(made.diagnostics));
    const checked = run(...args, "--build", "export");
    assert.equal(checked.result.verification.decodedVoices, 2);
    const root = path.join(dir, "export");
    const files = new Map(
      fs
        .readdirSync(root, { recursive: true })
        .filter((n) => fs.statSync(path.join(root, n)).isFile())
        .map((n) => [n, fs.readFileSync(path.join(root, n))]),
    );
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const base = "https://scene.test/nested/";
    await page.route("**/*", (route) => {
      const url = route.request().url();
      const file = url.slice(base.length);
      if (!url.startsWith(base) || !files.has(file))
        return route.fulfill({ status: 404, body: "missing" });
      return route.fulfill({
        body: files.get(file),
        contentType: {
          ".js": "text/javascript",
          ".html": "text/html",
          ".css": "text/css",
          ".json": "application/json",
          ".wav": "audio/wav",
          ".png": "image/png",
        }[path.extname(file)],
      });
    });
    await page.addInitScript(() => {
      window.traces = [];
      const create = AudioContext.prototype.createBufferSource;
      AudioContext.prototype.createBufferSource = function () {
        const node = create.call(this);
        const start = node.start.bind(node),
          stop = node.stop.bind(node);
        node.start = (...args) => {
          const view = {
            duration: node.buffer.duration,
            offset: args[1],
            stopped: false,
          };
          window.traces.push(view);
          node.stop = () => {
            view.stopped = true;
            stop();
          };
          start(...args);
        };
        return node;
      };
    });
    await page.goto(base + "index.html");
    await page.tap("#voice");
    await page.getByText("Voice ready", { exact: true }).waitFor();
    const before = await page.locator("canvas").boundingBox();
    await page.tap("#play");
    await page.waitForSelector("#choices button");
    assert.deepEqual(await page.locator("canvas").boundingBox(), before);
    const traces = () => page.evaluate(() => window.traces);
    const scheduled = await traces();
    assert.equal(scheduled.length, 1);
    assert.ok(
      Math.abs(scheduled[0].duration - made.result.speech.cues[0].duration) <
        0.001,
    );
    assert.equal(await page.textContent("#caption"), "The wind has changed.");
    await page.tap("#choices button");
    assert.equal(
      await page.textContent("#caption"),
      "Follow the ridge to the west.",
    );
    const after = await traces();
    assert.equal(after.length, 2);
    assert.equal(after[0].stopped, true);
    assert.equal(after[1].offset, 0);
    await page.tap("#voice");
    assert.equal((await traces())[1].stopped, true);
    await page.tap("#play");
    await page.locator("#time").evaluate((e) => {
      e.value = 4.5;
      e.dispatchEvent(new Event("input"));
    });
    await page.tap("#voice");
    await page.getByText("Voice ready", { exact: true }).waitFor();
    await page.tap("#play");
    assert.equal((await traces()).at(-1).offset, 0.5);
    await page.tap("#play");
    assert.equal((await traces()).at(-1).stopped, true);
    files.delete("voice/wind.wav");
    await page.reload();
    await page.tap("#voice");
    await page
      .getByText("Some lines use captions only", { exact: true })
      .waitFor();
    await page.tap("#play");
    await page.waitForSelector("#choices button");
    assert.equal((await traces()).length, 0);
    await page.tap("#choices button");
    assert.equal((await traces()).length, 1);
    assert.deepEqual(errors, []);
  },
);
