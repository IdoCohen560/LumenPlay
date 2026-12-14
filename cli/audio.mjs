import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { read, parse, safe, requireValue, encode, hash } from "./common.mjs";
import { record, array, check, integer, fraction, string } from "./recipe.mjs";
import { pcm, synth } from "./sound.mjs";
import { publish } from "./project.mjs";
const position = array(integer(-100, 100), 3, 3);
export const audioSchema = record({
  schemaVersion: { const: 1 },
  seed: integer(0, 4294967295),
  license: string(128),
  bpm: integer(60, 240),
  source: position,
  route: array(
    record({
      listener: position,
      obstruction: fraction,
      send: fraction,
      hit: fraction,
    }),
    32,
    1,
  ),
  stems: array(
    record({ beat: integer(0, 31), notes: array(integer(0, 108), 16, 1) }),
    8,
    1,
  ),
});
export async function audio(root, v) {
  const recipe = parse(
    read(v.file ?? path.join(root, "audio.json"), "audio"),
    "audio",
  );
  check(audioSchema, recipe, "");
  const output = v.out ?? "audio-mix";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  const { route, stems, bpm } = recipe;
  requireValue(
    stems[0].beat === 0 &&
      stems.every(
        (s, i) => s.beat < route.length && (!i || s.beat > stems[i - 1].beat),
      ),
    "INVALID_TRANSITIONS",
  );
  const files = new Map(
    stems.map(({ notes }, i) => [
      "/" + i + ".wav",
      synth({ kind: "music", notes, bpm }).wav,
    ]),
  );
  const browser = await chromium.launch();
  let result;
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    await page.route("**/*", (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== "https://mix.invalid") return r.abort();
      if (u.pathname === "/")
        return r.fulfill({ contentType: "text/html", body: "<!doctype html>" });
      if (u.pathname === "/audio.js")
        return r.fulfill({
          contentType: "text/javascript",
          body: fs.readFileSync(new URL("../dist/audio.js", import.meta.url)),
        });
      if (files.has(u.pathname))
        return r.fulfill({
          contentType: "audio/wav",
          body: files.get(u.pathname),
        });
      return r.abort();
    });
    await page.goto("https://mix.invalid/");
    result = await page.evaluate(
      async ({ route, stems, bpm, source, seed }) => {
        const { score, room, noiseBurst } = await import("./audio.js");
        const beat = 60 / bpm,
          rate = 24000,
          length = Math.round(route.length * rate * beat);
        const ctx = new OfflineAudioContext(2, length, rate);
        const impulse = ctx.createBuffer(1, rate * 0.25, rate);
        for (const [time, gain] of [
          [0.035, 0.3],
          [0.085, 0.2],
          [0.155, 0.12],
          [0.22, 0.06],
        ])
          impulse.getChannelData(0)[Math.round(time * rate)] = gain;
        const space = room(ctx, ctx.destination, impulse);
        const music = score(ctx, space.input, bpm);
        const changes = [];
        for (const [i, stem] of stems.entries()) {
          const buffer = await ctx.decodeAudioData(
            await (await fetch("/" + i + ".wav")).arrayBuffer(),
          );
          changes.push(music.switchTo(buffer, stem.beat * beat));
        }
        for (const [i, step] of route.entries()) {
          space.move(
            source,
            step.listener,
            step.obstruction,
            step.send,
            i * beat,
          );
          if (step.hit) {
            const noise = ctx.createBufferSource(),
              gain = ctx.createGain();
            gain.gain.value = step.hit * 0.5;
            noise.buffer = noiseBurst(ctx, (seed + i) >>> 0);
            noise.connect(gain).connect(space.input);
            noise.start(i * beat);
          }
        }
        const rendered = await ctx.startRendering();
        music.dispose();
        space.dispose();
        const samples = new Float32Array(length * 2);
        const levels = route.map((_, i) =>
          [0, 1].map((channel) => {
            const data = rendered.getChannelData(channel);
            const start = Math.round(i * beat * rate),
              end = Math.round((i + 1) * beat * rate);
            let sum = 0;
            for (let j = start; j < end; j++) {
              const value = data[j] * Math.min(1, (length - 1 - j) / 128);
              samples[2 * j + channel] = value;
              sum += value * value;
            }
            return Math.sqrt(sum / (end - start));
          }),
        );
        const bytes = new Uint8Array(samples.buffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i += 16384)
          binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
        return { data: btoa(binary), levels, changes };
      },
      recipe,
    );
  } finally {
    await browser.close();
  }
  const raw = Buffer.from(result.data, "base64");
  const { wav, duration, peak } = pcm(
    new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4),
    2,
  );
  const report = {
    license: recipe.license,
    duration,
    peak,
    changes: result.changes,
    levels: result.levels,
    digest: hash(wav),
  };
  if (!v["dry-run"])
    publish(safe(path.join(root, output)), {
      "mix.wav": wav,
      "report.json": encode(report),
      "assets.json": encode({
        schemaVersion: 1,
        assets: [
          {
            id: "mix",
            path: "mix.wav",
            origin: "LumenPlay audio " + hash(encode(recipe)),
            license: recipe.license,
            dependencies: [],
          },
        ],
      }),
    });
  return { output, dryRun: !!v["dry-run"], ...report };
}
