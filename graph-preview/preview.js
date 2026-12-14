import { particles } from "./effects.js";
import { warmup } from "./shaders.js";
import { compile } from "./compile.js";
let initial;
const $ = (id) => document.getElementById(id);
const gl = $("surface").getContext("webgl2", { preserveDrawingBuffer: true });
const ctx = $("dust").getContext("2d");
let draft, valid;
function field(parent, name, value, write, choices) {
  const label = document.createElement("label");
  label.textContent = name;
  const input = document.createElement(choices ? "select" : "input");
  if (choices)
    for (const option of choices) input.add(new Option(option, option));
  else if (typeof value === "number") {
    input.type = "number";
    input.step = "any";
  } else input.type = Array.isArray(value) ? "text" : "color";
  input.value = value;
  input.oninput = () => {
    write(
      input.type === "number"
        ? input.valueAsNumber
        : Array.isArray(value)
          ? input.value.split(",").map((v) => (v.trim() ? Number(v) : NaN))
          : input.value,
    );
    $("save").disabled = true;
    $("status").textContent = "Recompile to save changes.";
  };
  label.append(input);
  parent.append(label);
}
function reset() {
  draft = structuredClone(initial);
  $("nodes").replaceChildren();
  $("emitter").replaceChildren();
  for (const node of draft.nodes) {
    const row = document.createElement("article"),
      title = document.createElement("strong");
    title.textContent =
      node.id + " · " + node.op + (node.id === draft.output ? " → output" : "");
    row.append(title);
    node.inputs.forEach((input, i) =>
      field(
        row,
        node.id + " " + (i ? "B" : "A"),
        input,
        (v) => (node.inputs[i] = v),
        draft.nodes.map((n) => n.id),
      ),
    );
    if (node.op !== "mix")
      field(row, node.id + " tint", node.color, (v) => (node.color = v));
    if (node.op !== "color")
      field(row, node.id + " weight", node.weight, (v) => (node.weight = v));
    $("nodes").append(row);
  }
  for (const [k, v] of Object.entries(draft.burst))
    field($("emitter"), k, v, (value) => (draft.burst[k] = value));
  apply();
}
function draw() {
  const t = $("tick").valueAsNumber;
  const pool = particles(valid.burst, 640, 640, "low");
  pool.burst(320, 320);
  for (let i = 0; i < t; i++) pool.step();
  ctx.clearRect(0, 0, 640, 640);
  const stats = pool.frame((x, y, r, a, c) => {
    ctx.globalAlpha = a;
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });
  $("stats").textContent =
    "Tick " +
    t +
    " · " +
    stats.drawn +
    " drawn · " +
    stats.live +
    " live · low tier";
}
function apply() {
  $("save").disabled = true;
  try {
    const result = compile(draft, particles);
    if (!gl || gl.isContextLost()) throw Error("WebGL2 unavailable");
    const programs = warmup(gl, { surface: result.variant }, "low");
    try {
      gl.useProgram(programs.get("surface"));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } finally {
      gl.useProgram(null);
      programs.dispose();
    }
    valid = structuredClone(draft);
    $("tick").max = valid.burst.life;
    draw();
    $("tick").disabled = false;
    document.querySelector("pre").textContent = result.variant.fragment;
    $("status").textContent = result.order.join(" → ");
    $("save").disabled = false;
  } catch (e) {
    $("status").textContent = e.message;
  }
}
$("save").onclick = () => {
  const a = document.createElement("a");
  a.download = "graph.json";
  a.href = URL.createObjectURL(new Blob([JSON.stringify(valid)]));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
};
$("tick").oninput = draw;
$("apply").onclick = apply;
async function load() {
  $("status").textContent = "Loading graph…";
  $("reset").disabled = true;
  try {
    const response = await fetch("graph.json", {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw Error("Graph unavailable");
    initial = await response.json();
    reset();
    $("apply").disabled = false;
    $("reset").textContent = "Reset";
    $("reset").onclick = reset;
  } catch {
    $("status").textContent =
      "Could not load graph.json. Check the file and try again.";
    $("reset").textContent = "Try again";
    $("reset").onclick = load;
  } finally {
    $("reset").disabled = false;
  }
}
load();
