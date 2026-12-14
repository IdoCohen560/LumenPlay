import { $, button, viewport, read } from "./render.js";
import { apply, replay } from "./document.js";
import { parseJSON } from "./json.js";
import { review, combine } from "./proposal.js";
import { zipSync } from "./zip.js";
const view = await viewport(),
  initial = view.project,
  encoder = new TextEncoder();
const base = JSON.parse(new TextDecoder().decode(await read("revision.json")));
const entities = () => view.project.scene.entities;
let pending,
  selected = entities().at(-1)?.id,
  preview = false,
  groups = [],
  redo = [],
  drag;
const current = () => entities().find((e) => e.id === selected);
const num = (id) => $(id).valueAsNumber;
const status = (message) => ($("status").textContent = message);
$("title").textContent = initial.title;
function tab(name) {
  for (const [id, panel] of [
    ["object", "transform"],
    ["motion", "key"],
    ["talk", "dialog"],
  ]) {
    $(id).classList.toggle("active", id === name);
    $(panel).hidden = name !== id;
  }
}
for (const id of ["object", "motion", "talk"]) $(id).onclick = () => tab(id);
function motion(frame) {
  const [x, y, z] = frame.camera;
  $("cx").value = x;
  $("cy").value = y;
  $("zoom").value = z;
  $("light").value = frame.light;
  $("pose").value = frame.pose;
  $("cut").checked = !!view.project.sequence.shots.find(
    (s) => s.at === frame.time,
  )?.cut;
}
view.onSeek = motion;
function select(id) {
  selected = id;
  preview = false;
  refresh(view.project);
  tab("object");
}
function refresh(doc) {
  const { scene, sequence } = doc;
  if (!scene.entities.some((e) => e.id === selected))
    selected = scene.entities.at(-1)?.id;
  view.update(doc, selected, preview);
  $("preview").textContent = preview ? "Edit scene" : "Preview";
  $("undo").disabled = !groups.length;
  $("redo").disabled = !redo.length;
  $("tree").replaceChildren();
  function children(parent, depth) {
    for (const e of entities().filter((e) => (e.parent ?? null) === parent)) {
      const b = button("  ".repeat(depth) + "◇  " + e.id, () => select(e.id));
      b.classList.toggle("active", selected === e.id);
      $("tree").append(b);
      children(e.id, depth + 1);
    }
  }
  children(null, 0);
  const e = current();
  $("selected").textContent = e?.id ?? "No selection";
  $("parent").replaceChildren(
    new Option("Scene root", ""),
    ...entities()
      .filter((item) => item !== e)
      .map((item) => new Option(item.id, item.id)),
  );
  $("parent").value = e?.parent ?? "";
  for (const input of $("transform").querySelectorAll("input,select,button"))
    input.disabled = !e;
  if (e) {
    const [a, b, c, d, x, y] = e.transform;
    $("x").value = x;
    $("y").value = y;
    $("sx").value = Math.hypot(a, b);
    $("sy").value = (a * d - b * c) / Math.hypot(a, b);
    $("angle").value = (Math.atan2(b, a) * 180) / Math.PI;
  }
  motion(view.frame);
  $("shots").replaceChildren(
    ...sequence.shots.map((s) =>
      button((s.cut ? "◆ Cut " : "◇ ") + s.at + "s", () => {
        view.seek(s.at);
        tab("motion");
      }),
    ),
  );
  $("lines").replaceChildren(
    ...sequence.lines.map((l) =>
      button(l.audio + " · " + l.at + "s", () => {
        view.seek(l.at);
        tab("talk");
        $("line").value = l.audio;
        $("text").value = l.text;
        $("length").value = l.duration;
        $("from").value = l.audio;
      }),
    ),
  );
  for (const id of ["from", "to"])
    $(id).replaceChildren(
      ...sequence.lines.map((l) => new Option(l.audio, l.audio)),
    );
  $("to").selectedIndex = Math.min(1, sequence.lines.length - 1);
  $("links").textContent = doc.branches
    .map((b) => b.from + " → " + b.to + " (" + b.label + ")")
    .join(" · ");
}
function change(op) {
  try {
    const group = { ops: [op] };
    const next = combine(base, [...groups, group]);
    const doc = apply(view.project, op);
    groups.push(group);
    redo = [];
    preview = false;
    if (op.op === "place") selected = op.id;
    refresh(doc);
    status("Applied " + op.op + " · " + next.ops.length + " edits");
  } catch (e) {
    refresh(view.project);
    status(e.message);
  }
}
$("undo").onclick = () => {
  redo.push(groups.pop());
  refresh(replay(initial, combine(base, groups).ops));
  status("Undone");
};
$("redo").onclick = () => {
  groups.push(redo.pop());
  refresh(replay(initial, combine(base, groups).ops));
  status("Restored");
};
$("preview").onclick = () => {
  preview = !preview;
  refresh(view.project);
  status(preview ? "Press Play or scrub to preview choices." : "Editing scene");
};
$("parent").onchange = () =>
  change({ op: "parent", id: selected, parent: $("parent").value || null });
