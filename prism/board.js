// Board logic is independent of the renderer. Cells are row-major integers.
export const directions = {
  Up: [0, -1],
  Left: [-1, 0],
  Down: [0, 1],
  Right: [1, 0],
};
export function board(world) {
  const width = 8,
    height = 6;
  const cells = new Map(),
    walls = new Set(),
    goals = [],
    stones = [];
  let player = -1;
  function requireCell(ok, id) {
    if (!ok) throw Object.assign(Error("Invalid board"), { entity: id });
  }
  for (const { id, components } of world.query()) {
    const [a, b, c, d, x, y] = world.matrix(id);
    if (!components.tile) continue;
    const role = components.tile.kind;
    const cell = x + y * width;
    requireCell(
      a === 1 &&
        b === 0 &&
        c === 0 &&
        d === 1 &&
        Number.isInteger(x) &&
        Number.isInteger(y) &&
        x >= 0 &&
        y >= 0 &&
        x < width &&
        y < height &&
        !cells.has(cell),
      id,
    );
    cells.set(cell, id);
    switch (role) {
      case "wall":
        walls.add(cell);
        break;
      case "goal":
        goals.push(cell);
        break;
      case "stone":
        stones.push(cell);
        break;
      case "player":
        requireCell(player === -1, id);
        player = cell;
        break;
      default:
        requireCell(false, id);
    }
  }
  requireCell(
    player >= 0 &&
      goals.length === stones.length &&
      stones.length >= 1 &&
      stones.length <= 4,
    "board",
  );
  const initial = { player, stones };
  function offset(cell, [dx, dy]) {
    const x = (cell % width) + dx,
      y = Math.floor(cell / width) + dy;
    const next = x + width * y;
    return x < 0 || x >= width || y < 0 || y >= height || walls.has(next)
      ? -1
      : next;
  }
  function move(state, direction) {
    const delta = directions[direction];
    const player = offset(state.player, delta);
    if (player === -1) return state;
    const index = state.stones.indexOf(player);
    if (index < 0) return { player, stones: state.stones };
    const next = offset(player, delta);
    if (next < 0 || state.stones.includes(next)) return state;
    const stones = state.stones.slice();
    stones[index] = next;
    return { player, stones };
  }
  function won(state) {
    return goals.every((g) => state.stones.includes(g));
  }
  function solve(limit = 30000) {
    const key = (s) =>
      [s.player, ...s.stones.slice().sort((a, b) => a - b)].join(",");
    const seen = new Set([key(initial)]);
    const queue = [{ state: initial, parent: -1 }];
    for (let i = 0; i < queue.length && i < limit; i++) {
      const { state } = queue[i];
      if (won(state)) {
        const actions = [];
        for (let j = i; j > 0; j = queue[j].parent) actions.push(queue[j].dir);
        return { actions: actions.reverse(), visited: i + 1 };
      }
      for (const dir of Object.keys(directions)) {
        const next = move(state, dir);
        if (next === state) continue;
        const k = key(next);
        if (seen.has(k)) continue;
        seen.add(k);
        queue.push({ state: next, parent: i, dir });
      }
    }
    return {
      actions: null,
      visited: Math.min(limit, queue.length),
      reason: queue.length > limit ? "SEARCH_LIMIT" : "UNSOLVABLE",
    };
  }
  return { width, height, walls, goals, initial, move, won, solve };
}
