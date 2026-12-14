export type Backend = "webgl2" | "2d";
type Context = WebGL2RenderingContext | CanvasRenderingContext2D;
type Size = { width: number; height: number; aspect: number; ratio: number };
type Driver<C> = {
  resize: (size: Size, camera: C) => void;
  render: (camera: C) => void;
  lost?: () => void;
  restore?: () => void;
  dispose: () => void;
};

// Factories are trusted host code. Only try another backend before a context
// has been bound to the canvas.
export function display<C>(
  canvas: HTMLCanvasElement,
  initial: C,
  drivers: {
    webgl2?: (context: WebGL2RenderingContext) => Driver<C>;
    "2d"?: (context: CanvasRenderingContext2D) => Driver<C>;
  },
  options: {
    order?: Backend[];
    pixelLimit?: number;
    ratioLimit?: number;
    antialias?: boolean;
    alpha?: boolean;
  } = {},
) {
  const {
    pixelLimit = 2500000,
    ratioLimit = 2,
    order = ["webgl2", "2d"],
  } = options;
  if (
    !Number.isSafeInteger(pixelLimit) ||
    pixelLimit < 1 ||
    !Number.isFinite(ratioLimit) ||
    ratioLimit <= 0
  )
    throw RangeError("Invalid resolution budget");
  function select(): { backend: Backend; driver: Driver<C>; context: Context } {
    for (const backend of order) {
      if (backend === "webgl2" && drivers.webgl2) {
        const context = canvas.getContext("webgl2", {
          antialias: options.antialias ?? true,
          alpha: options.alpha ?? false,
        });
        if (context)
          return { backend, context, driver: drivers.webgl2(context) };
      }
      if (backend === "2d" && drivers["2d"]) {
        const context = canvas.getContext("2d");
        if (context)
          return { backend, context, driver: drivers["2d"](context) };
      }
    }
    throw Error("No supported renderer");
  }
  const { backend, driver, context } = select();
  let camera = initial,
    closed = false,
    lost = false,
    visible = false;
  let previous: Size | undefined;
  let resolutionScale = 1;
  function resize(force = false) {
    if (closed || lost) return;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    visible = w > 0 && h > 0;
    if (!visible) return;
    const ratio =
      resolutionScale *
      Math.min(
        globalThis.devicePixelRatio || 1,
        ratioLimit,
        Math.sqrt(pixelLimit / (w * h)),
      );
    const width = Math.min(pixelLimit, Math.max(1, Math.floor(w * ratio)));
    const height = Math.min(
      Math.floor(pixelLimit / width),
      Math.max(1, Math.floor(h * ratio)),
    );
    const aspect = w / h;
    if (
      !force &&
      previous?.width === width &&
      previous.height === height &&
      previous.aspect === aspect &&
      previous.ratio === ratio
    )
      return;
    const size = { width, height, aspect, ratio };
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    driver.resize(size, camera);
    previous = size;
  }
  function suspend(event: Event) {
    event.preventDefault();
    if (closed || lost) return;
    lost = true;
    driver.lost?.();
  }
  function resume() {
    if (closed || !lost) return;
    driver.restore?.();
    lost = false;
    resize(true);
  }
  const prefix = backend === "webgl2" ? "webgl" : "";
  const observer = new ResizeObserver(() => resize());
  function destroy() {
    if (closed) return;
    closed = true;
    observer.disconnect();
    canvas.removeEventListener(prefix + "contextlost", suspend);
    canvas.removeEventListener(prefix + "contextrestored", resume);
    driver.dispose();
  }
  canvas.addEventListener(prefix + "contextlost", suspend);
  canvas.addEventListener(prefix + "contextrestored", resume);
  observer.observe(canvas);
  try {
    resize();
  } catch (error) {
    destroy();
    throw error;
  }
  return {
    backend,
    get camera() {
      return camera;
    },
    get lost() {
      return lost;
    },
    switchCamera(next: C) {
      if (closed) throw Error("Display closed");
      camera = next;
      resize(true);
    },
    get resolutionScale() {
      return resolutionScale;
    },
    // Apply on the next draw, before rendering. Never resize the CSS box.
    setResolutionScale(scale: number) {
      if (closed) throw Error("Display closed");
      if (!Number.isFinite(scale) || scale < 0.25 || scale > 1)
        throw RangeError("Invalid resolution scale");
      resolutionScale = scale;
    },
    resize: () => resize(true),
    draw() {
      if (closed || lost || context.isContextLost?.()) return false;
      resize();
      if (!visible) return false;
      driver.render(camera);
      return true;
    },
    destroy,
  };
}
