import {
  controls,
  surface,
  loop,
  clip,
  sprite,
  mixer,
  dialogue,
  images,
} from "../dist/index.js";
const $ = (s) => document.querySelector(s);
const canvas = $("canvas"),
  title = $("#title"),
  start = $("#start"),
  pause = $("#pause"),
  sound = $("#sound"),
  score = $("#score"),
  error = $("aside");
const view = surface(canvas, 960, 540),
  c = view.ctx;
const flap = clip(8, 12);
let art,
  audio,
  radio,
  muted = false,
  mode = "intro",
  time = 0,
  y = 270,
  oldY = y,
  target = y,
  hits = 0,
  x = 800,
  level = 270,
  captionUntil = 0;
const heights = [270, 130, 395, 210, 345, 150];
function circle(x, y, r, color) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = color;
  c.fill();
}
const sky = document.createElement("canvas");
sky.width = 960;
sky.height = 540;
const s = sky.getContext("2d");
const gradient = s.createLinearGradient(0, 0, 0, 540);
["#0b1636", "#24436a", "#bc7a85", "#ffc484", "#423954"].forEach((v, i) =>
  gradient.addColorStop(i / 4, v),
);
s.fillStyle = gradient;
s.fillRect(0, 0, 960, 540);
for (let i = 1; i < 220; i++) {
  s.fillStyle = i % 3 ? "#ffffff77" : "#ffdfa8";
  s.fillRect((i * 533) % 959, (i * i * 19) % 239, (i % 2) + 1, 1.5);
}
s.shadowColor = "#ffbf87";
s.shadowBlur = 50;
s.fillStyle = "#fff0c8";
s.beginPath();
s.arc(745, 146, 64, 0, 7);
s.fill();
s.shadowBlur = 0;
for (let j = 0; j < 3; j++) {
  s.fillStyle = ["#835972", "#47466c", "#223451"][j];
  s.beginPath();
  s.moveTo(0, 540);
  for (let i = 0; i <= 960; i += 4) {
    const h =
      310 +
      60 * j -
      90 * Math.abs(Math.sin(i * 0.009 + j * 4)) -
      24 * Math.sin(i * 0.032 + j) -
      10 * Math.sin(i * 0.1) -
      5 * Math.sin(i * 0.7);
    s.lineTo(i, h);
  }
  s.lineTo(960, 540);
  s.fill();
}
function draw(a) {
  const t = time + a / 60;
  c.drawImage(sky, 0, 0);
  for (let j = 0; j < 2; j++) {
    c.fillStyle = j ? "#081624" : "#11263b";
    c.beginPath();
    for (let i = 0; i < 85; i++) {
      const u = ((i * 13 - ((t * (40 + 60 * j)) % 1092) + 1092) % 1092) - 50;
      const h = 450 + 65 * j + 26 * Math.sin(i * 0.23) + 35 * Math.sin(i * 13);
      c.moveTo(u - 24, 540);
      c.lineTo(u, h - 35);
      c.lineTo(u + 24, 540);
    }
    c.fill();
  }
  if (mode !== "intro" && mode !== "done") {
    const u = x - (170 * a) / 60;
    circle(u, level, 32 + 4 * Math.sin(t * 6), "#ffcc6333");
    circle(u, level, 20, "#ffcb6577");
    circle(u, level, 10, "#fff3ad");
  }
  if (art) {
    const v =
      mode === "intro" ? 355 + 10 * Math.sin(t * 2) : oldY + (y - oldY) * a;
    sprite(
      c,
      art.kite,
      8,
      flap(t),
      mode === "intro" ? 470 : 132,
      v - 36,
      96,
      72,
    );
  }
}
function say() {
  radio.next();
  captionUntil = time + 4;
}
function update(dt) {
  time += dt;
  if (time > captionUntil && captionUntil) {
    radio.clear();
    captionUntil = 0;
  }
  if (mode !== "play") return;
  oldY = y;
  const key = Number(input.down("ArrowDown")) - Number(input.down("ArrowUp"));
  if (key) target = y + key * 340 * dt;
  y = Math.max(40, Math.min(500, y + Math.max(-6, Math.min(6, target - y))));
  x -= 170 * dt;
  if (Math.hypot(x - 180, level - y) < 46) {
    hits++;
    audio?.play("ping");
    score.textContent = hits + " / 6";
    if (hits === 3 || hits === 6) say();
    if (hits === 6) {
      mode = "done";
      title.hidden = false;
      $("h1").textContent = "Home safe";
      start.textContent = "Fly again";
      pause.disabled = true;
      audio?.stop("music");
      return;
    }
    level = heights[hits];
    x = 930;
  } else if (x < 0) x = 930;
}
const game = loop(update, draw, (active) => {
  if (audio && mode !== "intro")
    (active ? audio.resume() : audio.pause()).catch(
      () => (error.textContent = "Audio unavailable"),
    );
});
function steer(e) {
  if (mode === "play") target = view.point(e).y;
}
const input = controls(canvas, ["ArrowUp", "ArrowDown"], steer);
new ResizeObserver(() => {
  if (mode === "paused") draw(1);
}).observe(canvas);
pause.onclick = () => {
  if (mode === "play") {
    mode = "paused";
    game.pause();
    pause.textContent = "Resume";
  } else {
    mode = "play";
    game.start();
    canvas.focus();
    pause.textContent = "Pause";
  }
};
sound.onclick = () => {
  muted = !muted;
  audio.volume("master", muted ? 0 : 1);
  sound.textContent = muted ? "Unmute" : "Mute";
  canvas.focus();
};
async function init() {
  const lines = await fetch("media/lines.json").then((r) => r.json());
  art = await images({ kite: "media/kite.png" });
  game.start();
  try {
    audio = mixer();
    const names = ["score", "ping", ...lines.map((l) => l.sound)];
    await audio.load(
      Object.fromEntries(names.map((n) => [n, "media/" + n + ".wav"])),
    );
    audio.volume("music", 0.38);
    sound.disabled = false;
  } catch {
    await audio?.destroy();
    audio = undefined;
    error.textContent = "Audio unavailable · captions enabled";
  }
  radio = dialogue(lines, $("p"), audio);
  start.disabled = false;
  start.textContent = "Start flight  →";
  start.onclick = () => {
    audio?.resume().catch(() => (error.textContent = "Audio unavailable"));
    audio?.play("score", "music", true);
    radio.reset();
    say();
    hits = 0;
    x = 800;
    y = oldY = target = level = 270;
    mode = "play";
    score.hidden = false;
    score.textContent = "0 / 6";
    title.hidden = true;
    pause.disabled = false;
    canvas.focus();
  };
}
init().catch(
  (e) => (error.textContent = "Flight could not load. " + e.message),
);
