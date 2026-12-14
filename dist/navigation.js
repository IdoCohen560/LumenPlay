export function same(a, b) {
    return a[0] === b[0] && a[1] === b[1];
}
// Merge equal horizontal spans into convex rectangles. '+' reserves independently blockable faces.
export function navigation(rows) {
    const height = rows.length, width = rows[0]?.length;
    if (!width ||
        width > 256 ||
        height > 256 ||
        rows.some((s) => s.length !== width || !/^[.# +]+$/.test(s)))
        throw RangeError("map");
    const faces = [], ids = new Int32Array(width * height).fill(-1);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width;) {
            const c = rows[y][x];
            if (c !== "." && c !== "+") {
                x++;
                continue;
            }
            let end = x + 1;
            if (c === ".")
                while (end < width && rows[y][end] === ".")
                    end++;
            let id = ids[(y - 1) * width + x] ?? -1;
            const prior = faces[id];
            if (c === "." &&
                prior &&
                !prior.dynamic &&
                prior.x === x &&
                prior.width === end - x)
                prior.height++;
            else {
                id = faces.length;
                faces.push({ x, y, width: end - x, height: 1, dynamic: c === "+" });
            }
            ids.fill(id, y * width + x, y * width + end);
            x = end;
        }
    function face([x, y]) {
        return Number.isInteger(x) &&
            Number.isInteger(y) &&
            x >= 0 &&
            x < width &&
            y >= 0 &&
            y < height
            ? ids[y * width + x]
            : -1;
    }
    const graph = faces.map(() => []);
    function connect(a, b, horizontal) {
        if (a < 0 || b < 0 || a === b)
            return;
        const left = faces[a], right = faces[b];
        const first = horizontal
            ? Math.max(left.y, right.y)
            : Math.max(left.x, right.x);
        const last = horizontal
            ? Math.min(left.y + left.height, right.y + right.height)
            : Math.min(left.x + left.width, right.x + right.width);
        const mid = Math.floor((first + last - 1) / 2);
        const exit = horizontal ? [right.x - 1, mid] : [mid, right.y - 1];
        const entry = horizontal ? [right.x, mid] : [mid, right.y];
        graph[a].push({ to: b, exit, entry });
        graph[b].push({ to: a, exit: entry, entry: exit });
    }
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const i = y * width + x, a = ids[i];
            if (x + 1 < width &&
                (!y || ids[i - width] !== a || ids[i - width + 1] !== ids[i + 1]))
                connect(a, ids[i + 1], true);
            if (y + 1 < height &&
                (!x || ids[i - 1] !== a || ids[i + width - 1] !== ids[i + width]))
                connect(a, ids[i + width], false);
        }
    let blocked = new Set(), revision = 0;
    const walkable = (p) => {
        const id = face(p);
        return id >= 0 && !blocked.has(id);
    };
    function obstacles(cells) {
        if (cells.length > 256)
            throw RangeError("obstacles");
        const next = new Set(cells.map(face));
        for (const id of next)
            if (!faces[id]?.dynamic)
                throw RangeError("dynamic cell");
        if (next.size !== blocked.size ||
            [...next].some((id) => !blocked.has(id))) {
            blocked = next;
            revision++;
        }
    }
    // Conservative grid traversal. Both side cells must be clear at a diagonal corner.
    function visible(a, b) {
        if (!walkable(a) || !walkable(b))
            return false;
        let [x, y] = a;
        const dx = b[0] - x, dy = b[1] - y, sx = Math.sign(dx), sy = Math.sign(dy);
        let ix = 1, iy = 1;
        while (x !== b[0] || y !== b[1]) {
            const cross = ix * Math.abs(dy) - iy * Math.abs(dx);
            if (!cross && (!walkable([x + sx, y]) || !walkable([x, y + sy])))
                return false;
            if (cross <= 0) {
                x += sx;
                ix += 2;
            }
            if (cross >= 0) {
                y += sy;
                iy += 2;
            }
            if (!walkable([x, y]))
                return false;
        }
        return true;
    }
    function search(start, goal, signal) {
        const version = revision, first = face(start), last = face(goal), origin = [start[0], start[1]];
        const queue = [first], seen = new Map();
        let status = walkable(start) && walkable(goal) ? "pending" : "unreachable";
        let index = 0, edge = 0, back = -1;
        // Build in reverse so reconstruction also obeys the caller's operation budget.
        const stack = [[goal[0], goal[1]]];
        function cancel() {
            status = "cancelled";
        }
        function state() {
            if (signal?.aborted || version !== revision)
                cancel();
            return status;
        }
        function step(budget) {
            if (!Number.isInteger(budget) || budget < 1 || budget > 65536)
                throw RangeError("budget");
            let work = 0;
            while (state() === "pending" && work < budget) {
                work++;
                if (back !== -1) {
                    if (back === first) {
                        status = "found";
                        break;
                    }
                    const { from, portal } = seen.get(back);
                    stack.push(portal.entry, portal.exit);
                    back = from;
                    continue;
                }
                if (index >= queue.length) {
                    status = "unreachable";
                    break;
                }
                const current = queue[index];
                if (current === last) {
                    back = last;
                    continue;
                }
                if (edge === graph[current].length) {
                    index++;
                    edge = 0;
                    continue;
                }
                const portal = graph[current][edge++];
                if (portal.to !== first &&
                    !blocked.has(portal.to) &&
                    !seen.has(portal.to)) {
                    seen.set(portal.to, { from: current, portal });
                    queue.push(portal.to);
                }
            }
            return { status: state(), work };
        }
        function waypoint(index) {
            if (state() !== "found" ||
                !Number.isInteger(index) ||
                index < 0 ||
                index >= stack.length)
                return;
            const [x, y] = stack[stack.length - 1 - index];
            return [x, y];
        }
        return {
            step,
            cancel,
            waypoint,
            get state() {
                return state();
            },
            path() {
                if (state() !== "found")
                    return [];
                const result = [[...origin]];
                for (let i = stack.length - 1; i >= 0; i--)
                    if (!same(stack[i], result[result.length - 1]))
                        result.push([stack[i][0], stack[i][1]]);
                return result;
            },
        };
    }
    return {
        faces: faces,
        face,
        walkable,
        visible,
        obstacles,
        search,
        get revision() {
            return revision;
        },
    };
}
