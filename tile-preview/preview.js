import { display } from "./render.js";
import { tileMap, atlasRenderer } from "./tiles.js";
const canvas = document.querySelector("canvas"),
  status = document.querySelector("p");
async function start() {
  const response = await fetch("tiles.json", {
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok) throw Error("No map");
  const { settings, view, frameSize, cells } = await response.json();
  const sheet = new Image();
  sheet.src = "sheet.png";
  await sheet.decode();
  const map = tileMap(settings);
  for (const cell of cells) map.set(...cell);
  const camera = { ...view };
  // Keep CSS proportions independent of the display backing store.
  canvas.width = view.width;
  canvas.height = view.height;
  let pending = 0;
  function schedule() {
    if (!pending)
      pending = requestAnimationFrame(() => {
        pending = 0;
        screen.draw();
      });
  }
  const screen = display(
    canvas,
    camera,
    {
      webgl2(gl) {
        let renderer = atlasRenderer(gl, sheet, frameSize);
        return {
          resize: schedule,
          render(camera) {
            const frame = map.batch(camera);
            renderer.draw(frame);
            status.textContent =
              "Camera " +
              camera.x +
              ", " +
              camera.y +
              " · " +
              frame.chunks +
              "/" +
              map.size +
              " chunks · " +
              frame.count +
              " tiles · " +
              (frame.count ? "1 draw" : "0 draws");
          },
          lost() {
            status.textContent = "Waiting for graphics recovery…";
          },
          restore() {
            renderer.destroy();
            renderer = atlasRenderer(gl, sheet, frameSize);
          },
          dispose() {
            renderer.destroy();
          },
        };
      },
    },
    { antialias: false },
  );
  let drag;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, camera: { ...camera } };
  };
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    camera.x =
      drag.camera.x +
      Math.round(((drag.x - e.clientX) * view.width) / canvas.clientWidth);
    camera.y =
      drag.camera.y +
      Math.round(((drag.y - e.clientY) * view.height) / canvas.clientHeight);
    schedule();
  };
  canvas.onkeydown = (e) => {
    const delta = {
      ArrowRight: [1, 0],
      ArrowLeft: [-1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (!delta) return;
    e.preventDefault();
    camera.x += delta[0] * settings.tile;
    camera.y += delta[1] * settings.tile;
    schedule();
  };
  document.querySelector("button").onclick = () => {
    Object.assign(camera, view);
    schedule();
  };
  window.addEventListener("pagehide", (e) => {
    if (!e.persisted) {
      cancelAnimationFrame(pending);
      screen.destroy();
    }
  });
  schedule();
}
start().catch(() => {
  status.textContent = "Check the atlas files and WebGL 2 support.";
});
