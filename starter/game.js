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
let tick = 0,
  facing = 1,
  moving = false;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let rng = random(game.seed);
function reset(focus = true) {
  rng = random(game.seed);
  score = 0;
  tick = 0;
  facing = 1;
  moving = false;
  target = undefined;
  player.x = previousX = 40;
  player.y = previousY = 200;
  fruit.x = 640;
  fruit.y = 200;
  counter.textContent = "0 / " + rules.winCount;
  status.textContent =
    "Tap or use the arrow keys to collect the glowing apples.";
  restart.hidden = true;
  if (focus) canvas.focus({ preventScroll: true });
}
restart.onclick = reset;
const player = { x: 40, y: 200, w: 32, h: 32 };
const fruit = { x: 640, y: 200, w: 18, h: 18 };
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
  tick++;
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
  moving = distance > 0;
  if (dx) facing = Math.sign(dx);
  if (distance) {
    player.x = Math.max(0, Math.min(768, player.x + (dx * speed) / distance));
    player.y = Math.max(0, Math.min(418, player.y + (dy * speed) / distance));
  }
  if (overlaps(player, fruit)) {
    counter.textContent = ++score + " / " + rules.winCount;
    if (score === rules.winCount) {
      previousX = player.x;
      previousY = player.y;
      status.textContent = "You win!";
      restart.hidden = false;
      moving = false;
      if (window.top === window || document.hasFocus())
        restart.focus({ preventScroll: true });
      return;
    }
    do {
      fruit.x = 24 + rng() * 734;
      fruit.y = 24 + rng() * 384;
    } while (overlaps(player, fruit));
  }
}
// Cache the pixel landscape once. Keep its random stream separate from gameplay.
const field = document.createElement("canvas");
field.width = 400;
field.height = 225;
const bg = field.getContext("2d"),
  noise = random(game.seed ^ 0x7573);
const meadow = bg.createLinearGradient(0, 0, 0, 225);
meadow.addColorStop(0, "#23504d");
meadow.addColorStop(0.5, "#44805a");
meadow.addColorStop(1, "#214f4d");
bg.fillStyle = meadow;
bg.fillRect(0, 0, 400, 225);
function patch(x, y, r, color) {
  bg.fillStyle = color;
  for (let i = -r; i <= r; i++) {
    const w = Math.round(Math.sqrt(r * r - i * i));
    bg.fillRect(x - w, y + i, w * 2, 1);
  }
}
for (let i = 0; i < 72; i++) {
  const x = Math.floor(noise() * 400),
    y = Math.floor(noise() * 225);
  patch(x, y, 6 + Math.floor(noise() * 32), i % 2 ? "#98be5930" : "#1f58523a");
}
for (let i = 0; i < 1100; i++) {
  const x = Math.floor(noise() * 400),
    y = Math.floor(noise() * 225);
  bg.fillStyle = i % 2 ? "#b1ce7652" : "#163f4252";
  bg.fillRect(x, y, 2, 1);
  if (i % 3 === 0) bg.fillRect(x + 2, y - 1, 1, 1);
  if (i % 13 === 0) {
    bg.fillStyle = i % 4 ? "#fbdbad" : "#ff978e";
    bg.fillRect(x, y, 3, 1);
    bg.fillRect(x + 1, y - 1, 1, 3);
    bg.fillStyle = "#fcad51";
    bg.fillRect(x + 1, y, 1, 1);
  }
}
for (let i = 0; i < 62; i++) {
  const x = i < 40 ? (i % 20) * 21 : i % 2 ? 402 : -2,
    y = i < 40 ? (i < 20 ? -3 : 227) : Math.floor((i - 40) / 2) * 23;
  const r = 11 + Math.floor(noise() * 9);
  patch(x, y + 4, r + 3, "#112e3e81");
  patch(x, y + 1, r + 1, "#102c40");
  patch(x, y, r, "#134341");
  for (let j = 0; j < 13; j++) {
    const a = j * 2.4,
      d = noise() * r * 0.86;
    const u = Math.round(x + Math.cos(a) * d),
      v = Math.round(y + Math.sin(a) * d);
    patch(u, v, 6, "#163746");
    patch(u, v - 2, 6, ["#185345", "#226650", "#287856"][j % 3]);
    bg.fillStyle = "#70a857";
    bg.fillRect(u - 3, v - 6, 3, 1);
    bg.fillRect(u - 4, v - 5, 2, 1);
  }
}
function sprite(rows, colors) {
  const image = document.createElement("canvas");
  image.width = rows[0].length;
  image.height = rows.length;
  const ctx = image.getContext("2d");
  rows.forEach((line, y) =>
    [...line].forEach((k, x) => {
      if (k !== ".") {
        ctx.fillStyle = colors[k];
        ctx.fillRect(x, y, 1, 1);
      }
    }),
  );
  return image;
}
const bunny = sprite(
  [
    "..kk...kk....",
    ".kwwk.kwwk...",
    ".kwpk.kwpk...",
    ".kwpk.kwpk...",
    ".kwwwwwwwkk..",
    ".kwwwwwwwwwk.",
    "kwwwwkwwwkwk.",
    "kwwwppwwwwbk.",
    "kswwwwwwwwsk.",
    ".krrrrrrrkk..",
    "kkwrwwwwsk...",
    "kwssswwssk...",
    ".kwwkkkwwk...",
    "..kk...kk....",
  ],
  {
    k: "#24233d",
    w: "#fff2cf",
    s: "#e2b795",
    p: "#f29795",
    r: "#f06549",
    b: "#834653",
  },
);
const apple = sprite(
  [
    "....kk..ggg.",
    ".....kkgglg.",
    ".....kgggg..",
    "..kkkakkkk..",
    ".krrrarrrok.",
    "krwwrrrrrrok",
    "krwrrrrrrrok",
    "krrrrrrrrrok",
    "krrrrrrrroak",
    ".krrrrrroak.",
    ".koorrooaak.",
    "..kaaaaakk..",
    "...kkkkk....",
  ],
  {
    k: "#4b2337",
    r: "#ff4b42",
    o: "#df323b",
    a: "#a5293b",
    w: "#fff59e",
    g: "#aada49",
    l: "#e8fc6a",
  },
);
const glow = document.createElement("canvas");
glow.width = glow.height = 96;
const gc = glow.getContext("2d"),
  halo = gc.createRadialGradient(48, 48, 9, 48, 48, 48);
