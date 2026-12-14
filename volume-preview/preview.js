import { volume, volumeBudget } from "./volume.js";
const config = await (await fetch("./volume.json")).json();
const select = (q) => document.querySelector(q);
const canvas = select("canvas"),
  status = select("output"),
  play = select("#play");
const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
if (!gl) {
  status.value = "WebGL2 unavailable";
  throw Error(status.value);
}
const tier = select("#tier");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
for (const key of ["medium", "tier", "yaw"]) {
  const input = select("#" + key);
  input.value = config[key];
  input.oninput = () => {
    if (tier.value === "reduced") pause();
    draw();
  };
}
if (motion.matches) tier.value = "reduced";
let renderer = volume(gl, config.seed),
  time = config.time,
  request = 0,
  last = 0;
function draw() {
  const { size, steps } = volumeBudget(tier.value);
  if (canvas.width !== size || canvas.height !== size)
    canvas.width = canvas.height = size;
  renderer.draw(
    select("#medium").value,
    tier.value,
    time,
    (Number(select("#yaw").value) * Math.PI) / 180,
    config.wind,
  );
  status.value = size + " px · " + steps + " steps";
}
function pause() {
  cancelAnimationFrame(request);
  request = 0;
  last = 0;
  play.textContent = "Play";
}
function frame(now) {
  if (last) time += Math.min(0.1, (now - last) / 1000);
  last = now;
  draw();
  request = requestAnimationFrame(frame);
}
play.onclick = () => {
  if (request) pause();
  else {
    play.textContent = "Pause";
    request = requestAnimationFrame(frame);
  }
};
motion.onchange = () => {
  if (motion.matches) {
    tier.value = "reduced";
    pause();
    draw();
  }
};
canvas.onwebglcontextlost = (e) => {
  e.preventDefault();
  pause();
  status.value = "Context lost";
};
canvas.onwebglcontextrestored = () => {
  renderer = volume(gl, config.seed);
  draw();
};
addEventListener("pagehide", (e) => {
  pause();
  if (!e.persisted) renderer.dispose();
});
draw();
