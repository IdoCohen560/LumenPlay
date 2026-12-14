export function clock(update: (dt: number) => void, hz = 60) {
  if (!Number.isFinite(hz) || hz < 1 || hz > 1000)
    throw RangeError("Invalid tick rate");
  const step = 1 / hz;
  let debt = 0;
  return (elapsed: number) => {
    if (!Number.isFinite(elapsed) || elapsed < 0)
      throw RangeError("Invalid elapsed seconds");
    debt += Math.min(elapsed, 5 * step);
    while (debt + 1e-12 >= step) {
      update(step);
      debt = Math.max(0, debt - step);
    }
    return debt / step;
  };
}

export function loop(
  update: (dt: number) => void,
  draw: (alpha: number, elapsed: number) => void,
  onActive = (active: boolean) => {},
  hz = 60,
  measure?: (sample: {
    updateMs: number;
    drawMs: number;
    droppedMs: number;
    elapsedMs: number;
  }) => void,
) {
  const tick = clock(update, hz);
  let id = 0,
    last: number | undefined,
    enabled = false,
    active = false,
    dead = false;
  function frame(now: number) {
    if (!active) return;
    const elapsed = last === undefined ? 0 : (now - last) / 1000;
    const begin = measure ? performance.now() : 0;
    const alpha = tick(elapsed);
    const updated = measure ? performance.now() : 0;
    last = now;
    draw(alpha, elapsed);
    measure?.({
      updateMs: updated - begin,
      drawMs: performance.now() - updated,
      droppedMs: Math.max(0, elapsed - 5 / hz) * 1000,
      elapsedMs: elapsed * 1000,
    });
    if (active) id = requestAnimationFrame(frame);
  }
  function sync() {
    const next = enabled && !document.hidden && !dead;
    if (active === next) return;
    active = next;
    cancelAnimationFrame(id);
    last = undefined;
    if (active) id = requestAnimationFrame(frame);
    onActive(active);
  }
  document.addEventListener("visibilitychange", sync);
  return {
    start() {
      enabled = true;
      sync();
    },
    pause() {
      enabled = false;
      sync();
    },
    destroy() {
      dead = true;
      sync();
      document.removeEventListener("visibilitychange", sync);
    },
  };
}

export function surface(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Canvas unavailable");
  function resize() {
    const scale = Math.min(
      2,
      devicePixelRatio || 1,
      Math.sqrt(
        3000000 / Math.max(1, canvas.clientWidth * canvas.clientHeight),
      ),
    );
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
    ctx!.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  return {
    ctx,
    point(e: PointerEvent) {
      const r = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) * width) / r.width,
        y: ((e.clientY - r.top) * height) / r.height,
      };
    },
    destroy() {
      observer.disconnect();
    },
  };
}

export function clip(count: number, fps: number, repeat = true) {
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !Number.isFinite(fps) ||
    fps <= 0
  )
    throw RangeError("Invalid animation");
  return (seconds: number) => {
    const n = Math.floor(Math.max(0, seconds) * fps);
    return repeat ? n % count : Math.min(count - 1, n);
  };
}
export function sprite(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  count: number,
  index: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const size = image.naturalWidth / count;
  ctx.drawImage(image, index * size, 0, size, image.naturalHeight, x, y, w, h);
}

