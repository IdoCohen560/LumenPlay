import { inspect } from "./document.js";
export const $ = (id) => document.getElementById(id);
export function button(text, fn) {
  const b = document.createElement("button");
  b.textContent = text;
  b.onclick = fn;
  return b;
}
export async function read(file) {
  const response = await fetch(file);
  if (!response.ok) throw Error("Missing " + file);
  return new Uint8Array(await response.arrayBuffer());
}
export async function viewport(createVoice, interactive = false) {
  let project = JSON.parse(
    new TextDecoder().decode(await read("project.json")),
  );
  let model = inspect(project);
  const canvas = document.querySelector(".screen canvas"),
    ctx = canvas.getContext("2d"),
    art = new Map();
  await Promise.all(
    project.sprites.map(async (s) => {
      const img = new Image();
      img.src = "art/" + s.id + ".png";
      await img.decode();
      art.set(s.id, {
        img,
        w: s.frames[0][0].length,
        h: s.frames[0].length,
        ...s,
      });
    }),
  );
  document.title = project.title;
  const duration = project.sequence.duration;
  if (!interactive) $("time").max = duration;
  let time = 0,
    playing = false,
    last = 0,
    animation,
    selected,
    preview = true,
    view,
    boxes,
    frame;
  const voice = createVoice?.(
    project,
    () => {
      const state = { time, playing };
      pause();
      return state;
    },
    (state) => {
      if (state.time !== time || playing) return;
      if (state.playing || frame.choices.length) start();
    },
  );
  let layout;
  function render(elapsed = time) {
    frame = model.sample(time);
    const [x, y, z] = frame.camera;
    view = new DOMMatrix()
      .translate(480, 270)
      .scale(z)
      .translate(-480 - x, -270 - y);
    ctx.resetTransform();
    ctx.clearRect(0, 0, 960, 540);
    ctx.imageSmoothingEnabled = false;
    boxes = [];
    for (const e of project.scene.entities) {
      if (layout?.hidden.has(e.id)) continue;
      const s = art.get(e.components.sprite.asset);
      const m = view.multiply(
        layout?.poses.get(e.id) ?? new DOMMatrix(model.world.matrix(e.id)),
      );
      const left = -s.pivot[0] * s.w,
        top = -s.pivot[1] * s.h - (s.frames.length > 1 ? frame.pose * 2 : 0);
      ctx.setTransform(m);
      ctx.drawImage(
        s.img,
        (Math.floor(elapsed * s.fps) % s.frames.length) * s.w,
        0,
        s.w,
        s.h,
        left,
        top,
        s.w,
        s.h,
      );
      boxes.push({ id: e.id, m, left, top, w: s.w, h: s.h });
    }
    ctx.resetTransform();
    if (frame.light !== 1) {
      ctx.fillStyle = frame.light < 1 ? "black" : "white";
      ctx.globalAlpha = frame.light < 1 ? 1 - frame.light : 1 - 1 / frame.light;
      ctx.fillRect(0, 0, 960, 540);
      ctx.globalAlpha = 1;
    }
    if (!preview) {
      const box = boxes.find((b) => b.id === selected);
      if (box) {
        const { m, left, top, w, h } = box;
        ctx.beginPath();
        for (const [a, b] of [
          [0, 0],
          [w, 0],
          [w, h],
          [0, h],
        ]) {
          const p = m.transformPoint({ x: left + a, y: top + b });
          ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.strokeStyle = "#79ffdf";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    if (interactive) return;
    canvas.dataset.frame = JSON.stringify(frame);
    $("time").value = time;
    $("clock").textContent = time.toFixed(2) + " / " + duration + " s";
    if ($("caption").textContent !== frame.subtitle)
      $("caption").textContent = frame.subtitle;
    $("play").disabled = preview && frame.choices.length > 0;
    $("choices").replaceChildren();
    if (preview && frame.choices.length) {
      // Keep the already scheduled prompt audible until the user chooses.
      pause(true);
      for (const choice of frame.choices)
        $("choices").append(
          button(choice.label, () => {
            seek(project.sequence.lines.find((l) => l.audio === choice.to).at);
            start();
          }),
        );
    }
  }
  function pause(keepPrompt = false) {
    if (keepPrompt !== true) voice?.stop();
    playing = false;
    cancelAnimationFrame(animation);
    $("play").textContent = "Play";
  }
  function seek(at) {
    pause();
    time = at;
    render();
    api.onSeek?.(frame);
  }
  function tick(now) {
    let next =
      voice?.time() ??
      Math.min(duration, time + Math.max(0, now - last) / 1000);
    if (preview) {
      const branch = project.sequence.lines.find(
        (l) =>
          l.at > time &&
          l.at <= next &&
          project.branches.some((b) => b.from === l.audio),
      );
      if (branch) next = branch.at;
    }
    last = now;
    time = next;
    render();
    if (time === duration) pause();
    if (playing) animation = requestAnimationFrame(tick);
    else api.onSeek?.(frame);
  }
  function start() {
    if (time === duration) seek(0);
    voice?.play(time);
    if (preview && frame.choices.length) return;
    last = performance.now();
    playing = true;
    $("play").textContent = "Pause";
    animation = requestAnimationFrame(tick);
  }
  if (!interactive) {
    $("time").oninput = () => seek($("time").valueAsNumber);
    $("play").onclick = () => (playing ? seek(time) : start());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pause();
    });
  }
  const api = {
    draw: render,
    show(state, elapsed = 0) {
      time = state.at;
      const hidden = new Set(state.hidden),
        poses = new Map();
      const byId = new Map(project.scene.entities.map((e) => [e.id, e]));
      const offsets = new Map(
        state.positions.map((p) => {
          const m = model.world.matrix(p.entity);
          return [p.entity, [p.x - m[4], p.y - m[5]]];
        }),
      );
      for (const e of project.scene.entities) {
        let root = e;
        while (root.parent) {
          root = byId.get(root.parent);
          if (hidden.has(root.id)) hidden.add(e.id);
        }
        const [x, y] = offsets.get(root.id) ?? [0, 0];
        poses.set(
          e.id,
          new DOMMatrix()
            .translate(x, y)
            .multiply(new DOMMatrix(model.world.matrix(e.id))),
        );
      }
      layout = { hidden, poses };
      render(elapsed);
    },
    canvas,
    art,
    seek,
    pause,
    get project() {
      return project;
    },
    get frame() {
      return frame;
    },
    update(doc, id, mode) {
      pause();
      if (doc !== project) {
        model = inspect(doc);
        project = doc;
      }
      selected = id;
      preview = mode;
      render();
    },
    point(ev, parent) {
      const r = canvas.getBoundingClientRect();
      const p = new DOMPoint(
        ((ev.clientX - r.left) * 960) / r.width,
        ((ev.clientY - r.top) * 540) / r.height,
      );
      const hit = boxes.findLast(({ m, left, top, w, h }) => {
        const q = p.matrixTransform(m.inverse());
        return q.x >= left && q.x < left + w && q.y >= top && q.y < top + h;
      });
      const m = parent
        ? view.multiply(new DOMMatrix(model.world.matrix(parent)))
        : view;
      return { hit: hit?.id, position: p.matrixTransform(m.inverse()) };
    },
  };
  render();
  return api;
}
