// Pure turn transitions, shared by the terminal explorer and static player.
export function gameRules(rules) {
  const states = new Map(rules.states.map((s) => [s.id, s]));
  const meters = new Map(rules.meters.map((m) => [m.id, m]));
  const byState = new Map(rules.states.map((s) => [s.id, []]));
  for (const a of rules.actions) byState.get(a.from).push(a);
  function initial() {
    return {
      state: rules.start,
      values: Object.fromEntries(rules.meters.map((m) => [m.id, m.initial])),
    };
  }
  function matches(conditions, values) {
    return conditions.every(
      (c) => values[c.meter] >= c.min && values[c.meter] <= c.max,
    );
  }
  function options(turn) {
    return byState.get(turn.state).filter(
      (action) =>
        matches(action.when, turn.values) &&
        action.change.every((c) => {
          const next = turn.values[c.meter] + c.by;
          return next >= 0 && next <= meters.get(c.meter).max;
        }),
    );
  }
  function move(turn, id) {
    const action = options(turn).find((a) => a.id === id);
    if (!action) throw Error("UNAVAILABLE_ACTION");
    const values = { ...turn.values };
    for (const c of action.change) values[c.meter] += c.by;
    let state = action.to;
    if (action.branches) {
      const matchesAfter = action.branches.filter((branch) =>
        matches(branch.when, values),
      );
      if (matchesAfter.length > 1) throw Error("AMBIGUOUS_BRANCH");
      if (matchesAfter.length) state = matchesAfter[0].to;
    }
    return { state, values };
  }
  return { initial, options, move, state: (turn) => states.get(turn.state) };
}
