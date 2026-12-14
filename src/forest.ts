import { cellWindow, terrain, noise } from "./landscape.js";
export function forest<T = undefined>(
  config: {
    seed: number;
    radius: number;
    trees: number;
    removed: { x: number; z: number; tree: number }[];
  },
  attach?: (mesh: ReturnType<typeof terrain>) => T,
  detach?: (value: T) => void,
) {
  if (
    !Number.isInteger(config.trees) ||
    config.trees < 1 ||
    config.trees > 128 ||
    config.removed.length > 512 ||
    config.radius > 3
  )
    throw RangeError("forest");
  const removed = new Set(
    config.removed.map(({ x, z, tree }) => x + "," + z + "," + tree),
  );
  let loaded = 0,
    released = 0,
    bytes = 0;
  const cells = cellWindow(
    config.radius,
    (i, j) => {
      const mesh = terrain(config.seed, i, j),
        trees: {
          x: number;
          y: number;
          z: number;
          h: number;
          min: [number, number, number];
          max: [number, number, number];
          level?: 0 | 1;
        }[] = [];
      for (let k = 0; k < config.trees; k++) {
        if (removed.has(i + "," + j + "," + k)) continue;
        const sample = (n: number) => noise(config.seed + 3 * k + n, i, j);
        const x = 32 * i + 1 + 30 * sample(0),
          z = 32 * j + 1 + 30 * sample(1),
          y = mesh.height(x, z) - 0.4,
          h = 2 + 4 * sample(2),
          r = h * 0.24;
        trees.push({
          x,
          y,
          z,
          h,
          min: [x - r, y, z - r],
          max: [x + r, y + h, z + r],
        });
      }
      const size =
        mesh.positions.byteLength +
        mesh.indices.byteLength +
        mesh.normals.byteLength;
      const handle = attach?.(mesh);
      bytes += size;
      loaded++;
      return { trees, handle, size };
    },
    ({ handle, size }) => {
      if (handle !== undefined) detach?.(handle);
      bytes -= size;
      released++;
    },
  );
  return {
    cells,
    move({ x, z }: { x: number; z: number }) {
      cells.move(Math.floor(x / 32), Math.floor(z / 32));
      let trees = 0;
      for (const { value } of cells.entries()) trees += value.trees.length;
      return {
        resident: cells.size,
        loaded,
        released,
        terrainBytes: bytes,
        trees,
      };
    },
  };
}
