// Search from landing to landing. Replay prefixes in the real controller so
// search cannot teleport, restore an incomplete snapshot or skip a collision.
import { platformer } from "../dist/platform.js";
import { fail } from "./common.mjs";

function append(route, direction, jump) {
  const last = route.at(-1);
  if (
    last &&
    last.direction === direction &&
    last.jump === jump &&
    last.ticks < 300
  )
    last.ticks++;
  else route.push({ direction, jump, ticks: 1 });
}

function actions(level) {
  const stride = Math.ceil(80 / level.speed);
  const moves = [{ direction: 0, hold: level.jump, travel: 0 }];
  for (const d of [1, -1]) {
    for (const length of [
      stride,
      Math.round(256 / level.speed),
      Math.round(512 / level.speed),
      Math.round(768 / level.speed),
    ])
      moves.push({ direction: d, hold: 0, travel: length });
    // Stop horizontal movement early to land on a narrow platform.
    for (const hold of [level.jump, Math.floor(level.jump / 5), 1]) {
      for (const scale of [1, 0.75, 0.5, 0.25]) {
        moves.push({
          direction: d,
          hold,
          travel: Math.ceil(hold === 1 ? 24 * scale : level.jump * scale),
        });
      }
    }
  }
  return moves;
}
function search(level, index, budget, remaining) {
  const start = platformer(level);
  const bells = [];
  let exit;
  level.rows.forEach((row, y) =>
    [...row].forEach((s, x) => {
      if (s === "*") bells.push([x, y]);
      if (s === "E") exit = [x, y];
    }),
  );
  const moves = actions(level);
  let expanded = 0,
    simulated = 0,
    best;
  const frontier = [],
    seen = new Map();
  function offer(game, route, ticks) {
    const state = game.state();
    const missing = bells.filter(([x, y]) => game.hasBell(x, y));
    const key = [
      Math.round(state.x * 4),
      state.y,
      ...missing.map(([x, y]) => y * game.width + x),
    ].join(",");
    if ((seen.get(key) ?? Infinity) <= ticks) return;
    seen.set(key, ticks);
    const goals = missing.length ? missing : [exit];
    const distance = ([x, y]) =>
      Math.abs(state.x - x - 0.5) + Math.abs(state.y - y - 1);
    const nearest = Math.min(...goals.map(distance));
    const jumps = route.filter(
      (action, i) => action.jump && !route[i - 1]?.jump,
    ).length;
    // Prefer landing fully on the ledge, away from adjacent hazards.
    // About a third of a tile plus two ticks of travel on each side.
    const space = 1 / 3 + (2 * level.speed) / 256;
    const safe = [state.x - space, state.x + space].every((x) => {
      const col = Math.floor(x);
      return (
        ["#", "="].includes(level.rows[state.y]?.[col]) &&
        level.rows[state.y - 1]?.[col] !== "!"
      );
    });
    // Prioritize collected bells, then nearby goals and shorter routes.
    const score =
      missing.length * 100 +
      nearest +
      (ticks * level.speed) / 1024 +
      jumps * 0.45 +
      (safe ? 0 : 2);
    const node = { key, score, route, ticks };
    frontier.push(node);
    if (
      !best ||
      state.collected > best.state.collected ||
      (state.collected === best.state.collected && nearest < best.nearest)
    )
      best = { state, nearest, route, targets: goals.slice(0, 16) };
  }
  function stop(reason) {
    fail(6, "PLATFORM_SEARCH_INCOMPLETE", {
      pointer: "/levels/" + index,
      reason,
      expanded,
      simulated,
      closest: best.state,
      targets: best.targets,
      partial: best.route,
      remedy:
        "Check the remaining targets and jump distances or supply a timed --routes file. Search is approximate.",
    });
  }
  offer(start, [], 0);
  while (frontier.length) {
    let pick = 0;
    for (let k = 1; k < frontier.length; k++)
      if (frontier[k].score < frontier[pick].score) pick = k;
    const node = frontier[pick];
    frontier[pick] = frontier.at(-1);
    frontier.pop();
    if (node.ticks !== seen.get(node.key)) continue;
    if (!remaining) stop("ROUTE_LIMIT");
    if (expanded >= 750) stop("STATE_LIMIT");
    expanded++;
    for (const move of moves) {
      const reserve = node.ticks + 150;
      if (simulated + reserve > 3000000 || budget.left < reserve)
        stop("SIMULATION_LIMIT");
      const game = platformer(level);
      for (const action of node.route)
        for (let n = 0; n < action.ticks; n++) game.step(action);
      simulated += node.ticks;
      budget.left -= node.ticks;
      const route = node.route.slice();
      if (route.length) route[route.length - 1] = { ...route.at(-1) };
      for (let n = 0; n < 150 && n + node.ticks < remaining; n++) {
        const jump = n < move.hold && n < Math.ceil(level.jump / 2);
        const direction = n < move.travel ? move.direction : 0;
        append(route, direction, jump);
        if (route.length > 128) break;
        const events = game.step({ direction, jump });
        simulated++;
        budget.left--;
        const ticks = node.ticks + n + 1;
        if (events.includes("fall")) break;
        if (events.includes("finish"))
          return { route, ticks, expanded, simulated };
        if (
          !jump &&
          game.state().grounded &&
          (move.hold || n + 1 >= move.travel)
        ) {
          offer(game, route, ticks);
          break;
        }
      }
    }
  }
  stop("NO_PATH_FOUND");
}

