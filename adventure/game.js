import { islandTravel } from "./travel.js";
import { scenery } from "./scenery.js";
import { movement } from "./controls.js";
import { performanceBudget } from "./world.js";
import { checkpoints } from "./player.js";
import { validDelivery, defaultMission, defaultQuality } from "./mission.js";
import * as T from "./three.module.min.js";
import { GLTFLoader } from "./loaders/GLTFLoader.js";
import { visibleLoop } from "./visibility.js";
import { display } from "./render.js";
import { motion } from "./motion.js";
import { assetRegistry, assetStore, fetchAsset } from "./assets.js";
const $ = (s) => document.querySelector(s);
const notice = (text) => {
  $("#notice").textContent = text;
  $("#notice").hidden = !text;
};
const canvas = $("canvas");
export async function start() {
  const base = new URL("./", location.href);
  const { revision, length } = document.documentElement.dataset;
  const policy = { timeoutMs: 10000, retries: 1 };
  const release = await fetchAsset(
    { path: revision + ".json", bytes: Number(length), sha256: revision },
    base,
    undefined,
    policy,
  );
  const { game: g, manifest } = JSON.parse(new TextDecoder().decode(release));
  const mission = g.mission ?? defaultMission(g);
  const registry = assetRegistry(manifest);
  const cache = assetStore(
    registry,
    48 * 1024 * 1024,
    (a, s) => fetchAsset(a, base, s, policy),
    () => {},
  );
  $("#begin").textContent = "Loading level…";
  const initial = await cache.acquire(["level"]);
  const json = (id) =>
    JSON.parse(new TextDecoder().decode(initial.values.get(id)));
  const cues = json("cues");
  const loader = new GLTFLoader();
  const detail = matchMedia("(max-width: 600px)").matches ? "_far" : "_near";
  $("#begin").textContent = "Loading models…";
  const models = await cache.acquire([g.actor + detail, g.world + detail]);
  const [actor, world] = await Promise.all(
    [g.actor, g.world].map((id) =>
      loader.parseAsync(models.values.get(id + detail).slice().buffer, ""),
    ),
  );
  models.release();
  cache.prefetch([g.music]).catch(() => {});
  const scene = new T.Scene(),
    player = new T.Group();
  const rig = actor.scene;
  rig.scale.setScalar(0.46);
  player.add(rig);
  scene.add(world.scene, player);
  const [homeX, homeZ] = g.home;
  player.position.set(homeX, 0.04, homeZ);
  player.rotation.y = -0.28;
  const colliders = world.scene.userData.collisions.filter(
    (c) => c.center[1] + c.size[1] / 2 > 0.05,
  );
  const { inside, clear, plan } = islandTravel(g.radius, colliders);
  const mixer = new T.AnimationMixer(rig);
  const markers = [
    { phase: 0.25, name: "left" },
    { phase: 0.75, name: "right" },
  ];
  const animator = motion(
    {
      idle: { duration: 2.4 },
      walk: { duration: 0.92, sync: "legs", markers },
      run: { duration: 0.52, sync: "legs", markers },
    },
    "idle",
  );
  const actions = {};
  for (const k of ["idle", "walk", "run"]) {
    const clip = actor.animations.find((c) => c.name === g[k]).clone();
    actions[k] = mixer.clipAction(clip).play();
  }
  const sun = new T.DirectionalLight(0xffd49e, 1.9);
  sun.position.set(-4, 8, 3);
  sun.castShadow = true;
  sun.shadow.normalBias = 0.018;
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 });
  sun.shadow.mapSize.set(512, 512);
  scene.add(sun, new T.HemisphereLight(0xafcaff, 0x83649c, 1.6));
  const rim = new T.DirectionalLight(0x88caff, 2.6);
  rim.position.set(3, 3, -6);
  scene.add(rim);
  world.scene.traverse((o) => {
    if (o.isMesh) {
      o.material.color.set(0x839fd4);
      o.castShadow = o.receiveShadow = true;
    }
  });
  rig.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  const glowCanvas = document.createElement("canvas");
  glowCanvas.width = glowCanvas.height = 96;
  const ctx = glowCanvas.getContext("2d");
  const grad = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  grad.addColorStop(0, "#ffffffff");
  grad.addColorStop(0.25, "#ffffff66");
  grad.addColorStop(1, "#ffffff00");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 96, 96);
  const tex = new T.CanvasTexture(glowCanvas);
  function glow(parent, color, size, y) {
    const o = new T.Sprite(
      new T.SpriteMaterial({
        map: tex,
        color,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    );
    o.scale.setScalar(size);
    o.position.y = y;
    parent.add(o);
    return o;
  }
  let seed = 13;
  const rand = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const dust = new T.BufferGeometry();
  const dots = [];
  for (let i = 0; i < 650; i++)
    dots.push(36 * rand() - 18, 18 * rand() - 6, 16 * rand() - 14);
  dust.setAttribute("position", new T.Float32BufferAttribute(dots, 3));
  const stars = new T.Points(
    dust,
    new T.PointsMaterial({
      color: 0xffedbd,
      map: tex,
      size: 0.125,
      transparent: true,
      depthWrite: false,
    }),
  );
  scene.add(stars);
  // A single instanced batch adds a border of foliage to the island.
  const foliage = new T.InstancedMesh(
    new T.DodecahedronGeometry(1),
    new T.MeshStandardMaterial({ roughness: 0.88 }),
    165,
  );
  const dummy = new T.Object3D();
  for (let i = 0; i < foliage.count; i++) {
    const a = rand() * Math.PI * 2,
      r = 3.78 + rand() * 0.97,
      h = 0.07 + rand() * 0.23;
    dummy.position.set(Math.sin(a) * r, 0.025, Math.cos(a) * r);
    dummy.scale.set(h * 1.1, h * (0.65 + rand()), h);
    dummy.rotation.y = rand() * 4;
    dummy.updateMatrix();
    foliage.setMatrixAt(i, dummy.matrix);
    foliage.setColorAt(
      i,
      new T.Color([0x1b5968, 0x284f66, 0x368179, 0x4b608d, 0x478987][i % 5]),
    );
  }
  foliage.receiveShadow = true;
  scene.add(foliage);
  const lightGeo = new T.OctahedronGeometry(0.2);
  const ringGeo = new T.TorusGeometry(0.33, 0.018, 6, 36);
  const stops = [
    ...g.lights,
    { name: mission.home, position: g.home, color: "#ffda80" },
  ].map(({ position: [x, z], color, name }, i) => {
    const home = i === g.lights.length;
    const node = new T.Group();
    node.position.set(x, 0.04, z);
    scene.add(node);
    const mat = new T.MeshBasicMaterial({ color });
    const ring = new T.Mesh(ringGeo, mat);
    ring.rotation.x = Math.PI / 2;
    node.add(ring);
    const gem = new T.Mesh(lightGeo, mat);
    gem.scale.y = 1.6;
    node.add(gem);
    const aura = glow(node, color, 1.65, 0.73);
    if (home) {
      aura.visible = false;
      gem.visible = false;
    }
    const button = document.createElement("button");
    button.textContent = home ? "⌂" : String(i + 1);
    if (home) button.id = "home";
    button.dataset.stop = i;
    button.setAttribute("aria-label", name);
    button.onclick = () => travel(i);
    $("#points").append(button);
    return { node, gem, ring, aura, button, name, x, z, home };
  });
  const fireflies = [];
  for (const [u, v] of [
    [-0.31, 0.62],
    [0.36, 0.47],
    [-0.31, -0.29],
    [0.36, -0.28],
    [0.02, 0.18],
  ]) {
    const x = u * g.radius,
      z = v * g.radius;
    if (!inside(x, z)) continue;
    const fly = new T.Group();
    const body = new T.Mesh(
      new T.IcosahedronGeometry(0.058, 1),
      new T.MeshBasicMaterial({ color: 0xfff1a1 }),
    );
    fly.add(body);
    glow(fly, 0xffb331, 0.62, 0);
    fly.position.set(x, 0.34, z);
    fireflies.push(fly);
    scene.add(fly);
  }
  let bonus = 0;
  function showBonus() {
    $("#bonus").textContent = "✦ " + bonus + "/" + fireflies.length;
  }
  const torch = new T.PointLight(0xffca66, 4, 3);
  scene.add(torch);
  let stage = "intro",
    selected,
    index = 0,
    route = [],
    path = [],
    search,
    goal,
    muted = false,
    elapsed = 0,
    closed = false;
  let slots, saved, pending;
  function storageWarning() {
    for (const el of [$("#save-status"), $("#pause-status")]) {
      el.hidden = false;
      el.textContent = "Local saves unavailable. You can still play.";
    }
  }
  if (g.saveSlot) {
    try {
      const digest = document.body.dataset.progress;
      if (!digest) throw Error("Missing progress digest");
      slots = checkpoints(
        localStorage,
        "lumen.adventure." + base.pathname + "." + g.saveSlot + "." + digest,
        1,
        (value) => validDelivery(value, mission.routes, fireflies.length),
      );
      saved = slots.load();
      if (saved) {
        const route = mission.routes[saved.branch];
        $("#continue").textContent =
          "Continue · " +
          route.label +
          " · " +
          saved.completed +
          "/" +
          route.stops.length;
        $("#continue").hidden = false;
      }
    } catch {
      slots = undefined;
      storageWarning();
    }
  }
  function persist(done = false) {
    clearTimeout(pending);
    pending = undefined;
    if (!slots || !selected) return;
    try {
      slots.save(
        done
          ? null
          : {
              branch: mission.routes.indexOf(selected),
              completed: index,
              found: fireflies.flatMap((fly, i) => (fly.visible ? [] : [i])),
              elapsedMs: Math.round(elapsed * 1000),
            },
      );
    } catch {
      storageWarning();
    }
  }
  function queueSave() {
    if (slots) pending ??= setTimeout(persist, 150);
  }
  let audio, master, voice, music;
  const sounds = new Map();
  function dialogue(id) {
    if (!id) return;
    const lang = navigator.language.split("-")[0];
    return (
      cues.dialogue.find(
        (l) => l.id === id && l.locale === navigator.language,
      ) ??
      cues.dialogue.find(
        (l) => l.id === id && l.locale.split("-")[0] === lang,
      ) ??
      cues.dialogue.find((l) => l.id === id)
    );
  }
  const line = dialogue(g.greeting);
  const prompts = g.lights.map((light) => dialogue(light.prompt));
  let currentLine;
  function narrate(next) {
    voice?.stop();
    currentLine = next;
    voice = next?.audio ? play(next.audio) : undefined;
  }
  function play(id, loop = false, volume = 0.6, pan = 0) {
    if (!audio || !sounds.has(id)) return;
    const node = audio.createBufferSource(),
      gain = audio.createGain(),
      stereo = audio.createStereoPanner();
    stereo.pan.value = pan;
    node.buffer = sounds.get(id);
    node.loop = loop;
    gain.gain.value = volume;
    node.connect(gain).connect(stereo).connect(master);
    node.start();
    return node;
  }
  async function unlock() {
    if (audio) {
      if (loop.active) await audio.resume();
      if (stage === "choice") narrate(line);
      return;
    }
    audio = new AudioContext();
    master = audio.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(audio.destination);
    if (loop.active) await audio.resume();
    else await audio.suspend();
    const ids = [
      ...new Set([
        g.music,
        g.pickup,
        ...[line, ...prompts].map((l) => l?.audio).filter(Boolean),
      ]),
    ];
    // A missing optional recording must not silence the rest of the mix.
    const loaded = await Promise.allSettled(
      ids.map(async (id) => {
        const lease = await cache.acquire([id]);
        try {
          const buffer = await audio.decodeAudioData(
            lease.values.get(id).slice().buffer,
          );
          if (!closed) sounds.set(id, buffer);
        } finally {
          lease.release();
        }
      }),
    );
    if (closed) return;
    if (loaded.some((item) => item.status === "rejected")) {
      const status = "Some audio is unavailable. Captions are still on.";
      $("#mute").title = status;
      $("#mute").setAttribute("aria-description", status);
    }
    music = play(g.music, true, 0.18);
    narrate(stage === "choice" ? line : currentLine);
  }
  function stepSound(pan) {
    if (!audio || muted) return;
    const osc = audio.createOscillator(),
      gain = audio.createGain(),
      panner = audio.createStereoPanner();
    const t = audio.currentTime;
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(62, t + 0.065);
    panner.pan.value = pan;
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    osc.connect(gain).connect(panner).connect(master);
    osc.start();
    osc.stop(t + 0.08);
  }
  const controls = movement(canvas, g.controls);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cameras = [
    new T.PerspectiveCamera(38, 1, 0.1, 85),
    new T.PerspectiveCamera(35, 1, 0.1, 85),
  ];
  let cameraIndex = 0;
  const quality = { ...defaultQuality, ...g.quality };
  const budget = performanceBudget(quality.targetHz);
  let shadows = quality.shadows !== "off";
  let backdrop;
  const screen = display(
    canvas,
    cameras[0],
    {
      webgl2(context) {
        const renderer = new T.WebGLRenderer({
          canvas,
          context,
          alpha: true,
          antialias: quality.antialias,
        });
        const allowCache =
          !quality.antialias &&
          quality.cacheScenery !== false &&
          !context.getContextAttributes()?.antialias;
        let unavailable = false;
        function setup() {
          unavailable = false;
          backdrop?.invalidate();
          renderer.shadowMap.enabled = shadows;
          renderer.shadowMap.type = T.PCFShadowMap;
        }
        setup();
        return {
          resize({ width, height, aspect }, camera) {
            renderer.setSize(width, height, false);
            camera.aspect = aspect;
            camera.updateProjectionMatrix();
          },
          lost() {
            loop.pause();
            notice("Graphics paused. Restoring the island…");
          },
          restore() {
            setup();
            notice("");
            if (stage !== "paused") loop.start();
          },
          render(camera) {
            if (renderer.shadowMap.enabled !== shadows) {
              renderer.shadowMap.enabled = shadows;
              scene.traverse((o) => {
                if (o.receiveShadow && o.material)
                  for (const material of [o.material].flat())
                    material.needsUpdate = true;
              });
            }
            if (shadows && backdrop) {
              backdrop.dispose();
              backdrop = undefined;
            }
            if (allowCache && !shadows && !unavailable) {
              backdrop ??= scenery(renderer, scene, [world.scene, foliage]);
              if (backdrop.render(camera)) return;
              backdrop.dispose();
              backdrop = undefined;
              unavailable = true;
            }
            renderer.render(scene, camera);
          },
          dispose() {
            backdrop?.dispose();
            renderer.dispose();
          },
        };
      },
    },
    {
      alpha: true,
      antialias: quality.antialias,
      pixelLimit: 1900000,
      ratioLimit: 1.6,
    },
  );
  function show(next) {
    stage = next;
    search = undefined;
    path = [];
    controls.enable(next === "play" && loop.active);
    canvas.tabIndex = next === "play" ? 0 : -1;
    for (const name of ["intro", "choice", "play", "paused", "won"])
      $("#" + name).hidden = stage !== name;
    $("#pause").hidden = stage !== "play";
    if (next === "play") {
      canvas.focus({ preventScroll: true });
      if (!screen.lost) loop.start();
    }
    if (next === "paused") {
      persist();
      loop.pause();
      $("#resume").focus({ preventScroll: true });
    }
    if (next === "won") $("#again").focus();
  }
  function updateGoal() {
    $("#count").textContent = index;
    const target = route[index];
    goal = target.home
      ? g.mission
        ? "Return to " + mission.home
        : "Return to the post office"
      : mission.objective + " " + target.name;
    $("#objective").textContent = goal;
    const prompt = prompts[stops.indexOf(target)];
    $("#prompt").hidden = !prompt;
    $("#prompt").textContent = prompt
      ? prompt.speaker + " · " + prompt.text
      : "";
    $("#tips").hidden = !!prompt;
    narrate(prompt);
    torch.position.set(target.x, 1.1, target.z);
    backdrop?.invalidate();
    for (const s of stops) {
      const done = route.indexOf(s) < index;
      s.node.visible = !done;
      s.button.hidden = done || (s.home && target !== s);
      s.gem.visible = s.aura.visible = !s.home || s === target;
      s.button.classList.toggle("next", s === target);
      if (!s.home && !done) s.button.textContent = String(route.indexOf(s) + 1);
    }
  }
  function choose(back, checkpoint) {
    selected = mission.routes[back ? 1 : 0];
    route = selected.stops.map((i) => stops[i]);
    if (selected.finish === "home") route.push(stops.at(-1));
    $("#total").textContent = selected.stops.length;
    $("#won h2").textContent = selected.ending;
    index = checkpoint?.completed ?? 0;
    elapsed = (checkpoint?.elapsedMs ?? 0) / 1000;
    const last = route[index - 1];
    player.position.set(last?.x ?? homeX, 0.04, last?.z ?? homeZ);
    const found = new Set(checkpoint?.found);
    fireflies.forEach((fly, i) => (fly.visible = !found.has(i)));
    bonus = found.size;
    showBonus();
    $("#continue").hidden = true;
    saved = undefined;
    if (!checkpoint) persist();
    updateGoal();
    show("play");
  }
  function travel(i) {
    if (stage !== "play") return;
    canvas.focus({ preventScroll: true });
    const dest = typeof i === "number" ? stops[i] : i;
    const { x, z } = player.position;
    $("#objective").textContent = goal;
    path = [];
    search = plan(x, z, dest);
  }
  function update(dt) {
    let moving = false,
      running = false;
    if (stage === "play") {
      elapsed += dt;
      const direction = controls.read();
      let { x, z } = direction;
      const p = player.position;
      if (x || z) {
        if (path.length) path = [];
        search = undefined;
      } else if (search) {
        const step = search.next();
        if (step.done) {
          search = undefined;
          path = step.value;
          if (!path.length)
            $("#objective").textContent =
              "Path blocked. Try another direction.";
        }
      }
      if (path.length) {
        x = path[0].x - p.x;
        z = path[0].z - p.z;
      }
      const len = Math.hypot(x, z);
      if (len > 0.0001) {
        running = path.length > 0 || direction.run;
        const stride = Math.min(len, dt * (running ? 3.75 : 1.95));
        player.rotation.y = Math.atan2(x, z);
        const u = p.x + (x * stride) / len,
          v = p.z + (z * stride) / len;
        if (inside(u, v) && clear(p.x, p.z, u, v)) {
          p.x = u;
          p.z = v;
          moving = true;
        }
        if (path.length && len <= stride + 0.0001) path.shift();
      } else if (path.length) path.shift();
      for (const fly of fireflies) {
        if (
          fly.visible &&
          Math.hypot(p.x - fly.position.x, p.z - fly.position.z) < 0.38
        ) {
          fly.visible = false;
          bonus++;
          queueSave();
          showBonus();
          const ping = play(g.pickup, false, 0.28, fly.position.x / g.radius);
          if (ping) ping.playbackRate.value = 1.55;
        }
      }
      const dest = route[index];
      if (Math.hypot(dest.x - p.x, dest.z - p.z) < 0.33) {
        search = undefined;
        path = [];
        play(g.pickup, false, 0.55, dest.x / g.radius);
        if (index === route.length - 1) {
          narrate();
          $("#count").textContent = selected.stops.length;
          $("#summary").textContent =
            selected.stops.length +
            " " +
            mission.progress +
            " in " +
            elapsed.toFixed(1) +
            " seconds. You gathered " +
            bonus +
            " of " +
            fireflies.length +
            " fireflies.";
          persist(true);
          show("won");
        } else {
          index++;
          queueSave();
          updateGoal();
        }
      }
    }
    animator.change(moving ? (running ? "run" : "walk") : "idle");
    const frame = animator.advance(dt);
    for (const a of Object.values(actions)) a.weight = 0;
    for (const sample of frame.samples) {
      const action = actions[sample.id];
      action.weight = sample.weight;
      action.time =
        (sample.seconds * action.getClip().duration) /
        { idle: 2.4, walk: 0.92, run: 0.52 }[sample.id];
    }
    if (reduced && !moving) actions.idle.time = 0;
    mixer.update(0);
    for (const event of frame.events)
      stepSound(event.name === "left" ? -0.18 : 0.18);
  }
  document.title = $("h1").textContent = g.title;
  canvas.setAttribute("aria-label", g.title);
  $(".stamp span").textContent = mission.badge;
  $("#intro .eyebrow").textContent = mission.subtitle;
  $("#intro p").textContent = mission.intro;
  $("#paused h2").textContent = mission.pause;
  $("#line").textContent = line.speaker + " · " + line.text;
  $("#forward").textContent = mission.routes[0].label;
  $("#reverse").textContent = mission.routes[1].label;
  $("#begin").textContent = mission.start + "  →";
  $("#begin").disabled = false;
  $("#begin").onclick = () => {
    show("choice");
    $(saved ? "#continue" : "#forward").focus();
    unlock().catch(() => {
      $("#mute").textContent = "No audio";
      $("#mute").disabled = true;
    });
  };
  $("#continue").onclick = () => {
    if (saved) choose(saved.branch, saved);
  };
  $("#forward").onclick = () => choose(false);
  $("#reverse").onclick = () => choose(true);
  $("#view").onclick = () => {
    cameraIndex = 1 - cameraIndex;
    screen.switchCamera(cameras[cameraIndex]);
  };
  $("#mute").onclick = () => {
    muted = !muted;
    $("#mute").textContent = muted ? "Sound off" : "Sound on";
    $("#mute").setAttribute("aria-pressed", String(muted));
    if (master) master.gain.value = muted ? 0 : 1;
  };
  $("#pause").onclick = () => show("paused");
  $("#resume").onclick = () => show("play");
  $("#again").onclick = () => {
    player.position.set(homeX, 0.04, homeZ);
    player.rotation.y = -0.28;
    for (const fly of fireflies) fly.visible = true;
    for (const s of stops) {
      s.node.visible = true;
      s.gem.visible = s.aura.visible = !s.home;
    }
    show("intro");
    $("#begin").focus();
  };
  const ray = new T.Raycaster(),
    floor = new T.Plane(new T.Vector3(0, 1, 0), -0.04);
  canvas.addEventListener("pointerdown", (e) => {
    if (stage !== "play") return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(
      {
        x: (2 * (e.clientX - r.left)) / r.width - 1,
        y: 1 - (2 * (e.clientY - r.top)) / r.height,
      },
      screen.camera,
    );
    const point = ray.ray.intersectPlane(floor, new T.Vector3());
    if (point && inside(point.x, point.z)) travel(point);
  });
  function escape(e) {
    if (e.code !== "Escape" || e.repeat || e.ctrlKey || e.metaKey || e.altKey)
      return;
    if (stage === "play" && loop.active) show("paused");
    else if (stage === "paused") show("play");
  }
  canvas.addEventListener("keydown", escape);
  $("#resume").addEventListener("keydown", escape);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && stage === "play") show("paused");
  });
  let t = 0;
  const project = new T.Vector3();
  function draw(seconds) {
    const dt = Math.min(0.07, seconds);
    update(dt);
    if (!reduced) t += dt;
    stars.rotation.y = t * 0.009;
    fireflies.forEach((fly, i) => {
      fly.position.y = 0.3 + 0.08 * Math.sin(t * 2.9 + i);
    });
    for (const [i, s] of stops.entries()) {
      s.gem.rotation.y = t * 1.4 + i;
      s.gem.position.y = s.aura.position.y =
        0.68 + 0.07 * Math.sin(2.5 * t + i);
    }
    const camera = screen.camera,
      aspect = camera.aspect;
    const portrait = aspect < 0.9,
      intro = stage === "intro";
    const d =
      ((intro ? 13.6 : 11) *
        Math.max(1, (intro ? 0.84 : 0.95) / aspect) *
        g.radius) /
      3.4;
    camera.position.set(
      0,
      d * (cameraIndex ? 1.25 : intro ? 0.61 : 0.96),
      d * (cameraIndex ? 0.36 : 0.91),
    );
    camera.lookAt(0, 0, 0);
    camera.clearViewOffset();
    if (intro)
      camera.setViewOffset(
        1000,
        1000,
        portrait ? 0 : -203,
        portrait ? -162 : 0,
        1000,
        1000,
      );
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const scale =
      quality.resolution === "auto"
        ? budget.sample(seconds)
        : quality.resolution === "full"
          ? 1
          : 0.625;
    screen.setResolutionScale(scale);
    if (quality.shadows === "auto") {
      if (scale <= 0.625) shadows = false;
      else if (scale >= 0.875) shadows = true;
    }
    screen.draw();
    if (stage === "play")
      for (const s of stops) {
        project.set(s.x, 1.66, s.z).project(camera);
        s.button.style.left = (project.x + 1) * 50 + "%";
        s.button.style.top = (1 - project.y) * 50 + "%";
      }
  }
  const loop = visibleLoop(canvas, draw, (active) => {
    controls.enable(active && stage === "play");
    if (!active && stage === "play") persist();
    if (!audio || closed) return;
    (active ? audio.resume() : audio.suspend()).catch(() => {
      if (!closed) $("#mute").textContent = "No audio";
    });
  });
  loop.start();
  window.addEventListener("pagehide", (e) => {
    if (e.persisted) return;
    closed = true;
    controls.enable(false);
    loop.destroy();
    music?.stop();
    audio?.close();
    initial.release();
    cache.destroy();
    mixer.stopAllAction();
    const resources = new Set([tex, sun.shadow]);
    scene.traverse((o) => {
      for (const v of [
        o.geometry,
        o.material,
        o.skeleton,
        o.material?.map,
        o.material?.normalMap,
      ])
        if (v) resources.add(v);
    });
    foliage.dispose();
    for (const r of resources) {
      r.source?.data?.close?.();
      r.dispose();
    }
    screen.destroy();
  });
}