$("update").onclick = () => {
  const [a, b, c, d] = current().transform;
  const shear = (a * c + b * d) / Math.hypot(a, b);
  const r = (num("angle") * Math.PI) / 180,
    cos = Math.cos(r),
    sin = Math.sin(r);
  change({
    op: "transform",
    id: selected,
    matrix: [
      cos * num("sx"),
      sin * num("sx"),
      cos * shear - sin * num("sy"),
      sin * shear + cos * num("sy"),
      num("x"),
      num("y"),
    ],
  });
};
$("remove").onclick = () => change({ op: "remove", id: selected });
$("set").onclick = () =>
  change({
    op: "key",
    at: view.frame.time,
    camera: [num("cx"), num("cy"), num("zoom")],
    light: num("light"),
    pose: num("pose"),
    cut: $("cut").checked,
  });
$("write").onclick = () =>
  change({
    op: "line",
    at: view.frame.time,
    id: $("line").value,
    text: $("text").value,
    duration: num("length"),
  });
$("branch").onclick = () =>
  change({
    op: "branch",
    from: $("from").value,
    to: $("to").value,
    label: $("label").value,
  });
function place(asset, { x, y }) {
  if (!view.art.has(asset)) return;
  let n = 1,
    id;
  do {
    id = asset.slice(0, 26) + "_" + n++;
  } while (entities().some((e) => e.id === id));
  change({ op: "place", id, asset, x: Math.round(x), y: Math.round(y) });
  tab("object");
}
for (const { id } of initial.sprites) {
  const { img, w, h } = view.art.get(id);
  const card = button(id, () => {
    const [x, y] = view.frame.camera;
    place(id, { x: x + 480, y: y + 270 });
  });
  const icon = document.createElement("canvas");
  icon.width = w;
  icon.height = h;
  icon.getContext("2d").drawImage(img, 0, 0);
  card.prepend(icon);
  card.draggable = true;
  card.ondragstart = (e) => e.dataTransfer.setData("text/plain", id);
  $("assets").append(card);
}
const { canvas } = view;
canvas.ondragover = (e) => e.preventDefault();
canvas.ondrop = (e) => {
  e.preventDefault();
  if (pending || $("load").closest("header").inert) return;
  place(e.dataTransfer.getData("text/plain"), view.point(e).position);
};
canvas.onpointerdown = (e) => {
  if (preview || drag || $("load").closest("header").inert) return;
  const id = view.point(e).hit;
  if (!id) return;
  select(id);
  canvas.setPointerCapture(e.pointerId);
  drag = {
    pointer: e.pointerId,
    id,
    position: view.point(e, current().parent).position,
  };
};
canvas.onlostpointercapture = () => (drag = undefined);
canvas.onpointerup = (e) => {
  if (!drag || drag.pointer !== e.pointerId || selected !== drag.id) return;
  const end = view.point(e, current().parent).position;
  const dx = end.x - drag.position.x,
    dy = end.y - drag.position.y;
  drag = undefined;
  if (dx || dy) {
    const matrix = current().transform.slice();
    matrix[4] += dx;
    matrix[5] += dy;
    change({ op: "transform", id: selected, matrix });
  }
};
function download(name, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
$("edits").onclick = () =>
  download("edits.json", JSON.stringify(combine(base, groups)));
$("save").onclick = () =>
  download("project.json", JSON.stringify(view.project));
$("zip").onclick = async () => {
  try {
    const files = {
      "project.json": encoder.encode(JSON.stringify(view.project)),
    };
    const paths = [
      "play.html",
      "style.css",
      "LICENSE",
      "studio/player.js",
      "studio/render.js",
      "studio/document.js",
      "dist/scene.js",
      "dist/cinema.js",
      ...initial.sprites.map((s) => "art/" + s.id + ".png"),
    ];
    await Promise.all(
      paths.map(
        async (path) =>
          (files[path === "play.html" ? "index.html" : path] =
            await read(path)),
      ),
    );
    download("scene.zip", zipSync(files));
    status("Player exported");
  } catch (e) {
    status(e.message);
  }
};
refresh(initial);
tab("object");

$("load").disabled = true;
const catalog = JSON.parse(
  new TextDecoder().decode(await read("templates.json")),
);
for (const starter of catalog) {
  const item = document.createElement("p");
  const command = document.createElement("code");
  command.textContent = "node cli/lumen.mjs " + starter.create + " --json";
  item.append(starter.description, command);
  $("starters").append(item);
}
function lock(value) {
  for (const el of document.querySelectorAll(
    "header,aside,#preview,#shots,#lines",
  ))
    el.inert = value;
}
$("load").disabled = false;
$("load").onclick = () => $("proposal").click();
$("proposal").onchange = async () => {
  const file = $("proposal").files[0];
  $("proposal").value = "";
  if (!file || pending) return;
  const before = view.project;
  drag = undefined;
  view.pause();
  lock(true);
  try {
    if (file.size > 65536) throw Error("UNSAFE_FILE");
    const text = new TextDecoder("utf8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    const changes = parseJSON(text, "changes", (_, code) => {
      throw Error(code);
    });
    if (!changes?.ops?.length) throw Error("EMPTY_PROPOSAL");
    const bytes = encoder.encode(JSON.stringify(before));
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    const revision =
      "sha256:" +
      Array.from(new Uint8Array(hash), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
    const { doc, report } = review(before, revision, changes);
    combine(base, [...groups, changes]);
    const cost = report.reportedCostUsdMicros;
    $("summary").textContent = [
      "Local cost $0 · Reported generation cost " +
        (cost === null ? "unknown" : "$" + (cost / 1e6).toFixed(6)) +
        " · " +
        report.bytesBefore +
        " → " +
        report.bytesAfter +
        " bytes",
      ...report.sources.map(
        (s) =>
          "Claimed author for edits " +
          (s.start + 1) +
          "–" +
          (s.start + s.count) +
          " · " +
          s.author +
          " · " +
          s.summary,
      ),
      ...(!report.sources.length ? ["No author supplied"] : []),
      "Changed · " +
        (report.diff.map((d) => d.section + " " + (d.id ?? "")).join(", ") ||
          "no net change"),
    ].join("\n");
    $("diff").textContent = JSON.stringify(
      { ops: changes.ops, report },
      null,
      2,
    );
    pending = {
      before,
      changes,
      doc,
      preview,
      selected,
      time: view.frame.time,
    };
    preview = true;
    drag = undefined;
    refresh(doc);
    $("review").hidden = false;
    status("Reviewing changes. Play or scrub before accepting.");
  } catch (e) {
    pending = undefined;
    lock(false);
    status("Proposal rejected · " + e.message);
  }
};
function resolve(accept) {
  if (!pending) return;
  const state = pending;
  pending = undefined;
  if (accept) {
    groups.push(state.changes);
    redo = [];
  }
  selected = state.selected;
  preview = state.preview;
  $("review").hidden = true;
  $("summary").textContent = $("diff").textContent = "";
  lock(false);
  refresh(accept ? state.doc : state.before);
  view.seek(state.time);
  status(
    accept
      ? "Proposal accepted. Undo reverts the entire proposal."
      : "Proposal discarded.",
  );
}
$("accept").onclick = () => resolve(true);
$("discard").onclick = () => resolve(false);
