export type Point = readonly [number, number, number];
export interface Bounds {
  min: Point;
  max: Point;
}

// WebGL clip volume. Extract inward planes once per camera update.
export function frustum(m: ArrayLike<number>) {
  if (m.length !== 16 || !Array.from(m).every(Number.isFinite))
    throw RangeError("matrix");
  const planes: number[][] = [];
  for (let i = 0; i < 3; i++)
    for (const sign of [-1, 1])
      planes.push([0, 4, 8, 12].map((j) => m[j + 3] + sign * m[j + i]));
  return ({ min, max }: Bounds) =>
    planes.every(
      ([x, y, z, w]) =>
        x * (x < 0 ? min : max)[0] +
          y * (y < 0 ? min : max)[1] +
          z * (z < 0 ? min : max)[2] +
          w >=
        -1e-5,
    );
}

// Perspective only. The complete box must project inside one solid face.
// The nearest face must be beyond the camera's clipping plane.
export function hidden(eye: Point, box: Bounds, solid: Bounds) {
  const margin = 1e-4;
  axes: for (let i = 0; i < 3; i++) {
    const front =
      eye[i] < solid.min[i] - margin && box.min[i] > solid.max[i] + margin;
    const back =
      eye[i] > solid.max[i] + margin && box.max[i] < solid.min[i] - margin;
    if (!front && !back) continue;
    const plane = front ? solid.min[i] : solid.max[i];
    for (const depth of [box.min[i], box.max[i]]) {
      const t = (plane - eye[i]) / (depth - eye[i]);
      for (let j = 0; j < 3; j++)
        if (i !== j) {
          if (
            !(
              eye[j] + t * (box.min[j] - eye[j]) > solid.min[j] + margin &&
              eye[j] + t * (box.max[j] - eye[j]) < solid.max[j] - margin
            )
          )
            continue axes;
        }
    }
    return true;
  }
  return false;
}

export function detail(
  distance: number,
  threshold: number,
  previous?: 0 | 1,
  band = 0,
) {
  if (
    ![distance, threshold, band].every(Number.isFinite) ||
    distance < 0 ||
    band < 0 ||
    threshold <= band
  )
    throw RangeError("detail");
  return distance <
    threshold + (previous === undefined ? 0 : previous === 0 ? band : -band)
    ? 0
    : 1;
}

export function cellWindow<T>(
  radius: number,
  load: (x: number, z: number) => T,
  release: (value: T) => void,
) {
  if (!Number.isInteger(radius) || radius < 0 || radius > 16)
    throw RangeError("radius");
  const cells = new Map<string, { x: number; z: number; value: T }>();
  function move(x: number, z: number) {
    if (![x, z].every((n) => Number.isSafeInteger(n) && Math.abs(n) <= 1e7))
      throw RangeError("cell");
    for (const [key, entry] of cells)
      if (Math.abs(entry.x - x) > radius || Math.abs(entry.z - z) > radius) {
        cells.delete(key);
        release(entry.value);
      }
    for (let j = z - radius; j <= z + radius; j++)
      for (let i = x - radius; i <= x + radius; i++) {
        const key = i + "," + j;
        if (!cells.has(key)) cells.set(key, { x: i, z: j, value: load(i, j) });
      }
  }
  return {
    move,
    get size() {
      return cells.size;
    },
    entries: () => cells.values(),
    clear() {
      for (const [key, entry] of cells) {
        cells.delete(key);
        release(entry.value);
      }
    },
  };
}

export function noise(seed: number, x: number, z: number) {
  let h = seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// One world unit per quad, uniform diagonal from top right to bottom left.
export function terrain(seed: number, cx: number, cz: number, size = 32) {
  if (
    !Number.isInteger(size) ||
    size < 1 ||
    size > 254 ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    ![cx, cz].every((n) => Number.isInteger(n) && Math.abs(n) <= 32768)
  )
    throw RangeError("terrain");
  const stride = size + 1,
    count = stride * stride;
  const positions = new Float32Array(count * 3),
    normals = new Float32Array(count * 3),
    indices = new Uint16Array(size * size * 6);
  const ox = cx * size,
    oz = cz * size;
  function layer(x: number, z: number, scale: number) {
    const u = x / scale,
      v = z / scale,
      i = Math.floor(u),
      j = Math.floor(v);
    const smooth = (s: number) => s * s * (3 - 2 * s),
      a = smooth(u - i),
      b = smooth(v - j);
    const row = (r: number) =>
      noise(seed, i, r) * (1 - a) + noise(seed, i + 1, r) * a;
    return row(j) * (1 - b) + row(j + 1) * b;
  }
  function y(x: number, z: number) {
    return Math.fround(5 * layer(x, z, 16) + layer(x, z, 5) - 3);
  }
  for (let j = 0; j <= size; j++)
    for (let i = 0; i <= size; i++) {
      const x = ox + i,
        z = oz + j,
        k = j * stride + i;
      positions[3 * k] = x;
      positions[3 * k + 1] = y(x, z);
      positions[3 * k + 2] = z;
      if (i < size && j < size) {
        const offset = 6 * (j * size + i);
        indices[offset] = k;
        indices[offset + 1] = k + stride;
        indices[offset + 2] = k + 1;
        indices[offset + 3] = k + 1;
        indices[offset + 4] = k + stride;
        indices[offset + 5] = k + stride + 1;
      }
    }
  // Reuse the float32 grid. Only the outer edges need new noise samples
  // from neighboring cells to keep the normals continuous across seams.
  for (let j = 0; j <= size; j++)
    for (let i = 0; i <= size; i++) {
      const x = ox + i,
        z = oz + j;
      const k = 3 * (j * stride + i),
        h = k + 1;
      const dx =
        (i === 0 ? y(x - 1, z) : positions[h - 3]) -
        (i === size ? y(x + 1, z) : positions[h + 3]);
      const dz =
        (j === 0 ? y(x, z - 1) : positions[h - 3 * stride]) -
        (j === size ? y(x, z + 1) : positions[h + 3 * stride]);
      const length = Math.hypot(dx, 2, dz);
      normals[k] = dx / length;
      normals[k + 1] = 2 / length;
      normals[k + 2] = dz / length;
    }
  function height(x: number, z: number) {
    const u = x - ox,
      v = z - oz;
    if (!(u >= 0 && v >= 0 && u <= size && v <= size))
      throw RangeError("outside");
    const i = Math.min(size - 1, Math.floor(u)),
      j = Math.min(size - 1, Math.floor(v)),
      k = j * stride + i;
    const a = u - i,
      b = v - j,
      h = (index: number) => positions[3 * index + 1];
    return a + b <= 1
      ? h(k) * (1 - a - b) + h(k + 1) * a + h(k + stride) * b
      : h(k + stride + 1) * (a + b - 1) +
          h(k + 1) * (1 - b) +
          h(k + stride) * (1 - a);
  }
  return { positions, normals, indices, height };
}
