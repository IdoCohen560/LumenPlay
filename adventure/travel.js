// Flat island with axis-aligned collision proxies. Expand them by the
// courier radius once for both manual movement and path planning.
export function islandTravel(radius, colliders) {
  if (!(radius >= 1 && radius <= 25)) throw new RangeError("Island radius");
  const walls = colliders.map(({ center: [x, , z], size: [w, , d] }) => ({
    left: x - (w / 2 + 0.18),
    right: x + (w / 2 + 0.18),
    top: z - (d / 2 + 0.18),
    bottom: z + (d / 2 + 0.18),
  }));
  function inside(x, z) {
    return (
      x * x + z * z <= radius * radius &&
      !walls.some((w) => x > w.left && x < w.right && z > w.top && z < w.bottom)
    );
  }
  // Both endpoints are inside the disk, so only rectangles can cut a leg.
  // Touching an edge is legal. Entering its open interior is not.
  function clear(x, z, u, v) {
    const dx = u - x,
      dz = v - z;
    for (const w of walls) {
      if (
        Math.max(x, u) <= w.left ||
        Math.min(x, u) >= w.right ||
        Math.max(z, v) <= w.top ||
        Math.min(z, v) >= w.bottom
      )
        continue;
      if (!dx || !dz) return false;
      const x0 = (w.left - x) / dx,
        x1 = (w.right - x) / dx,
        z0 = (w.top - z) / dz,
        z1 = (w.bottom - z) / dz;
      if (
        Math.max(0, Math.min(x0, x1), Math.min(z0, z1)) <
        Math.min(1, Math.max(x0, x1), Math.max(z0, z1))
      )
        return false;
    }
    return true;
  }
  const offsets = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  function* plan(x, z, dest) {
    if (!inside(x, z) || !inside(dest.x, dest.z)) return [];
    if (clear(x, z, dest.x, dest.z)) return [dest];
    // At the maximum island radius (25 m) the grid has 40,401 cells.
    // Store only the predecessor of each cell until a path is found.
    const side = Math.ceil(radius * 8) + 1;
    const startX = Math.floor((x + radius) * 4),
      startZ = Math.floor((z + radius) * 4);
    const start = startZ * side + startX;
    const parent = new Uint16Array(side * side);
    const queue = new Uint16Array(side * side);
    const point = (k) => ({
      x: x + ((k % side) - startX) * 0.25,
      z: z + (Math.floor(k / side) - startZ) * 0.25,
    });
    queue[0] = start;
    parent[start] = start + 1;
    let count = 1;
    let until = performance.now() + 1;
    for (let i = 0; i < count && i < 14000; i++) {
      if (
        i > 0 &&
        (i % 1024 === 0 || (i % 16 === 0 && performance.now() >= until))
      ) {
        yield i;
        until = performance.now() + 1;
      }
      const cell = queue[i];
      const p = point(cell);
      if (clear(p.x, p.z, dest.x, dest.z)) {
        const path = [dest];
        for (let k = cell; k !== start; k = parent[k] - 1) path.push(point(k));
        return path.reverse();
      }
      for (const [dx, dz] of offsets) {
        const next = cell + dx + dz * side;
        if (
          next < 0 ||
          next >= parent.length ||
          (cell % side) + dx < 0 ||
          (cell % side) + dx >= side
        )
          continue;
        // A quarter-step along one axis cannot cross a wall at least
        // 0.36 m wide when both endpoints are clear.
        if (!parent[next] && inside(p.x + dx * 0.25, p.z + dz * 0.25)) {
          parent[next] = cell + 1;
          queue[count++] = next;
        }
      }
    }
    return [];
  }
  return { inside, clear, plan };
}
