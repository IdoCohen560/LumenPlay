export type Vec = [number, number, number];
export type Quat = [number, number, number, number];
export interface Skeleton {
  height: number;
  joints: { name: string; rest: Quat }[];
}
export interface Capture {
  fps: number;
  root: Vec[];
  tracks: { joint: string; rotations: Quat[] }[];
}
export interface Binding {
  from: string;
  to: string;
  basis?: Quat;
}
function valid(v: number[], n: number) {
  return (
    v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e6)
  );
}
function add(a: Vec, b: Vec, k: number): Vec {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}
function dot(a: Vec, b: Vec) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function scale(v: Vec, k: number): Vec {
  return [v[0] * k, v[1] * k, v[2] * k];
}
// Analytic two-link IK. Project the pole onto the plane perpendicular to the reach axis.
export function reach(
  origin: Vec,
  target: Vec,
  pole: Vec,
  a: number,
  b: number,
) {
  if (
    ![origin, target, pole].every((v) => valid(v, 3)) ||
    ![a, b].every((l) => Number.isFinite(l) && l >= 1e-5 && l <= 1e5)
  )
    throw RangeError("limb");
  const offset = add(target, origin, -1),
    length = Math.hypot(...offset);
  const axis: Vec = length > 1e-9 ? scale(offset, 1 / length) : [0, -1, 0];
  const distance = Math.min(a + b, Math.max(Math.abs(a - b), length));
  const along =
    distance === 0 ? 0 : (a * a - b * b + distance * distance) / (2 * distance);
  let bend = add(pole, origin, -1);
  bend = add(bend, axis, -dot(bend, axis));
  if (Math.hypot(...bend) < 1e-8) {
    const other: Vec = Math.abs(axis[0]) < 0.8 ? [1, 0, 0] : [0, 0, 1];
    bend = add(other, axis, -dot(other, axis));
  }
  const height = Math.sqrt(Math.max(0, a * a - along * along));
  const middle = add(
    add(origin, axis, along),
    bend,
    height / Math.hypot(...bend),
  );
  const end = add(origin, axis, distance);
  return { middle, end, error: Math.hypot(...add(end, target, -1)) };
}
function unit(q: Quat): Quat {
  const n = Math.hypot(...q);
  if (!valid(q, 4) || n < 1e-8) throw RangeError("quaternion");
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}
function inv([x, y, z, w]: Quat): Quat {
  return [-x, -y, -z, w];
}
function mul([x, y, z, w]: Quat, [a, b, c, d]: Quat): Quat {
  return [
    w * a + x * d + y * c - z * b,
    w * b + y * d + z * a - x * c,
    w * c + z * d + x * b - y * a,
    w * d - x * a - y * b - z * c,
  ];
}
function interpolate(a: Quat, b: Quat, t: number) {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const angle = Math.acos(Math.min(1, Math.abs(d)));
  const weight = (f: number) =>
    angle < 1e-5 ? f : Math.sin(angle * f) / Math.sin(angle);
  const u = weight(1 - t),
    v = weight(t) * (d < 0 ? -1 : 1);
  return unit([
    a[0] * u + b[0] * v,
    a[1] * u + b[1] * v,
    a[2] * u + b[2] * v,
    a[3] * u + b[3] * v,
  ]);
}
function rest(rig: Skeleton) {
  const joints = new Map(rig.joints.map((j) => [j.name, unit(j.rest)]));
  if (
    !Number.isFinite(rig.height) ||
    rig.height < 0.001 ||
    rig.height > 1000 ||
    !joints.size ||
    joints.size > 256 ||
    joints.size !== rig.joints.length
  )
    throw RangeError("rig");
  return joints;
}
// Root translation is extracted separately. Never apply it again to a skeleton node.
export function retarget(
  source: Skeleton,
  target: Skeleton,
  clip: Capture,
  bindings: Binding[],
) {
  const src = rest(source),
    dst = rest(target);
  const { fps, root, tracks } = clip,
    frames = root.length;
  if (
    !Number.isFinite(fps) ||
    fps < 1 ||
    fps > 480 ||
    frames < 2 ||
    frames > 36000 ||
    tracks.length > 256 ||
    frames * Math.max(bindings.length, tracks.length) > 1e6 ||
    !root.every((p) => valid(p, 3)) ||
    bindings.length > 256
  )
    throw RangeError("capture");
  const samples = new Map(tracks.map((t) => [t.joint, t.rotations]));
  if (
    samples.size !== tracks.length ||
    tracks.some((t) => t.rotations.length !== frames)
  )
    throw RangeError("track");
  const missing: string[] = [],
    bound = new Set<string>();
  const mapped = new Map<string, Quat[]>();
  for (const { from, to, basis = [0, 0, 0, 1] as Quat } of bindings) {
    if (bound.has(to)) throw Error("duplicate target");
    bound.add(to);
    const rotations = samples.get(from),
      a = src.get(from),
      b = dst.get(to);
    if (!a || !b || !rotations) {
      missing.push(from + " -> " + to);
      continue;
    }
    const axes = unit(basis);
    const left = mul(mul(b, axes), inv(a)),
      right = inv(axes);
    mapped.set(
      to,
      rotations.map((q) => unit(mul(mul(left, unit(q)), right))),
    );
  }
  const duration = (frames - 1) / fps,
    ratio = target.height / source.height;
  const displacement = add(root[frames - 1], root[0], -1);
  function cursor(t: number, loop: boolean) {
    if (!Number.isFinite(t) || t < 0 || t > 1e6) throw RangeError("time");
    const cycles = loop ? Math.floor(t / duration) : 0;
    const frame = Math.max(
      0,
      Math.min(frames - 1, (t - cycles * duration) * fps),
    );
    const i = Math.min(frames - 2, Math.floor(frame));
    return { i, f: frame - i, cycles };
  }
  function translation(t: number, loop = true) {
    const { i, f, cycles } = cursor(t, loop);
    const point = add(root[i], add(root[i + 1], root[i], -1), f);
    return scale(add(add(point, root[0], -1), displacement, cycles), ratio);
  }
  function pose(t: number, loop = true) {
    const { i, f } = cursor(t, loop);
    const rotations = new Map<string, Quat>();
    for (const [name, bind] of dst) {
      const q = mapped.get(name);
      rotations.set(name, q ? interpolate(q[i], q[i + 1], f) : [...bind]);
    }
    return rotations;
  }
  return {
    duration,
    ratio,
    missing,
    pose,
    translation,
    delta: (start: number, end: number) =>
      add(translation(end), translation(start), -1),
  };
}