type Bank = Record<string, string>;
type Bus = "voice" | "music" | "effects";
export async function bytes(
  path: string,
  signal: AbortSignal = AbortSignal.timeout(20000),
) {
  const url = new URL(path, document.baseURI);
  if (url.origin !== location.origin || !/^https?:$/.test(url.protocol))
    throw Error("Local assets only");
  const r = await fetch(url, {
    signal,
    redirect: "error",
    credentials: "omit",
  });
  if (!r.ok) throw Error("Asset failed " + url.pathname + " " + r.status);
  return r.arrayBuffer();
}
export async function images(paths: Bank, signal = AbortSignal.timeout(20000)) {
  const result: Record<string, HTMLImageElement> = Object.create(null);
  await Promise.all(
    Object.entries(paths).map(async ([id, path]) => {
      const url = URL.createObjectURL(new Blob([await bytes(path, signal)]));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        result[id] = img;
      } finally {
        URL.revokeObjectURL(url);
      }
    }),
  );
  return result;
}
export function mixer() {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.connect(ctx.destination);
  function channel() {
    const node = ctx.createGain();
    node.connect(master);
    return node;
  }
  const buses = { music: channel(), effects: channel(), voice: channel() };
  const buffers = new Map<string, AudioBuffer>();
  const playing = new Map<AudioBufferSourceNode, Bus>();
  function stop(bus?: Bus) {
    for (const [source, b] of playing)
      if (!bus || b === bus) {
        source.stop();
        source.disconnect();
        playing.delete(source);
      }
  }
  function play(id: string, bus: Bus = "effects", loop = false) {
    const buffer = buffers.get(id);
    if (!buffer) throw Error("Unknown sound " + id);
    if (bus !== "effects") stop(bus);
    else if (playing.size >= 26) return;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.loop = loop;
    node.connect(buses[bus]);
    node.onended = () => {
      playing.delete(node);
      node.disconnect();
    };
    playing.set(node, bus);
    node.start();
    return node;
  }
  return {
    async load(paths: Bank, signal = AbortSignal.timeout(20000)) {
      const decoded = await Promise.all(
        Object.entries(paths).map(
          async ([id, path]) =>
            [id, await ctx.decodeAudioData(await bytes(path, signal))] as const,
        ),
      );
      for (const [id, data] of decoded) buffers.set(id, data);
    },
    play,
    stop,
    volume(bus: Bus | "master", value: number) {
      (bus === "master" ? master : buses[bus]).gain.setTargetAtTime(
        Math.min(1, Math.max(0, value)),
        ctx.currentTime,
        0.015,
      );
    },
    resume: () => ctx.resume(),
    pause: () => ctx.suspend(),
    get state() {
      return ctx.state;
    },
    destroy() {
      stop();
      buffers.clear();
      return ctx.close();
    },
  };
}

export function dialogue(
  lines: readonly { speaker: string; text: string; sound?: string }[],
  caption: HTMLElement,
  audio?: ReturnType<typeof mixer>,
) {
  let i = 0;
  function clear() {
    audio?.stop("voice");
    caption.textContent = "";
  }
  return {
    next() {
      clear();
      const line = lines[i++];
      if (!line) return false;
      caption.textContent = line.speaker + " · " + line.text;
      if (line.sound) audio?.play(line.sound, "voice");
      return true;
    },
    reset() {
      clear();
      i = 0;
    },
    clear,
  };
}

// Scope controls to a focusable canvas so the surrounding page keeps its shortcuts.
export function controls(
  canvas: HTMLCanvasElement,
  codes: readonly string[],
  pointer: (event: PointerEvent) => void,
) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const held = new Set<string>();
  canvas.addEventListener(
    "keydown",
    (event) => {
      if (
        !codes.includes(event.code) ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      event.preventDefault();
      held.add(event.code);
    },
    options,
  );
  canvas.addEventListener("keyup", (event) => held.delete(event.code), options);
  const reset = () => held.clear();
  canvas.addEventListener("blur", reset, options);
  window.addEventListener("blur", reset, options);
  canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary) return;
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(event.pointerId);
      pointer(event);
    },
    options,
  );
  canvas.addEventListener(
    "pointermove",
    (event) => {
      if (event.isPrimary && canvas.hasPointerCapture(event.pointerId))
        pointer(event);
    },
    options,
  );
  return {
    down: (code: string) => held.has(code),
    destroy() {
      controller.abort();
      reset();
    },
  };
}
export * from "./world.js";