halo.addColorStop(0, "#ffdf50eb");
halo.addColorStop(1, "#ffdf5000");
gc.fillStyle = halo;
gc.fillRect(0, 0, 96, 96);
function draw(alpha) {
  const c = view.ctx,
    t = reduced.matches ? 0 : (tick + alpha) / 60;
  c.imageSmoothingEnabled = false;
  c.drawImage(field, 0, 0, 800, 450);
  if (score < rules.winCount) {
    const x = Math.round(fruit.x + 9),
      y = Math.round(fruit.y + 9 + 2 * Math.sin(t * 4));
    c.drawImage(glow, x - 48, y - 48);
    c.drawImage(apple, x - 18, y - 21, 36, 39);
    c.fillStyle = "#fff4a5";
    for (let i = 0; i < 3; i++) {
      const a = i * 2.094 + t * 1.45,
        u = Math.round(x + 24 * Math.cos(a)),
        v = Math.round(y + 24 * Math.sin(a));
      c.fillRect(u - 3, v, 8, 2);
      c.fillRect(u, v - 3, 2, 8);
    }
  }
  const x = Math.round(lerp(previousX, player.x, alpha) + 16),
    y = Math.round(lerp(previousY, player.y, alpha) + 16);
  c.save();
  c.translate(x, y);
  c.scale(facing, 1);
  c.fillStyle = "#12243675";
  c.fillRect(-16, 12, 32, 6);
  const hop = moving ? Math.abs(Math.sin(t * 13)) * 6 : Math.sin(t * 3) * 1.2;
  c.drawImage(bunny, -18, -24 - Math.round(hop), 39, 42);
  c.restore();
  if (score === rules.winCount) {
    c.fillStyle = "#0a1629a6";
    c.fillRect(0, 0, 800, 450);
    c.fillStyle = "#ffde96";
    c.textAlign = "center";
    c.font = "bold 20px monospace";
    c.fillText(score + " / " + rules.winCount + " APPLES", 400, 192);
    c.font = "bold 52px system-ui";
    c.fillStyle = "#fff5db";
    c.fillText("Harvest complete", 400, 257);
  }
}
reset(window.top === window);
loop(update, draw).start();
