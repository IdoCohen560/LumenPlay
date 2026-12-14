import type { Vec } from "./rig.js";
export interface Shot {
  at: number;
  camera: Vec;
  light: number;
  pose: number;
  cut: boolean;
}
export interface Line {
  at: number;
  duration: number;
  audio: string;
  text: string;
  phones: { at: number; phone: string }[];
}
export interface Sequence {
  duration: number;
  shots: Shot[];
  lines: Line[];
  markers: { at: number; name: string }[];
}
// Jaw, lip rounding and smile weights in that order. Phones are authored relative to each line.
const shapes: Record<string, Vec> = {
  sil: [0, 0, 0],
  m: [0, 0, 0],
  p: [0, 0, 0],
  b: [0, 0, 0],
  a: [1, 0.05, 0.05],
  e: [0.45, 0, 0.65],
  i: [0.23, 0, 0.9],
  o: [0.64, 0.9, 0],
  u: [0.28, 1, 0],
  f: [0.1, 0.12, 0.12],
  v: [0.1, 0.12, 0.12],
  s: [0.12, 0, 0.26],
  t: [0.16, 0.05, 0.18],
  k: [0.32, 0.04, 0.1],
  l: [0.34, 0.08, 0.22],
  r: [0.31, 0.48, 0],
  n: [0.18, 0.02, 0.21],
  h: [0.47, 0.03, 0.05],
  w: [0.18, 0.96, 0],
};
export const phonemes = Object.keys(shapes);
function mix(a: Vec, b: Vec, f: number): Vec {
  return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * f) as Vec;
}
function validTime(n: number, end: number) {
  return Number.isFinite(n) && n >= 0 && n <= end;
}
function sorted(items: { at: number }[], end: number) {
  return (
    items.length <= 512 &&
    items.every(
      (item, i) => validTime(item.at, end) && (!i || item.at > items[i - 1].at),
    )
  );
}
export function timeline(data: Sequence) {
  const { duration, shots, lines, markers } = data;
  if (
    !validTime(duration, 3600) ||
    !duration ||
    !sorted(shots, duration) ||
    shots[0]?.at !== 0 ||
    !sorted(lines, duration) ||
    !sorted(markers, duration)
  )
    throw RangeError("sequence");
  for (const s of shots)
    if (
      s.camera.length !== 3 ||
      !s.camera.every(Number.isFinite) ||
      !Number.isFinite(s.light) ||
      !Number.isFinite(s.pose)
    )
      throw RangeError("shot");
  for (const [i, l] of lines.entries()) {
    if (
      !l.duration ||
      !validTime(l.duration, duration) ||
      l.at + l.duration > (lines[i + 1]?.at ?? duration) + 1e-8 ||
      !sorted(l.phones, l.duration) ||
      l.phones.some((p) => !Object.hasOwn(shapes, p.phone))
    )
      throw RangeError("line");
  }
  function sample(time: number) {
    if (!validTime(time, duration)) throw RangeError("playhead");
    let index = 0;
    while (index + 1 < shots.length && shots[index + 1].at <= time) index++;
    const s = shots[index],
      next = shots[index + 1] ?? s;
    const f = next === s || next.cut ? 0 : (time - s.at) / (next.at - s.at);
    const line = lines.find((l) => time >= l.at && time < l.at + l.duration);
    const offset = line ? time - line.at : 0;
    let face: Vec = [0, 0, 0];
    if (line) {
      for (const cue of line.phones) {
        if (cue.at > offset + 1e-8) break;
        face = mix(
          face,
          shapes[cue.phone],
          Math.max(0, Math.min(1, (offset - cue.at) / 0.032)),
        );
      }
      face = mix(
        shapes.sil,
        face,
        Math.min(1, (line.duration - offset) / 0.04),
      );
    }
    return {
      time,
      camera: mix(s.camera, next.camera, f),
      light: s.light + (next.light - s.light) * f,
      pose: s.pose + (next.pose - s.pose) * f,
      face,
      subtitle: line?.text ?? "",
      audio: line?.audio ?? null,
      offset,
    };
  }
  return { sample, duration };
}

// The audio clock drives the visual playhead. Seeking rebuilds scheduled audio, without emitting gameplay markers.
export function transport(
  ctx: BaseAudioContext,
  data: Sequence,
  buffers: ReadonlyMap<string, AudioBuffer>,
  destination: AudioNode = ctx.destination,
) {
  const sequence = timeline(data);
  const scheduled = new Set<AudioBufferSourceNode>();
  const fired = new Set<number>();
  let cursor = 0,
    epoch = 0,
    running = false,
    closed = false,
    previous = -1;
  function stop() {
    for (const node of scheduled) {
      node.onended = null;
      node.stop();
      node.disconnect();
    }
    scheduled.clear();
  }
  function now() {
    return running
      ? Math.min(data.duration, Math.max(0, ctx.currentTime - epoch))
      : cursor;
  }
  function play() {
    if (closed) throw Error("closed");
    if (running || cursor === data.duration) return;
    epoch = ctx.currentTime - cursor;
    running = true;
    try {
      for (const line of data.lines) {
        const buffer = buffers.get(line.audio);
        const offset = Math.max(0, cursor - line.at);
        if (!buffer || offset >= Math.min(buffer.duration, line.duration))
          continue;
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(destination);
        node.onended = () => {
          scheduled.delete(node);
          node.disconnect();
        };
        node.start(
          epoch + Math.max(cursor, line.at),
          offset,
          line.duration - offset,
        );
        scheduled.add(node);
      }
    } catch (e) {
      stop();
      running = false;
      throw e;
    }
  }
  function pause() {
    cursor = now();
    running = false;
    stop();
  }
  function seek(time: number) {
    if (closed || !validTime(time, data.duration)) throw RangeError("seek");
    const resume = running;
    pause();
    cursor = time;
    previous = time;
    if (resume) play();
  }
  function read() {
    const time = now(),
      events: string[] = [];
    if (running) {
      data.markers.forEach((m, i) => {
        if (!fired.has(i) && m.at > previous && m.at <= time) {
          fired.add(i);
          events.push(m.name);
        }
      });
      previous = time;
      if (time === data.duration) pause();
    }
    return { ...sequence.sample(time), events };
  }
  return {
    play,
    pause,
    seek,
    read,
    get playing() {
      return running;
    },
    skip() {
      const t = now(),
        line = data.lines.find((l) => t >= l.at && t < l.at + l.duration);
      seek(
        line ? Math.min(data.duration, line.at + line.duration) : data.duration,
      );
    },
    restart() {
      seek(0);
      fired.clear();
      previous = -1;
      play();
    },
    dispose() {
      pause();
      closed = true;
    },
  };
}
