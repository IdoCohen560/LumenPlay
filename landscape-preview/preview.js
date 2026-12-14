import * as T from "./three.module.min.js";
import { forest } from "./forest.js";
import { detail, hidden, frustum } from "./landscape.js";
const config = await (await fetch("./forest.json")).json();
const select = (s) => document.querySelector(s);
const canvas = select("canvas"),
  renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    preserveDrawingBuffer: true,
  });
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(58, 1, 0.1, 180);
scene.background = new T.Color(0xffebca);
scene.fog = new T.Fog(0xffebca, 12, config.radius * 32);
scene.add(new T.HemisphereLight(0xfff8ef, 0x807079, 1.65));
const sun = new T.DirectionalLight(0xffdeb0, 2.35);
sun.position.set(-5, 4, -3);
scene.add(sun);
const ground = new T.MeshLambertMaterial({ color: 0x9da968 });
const world = forest(
  config,
  ({ positions, normals, indices }) => {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(positions, 3));
    g.setAttribute("normal", new T.BufferAttribute(normals, 3));
    g.setIndex(new T.BufferAttribute(indices, 1));
    const m = new T.Mesh(g, ground);
    scene.add(m);
    return m;
  },
  (m) => {
    scene.remove(m);
    m.geometry.dispose();
  },
);
const wall = new T.Mesh(
  new T.BoxGeometry(10, 11, 6),
  new T.MeshLambertMaterial({ color: 0xa76950 }),
);
wall.position.set(0, 2, 0);
scene.add(wall);
const solid = { min: [-5, -3, -3], max: [5, 7, 3] };
const capacity = (2 * config.radius + 1) ** 2 * config.trees;
const batches = [10, 4].map((n) => {
  const geometry =
    n === 4
      ? new T.ConeGeometry(0.24, 1, n).translate(0, 0.5, 0)
      : new T.LatheGeometry(
          [
            [0, 0],
            [0.24, 0.06],
            [0.115, 0.38],
            [0.19, 0.32],
            [0.08, 0.64],
            [0.135, 0.56],
            [0, 1],
          ].map(([x, y]) => new T.Vector2(x, y)),
          n,
        );
  const mesh = new T.InstancedMesh(
    geometry,
    new T.MeshLambertMaterial({ flatShading: true }),
    capacity,
  );
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
});
const matrix = new T.Matrix4(),
  tint = new T.Color();
let step = 0;
function draw() {
  const start = performance.now();
  const { x, z } = config.route[step],
    stats = world.move({ x, z });
  const moveMs = performance.now() - start;
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(1600000 / (w * h)));
  renderer.setSize(w * ratio, h * ratio, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  camera.position.set(x, 8, z);
  camera.lookAt(x, 0, z - 22);
  camera.updateMatrixWorld();
  const sees = frustum(
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .elements,
  );
  const eye = camera.position.toArray(),
    cull = select("input").checked;
  // Only use the wall when the complete solid is beyond the near plane.
  const useWall = z > 5;
  let outside = 0,
    blocked = 0;
  for (const mesh of batches) mesh.count = 0;
  for (const { value } of world.cells.entries())
    for (const tree of value.trees) {
      tree.level = detail(
        Math.hypot(tree.x - x, tree.z - z),
        config.lod,
        tree.level,
        1,
      );
      if (cull && !sees(tree)) {
        outside++;
        continue;
      }
      if (cull && useWall && hidden(eye, tree, solid)) {
        blocked++;
        continue;
      }
      const mesh = batches[tree.level],
        i = mesh.count++;
      const s = tree.h;
      mesh.setMatrixAt(
        i,
        matrix.makeScale(s, s, s).setPosition(tree.x, tree.y, tree.z),
      );
      mesh.setColorAt(
        i,
        tint.setHSL(0.39 - (s - 4) * 0.022, 0.43, 0.25 + (s - 2) * 0.042),
      );
    }
  for (const mesh of batches) {
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  renderer.render(scene, camera);
  const [near, far] = batches.map((b) => b.count);
  const report = {
    ...stats,
    step,
    moveMs,
    near,
    far,
    outside,
    blocked,
    calls: renderer.info.render.calls,
    geometries: renderer.info.memory.geometries,
  };
  select("output").value = "View " + (step + 1) + " / " + config.route.length;
  select("p").textContent =
    report.calls +
    " draws · " +
    near +
    " near · " +
    far +
    " distant · " +
    outside +
    " outside · " +
    blocked +
    " occluded · " +
    stats.resident +
    " cells";
  canvas.dataset.report = JSON.stringify(report);
}
for (const [button, delta] of [
  ["#next", 1],
  ["#prev", -1],
])
  select(button).onclick = () => {
    step = (step + delta + config.route.length) % config.route.length;
    draw();
  };
select("input").onchange = draw;
new ResizeObserver(draw).observe(canvas);
canvas.addEventListener("webglcontextrestored", draw);
draw();
