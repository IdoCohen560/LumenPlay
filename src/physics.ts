// The host initializes and supplies its chosen Rapier compatibility module.
// This entry has no runtime imports, so games can ship just one dimension.
type Point = readonly number[];
export type BodySpec = {
  id: string;
  kind: "fixed" | "dynamic" | "kinematic";
  position: Point;
  shape:
    | { box: Point }
    | { ball: number }
    | { capsule: [halfHeight: number, radius: number] };
  velocity?: Point;
  rotation?: number | Point;
  friction?: number;
  bounce?: number;
  density?: number;
  sensor?: boolean;
  groups?: number;
  continuous?: boolean;
};
type Filter = { groups?: number; ignore?: string; sensors?: boolean };
type Vector = { x: number; y: number; z?: number };
export type Contact = {
  a: string;
  b: string;
  started: boolean;
  sensor: boolean;
};
type Body = {
  handle: number;
  translation(): Vector;
  linvel(): Vector;
  rotation(): number | { x: number; y: number; z: number; w: number };
  setLinvel(v: Vector, wake: boolean): void;
  setAngvel(v: number | Vector, wake: boolean): void;
  setTranslation(v: Vector, wake: boolean): void;
  setRotation(rotation: number | object, wake: boolean): void;
  setNextKinematicTranslation(v: Vector): void;
  applyImpulse(v: Vector, wake: boolean): void;
};
type Entry = {
  body: Body;
  collider: { handle: number; shape: unknown };
  kind: BodySpec["kind"];
  sensor: boolean;
  groups?: number;
};

