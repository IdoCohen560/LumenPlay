import * as T from "../node_modules/three/build/three.module.min.js";
import {
  controls,
  loop,
  scenes,
  lerp,
  random,
  track,
  performanceBudget,
} from "../dist/index.js";
const canvas = document.querySelector("canvas"),
  button = document.querySelector("button"),
  status = document.querySelector("p"),
  stats = document.querySelector("#stats");
function fail() {
  button.disabled = true;
  document.querySelector("aside").textContent =
    "3D rendering unavailable. Try the 2D demo at /demo/.";
}
function run() {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const camera = new T.PerspectiveCamera(55, 16 / 9, 0.1, 100);
  camera.position.set(0, 2, 7);
  camera.lookAt(0, 0, -5);
  const budget = performanceBudget();
  let scale = 1;
  function resize() {
    const ratio =
      Math.min(
        devicePixelRatio,
        2,
        Math.sqrt(
          2500000 / Math.max(1, canvas.clientWidth * canvas.clientHeight),
        ),
      ) * scale;
    renderer.setSize(
      Math.max(1, canvas.clientWidth * ratio),
      Math.max(1, canvas.clientHeight * ratio),
      false,
    );
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  let target = 0,
    running = false;
  const input = controls(canvas, ["ArrowLeft", "ArrowRight"], (e) => {
    const r = canvas.getBoundingClientRect();
    target = ((e.clientX - r.left) / r.width - 0.5) * 12;
  });
  function level() {
    const rng = random(29);
    const scene = new T.Scene();
    scene.background = new T.Color(0x090a22);
    scene.fog = new T.FogExp2(0x090a22, 0.035);
    const grid = new T.GridHelper(120, 60, 0x6278ff, 0x344080);
    grid.position.set(0, -1.4, -40);
    scene.add(grid);
    const stars = new T.BufferGeometry();
    const points = new Float32Array(4500);
    for (let i = 0; i < points.length; i += 3) {
      points[i] = rng() * 100 - 50;
      points[i + 1] = rng() * 32;
      points[i + 2] = -rng() * 60;
    }
    stars.setAttribute("position", new T.BufferAttribute(points, 3));
    scene.add(
      new T.Points(
        stars,
        new T.PointsMaterial({ color: 0xbbddff, size: 0.15 }),
      ),
    );
    const ship = new T.Mesh(
      new T.ConeGeometry(0.47, 2, 5),
      new T.MeshNormalMaterial(),
    );
    ship.geometry.rotateX(-Math.PI / 2);
    ship.geometry.scale(1.6, 0.5, 1);
    ship.rotation.x = 0.28;
    scene.add(ship);
    const ring = new T.Mesh(
      new T.TorusGeometry(1.2, 0.09, 12, 64),
      new T.MeshBasicMaterial({ color: 0xffaa55 }),
    );
    scene.add(ring);
    const pulse = track(
      [
        [0, 1],
        [0.5, 1.06],
        [1, 1],
      ],
      true,
    );
    let x = 0,
      prev = 0,
      z = -16,
      oldZ = z,
      score = 0,
      t = 0;
    target = 0;
    function label() {
      status.textContent = "Rings cleared · " + score;
    }
    label();
    return {
      update(dt) {
        prev = x;
        oldZ = z;
        t += dt;
        if (!running) return;
        const axis =
          Number(input.down("ArrowRight")) - Number(input.down("ArrowLeft"));
        if (axis) target = x + axis * dt * 8;
        x = Math.min(
          4,
          Math.max(-4, x + Math.min(dt * 9, Math.max(-dt * 9, target - x))),
        );
        z += dt * 10;
        if (z >= 0) {
          if (Math.abs(x - ring.position.x) < 0.9) {
            score++;
            label();
          } else {
            running = false;
            button.textContent = "Retry";
            status.textContent = "Missed · " + score + " rings cleared";
            return;
          }
          z = oldZ = -22;
          ring.position.x = (rng() - 0.5) * 7;
        }
      },
      draw(a, elapsed) {
        const next = budget.sample(elapsed);
        if (scale !== next) {
          scale = next;
          resize();
        }
        const label =
          Math.round(budget.fps) + " FPS · " + Math.round(scale * 100) + "%";
        if (stats.textContent !== label) stats.textContent = label;
        ship.position.x = lerp(prev, x, a);
        ship.rotation.z = (prev - x) * 3;
        ring.position.z = lerp(oldZ, z, a);
        ring.scale.setScalar(pulse(t));
        grid.position.z = -40 + ((z + 22) % 2);
        renderer.render(scene, camera);
      },
      destroy() {
        scene.traverse((obj) => {
          obj.geometry?.dispose();
          obj.material?.dispose();
        });
      },
    };
  }
  const world = scenes(level());
  const game = loop(world.update, world.draw);
  button.onclick = () => {
    if (running) {
      running = false;
      button.textContent = "Resume";
      game.pause();
      return;
    }
    if (button.textContent !== "Resume") world.change(level);
    running = true;
    button.textContent = "Pause";
    canvas.focus();
    game.start();
  };
  canvas.addEventListener("webglcontextlost", () => {
    game.pause();
    status.textContent = "Graphics paused";
  });
  canvas.addEventListener("webglcontextrestored", () => {
    if (button.textContent !== "Resume") game.start();
    status.textContent = "Graphics restored";
  });
  window.addEventListener("pagehide", (e) => {
    if (e.persisted) return;
    game.destroy();
    input.destroy();
    world.destroy();
    observer.disconnect();
    renderer.dispose();
  });
  game.start();
}
if (canvas.getContext("webgl2", { antialias: true })) run();
else fail();
