import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { timeline, transport } from "../dist/cinema.js";
const fixture = () => JSON.parse(fs.readFileSync("recipes/stage.json"));
test("AN04 AN05 deterministic speech, interpolated camera and lights, cut and marker boundaries", () => {
  const { sequence } = fixture();
  const movie = timeline(sequence);
  assert.deepEqual(movie.sample(0.55).face, [0, 0, 0]);
  assert.deepEqual(movie.sample(0.75).face, [0.45, 0, 0.65]);
  assert.deepEqual(movie.sample(1).face, [0.64, 0.9, 0]);
  assert.deepEqual(movie.sample(1.5).face, [0, 0, 0]);
  assert.equal(movie.sample(0.7).light, 2.5);
  assert.equal(movie.sample(0.7).pose, 0.15);
  assert.deepEqual(movie.sample(1.99).camera, sequence.shots[1].camera);
  assert.deepEqual(movie.sample(2).camera, sequence.shots[2].camera);
  assert.throws(() => movie.sample(NaN));
  const clock = { currentTime: 0 };
  const player = transport(clock, sequence, new Map());
  player.play();
  clock.currentTime = 0.75;
  assert.deepEqual(player.read().events, ["step"]);
  player.pause();
  clock.currentTime = 3;
  assert.equal(player.read().time, 0.75);
  player.seek(0.15);
  player.play();
  clock.currentTime = 4;
  assert.deepEqual(player.read().events, []);
  player.skip();
  assert.equal(player.read().subtitle, "");
  clock.currentTime = 5;
  assert.deepEqual(player.read().events, ["cut"]);
  player.skip();
  assert.equal(player.read().audio, null);
  assert.deepEqual(player.read().face, [0, 0, 0]);
  assert.deepEqual(player.read().events, []);
  player.seek(2);
  clock.currentTime = 6.3;
  assert.deepEqual(player.read().events, ["wave"]);
  player.restart();
  clock.currentTime = 7;
  assert.deepEqual(player.read().events, ["step"]);
  player.dispose();
  player.dispose();
  assert.throws(() => player.play());
  sequence.lines[0].phones[0].phone = "unknown";
  assert.throws(() => timeline(sequence));
});
test("AN02 AN03 AN04 AN05 PH05 stage export, audio clock seek, voiced waveform, physics and recovery", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-stage-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const speech = spawnSync("/usr/bin/ffmpeg", ["-filters"], {
    encoding: "utf8",
  }).stdout?.includes("flite");
  const run = (...extra) =>
    JSON.parse(
      execFileSync(process.execPath, [
        "cli/lumen.mjs",
        "stage",
        "--file",
        "recipes/stage.json",
        "--project",
        root,
        "--json",
        ...extra,
      ]),
    ).result;
  const dry = run("--dry-run");
  assert.deepEqual(fs.readdirSync(root), []);
  const report = run(...(speech ? ["--speech"] : []));
  assert.deepEqual(report, { ...dry, dryRun: false });
  assert.ok(report.contacts >= 300 && report.contactError < 0.0001);
  const dir = path.join(root, report.output);
  const clip = JSON.parse(fs.readFileSync(path.join(dir, "clip.json")));
  assert.ok(Math.abs(clip.root.at(-1)[0] - 1) < 1e-12);
  assert.deepEqual(clip.root.at(-1).slice(1), [0, 0]);
  assert.deepEqual(
    clip.tracks.map((t) => t.joint),
    ["head", "arm_l", "arm_r"],
  );
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 800, height: 660 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (
      u.origin !== "https://fixture.test" ||
      !/^\/demo\/(speech\/)?[\w.-]+$/.test(u.pathname)
    )
      return r.abort();
    return r.fulfill({ path: path.join(dir, u.pathname.slice(6)) });
  });
  await page.goto("https://fixture.test/demo/index.html");
  await page.waitForSelector("canvas[data-state]", { timeout: 10000 });
  if (speech) {
    const offline = await page.evaluate(async () => {
      const { transport } = await import("./cinema.js");
      const { sequence } = await (await fetch("./stage.json")).json();
      const rate = 24000,
        ctx = new OfflineAudioContext(1, rate * 3, rate);
      const voice = await ctx.decodeAudioData(
        await (await fetch("./speech/hello.wav")).arrayBuffer(),
      );
      const player = transport(ctx, sequence, new Map([["hello", voice]]));
      const first = ctx.suspend(0.75),
        second = ctx.suspend(0.85);
      player.play();
      const result = ctx.startRendering();
      await first;
      const before = player.read(),
        clock = ctx.currentTime;
      player.seek(0.96);
      await ctx.resume();
      await second;
      const after = player.read();
      player.skip();
      const skipped = player.read();
      await ctx.resume();
      const samples = (await result).getChannelData(0);
      const peak = (a, b) =>
        samples
          .slice(a * rate, b * rate)
          .reduce((v, s) => Math.max(v, Math.abs(s)), 0);
      return {
        clock,
        before,
        after,
        skipped,
        peaks: [
          peak(0, 0.38),
          peak(0.66, 0.74),
          peak(0.76, 0.83),
          peak(0.9, 1.4),
        ],
      };
    });
    t.diagnostic(JSON.stringify(offline));
    assert.equal(offline.before.time, offline.clock);
    assert.deepEqual(offline.before.face, [0.45, 0, 0.65]);
    assert.deepEqual(offline.after.face, [0.64, 0.9, 0]);
    assert.deepEqual(offline.skipped.face, [0, 0, 0]);
    const [lead, spoken, resumed, tail] = offline.peaks;
    assert.ok(lead === 0 && spoken > 0.01 && resumed > 0.01 && tail === 0);
  }
  const state = () =>
    page.locator("canvas").evaluate((el) => JSON.parse(el.dataset.state));
  const wait = async (name, value) =>
    page.waitForFunction(
      ([k, v]) =>
        JSON.parse(document.querySelector("canvas").dataset.state)[k] === v,
      [name, value],
      { timeout: 10000 },
    );
  await page.locator("input[type=range]").evaluate((el) => {
    el.value = "2.52";
    el.dispatchEvent(new Event("input"));
  });
  await wait("time", 2.52);
  assert.equal((await state()).audio, "follow");
  assert.deepEqual((await state()).face, [1, 0.05, 0.05]);
  if (process.env.LUMEN_CAPTURE)
    await page.screenshot({
      path: path.join(process.env.LUMEN_CAPTURE, "stage.png"),
    });
  await page.click("#skip");
  await wait("audio", null);
  await page.click("#fall");
  await wait("body", "simulating");
  await page.click("#recover");
  await wait("body", "animated");
  await page.check("input[type=checkbox]");
  await wait("cloth", "animated");
  await page.click("#play");
  await page.waitForFunction(
    () => JSON.parse(document.querySelector("canvas").dataset.state).time > 3.6,
  );
  assert.deepEqual((await state()).events, []);
  assert.deepEqual(errors, []);
});
