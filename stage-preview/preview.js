import * as T from "./three.module.min.js";
import { walker } from "./stage.js";
import { cloth, constraints } from "./constraints.js";
import { transport } from "./cinema.js";
const data = await (await fetch("./stage.json")).json();
const walk = walker(data),
  scale = data.target.height / 1.7;
const get = (s) => document.querySelector(s),
  canvas = get("canvas"),
  slider = get("input[type=range]"),
  reduced = get("input[type=checkbox]");
slider.max = data.sequence.duration;
reduced.checked = matchMedia("(prefers-reduced-motion: reduce)").matches;
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(45, 1, 0.02, 120);
const renderer = new T.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
scene.background = new T.Color(0xc0dad9);
scene.fog = new T.Fog(0xc0dad9, 4 * scale, 16 * scale);
scene.add(new T.HemisphereLight(0xfff1dc, 0x9bbad5, 1.9));
const sun = new T.DirectionalLight(0xffe2a5, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun, sun.target);
function mesh(geometry, color, parent = scene) {
  const m = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({ color, roughness: 0.56 }),
  );
  parent.add(m);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
const dark = 0x193545,
  gold = 0xf78d32,
  ivory = 0xffe7bd,
  cyan = 0x76ffec;
const box = (x, y, z, c, parent) =>
  mesh(new T.BoxGeometry(x * scale, y * scale, z * scale), c, parent);
