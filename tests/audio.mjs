import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { synth } from "../cli/sound.mjs";
import { generate } from "../cli/generate.mjs";
import { assets } from "../cli/assets.mjs";

test("GEN04 provider opt-in, declared rights, locale plans and PCM evidence", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-voice-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const recipe = JSON.parse(fs.readFileSync("recipes/voices.json"));
  const file = path.join(dir, "recipe.json");
  const run = () => {
    fs.writeFileSync(file, JSON.stringify(recipe));
    return generate(dir, { file, speech: true });
  };
  recipe.voice.permission = "unknown";
  assert.throws(run, /INVALID_RECIPE/);
  recipe.voice.permission = "authorized";
  const original = recipe.dialogue[0].text;
  recipe.dialogue[0].text = "[[example]]";
  assert.throws(run, /VOICE_MARKUP/);
  recipe.dialogue[0].text = original;
  if (!fs.existsSync(process.env.LUMEN_ESPEAK ?? "/usr/bin/espeak-ng")) {
    assert.throws(run, /SPEECH_TOOL_MISSING/);
    t.diagnostic(
      "Tool absent, checked rejection only. Set LUMEN_ESPEAK for waveform checks.",
    );
    return;
  }
  const result = run();
  const pack = path.join(dir, result.output);
  const cues = JSON.parse(fs.readFileSync(path.join(pack, "cues.json")));
  const catalog = JSON.parse(fs.readFileSync(path.join(pack, "assets.json")));
  assert.equal(cues.dialogue[2].audio, null);
  const audio = cues.dialogue.slice(0, 2).map((line) => {
    const asset = catalog.assets.find((a) => a.id === line.audio);
    assert.equal(asset.origin, recipe.voice.source);
    assert.equal(asset.license, recipe.voice.license);
    const wav = fs.readFileSync(path.join(pack, asset.path));
    assert.equal(line.duration, (wav.length - 44) / 48000);
    let peak = 0;
    for (let i = 44; i < wav.length; i += 2)
      peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
    assert.ok(peak > 100 && peak < 32767);
    assert.equal(peak / 32767, line.peak);
    return wav;
  });
  assert.ok(!audio[0].equals(audio[1]));
  assert.equal(assets(pack, "pack", {}).written, result.assets.length);
  t.diagnostic(
    JSON.stringify(cues.dialogue.map((l) => [l.locale, l.duration, l.peak])),
  );
});

