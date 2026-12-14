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
const [game, rules] = await Promise.all(
  ["game.json", "rules.json"].map(async (url) => {
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "error",
    });
    if (!response.ok) throw Error("Cannot load " + url);
    return response.json();
  }),
);
document.title = game.name;
document.querySelector("strong").textContent = game.name;
const status = document.querySelector("p");
const restart = document.querySelector("button");
const counter = document.querySelector("span");
let rng = random(game.seed);
function reset() {
  rng = random(game.seed);
  score = 0;
  target = undefined;
  player.x = previousX = 40;
  player.y = previousY = 200;
  gold.x = 640;
  gold.y = 200;
  counter.textContent = "0 / " + rules.winCount;
  status.textContent = "Tap or use the arrow keys to collect gold.";
  restart.hidden = true;
  canvas.focus();
}
restart.onclick = reset;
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
  if (score >= rules.winCount) return;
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
  const speed = target
    ? Math.min(distance, rules.speed * dt)
    : rules.speed * dt;
  if (distance) {
    player.x = Math.max(0, Math.min(768, player.x + (dx * speed) / distance));
    player.y = Math.max(0, Math.min(418, player.y + (dy * speed) / distance));
  }
  if (overlaps(player, gold)) {
    counter.textContent = ++score + " / " + rules.winCount;
    if (score === rules.winCount) {
      previousX = player.x;
      previousY = player.y;
      status.textContent = "You win!";
      restart.hidden = false;
      restart.focus();
      return;
    }
    do {
      gold.x = rng() * 782;
      gold.y = rng() * 432;
    } while (overlaps(player, gold));
  }
}
function draw(alpha) {
  const c = view.ctx;
  c.fillStyle = "#142640";
  c.fillRect(0, 0, 800, 450);
  c.fillStyle = "#ffc055";
  if (score < rules.winCount) c.fillRect(gold.x, gold.y, gold.w, gold.h);
  c.fillStyle = "#84eee4";
  c.fillRect(
    lerp(previousX, player.x, alpha),
    lerp(previousY, player.y, alpha),
    player.w,
    player.h,
  );
}
reset();
loop(update, draw).start();
