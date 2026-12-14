import { routeTests, transitionKey } from "./routes.mjs";
import { read, parse, requireValue, hash, fail } from "./common.mjs";
import { array, record, integer, id, string, check } from "./recipe.mjs";
import { gameRules } from "../studio/rules.js";

const amount = integer(0, 999);
const condition = record({ meter: id, min: amount, max: amount });
const pose = record({ entity: id, x: integer(0, 960), y: integer(0, 540) });
export const rulesSchema = record({
  schemaVersion: { const: 1 },
  start: id,
  meters: array(
    record({ id, label: string(32), max: integer(1, 999), initial: amount }),
    8,
  ),
  states: array(
    record({
      id,
      title: string(64),
      text: string(220),
      outcome: { enum: ["play", "win", "lose"] },
      at: { type: "number", minimum: 0, maximum: 120 },
      positions: array(pose, 32),
      hidden: array(id, 128),
    }),
    64,
    2,
  ),
  actions: array(
    record({
      id,
      from: id,
      to: id,
      label: string(48),
      when: array(condition, 8),
      change: array(record({ meter: id, by: integer(-999, 999) }), 8),
    }),
    256,
    1,
  ),
});
rulesSchema.properties.saveSlot = id;
// At 300 CSS pixels across, 160 scene units leave room for a 44px target.
rulesSchema.properties.actions.items.properties.hotspot = record({
  x: integer(80, 880),
  y: integer(80, 460),
});
// Optional to keep existing single-destination actions valid.
rulesSchema.properties.actions.items.properties.branches = array(
  record({ to: id, when: array(condition, 8, 1) }),
  8,
  1,
);
function unique(items) {
  return new Set(items).size === items.length;
}
function explore(r, doc, { cover, routes: file } = {}) {
  check(rulesSchema, r, "");
  const states = new Map(r.states.map((s) => [s.id, s]));
  const meters = new Map(r.meters.map((m) => [m.id, m]));
  const entities = new Map(doc.scene.entities.map((e) => [e.id, e]));
  requireValue(!doc.branches.length, "CONFLICTING_BRANCHES", {
    remedy: "Use game actions in place of timeline choices.",
  });
  requireValue(
    states.size === r.states.length && states.get(r.start)?.outcome === "play",
    "INVALID_START",
  );
  requireValue(
    meters.size === r.meters.length &&
      r.meters.every((m) => m.initial <= m.max),
    "INVALID_METER",
  );
  requireValue(unique(r.actions.map((a) => a.id)), "DUPLICATE_ACTION");
  for (const [i, s] of r.states.entries()) {
    const actions = r.actions.filter((a) => a.from === s.id);
    requireValue(
      s.at <= doc.sequence.duration &&
        unique(s.positions.map((p) => p.entity)) &&
        s.positions.every(
          (p) => entities.has(p.entity) && !entities.get(p.entity).parent,
        ) &&
        s.hidden.every((k) => entities.has(k)) &&
        unique(s.hidden),
      "INVALID_STAGE_STATE",
      { pointer: "/states/" + i },
    );
    requireValue(
      actions.length <= 9 &&
        unique(actions.map((a) => a.label)) &&
        (s.outcome === "play" ? actions.length > 0 : actions.length === 0),
      "INVALID_STATE_ACTIONS",
      { pointer: "/states/" + i },
    );
  }
  const validMeters = (list) =>
    unique(list.map((c) => c.meter)) && list.every((c) => meters.has(c.meter));
  const validConditions = (list) =>
    validMeters(list) &&
    list.every((c) => c.min <= c.max && c.max <= meters.get(c.meter).max);
  const pointers = new Map();
  for (const [i, a] of r.actions.entries()) {
    const pointer = "/actions/" + i;
    pointers.set(a.id, pointer);
    requireValue(
      states.has(a.from) &&
        states.has(a.to) &&
        validMeters(a.change) &&
        validConditions(a.when),
      "INVALID_ACTION",
      { pointer },
    );
    const targets = new Set([a.to]);
    for (const [j, b] of (a.branches ?? []).entries()) {
      requireValue(
        states.has(b.to) && !targets.has(b.to) && validConditions(b.when),
        "INVALID_BRANCH",
        {
          pointer: pointer + "/branches/" + j,
          action: a.id,
          remedy: "Use a distinct existing destination and valid meter ranges.",
        },
      );
      targets.add(b.to);
    }
  }
  const hotspots = r.actions.filter((a) => a.hotspot).length;
  const game = gameRules(r);
  const witnesses = cover ? [] : null;
  const queue = [],
    seen = new Map(),
    transitions = new Set(),
    used = new Set(),
    visited = new Set(),
    ends = new Set();
  function add(turn, parent, via) {
    const key = JSON.stringify(turn);
    if (!seen.has(key)) {
      requireValue(queue.length < 2048, "RULE_STATE_LIMIT", { limit: 2048 });
      const entry = { turn, parents: [], parent, via };
      queue.push(entry);
      seen.set(key, entry);
    }
    const entry = seen.get(key);
    if (parent) entry.parents.push(parent);
  }
  function route(entry, edges = false) {
    const actions = [];
    for (let e = entry; e.parent; e = e.parent)
      actions.push(edges ? transitionKey(e.via, e.turn.state) : e.via);
    return actions.reverse();
  }
  add(game.initial());
  const routes = {};
  for (const entry of queue) {
    const { turn } = entry;
    visited.add(turn.state);
    const { outcome } = game.state(turn);
    if (outcome !== "play") {
      ends.add(entry);
      if (!routes[outcome]) routes[outcome] = route(entry);
      continue;
    }
    const actions = game.options(turn);
    if (!actions.length)
      fail(2, "DEAD_END", { turn, via: route(entry).slice(-16) });
    if (hotspots) {
      const marked = actions.filter((a) => a.hotspot);
      for (const [i, a] of marked.entries()) {
        for (const b of marked.slice(0, i)) {
          if (
            Math.hypot(a.hotspot.x - b.hotspot.x, a.hotspot.y - b.hotspot.y) <
            160
          )
            fail(2, "HOTSPOT_OVERLAP", {
              pointer: pointers.get(a.id) + "/hotspot",
              action: a.id,
              other: b.id,
              turn,
              remedy:
                "Place simultaneously available markers at least 160 scene units apart.",
            });
        }
      }
    }
    for (const a of actions) {
      let next;
      try {
        next = game.move(turn, a.id);
      } catch (error) {
        if (error.message !== "AMBIGUOUS_BRANCH") throw error;
        fail(2, "AMBIGUOUS_BRANCH", {
          pointer: pointers.get(a.id) + "/branches",
          action: a.id,
          turn,
          via: route(entry).slice(-16),
          remedy:
            "Make destination conditions exclusive after applying meter changes.",
        });
      }
      const edge = transitionKey(a.id, next.state);
      if (cover && !transitions.has(edge))
        witnesses.push([...route(entry, true), edge]);
      transitions.add(edge);
      used.add(a.id);
      add(next, entry, a.id);
    }
  }
  for (const a of r.actions) {
    if (!a.branches || !used.has(a.id)) continue;
    for (const [j, { to }] of [a, ...a.branches].entries()) {
      requireValue(
        transitions.has(transitionKey(a.id, to)),
        "UNREACHABLE_BRANCH",
        {
          pointer: pointers.get(a.id) + (j ? "/branches/" + (j - 1) : "/to"),
          action: a.id,
          to,
          remedy:
            "Ensure every destination, including the fallback, can be reached.",
        },
      );
    }
  }
  requireValue(routes.win, "NO_WINNING_ROUTE");
  for (const end of ends) for (const parent of end.parents) ends.add(parent);
  const trap = queue.find((e) => !ends.has(e));
  if (trap) fail(2, "TRAPPED_STATE", { turn: trap.turn });
  requireValue(
    visited.size === r.states.length && used.size === r.actions.length,
    "UNREACHABLE_RULE",
    {
      state: r.states.find((s) => !visited.has(s.id))?.id,
      action: r.actions.find((a) => !used.has(a.id))?.id,
    },
  );
  requireValue(
    Object.values(routes).every((route) => route.length <= 128),
    "ROUTE_LIMIT",
    { limit: 128 },
  );
  let progress;
  if (r.saveSlot) {
    // Store one compact row per reachable turn, independent of the length of play.
    const rows = queue.map(({ turn }) => [
      turn.state,
      ...r.meters.map((m) => turn.values[m.id]),
    ]);
    const digest = hash(
      JSON.stringify({
        start: r.start,
        meters: r.meters.map(({ id, max, initial }) => [id, max, initial]),
        states: r.states.map(({ id, outcome }) => [id, outcome]),
        actions: r.actions.map(({ label, hotspot, ...logic }) => logic),
        rows,
      }),
    );
    progress = { digest, rows };
  }
  return {
    progress,
    report: {
      ...(progress
        ? { progress: { slot: r.saveSlot, digest: progress.digest } }
        : {}),
      ...(hotspots ? { hotspots } : {}),
      reachable: seen.size,
      actions: used.size,
      transitions: transitions.size,
      routes,
      ...(cover || file !== undefined ? routeTests(r, witnesses, file) : {}),
    },
  };
}
export function analyzeRules(r, doc, options) {
  return explore(r, doc, options).report;
}
export function loadRules(file, doc, options) {
  const data = parse(read(file, "rules"), "rules");
  const { report, progress } = explore(data, doc, options);
  return {
    data,
    progress,
    report: { ...report, hash: hash(JSON.stringify(data)) },
  };
}
