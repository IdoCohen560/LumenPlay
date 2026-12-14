function unit(n) {
    if (!Number.isFinite(n) || n < 0 || n > 1)
        throw RangeError("gain");
    return n;
}
// Each mixer uses the caller's context. Long music streams bypass the decoded voice pool.
export function soundstage(ctx, capacity = 24, output = ctx.destination) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 128)
        throw RangeError("capacity");
    function gain(dest) {
        const node = ctx.createGain();
        node.connect(dest);
        return node;
    }
    const master = gain(output), duck = gain(master);
    const buses = {
        speech: gain(master),
        music: gain(duck),
        effects: gain(master),
    };
    const voices = new Set();
    let closed = false;
    let stream;
    function alive() {
        if (closed)
            throw Error("closed");
    }
    function duckMusic(immediate = false) {
        const level = Array.from(voices).some((v) => v.bus === "speech") ? 0.25 : 1;
        const g = duck.gain, t = ctx.currentTime;
        g.cancelScheduledValues(t);
        if (immediate)
            g.setValueAtTime(level, t);
        else
            g.setTargetAtTime(level, t, 0.012);
    }
    function play(buffer, bus = "effects", priority = bus === "speech" ? 10 : 0) {
        alive();
        if (!Number.isFinite(priority) || !Object.hasOwn(buses, bus))
            throw RangeError("voice");
        let victim;
        if (voices.size === capacity) {
            for (const v of voices)
                if (!victim || v.priority < victim.priority)
                    victim = v;
            if (victim && victim.priority > priority)
                return null;
        }
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(buses[bus]);
        function release() {
            if (!voices.delete(handle))
                return;
            node.onended = null;
            node.disconnect();
            if (bus === "speech")
                duckMusic();
        }
        const handle = {
            bus,
            priority,
            stop() {
                if (voices.has(handle)) {
                    node.stop();
                    release();
                }
            },
        };
        node.onended = release;
        node.start();
        victim?.stop();
        voices.add(handle);
        if (bus === "speech")
            duckMusic();
        return handle;
    }
    function stopStream() {
        if (!stream)
            return;
        const { element, node } = stream;
        stream = undefined;
        element.pause();
        node.disconnect();
        element.removeAttribute("src");
        element.load();
    }
    async function streamMusic(path) {
        alive();
        if (!("createMediaElementSource" in ctx) ||
            !/^([a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(wav|mp3|ogg|m4a)$/.test(path) ||
            path.length > 255)
            throw RangeError("stream");
        const element = new Audio();
        element.preload = "metadata";
        element.loop = true;
        element.crossOrigin = "anonymous";
        const node = ctx.createMediaElementSource(element);
        node.connect(buses.music);
        stopStream();
        stream = { element, node };
        element.src = new URL(path, location.href).href;
        try {
            await element.play();
        }
        catch (e) {
            if (stream?.element === element)
                stopStream();
            throw e;
        }
        return element;
    }
    function interrupt() {
        for (const v of voices)
            if (v.bus === "speech")
                v.stop();
        stream?.element.pause();
        duckMusic(true);
    }
    function state() {
        if (ctx.state !== "running")
            interrupt();
    }
    ctx.addEventListener("statechange", state);
    return {
        buses,
        play,
        streamMusic,
        stopStream,
        interrupt,
        get active() {
            return voices.size;
        },
        get duckLevel() {
            return duck.gain.value;
        },
        volume(bus, value) {
            alive();
            const node = bus === "master" ? master : buses[bus];
            node.gain.setTargetAtTime(unit(value), ctx.currentTime, 0.01);
        },
        async resume() {
            alive();
            if ("resume" in ctx)
                await ctx.resume();
            await stream?.element.play();
        },
        dispose() {
            if (closed)
                return;
            closed = true;
            ctx.removeEventListener("statechange", state);
            stopStream();
            for (const v of voices)
                v.stop();
            for (const node of [master, duck, ...Object.values(buses)])
                node.disconnect();
        },
    };
}
// X points right in listener space. The caller supplies obstruction from its scene or physics query.
export function room(ctx, output, impulse) {
    const input = ctx.createGain(), filter = ctx.createBiquadFilter(), pan = ctx.createStereoPanner();
    const distance = ctx.createGain(), wet = ctx.createGain(), reverb = ctx.createConvolver();
    reverb.normalize = false;
    reverb.buffer = impulse;
    filter.type = "lowpass";
    filter.Q.value = -3;
    input.connect(filter).connect(distance).connect(pan).connect(output);
    pan.connect(wet).connect(reverb).connect(output);
    function move(source, listener, obstruction = 0, send = 0.2, time = ctx.currentTime) {
        unit(obstruction);
        unit(send);
        const x = source[0] - listener[0], y = source[1] - listener[1], z = source[2] - listener[2];
        const d = Math.hypot(x, y, z);
        if (!Number.isFinite(d) || !Number.isFinite(time) || time < 0)
            throw RangeError("position");
        pan.pan.setValueAtTime(x / Math.max(1, d), time);
        distance.gain.setValueAtTime((1 - 0.75 * obstruction) / Math.max(1, d), time);
        filter.frequency.setValueAtTime(Math.min(ctx.sampleRate * 0.45, 18000) * (1 - obstruction) +
            700 * obstruction, time);
        wet.gain.setValueAtTime(send, time);
    }
    move([0, 0, 0], [0, 0, 0]);
    return {
        input,
        move,
        dispose() {
            for (const n of [input, filter, pan, distance, wet, reverb])
                n.disconnect();
        },
    };
}
export function noiseBurst(ctx, seed, duration = 0.18) {
    if (!Number.isInteger(seed) ||
        seed < 0 ||
        seed > 0xffffffff ||
        !Number.isFinite(duration) ||
        duration < 0.01 ||
        duration > 3)
        throw RangeError("effect");
    const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * duration), ctx.sampleRate);
    const data = b.getChannelData(0);
    for (let i = 1; i < data.length - 1; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const phase = i / (data.length - 1);
        data[i] =
            (seed / 4294967296 - 0.5) * Math.min(1, i / 64) * (1 - phase) ** 3;
    }
    return b;
}
// Loop stems on the same clock. Linear fades keep identical correlated stems at unity.
export function score(ctx, output, bpm, start = ctx.currentTime) {
    if (!Number.isFinite(bpm) ||
        bpm < 20 ||
        bpm > 480 ||
        !Number.isFinite(start) ||
        start < 0)
        throw RangeError("tempo");
    const beat = 60 / bpm;
    const nodes = new Map();
    let last;
    let next = start, closed = false;
    function switchTo(buffer, request = ctx.currentTime) {
        if (closed || !Number.isFinite(request) || request < 0 || nodes.size >= 16)
            throw RangeError("cue");
        const beats = Math.round(buffer.duration / beat);
        if (!beats ||
            Math.abs(buffer.duration - beats * beat) > 2 / buffer.sampleRate)
            throw RangeError("loop length");
        const t = start +
            Math.ceil((Math.max(next, request, ctx.currentTime) - start) / beat - 1e-9) *
                beat;
        const node = ctx.createBufferSource(), gain = ctx.createGain();
        node.loop = true;
        node.buffer = buffer;
        node.connect(gain).connect(output);
        node.onended = () => {
            nodes.delete(node);
            node.disconnect();
            gain.disconnect();
        };
        node.start(t);
        nodes.set(node, gain);
        if (last) {
            last.gain.gain.setValueAtTime(1, t);
            last.gain.gain.linearRampToValueAtTime(0, t + beat);
            last.node.stop(t + beat);
            gain.gain.setValueAtTime(0, t);
            gain.gain.linearRampToValueAtTime(1, t + beat);
        }
        last = { node, gain };
        next = t + beat;
        return t;
    }
    return {
        switchTo,
        dispose() {
            closed = true;
            for (const [node, gain] of nodes) {
                node.stop();
                node.disconnect();
                gain.disconnect();
                node.onended = null;
            }
            nodes.clear();
        },
    };
}
