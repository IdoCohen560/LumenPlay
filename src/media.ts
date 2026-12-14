import {
  assetRegistry,
  assetStore,
  fetchAsset,
  type Manifest,
} from "./assets.js";
import { clip } from "./index.js";

type Line = {
  id: string;
  locale: string;
  speaker: string;
  text: string;
  duration: number;
  audio: string | null;
};
type Atlas = {
  width: number;
  height: number;
  frames: number;
  fps: number;
  pivot: [number, number];
};
type Cues = {
  sprites: Record<string, Atlas>;
  materials: Record<
    string,
    { albedo: string; normal: string; roughness: string; albedo_bc1?: string }
  >;
  tracks: Record<
    string,
    { loop: boolean; duration: number; peak: number; starts: number[] }
  >;
  dialogue: Line[];
};

// A generated pack is a single scene-sized lease. The caller owns the audio context.
export async function loadMedia(
  manifest: Manifest,
  base: URL,
  audio: BaseAudioContext,
  budget = 32 * 1024 * 1024,
  signal = AbortSignal.timeout(20000),
) {
  const registry = assetRegistry(manifest, budget);
  const store = assetStore<ImageBitmap | AudioBuffer | Cues>(
    registry,
    budget,
    async (asset, abort) => {
      const data = await fetchAsset(asset, base, abort);
      abort.throwIfAborted();
      if (asset.path.endsWith(".png")) {
        const bitmap = await createImageBitmap(
          new Blob([data], { type: "image/png" }),
        );
        if (bitmap.width * bitmap.height * 4 !== asset.decodedBytes) {
          bitmap.close();
          throw Error("Unexpected bitmap dimensions");
        }
        return bitmap;
      }
      if (asset.path.endsWith(".wav")) {
        const buffer = await audio.decodeAudioData(data.buffer);
        if (buffer.length * buffer.numberOfChannels * 4 > asset.decodedBytes)
          throw Error("Audio exceeds budget");
        return buffer;
      }
      if (asset.id === "cues")
        return JSON.parse(new TextDecoder().decode(data));
      throw Error("Unsupported media");
    },
    (v) => {
      if (v instanceof ImageBitmap) v.close();
    },
  );
  const playing = new Set<AudioBufferSourceNode>();
  let closed = false;
  let release: (() => void) | undefined;
  function destroy() {
    if (closed) return;
    closed = true;
    for (const node of playing) {
      node.stop();
      node.disconnect();
    }
    playing.clear();
    release?.();
    store.destroy();
  }
  try {
    const lease = await store.acquire(
      registry.all.assets
        .filter((item) => !item.path.endsWith(".ktx"))
        .map((item) => item.id),
      signal,
    );
    release = () => {
      lease.release();
      lease.values.clear();
    };
    const cues = lease.values.get("cues") as Cues;
    function image(id: string) {
      const v = lease.values.get(id);
      if (closed || !(v instanceof ImageBitmap))
        throw Error("Unavailable image " + id);
      return v;
    }
    function sound(id: string) {
      const v = lease.values.get(id);
      if (closed || !(v instanceof AudioBuffer))
        throw Error("Unavailable audio " + id);
      return v;
    }
    const animations = new Map<string, ReturnType<typeof clip>>();
    for (const [id, s] of Object.entries(cues.sprites)) {
      const img = image(id);
      if (
        img.width !== s.width * s.frames ||
        img.height !== s.height ||
        !Number.isInteger(s.width) ||
        s.pivot.length !== 2 ||
        !s.pivot.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
      )
        throw Error("Invalid atlas");
      animations.set(id, clip(s.frames, s.fps));
    }
    for (const { albedo, normal, roughness } of Object.values(cues.materials)) {
      const a = image(albedo);
      for (const layer of [image(normal), image(roughness)])
        if (a.width !== layer.width || a.height !== layer.height)
          throw Error("Material dimensions differ");
    }
    for (const [id, track] of Object.entries(cues.tracks))
      checkDuration(id, track.duration);
    for (const line of cues.dialogue)
      if (line.audio !== null) checkDuration(line.audio, line.duration);
    function checkDuration(id: string, seconds: number) {
      if (
        !Number.isFinite(seconds) ||
        Math.abs(sound(id).duration - seconds) > 2 / audio.sampleRate
      )
        throw Error("Invalid sound duration");
    }
    function draw(
      ctx: CanvasRenderingContext2D,
      id: string,
      seconds: number,
      x: number,
      y: number,
      scale = 1,
    ) {
      const frame = animations.get(id);
      if (!frame) throw Error("Unknown sprite");
      const { width, height, pivot } = cues.sprites[id];
      const w = width * scale,
        h = height * scale;
      ctx.drawImage(
        image(id),
        frame(seconds) * width,
        0,
        width,
        height,
        x - pivot[0] * w,
        y - pivot[1] * h,
        w,
        h,
      );
    }
    function play(id: string, destination: AudioNode = audio.destination) {
      const buffer = sound(id);
      if (playing.size >= 24) throw Error("Voice limit");
      const node = audio.createBufferSource();
      node.buffer = buffer;
      node.loop = cues.tracks[id]?.loop === true;
      node.connect(destination);
      node.onended = () => {
        playing.delete(node);
        node.disconnect();
      };
      node.start();
      playing.add(node);
      return node;
    }
    function line(id: string, locale: string) {
      const lines = cues.dialogue.filter((l) => l.id === id);
      return (
        lines.find((l) => l.locale === locale) ??
        lines.find((l) => l.locale === locale.split("-")[0])
      );
    }
    return { cues, image, draw, play, line, destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}
