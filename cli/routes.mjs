import { isDeepStrictEqual } from "node:util";
import { read, parse, fail, requireValue, hash, encode } from "./common.mjs";
import { array, record, integer, id, check } from "./recipe.mjs";
import { gameRules } from "../studio/rules.js";

const checkpoint = {
  state: id,
  values: {
    type: "object",
    propertyNames: id,
    additionalProperties: integer(0, 999),
    maxProperties: 8,
  },
  outcome: { enum: ["play", "win", "lose"] },
  available: array(id, 9),
};
export const routesSchema = record({
  schemaVersion: { const: 1 },
  initial: record(checkpoint),
  routes: array(
    record({ id, steps: array(record({ action: id, ...checkpoint }), 128, 1) }),
    128,
    1,
  ),
});
function snapshot(game, turn) {
  return {
    ...turn,
    outcome: game.state(turn).outcome,
    available: game.options(turn).map((a) => a.id),
  };
}
const limit = 512 * 1024;
function budget(ok) {
  requireValue(ok, "ROUTE_SUITE_LIMIT", {
    remedy:
      "Split tests into smaller suites with up to 128 routes, 128 steps each and 512 steps total within 512 KiB.",
  });
}
// Both IDs exclude colons. Distinguish destinations even for the same action.
export const transitionKey = (action, to) => action + ":" + to;
function generate(game, witnesses) {
  budget(
    witnesses.length <= 512 && witnesses.every((path) => path.length <= 128),
  );
  const routes = [];
  const missing = new Set(witnesses.flat());
  let count = 0;
  // Prefer paths that exercise the most new actions. Break ties in BFS order.
  while (missing.size) {
    let path,
      best = 0;
    for (const candidate of witnesses) {
      const n = new Set(candidate.filter((a) => missing.has(a))).size;
      if (n > best) {
        path = candidate;
        best = n;
      }
    }
    count += path.length;
    budget(routes.length < 128 && count <= 512 && path.length <= 128);
    let turn = game.initial();
    routes.push({
      id: "path-" + (routes.length + 1),
      steps: path.map((edge) => {
        missing.delete(edge);
        const [action] = edge.split(":");
        turn = game.move(turn, action);
        return { action, ...snapshot(game, turn) };
      }),
    });
  }
  const suite = {
    schemaVersion: 1,
    initial: snapshot(game, game.initial()),
    routes,
  };
  budget(Buffer.byteLength(encode(suite)) <= limit);
  return suite;
}
export function routeTests(rules, witnesses, file) {
  const game = gameRules(rules);
  const suite = witnesses
    ? generate(game, witnesses)
    : parse(read(file, "routes", limit), "routes");
  try {
    check(routesSchema, suite, "");
  } catch (e) {
    if (!e.diagnostic) throw e;
    fail(2, "INVALID_ROUTES", {
      pointer: e.diagnostic.pointer,
      remedy: "Run schema routes --json",
    });
  }
  budget(suite.routes.reduce((n, r) => n + r.steps.length, 0) <= 512);
  const ids = new Set(),
    transitions = new Set(),
    used = new Set(),
    seen = new Set();
  function compare(turn, expected, pointer, route) {
    const actual = snapshot(game, turn);
    if (!isDeepStrictEqual(expected, actual))
      fail(6, "ROUTE_DIVERGENCE", {
        pointer,
        route,
        expected,
        actual,
        remedy: "Review rule changes before updating this checkpoint.",
      });
    seen.add(JSON.stringify(turn));
  }
  compare(game.initial(), suite.initial, "/initial");
  const tests = suite.routes.map(({ id, steps }, i) => {
    const base = "/routes/" + i;
    requireValue(!ids.has(id), "DUPLICATE_ROUTE", { pointer: base + "/id" });
    ids.add(id);
    let turn = game.initial();
    for (const [j, { action, ...expected }] of steps.entries()) {
      const pointer = base + "/steps/" + j;
      const available = game.options(turn).map((a) => a.id);
      if (!available.includes(action))
        fail(6, "ROUTE_ACTION_UNAVAILABLE", {
          pointer: pointer + "/action",
          route: id,
          action,
          available,
        });
      turn = game.move(turn, action);
      compare(turn, expected, pointer, id);
      used.add(action);
      transitions.add(transitionKey(action, turn.state));
    }
    return {
      test: id,
      outcome: game.state(turn).outcome,
      actions: steps.map((s) => s.action),
    };
  });
  return {
    tests,
    coverage: {
      hash: hash(JSON.stringify(suite)),
      combinations: seen.size,
      actions: used.size,
      transitions: transitions.size,
      uncoveredTransitions: rules.actions.flatMap((a) =>
        [a, ...(a.branches ?? [])]
          .filter(({ to }) => !transitions.has(transitionKey(a.id, to)))
          .map(({ to }) => ({ action: a.id, to })),
      ),
      uncovered: rules.actions.map((a) => a.id).filter((id) => !used.has(id)),
    },
    ...(witnesses ? { suite } : {}),
  };
}
