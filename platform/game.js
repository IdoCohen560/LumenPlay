import { sequencer, noteHz } from "./sequencer.js";
import { platformer } from "./platform.js";
import { visibleLoop } from "./visibility.js";
import { artwork } from "./art.js";
const $ = (id) => document.getElementById(id);
const canvas = document.querySelector("canvas");
const gameData = await (
  await fetch("./game.json", { credentials: "omit", redirect: "error" })
).json();
document.title = document.querySelector("h1").textContent = gameData.title;
let progress;
if (gameData.saveSlot) {
  const notice = document.createElement("p");
  notice.id = "progress";
  notice.setAttribute("role", "status");
  document.querySelector("main").append(notice);
  try {
    const { openProgress } = await import("./progress.js");
    progress = openProgress(gameData, notice);
  } catch {
    notice.textContent = "Local saves unavailable. You can still play.";
  }
}
const keys = new Set(),
  touch = new Map();
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let pattern, notes, stepTick;
let stopTimer,
  game,
  stage,
  render,
  prior,
  current,
  time = 0,
  debt = 0,
  queued = false,
  sound = false,
  context;
function clear() {
  keys.clear();
  touch.clear();
  queued = false;
}
function chime(hz, length = 0.22, volume = 0.11, wave = "sine") {
  if (!sound || context?.state !== "running") return;
  const tone = context.createOscillator(),
    gain = context.createGain(),
    now = context.currentTime;
  tone.type = wave;
  tone.frequency.value = hz;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
  tone.connect(gain).connect(context.destination);
  tone.start(now);
  tone.stop(now + length + 0.01);
}
$("sound").onclick = async () => {
  try {
    context ??= new AudioContext();
    if (!sound) {
      await context.resume();
      sound = true;
      chime(660);
    } else {
      sound = false;
      await context.suspend();
    }
    $("sound").textContent = sound ? "Sound on" : "Sound off";
    $("sound").setAttribute("aria-pressed", String(sound));
    canvas.focus({ preventScroll: true });
  } catch {
    sound = false;
    $("sound").textContent = "No sound";
  }
};
function status() {
  $("score").textContent = current.collected + " / " + game.total + " bells";
  document.body.dataset.stage = String(stage);
  document.body.dataset.falls = String(current.falls);
}
function start(index, point) {
  clearTimeout(stopTimer);
  clear();
  stage = index;
  const patterns = gameData.score?.patterns;
  pattern = patterns?.[index] ?? patterns?.[0];
  notes = pattern ? sequencer(pattern) : null;
  stepTick = 0;
  const level = gameData.levels[index];
  game = platformer(level);
  if (point) game.restoreCheckpoint(point);
  render = artwork(canvas, level, index, gameData.skin);
  prior = current = game.state();
  $("level").textContent =
    String(index + 1).padStart(2, "0") + "  /  " + level.name;
  $("card").hidden = true;
  debt = 0;
  time = 0;
  status();
  render(game, current, 0, false);
  loop.start();
}
function finish() {
  clear();
  $("result").textContent =
    current.collected + " bells · " + current.falls + " falls";
  const end = stage + 1 === gameData.levels.length;
  progress?.begin(end ? 0 : stage + 1);
  document.querySelector("h2").textContent = end
    ? "All bells restored"
    : "Shrine reached";
  $("next").textContent = end ? "Play again" : "Next ridge →";
  $("card").hidden = false;
  $("next").focus({ preventScroll: true });
  if (sound) stopTimer = setTimeout(() => loop.pause(), 750);
  else loop.pause();
}
function restart() {
  start(stage);
  progress?.begin(stage);
  canvas.focus({ preventScroll: true });
}
$("reset").onclick = restart;
$("next").onclick = () => {
  start((stage + 1) % gameData.levels.length);
  canvas.focus({ preventScroll: true });
};
const codes = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  KeyW: "jump",
  ArrowUp: "jump",
  Space: "jump",
};
window.addEventListener("keydown", (e) => {
  if (e.altKey || e.metaKey || e.ctrlKey || current.won || !loop.active) return;
  if (e.code === "KeyR" && !e.repeat) {
    restart();
    return;
  }
  if (
    !Object.hasOwn(codes, e.code) ||
    (e.target instanceof HTMLButtonElement && e.code === "Space")
  )
    return;
  e.preventDefault();
  keys.add(e.code);
  if (!e.repeat && codes[e.code] === "jump") queued = true;
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", clear);
for (const id of ["left", "right", "jump"]) {
  const b = $(id);
  b.addEventListener("pointerdown", (e) => {
    if (current.won || !loop.active) return;
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    touch.set(e.pointerId, id);
    if (id === "jump") queued = true;
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    b.addEventListener(type, (e) => touch.delete(e.pointerId));
}
function down(name) {
  for (const code of keys) if (codes[code] === name) return true;
  for (const value of touch.values()) if (value === name) return true;
  return false;
}
function frame(dt) {
  if (current.won) return;
  debt += Math.min(5, dt * 60);
  const direction = Number(down("right")) - Number(down("left"));
  while (debt >= 1 - 1e-8 && !current.won) {
    prior = current;
    const events = game.step({ direction, jump: queued || down("jump") });
    queued = false;
    current = game.state();
    if (events.length) {
      status();
      if (
        progress &&
        events.some((e) => e === "bell" || e === "checkpoint" || e === "fall")
      )
        progress.queue(stage, game);
    }
    for (const event of events) {
      if (pattern) {
        if (event === "fall") prior = current;
        const v = gameData.score.effects[event];
        chime(
          noteHz(v.note),
          v.durationMs / 1000,
          v.gain / 100,
          v.wave,
          "effect",
          event,
        );
        continue;
      }
      if (event === "fall") {
        prior = current;
        chime(120);
      }
      if (event === "jump") chime(330, 0.1);
      if (event === "bell") chime(660 * 2 ** (current.collected / 12), 0.5);
      if (event === "checkpoint") chime(523);
      if (event === "finish") chime(1046, 0.7);
    }
    debt = Math.max(0, debt - 1);
    const beat = Math.floor(time * 2);
    time += 1 / 60;
    if (pattern) {
      if (sound && !current.won)
        for (const hz of notes(stepTick))
          chime(
            hz,
            pattern.durationMs / 1000,
            pattern.gain / 100,
            pattern.wave,
            "music",
          );
      stepTick++;
    } else if (sound && Math.floor(time * 2) !== beat && !current.won) {
      const step = [0, 7, 12, 16, 11, 7, 4, 7, 2, 9, 14, 18, 16, 14, 9, 7][
        beat % 16
      ];
      chime(146.83 * 2 ** ((step + stage * 2) / 12), 0.82, 0.024);
    }
  }
  if (current.won) {
    render(game, current, reduced.matches ? 0 : time, false);
    finish();
    return;
  }
  const mix = (k) => prior[k] + (current[k] - prior[k]) * debt;
  render(
    game,
    { ...current, x: mix("x"), y: mix("y") },
    reduced.matches ? 0 : time,
    !!direction,
  );
}
const loop = visibleLoop(canvas, frame, (active) => {
  if (!active) clear();
  if (context && sound)
    (active ? context.resume() : context.suspend()).catch(() => {});
});
start(progress?.saved?.stage ?? 0, progress?.saved?.point);
