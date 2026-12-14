import { speechFile, executable } from "./tools.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fail, hash, requireValue } from "./common.mjs";

const rate = 24000;
export function pcm(samples, channels = 1) {
  requireValue(
    (channels === 1 || channels === 2) && samples.length % channels === 0,
    "INVALID_CHANNELS",
  );
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2 * channels, 28);
  wav.writeUInt16LE(2 * channels, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples.length * 2, 40);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.round(samples[i] * 32767);
    requireValue(
      Number.isFinite(sample) && Math.abs(sample) < 32767,
      "CLIPPED_AUDIO",
    );
    peak = Math.max(peak, Math.abs(sample));
    wav.writeInt16LE(sample, 44 + 2 * i);
  }
  requireValue(peak > 0, "SILENT_AUDIO");
  return {
    wav,
    peak: peak / 32767,
    duration: samples.length / rate / channels,
  };
}
export function synth(track) {
  const beat = (rate * 60) / track.bpm;
  const samples = new Float32Array(Math.round(beat * track.notes.length));
  const starts = [];
  track.notes.forEach((note, index) => {
    const first = Math.round(beat * index),
      end = Math.round(beat * (index + 1));
    starts.push(first / rate);
    if (!note) return;
    const freq = 440 * 2 ** ((note - 69) / 12);
    for (let i = first; i < end; i++) {
      const phase = (i - first) / (end - first - 1),
        t = (i - first) / rate;
      const angle = Math.PI * 2 * freq * t;
      if (track.kind === "music")
        samples[i] =
          Math.sin(Math.PI * phase) ** 2 *
          (0.37 * Math.sin(angle) +
            0.18 * Math.sin(angle / 2) +
            0.06 * Math.sin(angle * 2));
      else
        samples[i] =
          Math.min(1, t / 0.003) *
          Math.exp(-4 * phase) *
          (1 - phase) *
          0.6 *
          Math.sin(angle * (1 + 0.15 * phase));
    }
  });
  const { wav, peak, duration } = pcm(samples);
  return { wav, cue: { duration, peak, starts, loop: track.kind === "music" } };
}
export function speechTool(voice) {
  const file = speechFile(voice);
  if (!executable(file))
    fail(5, "SPEECH_TOOL_MISSING", {
      remedy: voice
        ? "Set LUMEN_ESPEAK to an absolute trusted eSpeak NG executable or omit --speech."
        : "Set LUMEN_FFMPEG to an absolute trusted FFmpeg executable with Flite or omit --speech.",
    });
  return {
    file,
    digest: hash(fs.readFileSync(file)),
    ...(voice ? { provider: "espeak-ng" } : {}),
  };
}
export function narrate(tool, text, language = "slt") {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-voice-"));
  try {
    if (tool.provider === "espeak-ng") {
      const r = spawnSync(tool.file, ["-v", language, "--stdin", "--stdout"], {
        input: Buffer.from(text + "\n"),
        cwd,
        env: { LANG: "C.UTF-8" },
        timeout: 10000,
        maxBuffer: 44 + 22050 * 2 * 60,
      });
      const b = r.stdout;
      if (
        r.status !== 0 ||
        r.error ||
        !b ||
        b.length <= 44 ||
        b.length % 2 ||
        b.toString("ascii", 8, 16) !== "WAVEfmt " ||
        b.readUInt16LE(20) !== 1 ||
        b.readUInt16LE(22) !== 1 ||
        b.readUInt32LE(24) !== 22050 ||
        b.readUInt16LE(34) !== 16 ||
        b.toString("ascii", 36, 40) !== "data"
      )
        fail(5, "SPEECH_GENERATION_FAILED", { language });
      // The streaming header carries a placeholder length. Resample the actual mono PCM payload.
      const length = (b.length - 44) / 2;
      const samples = new Float32Array(Math.round((length * rate) / 22050));
      for (let i = 0; i < samples.length; i++) {
        const x = (i * 22050) / rate,
          k = Math.floor(x),
          a = b.readInt16LE(44 + k * 2),
          z = b.readInt16LE(44 + Math.min(k + 1, length - 1) * 2);
        samples[i] = ((a + (z - a) * (x - k)) * 0.84) / 32768;
      }
      return pcm(samples);
    }
    fs.writeFileSync(path.join(cwd, "line.txt"), text);
    const r = spawnSync(
      tool.file,
      [
        "-nostdin",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "flite=textfile=line.txt:voice=slt",
        "-ac",
        "1",
        "-ar",
        String(rate),
        "-f",
        "s16le",
        "pipe:1",
      ],
      { cwd, timeout: 10000, maxBuffer: rate * 2 * 60, env: { LANG: "C" } },
    );
    if (r.status !== 0 || r.error || !r.stdout.length)
      fail(5, "SPEECH_GENERATION_FAILED", {
        remedy: "Check Flite SLT support or omit --speech for captions.",
      });
    const samples = new Float32Array(r.stdout.length / 2);
    for (let i = 0; i < samples.length; i++)
      samples[i] = (r.stdout.readInt16LE(i * 2) / 32768) * 0.84;
    return pcm(samples);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}
