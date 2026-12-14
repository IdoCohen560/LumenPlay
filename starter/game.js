import {
  loop,
  surface,
  controls,
  overlaps,
  random,
  lerp,
} from "./engine/index.js";
const canvas = document.querySelector("canvas");
const view = surface(canvas, 800, 450);
const rng = random(42);
const player = { x: 40, y: 200, w: 32, h: 32 };
const gold = { x: 640, y: 200, w: 18, h: 18 };
let score = 0,
  previousX = player.x,
  previousY = player.y,
  target;
const keys = controls(
  canvas,
  ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"],
  (event) => {
    target = view.point(event);
  },
);
function update(dt) {
  previousX = player.x;
  previousY = player.y;
  let dx = Number(keys.down("ArrowRight")) - Number(keys.down("ArrowLeft"));
  let dy = Number(keys.down("ArrowDown")) - Number(keys.down("ArrowUp"));
  if (dx || dy) target = undefined;
  if (target) {
    dx = target.x - player.x - 16;
    dy = target.y - player.y - 16;
  }
  const distance = Math.hypot(dx, dy);
  const speed = target ? Math.min(distance, 300 * dt) : 300 * dt;
  if (distance) {
    player.x = Math.max(0, Math.min(768, player.x + (dx * speed) / distance));
    player.y = Math.max(0, Math.min(418, player.y + (dy * speed) / distance));
  }
  if (overlaps(player, gold)) {
    document.querySelector("span").textContent = String(++score);
    gold.x = rng() * 782;
    gold.y = rng() * 432;
  }
}
function draw(alpha) {
  const c = view.ctx;
  c.fillStyle = "#142640";
  c.fillRect(0, 0, 800, 450);
  c.fillStyle = "#ffc055";
  c.fillRect(gold.x, gold.y, gold.w, gold.h);
  c.fillStyle = "#84eee4";
  c.fillRect(
    lerp(previousX, player.x, alpha),
    lerp(previousY, player.y, alpha),
    player.w,
    player.h,
  );
}
canvas.focus();
loop(update, draw).start();