export function physics(
  provider: unknown,
  options: { gravity: Point; hz?: number; limit?: number },
) {
  // Keep the dynamically selected provider behind this boundary. Its 2D and
  // 3D descriptors use different constructor arities and rotation types.
  const R = provider as Record<string, any>;
  const dim = options.gravity.length,
    hz = options.hz ?? 60,
    limit = options.limit ?? 4096;
  if (
    !R ||
    typeof R.World !== "function" ||
    ![2, 3].includes(dim) ||
    typeof R["Vector" + dim] !== "function"
  )
    throw Error("Physics dimension mismatch");
  if (
    !Number.isInteger(hz) ||
    hz < 10 ||
    hz > 480 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 65536
  )
    throw RangeError("Invalid physics budget");
  function scalar(n: number, min = -1e6, max = 1e6) {
    if (!Number.isFinite(n) || n < min || n > max)
      throw RangeError("Invalid physics scalar");
    return n;
  }
  function vector(a: Point) {
    if (!Array.isArray(a) || a.length !== dim)
      throw Error("Invalid physics vector");
    return {
      x: scalar(a[0]),
      y: scalar(a[1]),
      ...(dim === 3 ? { z: scalar(a[2]) } : {}),
    };
  }
  function values(v: Vector) {
    return dim === 2 ? [v.x, v.y] : [v.x, v.y, v.z!];
  }
  function rotation(r?: number | Point) {
    if (dim === 2) return scalar((r ?? 0) as number);
    if (r === undefined) return { x: 0, y: 0, z: 0, w: 1 };
    if (
      !Array.isArray(r) ||
      r.length !== 4 ||
      Math.abs(Math.hypot(...r) - 1) > 0.00001
    )
      throw Error("Expected unit quaternion");
    return {
      x: scalar(r[0]),
      y: scalar(r[1]),
      z: scalar(r[2]),
      w: scalar(r[3]),
    };
  }
  function groups(mask?: number) {
    if (
      mask !== undefined &&
      (!Number.isInteger(mask) || mask < 0 || mask > 0xffffffff)
    )
      throw RangeError("Invalid collision groups");
    return mask;
  }
  const zero = vector(Array(dim).fill(0));
  const world = new R.World(vector(options.gravity));
  const events = new R.EventQueue(true);
  const dt = 1 / hz;
  world.timestep = dt;
  const bodies = new Map<string, Entry>(),
    ids = new Map<number, string>();
  const joints = new Map<string, { a: string; b: string; joint: unknown }>();
  let closed = false,
    tick = 0;
  function open() {
    if (closed) throw Error("Physics world closed");
  }
  function entry(id: string) {
    open();
    const e = bodies.get(id);
    if (!e) throw Error("Unknown body " + id);
    return e;
  }
  function add(spec: BodySpec) {
    open();
    if (
      bodies.size >= limit ||
      !spec ||
      typeof spec.id !== "string" ||
      !/^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(spec.id) ||
      bodies.has(spec.id)
    )
      throw Error("Invalid or duplicate body or capacity exceeded");
    const position = vector(spec.position),
      orientation = rotation(spec.rotation);
    const velocity = spec.velocity === undefined ? zero : vector(spec.velocity);
    const friction = scalar(spec.friction ?? 0.5, 0, 10),
      bounce = scalar(spec.bounce ?? 0, 0, 1),
      density = scalar(spec.density ?? 1, 0.0001, 1e5);
    const mask = groups(spec.groups);
    const { shape } = spec;
    let collider;
    if ("box" in shape) {
      vector(shape.box);
      collider = R.ColliderDesc.cuboid(
        ...shape.box.map((n) => scalar(n, 0.0001) / 2),
      );
    } else if ("ball" in shape)
      collider = R.ColliderDesc.ball(scalar(shape.ball, 0.0001));
    else if ("capsule" in shape)
      collider = R.ColliderDesc.capsule(
        scalar(shape.capsule[0], 0),
        scalar(shape.capsule[1], 0.0001),
      );
    else throw Error("Unsupported shape");
    const factory = R.RigidBodyDesc;
    const desc =
      spec.kind === "dynamic"
        ? factory.dynamic()
        : spec.kind === "fixed"
          ? factory.fixed()
          : spec.kind === "kinematic"
            ? factory.kinematicPositionBased()
            : null;
    if (!desc) throw Error("Invalid body kind");
    desc
      .setTranslation(...values(position))
      .setRotation(orientation)
      .setLinvel(...values(velocity))
      .setCcdEnabled(!!spec.continuous);
    collider
      .setDensity(density)
      .setFriction(friction)
      .setRestitution(bounce)
      .setSensor(!!spec.sensor)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    if (mask !== undefined) collider.setCollisionGroups(mask);
    const body: Body = world.createRigidBody(desc);
    try {
      const c = world.createCollider(collider, body);
      bodies.set(spec.id, {
        body,
        collider: c,
        kind: spec.kind,
        sensor: !!spec.sensor,
        groups: mask,
      });
      ids.set(c.handle, spec.id);
    } catch (error) {
      world.removeRigidBody(body);
      throw error;
    }
  }
  const controllers = new Map<
    string,
    { destroy: () => void; before?: () => void; reset: () => void }
  >();
  const platforms = new Map<string, number[]>();
  function character(
    id: string,
    {
      offset = 0.015,
      stepHeight = 0.3,
      minWidth = 0.2,
      slope = Math.PI / 4,
      snap = 0.15,
    } = {},
  ) {
    const e = entry(id);
    if (e.kind !== "kinematic" || e.sensor || controllers.has(id))
      throw Error("Expected available kinematic body");
    scalar(offset, 0.0001);
    scalar(stepHeight, 0);
    scalar(minWidth, 0.001);
    scalar(slope, 0, Math.PI / 2);
    scalar(snap, 0);
    const c = world.createCharacterController(offset);
    if (stepHeight) c.enableAutostep(stepHeight, minWidth, false);
    if (snap) c.enableSnapToGround(snap);
    c.setMaxSlopeClimbAngle(slope);
    c.setMinSlopeSlideAngle(slope);
    let floor: string | undefined,
      dead = false;
    function walk(delta: Point) {
      if (dead) throw Error("Character closed");
      vector(delta);
      // Rapier also applies motion from contact velocity. Exclude a moving flat
      // support during this solve and apply its scheduled translation exactly once.
      const support =
        platforms.size && delta[1] <= 0
          ? world.castShape(
              e.body.translation(),
              e.body.rotation(),
              vector(dim === 2 ? [0, -1] : [0, -1, 0]),
              e.collider.shape,
              0,
              offset * 2,
              true,
              R.QueryFilterFlags.EXCLUDE_SENSORS,
              e.groups,
              e.collider,
            )
          : null;
      const platform =
        support?.normal1.y > 0.999
          ? ids.get(support.collider.handle)
          : undefined;
      const carried = platform ? platforms.get(platform) : undefined;
      const motion = carried
        ? delta.map((n, i) => (i === 1 ? 0 : n) + carried[i])
        : delta;
      c.computeColliderMovement(
        e.collider,
        vector(motion),
        R.QueryFilterFlags.EXCLUDE_SENSORS,
        e.groups,
        carried
          ? (collider: { handle: number }) =>
              collider.handle !== support.collider.handle
          : undefined,
      );
      const movement = values(c.computedMovement());
      const from = values(e.body.translation());
      move(
        id,
        from.map((v, i) => v + movement[i]),
      );
      const grounded: boolean = !!carried || c.computedGrounded();
      floor = carried ? platform : undefined;
      if (grounded)
        for (let i = 0; i < c.numComputedCollisions(); i++) {
          const hit = c.computedCollision(i);
          if (hit?.collider && hit.normal1.y >= Math.cos(slope)) {
            floor = ids.get(hit.collider.handle);
            break;
          }
        }
      return { movement, grounded, floor };
    }
    function release() {
      if (dead) return;
      dead = true;
      controllers.delete(id);
      world.removeCharacterController(c);
    }
    controllers.set(id, {
      destroy: release,
      reset: () => {
        floor = undefined;
      },
    });
    return { walk, destroy: release };
  }
  function vehicle(
    id: string,
    {
      track = 1.5,
      wheelbase = 2.4,
      radius = 0.34,
      suspension = 0.4,
      power = 2,
      braking = 0.2,
    } = {},
  ) {
    const e = entry(id);
    if (dim !== 3 || e.kind !== "dynamic" || e.sensor || controllers.has(id))
      throw Error("Expected available 3D dynamic chassis");
    for (const n of [track, wheelbase, radius, suspension, power, braking])
      scalar(n, 0.001);
    function createCar() {
      const car = world.createVehicleController(e.body);
      car.indexUpAxis = 1;
      car.setIndexForwardAxis = 2;
      for (const z of [1, -1])
        for (const x of [-1, 1]) {
          car.addWheel(
            vector([(x * track) / 2, 0, (z * wheelbase) / 2]),
            vector([0, -1, 0]),
            vector([-1, 0, 0]),
            suspension,
            radius,
          );
        }
      return car;
    }
    let car = createCar();
    let throttle = 0,
      steer = 0,
      brake = 0,
      dead = false;
    function drive(input: {
      throttle?: number;
      steer?: number;
      brake?: number;
    }) {
      if (dead) throw Error("Vehicle closed");
      const next = scalar(input.throttle ?? 0, -1, 1),
        turn = scalar(input.steer ?? 0, -1, 1),
        stop = scalar(input.brake ?? 0, 0, 1);
      throttle = next;
      steer = turn;
      brake = stop;
    }
    function before() {
      for (let i = 0; i < 4; i++) {
        car.setWheelSteering(i, i < 2 ? steer * 0.55 : 0);
        car.setWheelEngineForce(i, brake ? 0 : power * throttle);
        car.setWheelBrake(i, braking * brake);
        const ground = car.wheelGroundObject(i);
        if (ground)
          car.setWheelFrictionSlip(i, Math.max(0.01, ground.friction() * 3));
      }
      car.updateVehicle(
        dt,
        R.QueryFilterFlags.EXCLUDE_SENSORS,
        e.groups,
        (collider: { handle: number }) => collider.handle !== e.collider.handle,
      );
    }
    function wheels() {
      if (dead) throw Error("Vehicle closed");
      return Array.from({ length: 4 }, (_, i) => ({
        contact: car.wheelIsInContact(i) as boolean,
        angle: car.wheelRotation(i) as number,
        ground: ids.get(car.wheelGroundObject(i)?.handle),
      }));
    }
    function release() {
      if (dead) return;
      dead = true;
      controllers.delete(id);
      world.removeVehicleController(car);
    }
    controllers.set(id, {
      before,
      destroy: release,
      reset: () => {
        drive({});
        world.removeVehicleController(car);
        car = createCar();
      },
    });
    return { drive, wheels, destroy: release };
  }

  function remove(id: string) {
    const e = entry(id);
    for (const [name, j] of joints)
      if (j.a === id || j.b === id) joints.delete(name);
    controllers.get(id)?.destroy();
    platforms.delete(id);
    world.removeRigidBody(e.body);
    ids.delete(e.collider.handle);
    bodies.delete(id);
  }
  function joint(
    name: string,
    a: string,
    b: string,
    anchorA: Point,
    anchorB: Point,
    length?: number,
  ) {
    if (!name || joints.has(name) || joints.size >= limit || a === b)
      throw Error("Invalid joint");
    const left = entry(a),
      right = entry(b),
      u = vector(anchorA),
      v = vector(anchorB);
    const desc =
      length === undefined
        ? R.JointData.fixed(u, rotation(), v, rotation())
        : R.JointData.rope(scalar(length, 0.0001), u, v);
    joints.set(name, {
      a,
      b,
      joint: world.createImpulseJoint(desc, left.body, right.body, true),
    });
  }
  function disconnect(name: string) {
    open();
    const link = joints.get(name);
    if (!link) throw Error("Unknown joint");
    world.removeImpulseJoint(link.joint, true);
    joints.delete(name);
  }
  function step() {
    open();
    for (const c of controllers.values()) c.before?.();
    world.step(events);
    platforms.clear();
    tick++;
    const contacts: Contact[] = [];
    events.drainCollisionEvents((i: number, j: number, started: boolean) => {
      const a = ids.get(i),
        b = ids.get(j);
      if (a && b)
        contacts.push({
          a,
          b,
          started,
          sensor: entry(a).sensor || entry(b).sensor,
        });
    });
    return contacts;
  }
  function state(id: string) {
    const body = entry(id).body,
      r = body.rotation();
    return {
      kind: entry(id).kind,
      position: values(body.translation()),
      velocity: values(body.linvel()),
      rotation: typeof r === "number" ? r : [r.x, r.y, r.z, r.w],
    };
  }
  function filters(f: Filter) {
    return [
      f.sensors ? 0 : R.QueryFilterFlags.EXCLUDE_SENSORS,
      groups(f.groups),
      undefined,
      f.ignore === undefined ? undefined : entry(f.ignore).body,
    ];
  }
  function ray(
    origin: Point,
    direction: Point,
    distance: number,
    f: Filter = {},
  ) {
    open();
    const start = vector(origin);
    vector(direction);
    const norm = Math.hypot(...direction);
    if (!norm) throw Error("Empty ray");
    const dir = vector(direction.map((n) => n / norm));
    const hit = world.castRayAndGetNormal(
      new R.Ray(start, dir),
      scalar(distance, 0),
      true,
      ...filters(f),
    );
    return hit
      ? {
          id: ids.get(hit.collider.handle)!,
          distance: hit.timeOfImpact as number,
          normal: values(hit.normal),
        }
      : null;
  }
  function sweep(origin: Point, delta: Point, radius: number, f: Filter = {}) {
    open();
    const hit = world.castShape(
      vector(origin),
      rotation(),
      vector(delta),
      new R.Ball(scalar(radius, 0.0001)),
      0,
      1,
      true,
      ...filters(f),
    );
    return hit
      ? {
          id: ids.get(hit.collider.handle)!,
          fraction: hit.time_of_impact as number,
          normal: values(hit.normal1),
        }
      : null;
  }
  function velocity(id: string, v: Point) {
    entry(id).body.setLinvel(vector(v), true);
  }
  function impulse(id: string, v: Point) {
    entry(id).body.applyImpulse(vector(v), true);
  }
  function move(id: string, to: Point) {
    const e = entry(id);
    if (e.kind !== "kinematic") throw Error("Expected kinematic body");
    const target = vector(to),
      pos = values(e.body.translation());
    platforms.set(
      id,
      to.map((v, i) => v - pos[i]),
    );
    e.body.setNextKinematicTranslation(target);
  }
  function reset(id: string, position: Point, r?: number | Point) {
    const body = entry(id).body,
      p = vector(position),
      rot = rotation(r);
    controllers.get(id)?.reset();
    platforms.delete(id);
    body.setTranslation(p, true);
    body.setRotation(rot, true);
    body.setLinvel(zero, true);
    body.setAngvel(dim === 2 ? 0 : zero, true);
  }
  function destroy() {
    if (closed) return;
    closed = true;
    for (const c of controllers.values()) c.destroy();
    platforms.clear();
    bodies.clear();
    joints.clear();
    ids.clear();
    events.free();
    world.free();
  }
  return {
    add,
    character,
    vehicle,
    remove,
    joint,
    disconnect,
    state,
    step,
    move,
    velocity,
    impulse,
    reset,
    ray,
    sweep,
    destroy,
    dt,
    get tick() {
      return tick;
    },
    get size() {
      return bodies.size;
    },
  };
}

