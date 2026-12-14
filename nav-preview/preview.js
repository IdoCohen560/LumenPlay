import { observer, actions, senses } from "./behavior.js";
const initial = await (await fetch("./nav.json")).json();
let data, agent, trace;
const get = (s) => document.querySelector(s),
  canvas = get("canvas"),
  g = canvas.getContext("2d");
const slider = get("input");
slider.max = initial.frames.length - 1;
const size = Math.min(
  96,
  Math.floor(1440 / Math.max(initial.rows[0].length, initial.rows.length)),
);
canvas.width = size * initial.rows[0].length;
canvas.height = size * initial.rows.length;
g.scale(size, size);
function point([x, y], color, r) {
  g.beginPath();
  g.arc(x + 0.5, y + 0.5, r, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
}
function show(i) {
  const step = trace[i],
    frame = data.frames[i];
  slider.value = i;
  get("output").value = "Tick " + i + " / " + slider.max;
  get("#prev").disabled = i === 0;
  get("#next").disabled = i === trace.length - 1;
  g.fillStyle = "#0a131c";
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (const [k, f] of agent.mesh.faces.entries()) {
    g.fillStyle = f.dynamic ? "#49816e" : k % 2 ? "#233c50" : "#28445b";
    g.fillRect(f.x + 0.02, f.y + 0.02, f.width - 0.04, f.height - 0.04);
  }
  for (const [x, y] of frame.obstacles) {
    g.fillStyle = "#ff8273";
    g.fillRect(x + 0.05, y + 0.05, 0.9, 0.9);
  }
  g.beginPath();
  g.strokeStyle = "#79c9ad";
  g.lineWidth = 0.075;
  g.moveTo(data.start[0] + 0.5, data.start[1] + 0.5);
  for (const item of trace.slice(0, i + 1))
    g.lineTo(item.position[0] + 0.5, item.position[1] + 0.5);
  g.stroke();
  const [x, y] = frame.target;
  g.save();
  g.translate(x + 0.5, y + 0.5);
  g.rotate(Math.PI / 4);
  g.fillStyle = "#f9bc76";
  g.fillRect(-0.27, -0.27, 0.54, 0.54);
  g.restore();
  for (const p of frame.sounds) {
    point(p, "#caa1fa", 0.41);
    point(p, "#233c50", 0.31);
    point(p, "#caa1fa", 0.18);
  }
  point(step.position, "#7ef1cc", 0.26);
  get("h2").textContent = step.action ?? "No action";
  get("#facts").textContent =
    (step.facts.join(", ") || "No stimuli") +
    (step.interrupted ? " · interrupted " + step.interrupted : "");
  get("#trace").textContent = step.trace.join(" → ");
  get("#budget").textContent =
    step.route +
    " · " +
    step.work +
    "/" +
    data.searchBudget +
    " search operations · " +
    step.trace.length +
    "/" +
    data.nodeBudget +
    " nodes" +
    (step.cancelled ? " · previous route cancelled" : "");
  drawTree(step);
  canvas.dataset.state = JSON.stringify(step);
}
get("#prev").onclick = () => show(+slider.value - 1);
get("#next").onclick = () => show(+slider.value + 1);
slider.oninput = () => show(+slider.value);

let selected = initial.tree.root;
const byId = (id) => data.tree.nodes.find((n) => n.id === id);
function drawTree(step) {
  const graph = get("#graph");
  graph.replaceChildren();
  function append(id, container) {
    const node = byId(id),
      index = step.trace.indexOf(id);
    const group = document.createElement("div");
    const button = document.createElement("button");
    const visited = index >= 0;
    const result =
      node.op === "when" && visited
        ? step.facts.includes(node.key)
          ? " ✓"
          : " ×"
        : "";
    button.textContent =
      (visited ? index + 1 : "·") +
      "  " +
      id +
      "   " +
      node.op +
      (node.key === "-" ? "" : " " + node.key) +
      result;
    button.dataset.node = id;
    if (visited) button.dataset.order = index + 1;
    button.classList.toggle("chosen", visited && node.op === "action");
    button.setAttribute("aria-pressed", String(id === selected));
    button.onclick = () => {
      selectNode(id);
      get("#message").textContent = "";
      drawTree(step);
      get('[aria-pressed="true"]').focus();
    };
    group.append(button);
    container.append(group);
    for (const child of node.children) append(child, group);
  }
  append(data.tree.root, graph);
  get("#visit").disabled = !trace.some(
    (s, i) => i > +slider.value && s.trace.includes(selected),
  );
}
function selectNode(id) {
  selected = id;
  const n = byId(id);
  get("#selected").textContent = id;
  const keys =
    n.op === "when"
      ? senses
      : n.op === "action"
        ? actions
        : ["sequence", "select"];
  get("#rule").replaceChildren(...keys.map((k) => new Option(k, k)));
  get("#rule").value = n.key === "-" ? n.op : n.key;
}
function replay(doc) {
  const trial = observer(doc);
  const steps = doc.frames.map((f) => trial.step(f));
  const limited = steps.findIndex((s) => s.limited);
  if (limited >= 0) throw Error("DECISION_LIMIT at tick " + limited);
  data = doc;
  agent = trial;
  trace = steps;
  selectNode(selected);
  show(+slider.value);
}
get("#apply").onclick = () => {
  const next = structuredClone(data);
  const n = next.tree.nodes.find((n) => n.id === selected);
  n[n.key === "-" ? "op" : "key"] = get("#rule").value;
  try {
    replay(next);
    get("#message").textContent = "Replayed " + trace.length + " ticks";
  } catch (e) {
    get("#message").textContent = e.message;
  }
};
get("#visit").onclick = () => {
  const index = trace.findIndex(
    (s, i) => i > +slider.value && s.trace.includes(selected),
  );
  if (index >= 0) show(index);
};
get("#reset").onclick = () => {
  selected = initial.tree.root;
  slider.value = 0;
  replay(initial);
  get("#message").textContent = "Original graph restored";
};
get("#save").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)]));
  a.download = "nav.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
};
replay(initial);