async function fixture(t, track) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const requests = [];
  await page.route("**/*", (r) => {
    const url = r.request().url();
    if (url === "https://test.invalid/")
      return r.fulfill({
        contentType: "text/html",
        body: "<button>Play</button>",
      });
    if (url === "https://test.invalid/audio.js")
      return r.fulfill({
        contentType: "text/javascript",
        body: fs.readFileSync("dist/audio.js"),
      });
    if (track && url === "https://test.invalid/score.wav") {
      const range = r.request().headers().range;
      requests.push(range);
      const start = Number(range?.match(/^bytes=(\d+)-/)?.[1] ?? 0);
      const end = Math.min(track.length, start + 262144);
      return r.fulfill({
        status: 206,
        headers: {
          "Accept-Ranges": "bytes",
          "Content-Range":
            "bytes " + start + "-" + (end - 1) + "/" + track.length,
        },
        contentType: "audio/wav",
        body: track.subarray(start, end),
      });
    }
    return r.abort();
  });
  await page.goto("https://test.invalid/");
  return { page, requests };
}
test("AU01 stream a 120 second score, arbitrate, duck, interrupt and resume", async (t) => {
  const track = synth({ notes: Array(120).fill(69), kind: "music", bpm: 60 });
  const { page, requests } = await fixture(t, track.wav);
  await page.click("button");
  const report = await page.evaluate(async () => {
    const { soundstage } = await import("./audio.js");
    const ctx = new AudioContext();
    await ctx.resume();
    const analyser = ctx.createAnalyser();
    analyser.connect(ctx.destination);
    const mix = soundstage(ctx, 2, analyser);
    const element = await mix.streamMusic("score.wav");
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // Each one-second note fades to silence at the beat. Observe a moving
    // stream across that boundary instead of sampling one wall-clock instant.
    const samples = new Float32Array(analyser.fftSize);
    async function signal() {
      const start = element.currentTime;
      const deadline = performance.now() + 2000;
      while (performance.now() < deadline) {
        await wait(25);
        if (element.paused || element.currentTime < start + 0.1) continue;
        analyser.getFloatTimeDomainData(samples);
        const peak = Math.max(...samples);
        if (peak > 0.01) return peak;
      }
      return 0;
    }
    const peak = await signal();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
    const effect = mix.play(buffer);
    mix.play(buffer, "effects", 1);
    const speech = mix.play(buffer, "speech");
    effect.stop();
    const rejected = mix.play(buffer, "effects", -1) === null;
    const active = mix.active;
    await wait(150);
    const duck = mix.duckLevel;
    speech.stop();
    await wait(150);
    const released = mix.duckLevel;
    mix.play(buffer, "speech");
    await wait(100);
    await ctx.suspend();
    for (let i = 0; i < 60 && !element.paused; i++) await wait(10);
    const paused = element.paused,
      remaining = mix.active;
    await mix.resume();
    const resumedPeak = await signal();
    const out = {
      duration: element.duration,
      streaming: element.currentTime > 0 && !element.paused,
      peak,
      resumedPeak,
      active,
      rejected,
      duck,
      released,
      paused,
      remaining,
      resumed: mix.duckLevel,
    };
    mix.dispose();
    mix.dispose();
    out.stopped = element.paused && mix.active === 0;
    await ctx.close();
    return out;
  });
  t.diagnostic(JSON.stringify({ ...report, ranges: requests.length }));
  assert.ok(requests.includes("bytes=0-"));
  assert.equal(report.duration, 120);
  assert.equal(report.streaming, true, "music should be playing after resume");
  assert.ok(report.peak > 0.01, "no signal during initial playback");
  assert.ok(report.resumedPeak > 0.01, "no signal after resume");
  assert.equal(report.rejected, true, "low priority effect should be rejected");
  assert.equal(report.stopped, true, "dispose should silence all voices");
  assert.equal(report.active, 2);
  assert.ok(report.duck < 0.3 && report.released > 0.99);
  assert.ok(report.paused && report.remaining === 1 && report.resumed > 0.99);
});
test("AU02 offline listener crosses rooms with attenuation, obstruction and reverb", async (t) => {
  const { page } = await fixture(t);
  const levels = await page.evaluate(async () => {
    const { room } = await import("./audio.js");
    const rate = 24000;
    const ctx = new OfflineAudioContext(2, rate * 2, rate);
    const ir = ctx.createBuffer(1, rate * 0.2, rate);
    ir.getChannelData(0)[rate * 0.12] = 0.5;
    const fx = room(ctx, ctx.destination, ir);
    const tone = ctx.createOscillator();
    tone.frequency.value = 3000;
    tone.connect(fx.input);
    tone.start();
    tone.stop(1.5);
    [
      [-1, 0, 0],
      [1, 0, 0],
      [4, 0, 0],
      [1, 1, 0],
      [1, 0, 0.8],
    ].forEach(([x, block, send], i) =>
      fx.move([0, 0, 0], [x, 0, 0], block, send, i * 0.3),
    );
    const out = await ctx.startRendering();
    fx.dispose();
    return [0.18, 0.48, 0.78, 1.08, 1.38, 1.53, 1.75].map((t) =>
      [0, 1].map((ch) => {
        const data = out.getChannelData(ch);
        let energy = 0;
        for (let i = 0; i < 1200; i++)
          energy += data[Math.round(t * rate) + i] ** 2;
        return Math.sqrt(energy / 1200);
      }),
    );
  });
  t.diagnostic(JSON.stringify(levels));
  const [right, left, far, blocked, wet, tail, silence] = levels;
  assert.ok(
    right[1] > 0.5 && right[0] < 0.01 && left[0] > 0.5 && left[1] < 0.01,
  );
  assert.ok(Math.abs(far[0] / left[0] - 0.25) < 0.001);
  assert.ok(blocked[0] < 0.05 * left[0] && blocked[0] > 0);
  assert.ok(wet[0] > left[0] && tail[0] > 0.1 && silence[0] < 0.001);
});
test("AU03 beat-aligned crossfade, seamless loops and seeded transient", async (t) => {
  const { page } = await fixture(t);
  const report = await page.evaluate(async () => {
    const { score, noiseBurst } = await import("./audio.js");
    const ctx = new OfflineAudioContext(1, 48000, 24000);
    function stem(hz) {
      const b = ctx.createBuffer(1, 12000, 24000);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++)
        d[i] = 0.45 * Math.sin((2 * Math.PI * i * hz) / 24000);
      return b;
    }
    const music = score(ctx, ctx.destination, 120);
    music.switchTo(stem(220), 0);
    const start = music.switchTo(stem(440), 0.73);
    const effect = (seed) => noiseBurst(ctx, seed).getChannelData(0);
    const a = effect(2),
      b = effect(2),
      c = effect(3);
    const out = (await ctx.startRendering()).getChannelData(0);
    const magnitude = (hz, t) => {
      let sum = 0;
      for (let i = t * 24000; i < t * 24000 + 2400; i++)
        sum += out[i] * Math.sin((i * hz * 2 * Math.PI) / 24000);
      return sum / 1200;
    };
    let peak = 0,
      jump = 0;
    for (let i = 1; i < out.length; i++) {
      peak = Math.max(peak, Math.abs(out[i]));
      jump = Math.max(jump, Math.abs(out[i] - out[i - 1]));
    }
    music.dispose();
    return {
      start,
      peak,
      jump,
      mix: [0.75, 1.2, 1.75].map((t) => [magnitude(220, t), magnitude(440, t)]),
      repeat: a.every((v, i) => v === b[i]),
      different: a.some((v, i) => v !== c[i]),
      bounded:
        a[0] === 0 && a.at(-1) === 0 && a.every((v) => Math.abs(v) <= 0.5),
    };
  });
  t.diagnostic(JSON.stringify(report));
  assert.equal(report.start, 1);
  assert.ok(report.peak <= 0.451 && report.jump < 0.055);
  const [before, mid, after] = report.mix;
  assert.ok(
    before[0] > 0.44 &&
      before[1] < 0.001 &&
      after[1] > 0.44 &&
      after[0] < 0.001,
  );
  assert.ok(mid.every((v) => Math.abs(v - 0.225) < 0.005));
  assert.ok(report.repeat && report.different && report.bounded);
});
test("AU02 AU03 CLI renders a staged stereo route, measures each beat and packs it", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-audio-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { execFileSync } = await import("node:child_process");
  const run = (...rest) =>
    JSON.parse(
      execFileSync(process.execPath, [
        "cli/lumen.mjs",
        "audio",
        "--file",
        "recipes/audio.json",
        "--project",
        dir,
        "--json",
        ...rest,
      ]),
    ).result;
  const preview = run("--dry-run");
  assert.deepEqual(fs.readdirSync(dir), []);
  const result = run();
  assert.equal(preview.digest, result.digest);
  assert.equal(result.duration, 4);
  assert.deepEqual(result.changes, [0, 2]);
  assert.equal(result.levels.length, 8);
  assert.ok(result.peak > 0 && result.peak < 1);
  const [right, left, far] = result.levels;
  assert.ok(
    right[0] < 0.001 &&
      right[1] > 0.1 &&
      left[1] < 0.001 &&
      left[0] > 0.1 &&
      far[0] < 0.06,
  );
  const pack = path.join(dir, result.output);
  const bytes = fs.readFileSync(path.join(pack, "mix.wav"));
  assert.equal(bytes.readUInt16LE(22), 2);
  assert.equal(bytes.length, 44 + 24000 * 4 * 4);
  assert.equal(assets(pack, "pack", {}).written, 1);
});
