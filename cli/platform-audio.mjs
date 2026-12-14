import { scoreCues } from "./platform-score.mjs";
import { fail, hash } from "./common.mjs";
import { pcm } from "./sound.mjs";

// Attached only to the reviewed game module in the isolated test browser.
// Free variables below belong to platform/game.js. Keep the real chime graph.
function installAudioReview() {
  window.monitorSound = () => {
    const connect = AudioNode.prototype.connect;
    let analyser;
    AudioNode.prototype.connect = function (...args) {
      const result = connect.apply(this, args);
      if (args[0] === this.context.destination) {
        analyser ??= this.context.createAnalyser();
        analyser.fftSize = 32768;
        connect.call(this, analyser);
      }
      return result;
    };
    const samples = new Float32Array(32768);
    window.soundStatus = () => {
      analyser?.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const s of samples) peak = Math.max(peak, Math.abs(s));
      return {
        state: context?.state,
        peak,
        pressed: $("sound").getAttribute("aria-pressed"),
      };
    };
    window.resetMeter = () => {
      analyser?.disconnect();
      analyser = undefined;
      samples.fill(0);
    };
    window.closeMeter = async () => {
      AudioNode.prototype.connect = connect;
      sound = false;
      await context.close();
    };
  };
  window.mixLevel = async ({ index, route, ticks }) => {
    const offline = new OfflineAudioContext(1, (ticks + 60) * 400, 24000);
    let tick = 0;
    const cues = [];
    const play = chime;
    context = {
      state: "running",
      destination: offline.destination,
      createOscillator: () => offline.createOscillator(),
      createGain: () => offline.createGain(),
      get currentTime() {
        return tick / 60;
      },
    };
    chime = (hz, length, volume, wave, kind, signal) => {
      if (kind)
        cues.push({
          tick,
          hz: Math.fround(hz),
          kind,
          wave,
          durationMs: Math.round(length * 1000),
          gain: Math.round(volume * 100),
          ...(signal ? { signal } : {}),
        });
      else
        cues.push({
          tick,
          hz,
          kind: volume === undefined ? "effect" : "music",
        });
      play(hz, length, volume, wave);
    };
    start(index);
    render = () => {};
    sound = true;
    try {
      for (const action of route) {
        keys.clear();
        if (action.direction)
          keys.add(action.direction < 0 ? "ArrowLeft" : "ArrowRight");
        if (action.jump) keys.add("Space");
        for (let n = 0; n < action.ticks; n++) {
          tick++;
          frame(1 / 60);
        }
      }
    } finally {
      clearTimeout(stopTimer);
      sound = false;
      chime = play;
      loop.pause();
    }
    const buffer = await offline.startRendering();
    const data = buffer.getChannelData(0);
    // Transfer in chunks to avoid a giant JSON array of decimal samples.
    window.mixChunk = (offset) => {
      const bytes = new Uint8Array(
        data.buffer,
        data.byteOffset,
        data.byteLength,
      ).subarray(offset, offset + 49152);
      return btoa(String.fromCharCode(...bytes));
    };
    return { cues, state: current, size: data.byteLength };
  };
}
export const audioReviewScript = "\n(" + installAudioReview.toString() + ")();";

export async function checkPlayback(page, mode, activate) {
  let phase = "unlock";
  try {
    await page.evaluate(() => window.monitorSound());
    const wait = async (state, pressed, audible = false) => {
      await page.waitForFunction(
        ({ state, pressed, audible }) => {
          const s = window.soundStatus();
          return (
            s.state === state &&
            s.pressed === String(pressed) &&
            (!audible || (s.peak > 0.001 && s.peak < 1))
          );
        },
        { state, pressed, audible },
        { polling: 20, timeout: 5000 },
      );
    };
    await activate();
    await wait("running", true, true);
    phase = "hide";
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await wait("suspended", true);
    phase = "show";
    await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    await wait("running", true);
    phase = "mute";
    await activate();
    await wait("suspended", false);
    await page.evaluate(() => window.resetMeter());
    phase = "unmute";
    await activate();
    await wait("running", true, true);
    await page.evaluate(() => window.closeMeter());
    return {
      mode,
      unlock: true,
      suspend: true,
      resume: true,
      mute: true,
      unmute: true,
    };
  } catch {
    fail(6, "PLATFORM_PLAYBACK", { mode, phase });
  }
}

export async function renderLevel(page, index, route, level, files, score) {
  const { ticks } = level;
  const { cues, state, size } = await page.evaluate(
    (args) => window.mixLevel(args),
    { index, route, ticks },
  );
  if (score) {
    const expected = scoreCues(score, index, level);
    const mismatch = expected.findIndex(
      (e, i) => JSON.stringify(e) !== JSON.stringify(cues[i]),
    );
    if (mismatch >= 0 || expected.length !== cues.length) {
      const at = mismatch < 0 ? expected.length : mismatch;
      fail(6, "PLATFORM_CUE_MISMATCH", {
        level: index + 1,
        at,
        expected: expected[at],
        actual: cues[at],
      });
    }
  }
  const events = level.frames
    .flatMap((f) => f.events)
    .flatMap((e) =>
      e.signals
        .filter((s) => score || s !== "land")
        .map((signal) => ({ tick: e.tick, signal })),
    );
  const effects = cues.filter((c) => c.kind === "effect");
  const music = cues.length - effects.length;
  if (
    size !== (ticks + 60) * 1600 ||
    JSON.stringify(state) !== JSON.stringify(level.state) ||
    effects.length !== events.length ||
    events.some((e, i) => e.tick !== effects[i].tick) ||
    (!score && ticks > 32 && !music)
  )
    fail(6, "PLATFORM_SOUND_DIVERGENCE", {
      level: index + 1,
      effects: effects.length,
      expected: events.length,
      music,
    });
  const chunks = [];
  for (let offset = 0; offset < size; offset += 49152)
    chunks.push(
      Buffer.from(
        await page.evaluate((n) => window.mixChunk(n), offset),
        "base64",
      ),
    );
  const data = Buffer.concat(chunks);
  if (data.length !== size) fail(6, "PLATFORM_SOUND_SIZE");
  const { wav, peak, duration } = pcm(
    new Float32Array(data.buffer, data.byteOffset, size / 4),
  );
  const file = "level-" + (index + 1) + ".wav";
  files[file] = wav;
  const sheet = "level-" + (index + 1) + ".json";
  effects.forEach((cue, i) => {
    cue.signal = events[i].signal;
  });
  files[sheet] = JSON.stringify({ schemaVersion: 1, ticks, cues }) + "\n";
  return {
    level: index + 1,
    file,
    sheet,
    hash: hash(wav),
    cueHash: hash(files[sheet]),
    peak,
    duration,
    music,
    effects: effects.length,
  };
}
