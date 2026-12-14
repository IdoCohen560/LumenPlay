import path from "node:path";
import { check, record, integer, fraction, id, array } from "./recipe.mjs";
import { read, parse, fail, requireValue, hash } from "./common.mjs";
import { physics } from "../dist/physics.js";
const number = (minimum, maximum) => ({ type: "number", minimum, maximum });
const point = array(number(-10000, 10000), 3, 2);
const shape = array(number(0.001, 1000), 3, 1);
const body = record({
  id,
  kind: { enum: ["fixed", "dynamic", "kinematic"] },
  position: point,
  shape: { enum: ["box", "ball", "capsule"] },
  size: shape,
  velocity: point,
  friction: number(0, 10),
  bounce: fraction,
  sensor: { enum: [true, false] },
  density: number(0.001, 1000),
  continuous: { enum: [true, false] },
  groups: integer(0, 4294967295),
  rotation: array(number(-7, 7), 4, 1),
});
body.required = ["id", "kind", "position", "shape", "size"];
export const simulationSchema = record({
  schemaVersion: { const: 1 },
  gravity: point,
  hz: integer(10, 240),
  ticks: integer(1, 3600),
  bodies: array(body, 64, 1),
  joints: array(
    record({
      id,
      a: id,
      b: id,
      anchorA: point,
      anchorB: point,
      length: number(0, 1000),
    }),
    64,
  ),
  commands: array(
    record({
      tick: integer(1, 3600),
      body: id,
      action: { enum: ["move", "impulse", "velocity", "reset"] },
      value: point,
    }),
    512,
  ),
  rays: array(
    record({ origin: point, direction: point, distance: number(0.001, 10000) }),
    16,
  ),
  watch: array(id, 8, 1),
  samples: array(integer(1, 3600), 16, 1),
});
function valid(input) {
  check(simulationSchema, input, "");
  const ids = new Set(input.bodies.map((b) => b.id));
  const dim = input.gravity.length;
  requireValue(
    ids.size === input.bodies.length && input.watch.every((i) => ids.has(i)),
    "INVALID_BODY_IDS",
  );
  requireValue(
    input.samples.every(
      (tick, i) => tick <= input.ticks && (!i || tick > input.samples[i - 1]),
    ),
    "INVALID_SAMPLE_TICKS",
  );
  requireValue(
    input.commands.every((c) => ids.has(c.body) && c.tick <= input.ticks),
    "INVALID_COMMAND",
  );
  requireValue(
    input.joints.every((j) => ids.has(j.a) && ids.has(j.b)),
    "INVALID_JOINT",
  );
  for (const b of input.bodies) {
    requireValue(
      b.position.length === dim &&
        (!b.velocity || b.velocity.length === dim) &&
        b.size.length === { box: dim, ball: 1, capsule: 2 }[b.shape] &&
        (!b.rotation || b.rotation.length === (dim === 2 ? 1 : 4)),
      "DIMENSION_MISMATCH",
      { id: b.id },
    );
  }
  requireValue(input.ticks * ids.size ** 2 <= 1500000, "SIMULATION_BUDGET");
  return dim;
}
export async function simulate(root, v) {
  const input = parse(
    read(v.file ?? path.join(root, "physics.json"), "physics"),
    "physics",
  );
  const dim = valid(input);
  const R = (
    dim === 2
      ? await import("@dimforge/rapier2d-compat")
      : await import("@dimforge/rapier3d-compat")
  ).default;
  await R.init();
  const sim = physics(R, { gravity: input.gravity, hz: input.hz, limit: 64 });
  const samples = [],
    contacts = [];
  let contactCount = 0;
  try {
    for (const { shape, size, rotation, ...b } of input.bodies) {
      sim.add({
        ...b,
        shape: { [shape]: shape === "ball" ? size[0] : size },
        rotation: dim === 2 ? rotation?.[0] : rotation,
      });
    }
    for (const j of input.joints)
      sim.joint(j.id, j.a, j.b, j.anchorA, j.anchorB, j.length || undefined);
    const commands = new Map();
    for (const c of input.commands) {
      if (!commands.has(c.tick)) commands.set(c.tick, []);
      commands.get(c.tick).push(c);
    }
    for (let tick = 1; tick <= input.ticks; tick++) {
      for (const c of commands.get(tick) ?? []) sim[c.action](c.body, c.value);
      const events = sim.step();
      contactCount += events.length;
      for (const e of events)
        if (contacts.length < 64) contacts.push({ tick, ...e });
      if (input.samples.includes(tick)) {
        const poses = Object.fromEntries(
          input.watch.map((id) => [id, sim.state(id)]),
        );
        if (JSON.stringify(poses).includes("null"))
          fail(6, "UNSTABLE_SIMULATION", { tick });
        samples.push({ tick, poses });
      }
    }
    const rays = input.rays.map((r) =>
      sim.ray(r.origin, r.direction, r.distance),
    );
    const result = {
      dimension: dim,
      solver: R.version(),
      hz: input.hz,
      ticks: input.ticks,
      samples,
      contacts,
      contactCount,
      rays,
    };
    return { ...result, traceHash: hash(JSON.stringify(result)) };
  } catch (error) {
    if (error.exit) throw error;
    fail(2, "INVALID_PHYSICS_SCENE");
  } finally {
    sim.destroy();
  }
}
