import { particles } from "./effects.js";
import { waterSurface } from "./water.js";
const [gpu, cpu] = document.querySelectorAll("canvas");
const { size, tier, splashes, ticks, spray } = await (
  await fetch("./water.json")
).json();
const events = new Map(splashes.map((s) => [s.tick, s]));
const surface = await waterSurface(gpu, cpu, size, tier);
const ctx = document.querySelector("#spray").getContext("2d");
let quality = surface.material;
const createPool = () =>
  particles(spray, 640, 640, quality === "simple" ? "low" : "high");
let pool = createPool();
function draw(x, y, r, a, color) {
  ctx.fillStyle = color;
  ctx.globalAlpha = a;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fill();
}
const status = document.querySelector("output");
const toggle = document.querySelector("#toggle");
let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let tick = 0,
  last = 0,
  queued;
function update() {
  const label = surface.backend + " / " + surface.material;
  if (
    label === status.value &&
    toggle.textContent === (playing ? "Pause" : "Play")
  )
    return;
  status.value = label;
  status.title = surface.reason;
  toggle.textContent = playing ? "Pause" : "Play";
}
toggle.onclick = () => {
  playing = !playing;
  update();
};
const clamp = (t) => Math.min(size - 2, Math.max(1, Math.floor(size * t)));
document.querySelector("section").onpointerdown = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  queued = {
    x: clamp((e.clientX - r.left) / r.width),
    y: clamp((e.clientY - r.top) / r.height),
    strength: 1,
  };
};
document.querySelector("#drop").onclick = () => {
  queued = { x: clamp(0.5), y: clamp(0.5), strength: 1 };
};
async function frame(time) {
  const dt = 1000 / 60;
  if (playing || queued || !tick) {
    if (!last || time - last > 4 * dt || !playing) last = time - dt;
    const steps = Math.min(4, Math.floor((time - last) / dt + 1e-6));
    for (let i = 0; i < steps; i++) {
      const hit = queued ?? events.get(tick % ticks);
      queued = undefined;
      await surface.advance(1, hit);
      if (quality !== surface.material) {
        quality = surface.material;
        pool = createPool();
      }
      pool.step();
      if (hit)
        pool.burst(((hit.x + 0.5) * 640) / size, ((hit.y + 0.5) * 640) / size);
      tick++;
      last += dt;
    }
    if (steps) {
      ctx.clearRect(0, 0, 640, 640);
      pool.frame(draw);
    }
  } else last = 0;
  update();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
addEventListener("pagehide", (e) => {
  if (!e.persisted) surface.dispose();
});