function ball(r, color, parent) {
  return mesh(new T.SphereGeometry(r * scale, 18, 14), color, parent);
}
const floor = box(120, 0.16, 14, 0x789c98);
floor.rotation.z = Math.atan(data.slope);
floor.position.y = -0.08 * scale * Math.hypot(1, data.slope);
for (let i = -8; i <= 20; i++) {
  const tile = box(0.8, 0.015, 0.1, 0xd4dfc9);
  tile.rotation.z = floor.rotation.z;
  tile.position.set(i * scale, walk.ground(i * scale), -0.94 * scale);
  const tower = box(1.2, 3 + Math.cos(i * 11), 1.3, 0x477883);
  tower.position.set(
    (i * 1.9 + 0.7) * scale,
    0,
    (-5 + Math.sin(i * 9)) * scale,
  );
}
const head = new T.Group();
scene.add(head);
ball(0.27, gold, head);
const visor = ball(0.245, dark, head);
visor.position.z = 0.086 * scale;
for (const side of [-1, 1]) {
  const eye = ball(0.036, cyan, head);
  eye.scale.y = 1.32;
  eye.position.set(side * 0.092 * scale, 0.04 * scale, 0.309 * scale);
  const cap = ball(0.084, ivory, head);
  cap.position.x = side * 0.258 * scale;
}
const mouth = ball(0.055, cyan, head);
mouth.position.set(0, -0.07 * scale, 0.32 * scale);
const chest = box(0.39, 0.43, 0.39, gold);
const core = ball(0.097, ivory);
const points = Array.from({ length: 15 }, (_, i) =>
  ball(
    i === 0 ? 0.15 : i === 1 ? 0.12 : i === 2 ? 0.01 : 0.085,
    i === 6 || i === 9 || i === 10 || i === 11 ? gold : dark,
  ),
);
const edges = [
  [0, 1],
  [1, 2],
  [0, 4],
  [4, 5],
  [5, 6],
  [0, 7],
  [7, 8],
  [8, 9],
  [1, 12],
  [12, 3],
  [3, 10],
  [1, 13],
  [13, 14],
  [14, 11],
];
const bones = edges.map((_, i) =>
  mesh(
    new T.CylinderGeometry(0.061 * scale, 0.069 * scale, 1, 12),
    i % 2 ? dark : ivory,
  ),
);
const up = new T.Vector3(0, 1, 0);
const vector = (arr) => new T.Vector3(...arr);
function skeleton(frame) {
  const hip = frame.hips,
    neck = [hip[0], hip[1] + 0.43 * scale, hip[2]];
  const shoulder = (side) => [
    neck[0],
    neck[1] - 0.045 * scale,
    neck[2] + 0.265 * scale * side,
  ];
  const hand = (name, side) => {
    const q = new T.Quaternion(...(frame.rotations.get(name) ?? [0, 0, 0, 1]));
    const arm = new T.Vector3(0.04, -0.435, side * 0.035).applyQuaternion(q);
    if (side === 1)
      arm.applyAxisAngle(new T.Vector3(0, 0, 1), frame.pose * 2.9);
    return arm
      .multiplyScalar(scale)
      .add(vector(shoulder(side)))
      .toArray();
  };
  const left = hand("arm_l", -1),
    right = hand("arm_r", 1);
  const elbow = (side, end) =>
    vector(shoulder(side))
      .lerp(vector(end), 0.5)
      .add(new T.Vector3(-0.06 * scale, 0, side * 0.036 * scale))
      .toArray();
  return [
    hip,
    neck,
    [hip[0], hip[1] + 0.68 * scale, hip[2]],
    elbow(-1, left),
    ...frame.legs.flatMap((l) => [l.start, l.middle, l.end]),
    left,
    right,
    shoulder(-1),
    shoulder(1),
    elbow(1, right),
  ];
}
const initial = skeleton(walk.sample(0));
const body = constraints(
  initial,
  [...edges, [4, 7], [1, 4], [1, 7], [12, 13], [0, 12], [0, 13]],
  [],
  0.085 * scale,
);
const flag = cloth(9, 11, 0.045 * scale, [0, 0, 0]);
const fabric = mesh(new T.PlaneGeometry(1, 1, 8, 10), 0xb94041);
fabric.material.side = T.DoubleSide;
fabric.frustumCulled = false;
function clothPose(pose) {
  const neck = pose[1];
  return flag.rest.map(([x, , z]) => [
    neck[0] - 0.235 * scale - z * 0.22,
    neck[1] - z * 0.96,
    neck[2] + x - 0.18 * scale,
  ]);
}
flag.body.release(clothPose(initial));
function display(frame) {
  const pose = body.points;
  points.forEach((m, i) => m.position.fromArray(pose[i]));
  edges.forEach(([a, b], i) => {
    const delta = vector(pose[b]).sub(vector(pose[a]));
    const rod = bones[i];
    rod.position.copy(vector(pose[a])).addScaledVector(delta, 0.5);
    rod.scale.y = delta.length();
    rod.quaternion.setFromUnitVectors(up, delta.normalize());
  });
  chest.position.copy(points[0].position).lerp(points[1].position, 0.58);
  chest.quaternion.copy(bones[0].quaternion);
  chest.rotateY(Math.PI / 2);
  core.position
    .copy(chest.position)
    .add(new T.Vector3(0, 0, 0.18 * scale).applyQuaternion(chest.quaternion));
  head.position.copy(points[2].position);
  head.quaternion
    .copy(bones[0].quaternion)
    .multiply(new T.Quaternion().setFromAxisAngle(up, 0.78))
    .multiply(
      new T.Quaternion(...(frame.rotations.get("head") ?? [0, 0, 0, 1])),
    );
  const [jaw, round, smile] = frame.face;
  mouth.scale.set(1.1 - 0.55 * round + smile, 0.13 + jaw * 0.85, 0.27);
  const attr = fabric.geometry.attributes.position;
  flag.body.points.forEach((p, i) => attr.setXYZ(i, ...p));
  attr.needsUpdate = true;
  fabric.geometry.computeVertexNormals();
  const focus = vector(frame.hips);
  camera.position.copy(focus).add(vector(frame.camera).multiplyScalar(scale));
  camera.lookAt(focus.x, focus.y + 0.18 * scale, focus.z);
  sun.intensity = frame.light;
  sun.position.copy(focus).add(new T.Vector3(2, 5, 3));
  sun.target.position.copy(focus);
  renderer.render(scene, camera);
  get("output").value =
    frame.time.toFixed(2) + " / " + data.sequence.duration.toFixed(2) + " s";
  get("p").textContent = frame.subtitle;
  canvas.dataset.state = JSON.stringify({
    time: frame.time,
    face: frame.face,
    audio: frame.audio,
    body: body.state,
    cloth: flag.body.state,
    events,
  });
  get("div").textContent =
    body.state + " · " + events.length + " markers · " + loaded + " voices";
}
let ctx,
  player,
  loaded = 0,
  events = [],
  last = 0,
  acc = 0,
  dirty = true;
