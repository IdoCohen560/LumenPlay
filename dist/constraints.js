function valid(p) {
    return (p.length === 3 && p.every((x) => Number.isFinite(x) && Math.abs(x) < 1e5));
}
// Position based simulation. A fixed tick is 1/60 s. Supply animated pin targets every tick.
export function constraints(rest, edges, pins, radius = 0.025) {
    if (!rest.length ||
        rest.length > 2048 ||
        !rest.every(valid) ||
        edges.length > 8192 ||
        !Number.isFinite(radius) ||
        radius < 0 ||
        radius > 100)
        throw RangeError("points");
    const pinned = new Set(pins);
    const index = (i) => Number.isInteger(i) && i >= 0 && i < rest.length;
    if (!pins.every(index))
        throw RangeError("pin");
    const links = edges.map(([a, b]) => {
        if (!index(a) || !index(b) || a === b)
            throw RangeError("edge");
        const p = rest[a], q = rest[b], length = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        if (length < 1e-6)
            throw RangeError("length");
        return { a, b, length };
    });
    const copy = () => rest.map((p) => p.slice());
    const points = copy(), last = copy(), from = copy();
    let state = "animated", remaining = 0, blend = 0;
    function sync(pose) {
        if (pose.length !== points.length || !pose.every(valid))
            throw RangeError("pose");
        for (let i = 0; i < points.length; i++)
            for (let k = 0; k < 3; k++)
                points[i][k] = last[i][k] = pose[i][k];
    }
    function release(pose, velocity = [0, 0, 0]) {
        if (!valid(velocity))
            throw RangeError("velocity");
        sync(pose);
        for (const p of last)
            for (let k = 0; k < 3; k++)
                p[k] -= velocity[k] / 60;
        state = "simulating";
    }
    function recover(ticks = 18) {
        if (!Number.isInteger(ticks) || ticks < 1 || ticks > 600)
            throw RangeError("recovery");
        for (let i = 0; i < points.length; i++)
            for (let k = 0; k < 3; k++)
                from[i][k] = points[i][k];
        blend = remaining = ticks;
        state = "recovering";
    }
    function tick(pose, distance, cutoff, floor = () => 0) {
        if (!Number.isFinite(distance) ||
            distance < 0 ||
            !Number.isFinite(cutoff) ||
            cutoff <= 0)
            throw RangeError("distance");
        if (distance >= cutoff || state === "animated") {
            sync(pose);
            state = "animated";
            return 0;
        }
        if (pose.length !== points.length || !pose.every(valid))
            throw RangeError("pose");
        if (state === "recovering") {
            const f = --remaining / blend;
            for (let i = 0; i < points.length; i++)
                for (let k = 0; k < 3; k++)
                    points[i][k] = from[i][k] * f + pose[i][k] * (1 - f);
            if (!remaining)
                state = "animated";
            return 0;
        }
        for (let i = 0; i < points.length; i++) {
            const p = points[i], q = last[i];
            for (let k = 0; k < 3; k++) {
                const x = p[k];
                p[k] = pinned.has(i)
                    ? pose[i][k]
                    : x + (x - q[k]) * 0.976 - (k === 1 ? 9.81 / 3600 : 0);
                q[k] = x;
            }
        }
        for (let iteration = 0; iteration < 8; iteration++) {
            for (const { a, b, length } of links) {
                const p = points[a], q = points[b], m = pinned.has(a) ? 0 : 1, n = pinned.has(b) ? 0 : 1;
                if (!m && !n)
                    continue;
                const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
                if (d < 1e-8)
                    continue;
                const f = (d - length) / (d * (m + n));
                for (let k = 0; k < 3; k++) {
                    const shift = (q[k] - p[k]) * f;
                    p[k] += shift * m;
                    q[k] -= shift * n;
                }
            }
            for (let i = 0; i < points.length; i++)
                if (!pinned.has(i)) {
                    const p = points[i], ground = floor(p[0], p[2]) + radius;
                    if (!Number.isFinite(ground))
                        throw RangeError("ground");
                    if (p[1] < ground) {
                        p[1] = ground;
                        for (const k of [0, 2])
                            last[i][k] += (p[k] - last[i][k]) * 0.24;
                    }
                }
        }
        return links.length * 8;
    }
    return {
        points,
        release,
        recover,
        tick,
        get state() {
            return state;
        },
    };
}
export function cloth(columns, rows, spacing, origin) {
    if (!Number.isInteger(columns) ||
        !Number.isInteger(rows) ||
        columns < 2 ||
        rows < 2 ||
        rows * columns > 2048 ||
        !Number.isFinite(spacing) ||
        spacing <= 0)
        throw RangeError("cloth");
    const rest = [], edges = [];
    for (let y = 0; y < rows; y++)
        for (let x = 0; x < columns; x++) {
            const i = rest.length;
            rest.push([origin[0] + x * spacing, origin[1], origin[2] + y * spacing]);
            if (x)
                edges.push([i - 1, i]);
            if (y)
                edges.push([i - columns, i]);
            if (x && y)
                edges.push([i - 1 - columns, i], [i - columns, i - 1]);
        }
    const body = constraints(rest, edges, [0, columns - 1], spacing * 0.12);
    body.release(rest);
    return { rest, body };
}