// A destructible prop is an authored set of pieces fixed to a static anchor.
// The caller owns the anchor and must keep the prop's body IDs reserved.
export function breakable(
  sim: ReturnType<typeof physics>,
  anchor: string,
  source: readonly BodySpec[],
  {
    debrisLimit = 16,
    threshold = 1,
  }: { debrisLimit?: number; threshold?: number } = {},
) {
  if (
    !Array.isArray(source) ||
    !source.length ||
    source.length > 256 ||
    !Number.isInteger(debrisLimit) ||
    debrisLimit < 0 ||
    debrisLimit > 256 ||
    !Number.isFinite(threshold) ||
    threshold <= 0
  )
    throw Error("Invalid debris budget");
  const parts: BodySpec[] = structuredClone([...source]);
  const origin = sim.state(anchor);
  if (
    origin.kind !== "fixed" ||
    (typeof origin.rotation === "number"
      ? origin.rotation !== 0
      : origin.rotation.slice(0, 3).some((v) => v !== 0))
  )
    throw Error("Expected unrotated fixed anchor");
  const dim = origin.position.length;
  if (
    parts.some(
      (p) =>
        p.kind !== "dynamic" ||
        p.rotation !== undefined ||
        p.velocity !== undefined ||
        p.sensor,
    )
  )
    throw Error("Expected unrotated dynamic pieces at rest");
  const retained = new Set<string>();
  let broken = false,
    closed = false;
  function clear() {
    for (const id of retained) sim.remove(id);
    retained.clear();
  }
  function rebuild() {
    if (closed) throw Error("Prop closed");
    clear();
    try {
      for (const piece of parts) {
        sim.add(piece);
        retained.add(piece.id);
        const delta = piece.position.map((n, i) => n - origin.position[i]);
        sim.joint(
          "prop:" + piece.id,
          anchor,
          piece.id,
          delta,
          Array(dim).fill(0),
        );
      }
      broken = false;
    } catch (error) {
      clear();
      throw error;
    }
  }
  function fracture(impact: number) {
    if (closed) throw Error("Prop closed");
    if (!Number.isFinite(impact) || impact < 0)
      throw RangeError("Invalid impact");
    if (broken || impact < threshold) return false;
    for (const [i, piece] of parts.entries()) {
      if (i < debrisLimit) sim.disconnect("prop:" + piece.id);
      else {
        sim.remove(piece.id);
        retained.delete(piece.id);
      }
    }
    broken = true;
    return true;
  }
  rebuild();
  return {
    fracture,
    rebuild,
    get broken() {
      return broken;
    },
    get debris() {
      return broken ? retained.size : 0;
    },
    destroy() {
      if (!closed) {
        closed = true;
        clear();
      }
    },
  };
}