const buffers = new Map();
const play = get("#play");
async function start() {
  play.disabled = true;
  try {
    if (!player) {
      try {
        ctx = new AudioContext();
        await ctx.resume();
      } catch {
        await ctx?.close().catch(() => {});
        ctx = undefined;
      }
      if (ctx)
        for (const id of Object.keys(data.voices)) {
          try {
            const res = await fetch("./speech/" + id + ".wav", {
              redirect: "error",
              credentials: "omit",
            });
            if (res.ok)
              buffers.set(
                id,
                await ctx.decodeAudioData(await res.arrayBuffer()),
              );
          } catch {}
        }
      loaded = buffers.size;
      const clock = ctx ?? {
        get currentTime() {
          return performance.now() / 1000;
        },
      };
      player = transport(clock, data.sequence, buffers);
      player.seek(Number(slider.value));
    }
    if (player.playing) player.pause();
    else {
      await ctx?.resume();
      if (+slider.value >= data.sequence.duration) {
        events = [];
        player.restart();
      } else player.play();
    }
    dirty = true;
  } finally {
    play.disabled = false;
  }
}
play.onclick = start;
slider.oninput = () => {
  player?.seek(+slider.value);
  body.tick(skeleton(walk.sample(+slider.value)), 12, 12);
  flag.body.release(clothPose(body.points));
  dirty = true;
};
get("#skip").onclick = () => {
  if (player) player.skip();
  else {
    const t = +slider.value,
      line = data.sequence.lines.find(
        (l) => t >= l.at && t < l.at + l.duration,
      );
    slider.value = line ? line.at + line.duration : data.sequence.duration;
  }
  dirty = true;
};
get("#fall").onclick = () => {
  player?.pause();
  body.release(skeleton(walk.sample(+slider.value)), [1, 0.4, -0.3]);
  dirty = true;
};
get("#recover").onclick = () => {
  body.recover(30);
  dirty = true;
};
reduced.onchange = () => {
  dirty = true;
};
new ResizeObserver(() => {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(1200000 / (w * h)));
  renderer.setSize(w * ratio, h * ratio, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  dirty = true;
}).observe(canvas);
canvas.addEventListener("webglcontextlost", () => {
  player?.pause();
});
canvas.addEventListener("webglcontextrestored", () => {
  dirty = true;
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) player?.pause();
  dirty = true;
});
let quiet = 0;
function update(now) {
  requestAnimationFrame(update);
  if (document.hidden) return;
  if (dirty || player?.playing) quiet = 0;
  else if (quiet >= 30) return;
  const state = player?.read();
  if (state) {
    events.push(...state.events);
    slider.value = state.time;
  }
  const frame = walk.sample(state?.time ?? +slider.value);
  const pose = skeleton(frame);
  const distance = reduced.checked ? 50 : Math.hypot(...frame.camera);
  acc = Math.min(acc + (now - last) / 1000, 0.08);
  last = now;
  let movement = 0;
  while (acc >= 1 / 60) {
    const old = body.points.map((p) => p.slice());
    const tail = flag.body.points.at(-1).slice();
    body.tick(pose, distance, 12, walk.ground);
    const pins = clothPose(body.points);
    if (distance < 12 && flag.body.state === "animated")
      flag.body.release(pins);
    flag.body.tick(pins, distance, 12, walk.ground);
    for (let i = 0; i < old.length; i++)
      movement = Math.max(
        movement,
        vector(old[i]).distanceTo(vector(body.points[i])),
      );
    movement = Math.max(
      movement,
      vector(tail).distanceTo(vector(flag.body.points.at(-1))),
    );
    quiet =
      movement < 0.00015 * scale && body.state !== "recovering" ? quiet + 1 : 0;
    acc -= 1 / 60;
    dirty = true;
  }
  if (dirty || player?.playing) {
    play.textContent = player?.playing ? "Pause" : "Play";
    display(frame);
    dirty = false;
  }
}
requestAnimationFrame(update);
addEventListener("pagehide", (e) => {
  if (!e.persisted) {
    player?.dispose();
    ctx?.close();
    renderer.dispose();
  }
});
