const tile = 256, half = 76, height = 204;
const cell = (x) => Math.floor(x / tile);
export function platformer(level) {
    const { speed, jump } = level;
    if (!Array.isArray(level.rows))
        throw Error("INVALID_PLATFORM_LEVEL");
    const rows = level.rows.slice();
    const width = rows[0]?.length;
    if (!Number.isInteger(speed) ||
        speed < 8 ||
        speed > 40 ||
        !Number.isInteger(jump) ||
        jump < 32 ||
        jump > 76 ||
        rows.length < 4 ||
        rows.length > 64 ||
        width < 6 ||
        width > 128 ||
        rows.some((row) => typeof row !== "string" ||
            row.length !== width ||
            !/^[.S#=*!CE]+$/.test(row)))
        throw Error("INVALID_PLATFORM_LEVEL");
    const layout = rows.join("");
    const start = layout.indexOf("S"), exit = layout.indexOf("E");
    const key = (col, row) => row * width + col;
    function at(col, row) {
        return rows[row]?.[col];
    }
    function support(index) {
        return ["#", "="].includes(layout[index + width]);
    }
    if (start < 0 ||
        layout.lastIndexOf("S") !== start ||
        exit < 0 ||
        layout.lastIndexOf("E") !== exit ||
        !support(start))
        throw Error("INVALID_PLATFORM_ENDPOINTS");
    const bells = new Set();
    for (let i = 0; i < layout.length; i++) {
        if (layout[i] === "C" && !support(i))
            throw Error("UNSUPPORTED_CHECKPOINT");
        if (layout[i] === "*")
            bells.add(i);
    }
    const total = bells.size;
    let x = 0, y = 0, vy = 0, checkpoint = start, grounded = true, facing = 1, held = false, buffer = 0, grace = 0, falls = 0, won = false;
    function spawn() {
        x = (checkpoint % width) * tile + tile / 2;
        y = (Math.floor(checkpoint / width) + 1) * tile;
        vy = buffer = grace = 0;
        grounded = true;
    }
    spawn();
    function state() {
        return {
            x: x / tile,
            y: y / tile,
            dy: vy / tile,
            grounded,
            facing,
            falls,
            checkpoint,
            collected: total - bells.size,
            won,
        };
    }
    function step(input) {
        const events = [];
        if (won)
            return events;
        if (![-1, 0, 1].includes(input.direction) ||
            typeof input.jump !== "boolean")
            throw Error("INVALID_PLATFORM_INPUT");
        if (input.jump && !held)
            buffer = 7;
        if (!input.jump && held && vy < -22)
            vy = -22;
        held = input.jump;
        if (grounded)
            grace = 6;
        if (buffer && grace) {
            buffer = grace = 0;
            grounded = false;
            vy = -jump;
            events.push("jump");
        }
        if (buffer)
            buffer--;
        if (grace)
            grace--;
        const dx = input.direction * speed;
        if (dx) {
            facing = input.direction;
            x = Math.max(half, Math.min(width * tile - half, x + dx));
            const edge = cell(dx > 0 ? x + half - 1 : x - half);
            for (let row = cell(y - height); row <= cell(y - 1); row++) {
                if (at(edge, row) === "#")
                    x = dx > 0 ? edge * tile - half : (edge + 1) * tile + half;
            }
        }
        const before = y;
        vy = Math.min(96, vy + 2);
        y += vy;
        const was = grounded;
        grounded = false;
        if (y < height) {
            y = height;
            vy = 0;
        }
        const left = cell(x - half), right = cell(x + half - 1);
        for (let col = left; col <= right; col++) {
            if (vy > 0) {
                const row = cell(y), floor = at(col, row);
                if (floor === "#" || (floor === "=" && before <= row * tile)) {
                    y = row * tile;
                    grounded = true;
                    vy = 0;
                    if (!was)
                        events.push("land");
                }
            }
            else if (vy < 0 && at(col, cell(y - height)) === "#") {
                y = (cell(y - height) + 1) * tile + height;
                vy = 0;
            }
        }
        const touches = [];
        for (let row = cell(y - height); row <= cell(y - 1); row++)
            for (let col = left; col <= right; col++)
                touches.push(key(col, row));
        if (y - height >= rows.length * tile ||
            touches.some((i) => layout[i] === "!")) {
            falls++;
            spawn();
            events.push("fall");
            return events;
        }
        for (const i of touches) {
            if (bells.delete(i))
                events.push("bell");
            if (layout[i] === "C" && grounded && checkpoint !== i) {
                checkpoint = i;
                events.push("checkpoint");
            }
        }
        if (!bells.size && touches.includes(exit)) {
            won = true;
            events.push("finish");
        }
        return events;
    }
    function saveCheckpoint() {
        const collected = [];
        for (let i = 0; i < layout.length; i++)
            if (layout[i] === "*" && !bells.has(i))
                collected.push(i);
        return { version: 1, checkpoint, collected, falls };
    }
    function restoreCheckpoint(value) {
        const invalid = () => {
            throw Error("INVALID_PLATFORM_CHECKPOINT");
        };
        if (!value || typeof value !== "object" || Array.isArray(value))
            return invalid();
        const { version, checkpoint: point, collected, falls: count, } = value;
        if (version !== 1 ||
            !Number.isInteger(point) ||
            (point !== start && layout[point] !== "C") ||
            !Array.isArray(collected) ||
            collected.length > total ||
            !Number.isSafeInteger(count) ||
            count < 0 ||
            count >= Number.MAX_SAFE_INTEGER)
            return invalid();
        const taken = new Set();
        for (const index of collected) {
            if (!Number.isInteger(index) || layout[index] !== "*" || taken.has(index))
                return invalid();
            taken.add(index);
        }
        // Mutate only after checking the entire save. Never restore arbitrary
        // coordinates, velocity, jump state or a win flag from browser storage.
        bells.clear();
        for (let i = 0; i < layout.length; i++)
            if (layout[i] === "*" && !taken.has(i))
                bells.add(i);
        checkpoint = point;
        falls = count;
        facing = 1;
        held = won = false;
        spawn();
    }
    return {
        width,
        height: rows.length,
        total,
        state,
        step,
        saveCheckpoint,
        restoreCheckpoint,
        hasBell: (col, row) => Number.isInteger(col) &&
            Number.isInteger(row) &&
            col >= 0 &&
            col < width &&
            bells.has(key(col, row)),
    };
}
