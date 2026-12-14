import { actions, messages, checkpoints } from "./engine/player.js";
import { world2D } from "./engine/scene.js";
import { board, directions } from "./board.js";
const $ = (selector) => document.querySelector(selector);
const canvas = $("canvas"),
  ctx = canvas.getContext("2d");
const info = $("[role=status]"),
  sound = $("#audio");
const xy = (i) => [(i % 8) * 100 + 50, Math.floor(i / 8) * 100 + 50];
function box(x, y, w, h, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}
function poly(points, color) {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}
function crystal(cell, lit) {
  const [x, y] = xy(cell);
  ctx.save();
  ctx.translate(x, y);
  const colors = lit
    ? ["#caffef", "#58e2be", "#1bac9c", "#087e88"]
    : ["#fff1bf", "#ffce64", "#fb9335", "#ce592d"];
  ctx.shadowColor = colors[2];
  ctx.shadowBlur = 18;
  poly(
    [
      [0, -37],
      [29, -10],
      [22, 19],
      [0, 35],
      [-22, 19],
      [-29, -10],
    ],
    colors[2],
  );
  ctx.shadowBlur = 0;
  poly(
    [
      [0, -37],
      [29, -10],
      [0, -4],
      [-29, -10],
    ],
    colors[1],
  );
  poly(
    [
      [0, -37],
      [0, -4],
      [-29, -10],
    ],
    colors[0],
  );
  poly(
    [
      [0, -4],
      [29, -10],
      [22, 19],
      [0, 35],
    ],
    colors[3],
  );
  poly(
    [
      [-29, -10],
      [0, -4],
      [0, 35],
    ],
    colors[1],
  );
  ctx.restore();
}
function player(cell) {
  const [x, y] = xy(cell);
  box(x - 30, y - 22, 60, 57, 21, "#7263a1");
  box(x - 30, y - 30, 60, 57, 21, "#d6caff");
  box(x - 21, y - 17, 42, 31, 13, "#282746");
  for (const offset of [-10, 6]) box(x + offset, y - 8, 5, 12, 2, "#a6fff3");
  box(x - 9, y - 35, 18, 8, 4, "#fff5cd");
}
function draw(level, state) {
  ctx.fillStyle = "#101925";
  ctx.fillRect(0, 0, 800, 600);
  for (let cell = 0; cell < 48; cell++) {
    const [x, y] = xy(cell),
      wall = level.walls.has(cell);
    box(x - 47, y - 47, 94, 94, 14, wall ? "#263853" : "#192534");
    box(x - 47, y - 47, 94, wall ? 80 : 89, 14, wall ? "#506786" : "#222f40");
    if (wall) {
      box(x - 42, y - 42, 84, 70, 11, "#3d526f");
      for (let i = -1; i <= 1; i++)
        box(x + i * 15 - 3, y - 18, 6, 20, 3, "#2b3c54");
    } else box(x - 3, y - 5, 6, 6, 3, "#334559");
  }
  for (const cell of level.goals) {
    const [x, y] = xy(cell);
    ctx.save();
    ctx.strokeStyle = "#63e7cd";
    ctx.lineWidth = 4;
    ctx.shadowBlur = 12;
    ctx.shadowColor = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(x, y, 37, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  state.stones.forEach((i) => crystal(i, level.goals.includes(i)));
  player(state.player);
}
const translate = messages(
  {
    hint: "Push the crystals onto the rings. Use arrows or swipe.",
    won: "All crystals aligned. Puzzle solved!",
    steps: "MOVES",
    undo: "Undo",
    reset: "Reset",
    on: "Sound on",
    off: "Sound off",
    silent: "Silent",
    settings: "Settings",
    captions: "Sound captions",
    motion: "Reduce motion",
    Left: "Left",
    Right: "Right",
    Up: "Up",
    Down: "Down",
    step: "[Step]",
    push: "[Crystal moved]",
    win: "[Chime]",
    save: "Progress could not be saved.",
    language: "Language",
    move: "Move",
    keys: "Movement keys · physical positions",
    defaults: "Restore WASD",
  },
  {
    es: {
      hint: "Empuja los cristales a los aros con las flechas o deslizando.",
      won: "¡Todos los cristales en su sitio!",
      steps: "PASOS",
      undo: "Deshacer",
      reset: "Reiniciar",
      on: "Con sonido",
      off: "Sin sonido",
      silent: "Silencio",
      settings: "Opciones",
      captions: "Subtítulos",
      motion: "Reducir movimiento",
      Left: "Izquierda",
      Right: "Derecha",
      Up: "Arriba",
      Down: "Abajo",
      step: "[Paso]",
      push: "[Cristal movido]",
      win: "[Campana]",
      save: "No se pudo guardar la partida.",
      language: "Idioma",
      move: "Mover",
      keys: "Teclas de movimiento · posición física",
      defaults: "Restaurar WASD",
    },
  },
);
const text = (key) => translate($("#language").value, key);
let audio;
window.addEventListener("pagehide", () => {
  if (audio) {
    audio.close().catch(() => {});
    audio = undefined;
  }
  sound.setAttribute("aria-pressed", "false");
  sound.textContent = text("off");
});
function tone(frequency) {
  if (!audio || sound.getAttribute("aria-pressed") !== "true") return;
  const osc = audio.createOscillator(),
    gain = audio.createGain();
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0.07, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.2);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.21);
}
sound.onclick = async () => {
  try {
    audio ??= new AudioContext();
    await audio.resume();
    const on = sound.getAttribute("aria-pressed") !== "true";
    sound.setAttribute("aria-pressed", String(on));
    sound.textContent = text(on ? "on" : "off");
    tone(520);
  } catch {
    sound.disabled = true;
    sound.textContent = text("silent");
  }
};
async function start() {
  const [game, data] = await Promise.all(
    ["game.json", "scene.json"].map(async (file) =>
      (await fetch(file, { credentials: "omit", redirect: "error" })).json(),
    ),
  );
  const level = board(world2D(data));
  document.title = $("h1").textContent = game.name;
  const history = [level.initial];
  const moves = [];
  const defaults = { Up: "KeyW", Down: "KeyS", Left: "KeyA", Right: "KeyD" };
  const dirs = Object.keys(defaults);
  const keys = { ...defaults };
  function validKeys(map) {
    return (
      !!map &&
      typeof map === "object" &&
      Object.keys(map).length === dirs.length &&
      dirs.every(
        (dir) => typeof map[dir] === "string" && /^Key[A-Z]$/.test(map[dir]),
      ) &&
      new Set(Object.values(map)).size === dirs.length
    );
  }
  const valid = (d) =>
    !!d &&
    validKeys(d.keys) &&
    typeof d.board === "string" &&
    Array.isArray(d.moves) &&
    d.moves.length <= 10000 &&
    d.moves.every(
      (dir) => typeof dir === "string" && Object.hasOwn(directions, dir),
    ) &&
    ["en", "es"].includes(d.lang) &&
    typeof d.motion === "boolean" &&
    typeof d.captions === "boolean";
  let saves;
  $("#motion").checked = matchMedia("(prefers-reduced-motion: reduce)").matches;
  try {
    saves = checkpoints(
      localStorage,
      "lumen.prism." + location.pathname + "." + game.name,
      2,
      valid,
      (old, version) =>
        version === 1 ? { ...old, keys: { ...defaults } } : null,
    );
    const saved = saves.load();
    if (saved) {
      Object.assign(keys, saved.keys);
      $("#language").value = saved.lang;
      $("#motion").checked = saved.motion;
      $("#captions").checked = saved.captions;
      if (saved.board === JSON.stringify(data))
        for (const dir of saved.moves) {
          const last = history.at(-1),
            next = level.move(last, dir);
          if (last === next || level.won(last)) break;
          history.push(next);
          moves.push(dir);
        }
    }
  } catch {
    saves = null;
    $("#saveError").textContent = text("save");
  }
  function save() {
    if (!saves) return;
    try {
      saves.save({
        moves,
        keys,
        board: JSON.stringify(data),
        lang: $("#language").value,
        motion: $("#motion").checked,
        captions: $("#captions").checked,
      });
    } catch {
      $("#saveError").textContent = text("save");
    }
  }
  function render() {
    const state = history.at(-1),
      won = level.won(state);
    canvas.dataset.state = won ? "won" : "playing";
    info.textContent = text(won ? "won" : "hint");
    canvas.setAttribute("aria-label", info.textContent);
    document.documentElement.lang = $("#language").value;
    $(".count small").textContent = text("steps");
    $("#undo").textContent = text("undo");
    $("#reset").textContent = text("reset");
    sound.textContent = text(
      sound.disabled
        ? "silent"
        : sound.getAttribute("aria-pressed") === "true"
          ? "on"
          : "off",
    );
    $("summary").textContent = text("settings");
    $("legend").textContent = text("keys");
    $("#defaults").textContent = text("defaults");
    for (const dir of dirs) $("#label-" + dir).textContent = text(dir);
    if ($("#saveError").textContent) $("#saveError").textContent = text("save");
    $("#captions + span").textContent = text("captions");
    $("#motion + span").textContent = text("motion");
    $("#language").setAttribute("aria-label", text("language"));
    $(".arrows").setAttribute("aria-label", text("move"));
    for (const btn of document.querySelectorAll("[data-move]"))
      btn.setAttribute("aria-label", text(btn.dataset.move));
    $("output").textContent = String(history.length - 1).padStart(2, "0");
    $("#undo").disabled = history.length === 1;
    draw(level, state);
  }
  function move(dir) {
    const state = history.at(-1);
    if (level.won(state)) return;
    const next = level.move(state, dir);
    if (state === next) return;
    history.push(next);
    moves.push(dir);
    save();
    $("#cue").textContent = $("#captions").checked
      ? text(
          level.won(next)
            ? "win"
            : state.stones !== next.stones
              ? "push"
              : "step",
        )
      : "";
    if (!$("#motion").checked)
      canvas.animate([{ opacity: 0.91 }, { opacity: 1 }], { duration: 120 });
    tone(level.won(next) ? 880 : next.stones !== state.stones ? 440 : 220);
    render();
  }
  $("#undo").onclick = () => {
    if (history.length > 1) {
      history.pop();
      moves.pop();
      save();
      $("#cue").textContent = "";
    }
    render();
  };
  $("#reset").onclick = () => {
    history.length = 1;
    moves.length = 0;
    save();
    $("#cue").textContent = "";
    render();
  };
  for (const button of document.querySelectorAll("[data-move]"))
    button.onclick = () => move(button.dataset.move);
  for (const control of document.querySelectorAll(
    "details select,details input",
  ))
    control.onchange = () => {
      save();
      $("#cue").textContent = "";
      render();
    };
  function binding(dir, index) {
    return { keys: ["Arrow" + dir, keys[dir]], buttons: [12 + index] };
  }
  const input = actions(
    canvas,
    Object.fromEntries(dirs.map((dir, i) => [dir, binding(dir, i)])),
    (dir, down) => {
      if (down) move(dir);
    },
  );
  function updateBindings() {
    input.clear();
    dirs.forEach((dir, i) => {
      const select = $("#key-" + dir);
      select.value = keys[dir];
      for (const option of select.options)
        option.disabled =
          option.value !== keys[dir] &&
          Object.values(keys).includes(option.value);
      input.rebind(dir, binding(dir, i));
    });
  }
  for (const dir of dirs) {
    const label = document.createElement("label"),
      caption = document.createElement("span"),
      select = document.createElement("select");
    caption.id = "label-" + dir;
    select.id = "key-" + dir;
    for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ")
      select.add(new Option(letter, "Key" + letter));
    select.onchange = () => {
      const next = { ...keys, [dir]: select.value };
      if (validKeys(next)) {
        Object.assign(keys, next);
        save();
      }
      updateBindings();
    };
    label.append(caption, select);
    $(".bindings").append(label);
  }
  $("#defaults").onclick = () => {
    Object.assign(keys, defaults);
    updateBindings();
    save();
  };
  updateBindings();
  let padFrame,
    controller = true;
  function poll() {
    let pad;
    try {
      pad = Array.from(navigator.getGamepads()).find(Boolean);
    } catch {
      // An embedding host can deny access while the canvas remains usable.
      controller = false;
      input.poll(null);
      return;
    }
    input.poll(pad);
    if (document.activeElement === canvas)
      padFrame = requestAnimationFrame(poll);
  }
  canvas.addEventListener("focus", () => {
    if (controller && navigator.getGamepads) poll();
  });
  canvas.addEventListener("blur", () => cancelAnimationFrame(padFrame));
  let start;
  canvas.onpointerdown = (e) => {
    if (e.isPrimary) {
      canvas.focus();
      canvas.setPointerCapture(e.pointerId);
      start = [e.clientX, e.clientY];
    }
  };
  canvas.onpointerup = (e) => {
    if (!start || !e.isPrimary) return;
    const dx = e.clientX - start[0],
      dy = e.clientY - start[1];
    start = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 10)
      move(
        Math.abs(dx) > Math.abs(dy)
          ? dx > 0
            ? "Right"
            : "Left"
          : dy > 0
            ? "Down"
            : "Up",
      );
  };
  canvas.onpointercancel = () => (start = null);
  render();
  if (window.top === window) canvas.focus({ preventScroll: true });
}
start().catch(() => {
  info.textContent =
    "Board unavailable. Check scene.json using the validate command.";
});