export function solvePlatform(recipe) {
  const inputs = { schemaVersion: 1, routes: [] },
    searches = [];
  const budget = { left: 8000000 };
  let remaining = 18000;
  for (const [index, level] of recipe.levels.entries()) {
    const { route, ...stats } = search(level, index, budget, remaining);
    inputs.routes.push(route);
    remaining -= stats.ticks;
    searches.push(stats);
  }
  return { inputs, search: searches };
}

// Move a single input boundary. All later boundaries stay fixed.
// Return the earliest fall and the end state, without altering the baseline.
function perturb(level, route, boundary, shift) {
  const game = platformer(level);
  let tick = 0,
    firstFall;
  for (const [i, action] of route.entries()) {
    const count =
      action.ticks + (i === boundary - 1 ? shift : i === boundary ? -shift : 0);
    for (let k = 0; k < count; k++) {
      const events = game.step(action);
      tick++;
      if (events.includes("fall")) firstFall ??= tick;
      if (events.includes("finish")) return { firstFall, state: game.state() };
    }
  }
  const state = game.state();
  // Keep the original deadline strict, but distinguish a late finish from a
  // changed path. Probe up to 100 ms more without changing the last input.
  for (let extra = 1; extra <= 6; extra++) {
    const events = game.step(route.at(-1));
    if (events.includes("fall")) break;
    if (events.includes("finish")) return { state, firstFall, extra };
  }
  return { state, firstFall };
}

export function timingReport(recipe, inputs, levels) {
  return inputs.routes.map((route, index) => {
    let tested = 0,
      passed = 0,
      skipped = 0,
      late = 0,
      tick = 0;
    const failures = [];
    for (let j = 1; j < route.length; j++) {
      const a = route[j - 1],
        b = route[j];
      tick += a.ticks;
      if (a.jump === b.jump && a.direction === b.direction) continue;
      for (const shift of [-2, -1, 1, 2]) {
        if (
          a.ticks + shift < 1 ||
          b.ticks - shift < 1 ||
          a.ticks + shift > 300 ||
          b.ticks - shift > 300
        ) {
          skipped++;
          continue;
        }
        tested++;
        const { state, firstFall, extra } = perturb(
          recipe.levels[index],
          route,
          j,
          shift,
        );
        if (extra) late++;
        if (state.won && state.falls <= levels[index].state.falls) passed++;
        else if (failures.length < 16)
          failures.push({
            pointer: "/routes/" + index + "/" + j,
            tick,
            shift,
            firstFall,
            extra,
            won: state.won,
            falls: state.falls,
            collected: state.collected,
          });
      }
    }
    return { tested, passed, skipped, late, failed: tested - passed, failures };
  });
}
