// Shared phase for compatible clips keeps footfalls aligned during a blend.
// Only the destination emits events. Every step owns the interval (start, end].
export function motion(states, initial) {
    const clips = new Map(Object.entries(states).map(([id, s]) => {
        if (!Number.isFinite(s.duration) ||
            s.duration < 0.01 ||
            s.duration > 3600)
            throw RangeError("Invalid clip duration");
        const markers = (s.markers ?? [])
            .map((m) => ({ ...m }))
            .sort((a, b) => a.phase - b.phase);
        if (markers.length > 128 ||
            markers.some((m, i) => !m.name ||
                !Number.isFinite(m.phase) ||
                m.phase < 0 ||
                m.phase >= 1 ||
                markers
                    .slice(0, i)
                    .some((n) => n.phase === m.phase && n.name === m.name)))
            throw Error("Invalid clip marker");
        return [id, { ...s, markers }];
    }));
    if (!clips.has(initial))
        throw Error("Unknown clip");
    const phase = new Map();
    const key = (id) => clips.get(id).sync ? "group:" + clips.get(id).sync : "clip:" + id;
    let target = initial, elapsed = 0, duration = 0;
    let weights = new Map([[initial, 1]]), from = new Map(weights);
    function change(id, fade = 0.18) {
        if (!clips.has(id))
            throw Error("Unknown clip");
        if (!Number.isFinite(fade) || fade < 0)
            throw RangeError("Invalid blend time");
        if (target === id)
            return;
        if (![...weights.keys()].some((k) => key(k) === key(id)))
            phase.set(key(id), 0);
        target = id;
        from = new Map(weights);
        duration = fade;
        elapsed = 0;
        if (!fade)
            weights = new Map([[id, 1]]);
    }
    function advance(dt) {
        if (!Number.isFinite(dt) || dt < 0 || dt > 1)
            throw RangeError("Invalid animation step");
        elapsed += dt;
        const t = duration ? Math.min(1, elapsed / duration) : 1;
        weights = new Map([[target, t]]);
        if (t < 1)
            for (const [id, w] of from)
                weights.set(id, (weights.get(id) ?? 0) + w * (1 - t));
        const events = [];
        const seen = new Set();
        const samples = [];
        for (const [id, weight] of weights) {
            const k = key(id), clip = clips.get(id);
            if (!seen.has(k)) {
                const start = phase.get(k) ?? 0, end = start + dt / clip.duration;
                if (id === target)
                    for (let cycle = 0; cycle <= Math.floor(end + 1e-10); cycle++)
                        for (const m of clip.markers) {
                            const at = cycle + m.phase;
                            if (at > start + 1e-10 && at <= end + 1e-10)
                                events.push({
                                    name: m.name,
                                    offset: Math.min(dt, (at - start) * clip.duration),
                                    clip: id,
                                });
                        }
                phase.set(k, Math.max(0, end - Math.floor(end + 1e-10)));
                seen.add(k);
            }
            samples.push({ id, weight, seconds: phase.get(k) * clip.duration });
        }
        return { samples, events };
    }
    return {
        change,
        advance,
        get current() {
            return target;
        },
    };
}
