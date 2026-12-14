import { navigation, same } from "./navigation.js";
// Reactive selectors evaluate higher priorities first. Actions are returned as data, never executed during traversal.
export function behavior(tree, conditions, actions) {
    const nodes = new Map(tree.nodes.map((n) => [n.id, { ...n, children: n.children.slice() }]));
    if (nodes.size !== tree.nodes.length || !nodes.size || nodes.size > 128)
        throw Error("NODE_COUNT");
    const visited = new Set();
    function validate(id, depth) {
        const n = nodes.get(id);
        if (!n || visited.has(id) || depth > 32)
            throw Error("INVALID_TREE");
        visited.add(id);
        if (n.op === "sequence" || n.op === "select") {
            if (!n.children.length || n.children.length > 16 || n.key !== "-")
                throw Error("INVALID_BRANCH");
            for (const child of n.children)
                validate(child, depth + 1);
        }
        else if (n.children.length ||
            !(n.op === "when"
                ? conditions.includes(n.key)
                : n.op === "action" && actions.includes(n.key)))
            throw Error("UNKNOWN_OPERATION");
    }
    const root = tree.root;
    validate(root, 0);
    if (visited.size !== nodes.size)
        throw Error("UNREACHABLE_NODE");
    let active = null;
    function decide(facts, budget = 128) {
        if (!Number.isInteger(budget) || budget < 1 || budget > 128)
            throw RangeError("node budget");
        const trace = [];
        let limited = false;
        function visit(id) {
            if (trace.length === budget) {
                limited = true;
                return false;
            }
            const n = nodes.get(id);
            trace.push(id);
            if (n.op === "when")
                return facts.has(n.key);
            if (n.op === "action")
                return n.key;
            for (const child of n.children) {
                const value = visit(child);
                if (limited ||
                    typeof value === "string" ||
                    value === (n.op === "select"))
                    return value;
            }
            return n.op === "sequence";
        }
        const result = visit(root);
        const action = typeof result === "string" ? result : null;
        const interrupted = active !== action ? active : null;
        active = action;
        return { action, interrupted, trace, limited };
    }
    return { decide };
}
export const senses = ["visible", "heard", "remembered", "away"];
export const actions = ["pursue", "investigate", "return", "wait"];
export function observer(config) {
    const { memory, sight, hearing, searchBudget, nodeBudget } = config;
    const start = [...config.start];
    const mesh = navigation(config.rows);
    const brain = behavior(config.tree, senses, actions);
    if (!Number.isInteger(searchBudget) ||
        searchBudget < 1 ||
        searchBudget > 65536 ||
        !Number.isInteger(nodeBudget) ||
        nodeBudget < 1 ||
        nodeBudget > 128 ||
        !mesh.walkable(start) ||
        ![memory, sight, hearing].every((v) => Number.isInteger(v) && v >= 0 && v <= 1024))
        throw RangeError("observer");
    let position = [...start], last, ticks = 0;
    let route, destination, index = 0;
    const distance = ([x, y]) => Math.hypot(x - position[0], y - position[1]);
    function step(input) {
        if (input.sounds.length > 32)
            throw RangeError("sounds");
        mesh.obstacles(input.obstacles);
        if (!mesh.walkable(position) ||
            !mesh.walkable(input.target) ||
            input.sounds.some((p) => !mesh.walkable(p)))
            throw RangeError("occupied cell");
        const visible = distance(input.target) <= sight && mesh.visible(position, input.target);
        const sound = input.sounds.find((p) => distance(p) <= hearing);
        const stimulus = visible ? input.target : sound;
        if (stimulus) {
            last = [...stimulus];
            ticks = memory;
        }
        else if (ticks > 0)
            ticks--;
        else
            last = undefined;
        const facts = new Set();
        if (visible)
            facts.add("visible");
        if (sound)
            facts.add("heard");
        if (last)
            facts.add("remembered");
        if (!same(position, start))
            facts.add("away");
        const decision = brain.decide(facts, nodeBudget);
        const goal = decision.action === "pursue" && visible
            ? input.target
            : decision.action === "investigate"
                ? last
                : decision.action === "return"
                    ? start
                    : undefined;
        const cancelled = !!route &&
            (route.state === "cancelled" ||
                !!decision.interrupted ||
                !goal ||
                !destination ||
                !same(goal, destination));
        if (cancelled) {
            route.cancel();
            route = undefined;
        }
        const before = position;
        let work = 0;
        if (goal) {
            if (!route) {
                route = mesh.search(position, goal);
                index = 0;
            }
            const result = route.step(searchBudget);
            work = result.work;
            if (result.status === "found") {
                // A crossing may end on the next portal. At most two consecutive points coincide.
                let next = route.waypoint(index);
                for (let k = 0; next && same(position, next) && k < 2; k++)
                    next = route.waypoint(++index);
                if (next) {
                    const dx = Math.sign(next[0] - position[0]);
                    position = [
                        position[0] + dx,
                        position[1] + (dx ? 0 : Math.sign(next[1] - position[1])),
                    ];
                }
                if (same(position, goal))
                    last = undefined;
            }
        }
        destination = goal ? [...goal] : undefined;
        return {
            ...decision,
            facts: [...facts],
            before: [...before],
            position: [...position],
            goal: destination ? [...destination] : null,
            route: route?.state ?? "idle",
            cancelled,
            work,
        };
    }
    return { mesh, step };
}
