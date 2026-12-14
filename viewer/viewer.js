import { display } from "./render.js";
import * as T from "./three.module.min.js";
import { GLTFLoader } from "./loaders/GLTFLoader.js";
import { assetRegistry, fetchAsset } from "./assets.js";

const $ = (s) => document.querySelector(s);
const canvas = $("canvas"),
  status = $("p"),
  detail = $("#detail"),
  motion = $("#motion"),
  shadow = $("#shadow");
async function start() {
  let renderer;
  const scene = new T.Scene(),
    perspective = new T.PerspectiveCamera(39, 1, 0.01, 500),
    orthographic = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 500);
  scene.background = new T.Color(0xd9e7e9);
  const sun = new T.DirectionalLight(0xffecd3, 2.6);
  sun.position.set(4, 8, 4);
  sun.castShadow = true;
  sun.shadow.normalBias = 0.018;
  scene.add(new T.HemisphereLight(0xfff9ea, 0x9aacab, 1.85), sun, sun.target);
  const loader = new GLTFLoader();
  const base = new URL("./", location.href);
  const response = await fetch("models.json", {
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok) throw Error("No model catalog");
  const { ids, manifest } = await response.json();
  const registry = assetRegistry(manifest, 64 * 1024 * 1024);
  $("h1").textContent = ids.join(" / ");
  const loaded = new Map();
  let dirty = true,
    active,
    angle = 0.42,
    aspect = 1,
    scale = 1;
  const focus = new T.Vector3();
  const screen = display(canvas, perspective, {
    webgl2(context) {
      renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
      renderer.shadowMap.type = T.PCFShadowMap;
      return {
        resize(size, camera) {
          dirty = true;
          aspect = size.aspect;
          renderer.setSize(size.width, size.height, false);
          camera.near = scale / 1000;
          camera.far = scale * 200;
          if (camera === perspective) camera.aspect = aspect;
          else {
            const half = (0.66 * scale) / Math.min(1, aspect);
            Object.assign(camera, {
              left: -half * aspect,
              right: half * aspect,
              top: half,
              bottom: -half,
            });
          }
          camera.updateProjectionMatrix();
        },
        render(camera) {
          renderer.render(scene, camera);
        },
        lost() {
          status.textContent = "Graphics paused. Waiting for recovery…";
        },
        restore() {
          renderer.shadowMap.type = T.PCFShadowMap;
          if (active) shadows();
          dirty = true;
        },
        dispose() {
          renderer.dispose();
        },
      };
    },
  });
  $("#camera").onchange = (e) =>
    screen.switchCamera(
      e.target.value === "orbit" ? perspective : orthographic,
    );
  function pose() {
    dirty = true;
    active.mixer.stopAllAction();
    const clip = active.actor.animations.find((c) => c.name === motion.value);
    if (clip) active.mixer.clipAction(clip).play();
  }
  function frame() {
    const bounds = new T.Box3().setFromObject(active.actor.scene);
    bounds.getCenter(focus);
    scale = Math.max(0.05, bounds.getSize(new T.Vector3()).length());
    screen.resize();
    sun.position.copy(focus).addScaledVector(new T.Vector3(2, 4, 2), scale);
    sun.target.position.copy(focus);
    Object.assign(sun.shadow.camera, {
      left: -scale * 2,
      right: scale * 2,
      top: scale * 2,
      bottom: -scale * 2,
      near: 0.01,
      far: scale * 10,
    });
    sun.shadow.camera.updateProjectionMatrix();
  }
  function shadows() {
    dirty = true;
    const size = Number(shadow.value);
    renderer.shadowMap.enabled = !!size;
    sun.castShadow = !!size;
    active.group.traverse((o) => {
      if (o.isMesh) o.material.needsUpdate = true;
    });
    if (size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
  }
  async function select() {
    detail.disabled = true;
    const level = detail.value;
    try {
      if (!loaded.has(level)) {
        const group = new T.Group();
        const models = [];
        for (const id of ids) {
          const data = await fetchAsset(registry.get(id + "_" + level), base);
          const model = await loader.parseAsync(data.buffer, "");
          group.add(model.scene);
          models.push(model);
        }
        group.traverse((obj) => {
          if (obj.isMesh) obj.receiveShadow = obj.castShadow = true;
        });
        const actor = models[0];
        loaded.set(level, {
          actor,
          group,
          mixer: new T.AnimationMixer(actor.scene),
        });
      }
      if (active) {
        active.mixer.stopAllAction();
        scene.remove(active.group);
      }
      active = loaded.get(level);
      scene.add(active.group);
      if (motion.options.length === 1) {
        for (const clip of active.actor.animations)
          motion.add(new Option(clip.name, clip.name));
        if (
          motion.options.length > 1 &&
          !matchMedia("(prefers-reduced-motion: reduce)").matches
        )
          motion.selectedIndex = 1;
      }
      frame();
      pose();
      shadows();
    } finally {
      detail.disabled = false;
    }
  }
  function error() {
    status.textContent =
      "Model unavailable. Check the files and WebGL 2 support.";
  }
  await select();
  motion.onchange = pose;
  shadow.onchange = shadows;
  detail.onchange = () => select().catch(error);
  $("#reset").onclick = () => {
    angle = 0.42;
  };
  let lastX;
  canvas.onpointerdown = (e) => {
    lastX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) {
      angle -= (e.clientX - lastX) * 0.01;
      lastX = e.clientX;
    }
  };
  canvas.onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
      angle += e.key === "ArrowLeft" ? -0.15 : 0.15;
      e.preventDefault();
    }
  };
  let last = 0,
    renderedAngle;
  canvas.addEventListener("webglcontextrestored", () => {
    dirty = true;
  });
  window.addEventListener("pageshow", () => {
    dirty = true;
  });

  function draw(ms) {
    if (document.hidden || renderer.getContext().isContextLost()) return;
    const camera = screen.camera;
    if (!dirty && !motion.value && renderedAngle === angle) {
      last = ms;
      return;
    }
    dirty = false;
    renderedAngle = angle;
    active.mixer.update(Math.min(0.06, (ms - last) / 1000));
    last = ms;
    const distance = (scale * 1.8) / Math.min(1, aspect);
    camera.position
      .set(
        Math.sin(angle) * distance,
        0.28 * distance,
        Math.cos(angle) * distance,
      )
      .add(focus);
    camera.lookAt(focus);
    if (!screen.draw()) return;
    const label =
      renderer.info.render.triangles +
      " triangles · " +
      renderer.info.render.calls +
      " draws · " +
      active.actor.scene.userData.collisions.length +
      " collision box" +
      (active.actor.scene.userData.collisions.length === 1 ? "" : "es");
    if (status.textContent !== label) status.textContent = label;
  }
  renderer.setAnimationLoop(draw);
  window.addEventListener("pagehide", (e) => {
    if (e.persisted) return;
    renderer.setAnimationLoop(null);
    const resources = new Set();
    for (const { group, mixer } of loaded.values()) {
      mixer.stopAllAction();
      group.traverse((obj) => {
        if (!obj.isMesh) return;
        for (const item of [
          obj.skeleton,
          obj.geometry,
          obj.material,
          obj.material.map,
          obj.material.normalMap,
        ])
          if (item) resources.add(item);
      });
    }
    for (const resource of resources) {
      resource.source?.data?.close?.();
      resource.dispose();
    }
    sun.shadow.dispose();
    screen.destroy();
  });
}
start().catch((error) => {
  console.error(error);
  status.textContent =
    "Model unavailable. Check the files and WebGL 2 support.";
});
