// Apply transitions at tick boundaries, including transitions requested inside update.
export function scenes(initial) {
    let current = initial, pending, closed = false;
    return {
        change(factory) {
            if (!closed)
                pending = factory;
        },
        update(dt) {
            if (closed)
                return;
            if (pending) {
                const make = pending;
                pending = undefined;
                const previous = current;
                current = make();
                previous.destroy?.();
            }
            current.update(dt);
        },
        draw(alpha, elapsed) {
            if (!closed)
                current.draw(alpha, elapsed);
        },
        destroy() {
            if (!closed) {
                closed = true;
                pending = undefined;
                current.destroy?.();
            }
        },
    };
}
export function random(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(1664525, state) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}
export function lerp(a, b, t) {
    return a + (b - a) * t;
}
export function track(keys, repeat = false) {
    if (!keys.length ||
        keys.some(([time, value], i) => !Number.isFinite(time) ||
            !Number.isFinite(value) ||
            time < 0 ||
            (i > 0 && time <= keys[i - 1][0])))
        throw RangeError("Expected ascending keyframes");
    const [end, last] = keys[keys.length - 1];
    return (t) => {
        if (repeat && end)
            t %= end;
        if (t <= keys[0][0])
            return keys[0][1];
        for (let i = 1; i < keys.length; i++) {
            const [b, y] = keys[i];
            if (t <= b) {
                const [a, x] = keys[i - 1];
                return lerp(x, y, (t - a) / (b - a));
            }
        }
        return last;
    };
}
export function overlaps(a, b) {
    return (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y);
}
// Sweep along X. Reuse scratch storage and keep the caller's order intact.
export function collisions() {
    const sorted = [];
    return (items, hit) => {
        sorted.length = items.length;
        for (let i = 0; i < items.length; i++)
            sorted[i] = items[i];
        sorted.sort((a, b) => a.x - b.x);
        for (let i = 0; i < sorted.length; i++) {
            const a = sorted[i];
            for (let j = i + 1; j < sorted.length && sorted[j].x < a.x + a.w; j++) {
                const b = sorted[j];
                if (overlaps(a, b))
                    hit(a, b);
            }
        }
    };
}
export function performanceBudget(target = 60) {
    if (!Number.isFinite(target) || target <= 0)
        throw RangeError("Invalid target");
    let seconds = 0, count = 0, fast = 0, scale = 1, fps = 0;
    return {
        get fps() {
            return fps;
        },
        get scale() {
            return scale;
        },
        sample(elapsed) {
            if (!Number.isFinite(elapsed) || elapsed <= 0)
                return scale;
            count++;
            seconds += elapsed;
            if (seconds >= 1) {
                fps = count / seconds;
                if (fps < target * 0.85)
                    scale = Math.max(0.5, scale - 0.125);
                fast = fps >= target * 0.97 ? fast + 1 : 0;
                if (fast >= 4) {
                    scale = Math.min(1, scale + 0.125);
                    fast = 0;
                }
                seconds = count = 0;
            }
            return scale;
        },
    };
}
// One load per key. Clearing a scene cancels outstanding work and disposes GPU resources.
export function cache(load, dispose) {
    const entries = new Map();
    let controller = new AbortController();
    return {
        get(id) {
            const existing = entries.get(id);
            if (existing)
                return existing;
            const { signal } = controller;
            const job = load(id, signal)
                .then((item) => {
                if (signal.aborted) {
                    dispose?.(item);
                    throw signal.reason;
                }
                return item;
            })
                .catch((error) => {
                if (entries.get(id) === job)
                    entries.delete(id);
                throw error;
            });
            entries.set(id, job);
            return job;
        },
        clear() {
            controller.abort();
            controller = new AbortController();
            if (dispose)
                for (const entry of entries.values())
                    entry.then(dispose, () => { });
            entries.clear();
        },
    };
}
