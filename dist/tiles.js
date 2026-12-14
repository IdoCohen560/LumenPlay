function integer(n, min, max) {
    if (!Number.isSafeInteger(n) || n < min || n > max)
        throw RangeError("Invalid tile coordinate or budget");
}
// Coordinates in the map are tile indices. Camera and sprite positions use logical pixels.
export function tileMap({ tile, frames, chunk = 16, layers = 1, capacity = 65536, maxChunks = 16384, }) {
    integer(tile, 1, 4096);
    integer(frames, 1, 65535);
    integer(chunk, 1, 64);
    integer(layers, 1, 64);
    integer(capacity, 1, 1048576);
    integer(maxChunks, 1, 65536);
    const grid = Array.from({ length: layers }, () => new Map());
    const sprites = Array.from({ length: layers }, () => []);
    let size = 0;
    const buffer = new Float32Array(capacity * 3);
    function set(layer, x, y, frame) {
        integer(layer, 0, layers - 1);
        integer(x, -1e7, 1e7);
        integer(y, -1e7, 1e7);
        integer(frame, 0, frames);
        const cx = Math.floor(x / chunk), cy = Math.floor(y / chunk), k = cx + "," + cy;
        let block = grid[layer].get(k);
        if (!block) {
            if (!frame)
                return;
            if (size >= maxChunks)
                throw RangeError("Chunk limit");
            block = { cells: new Uint16Array(chunk * chunk), count: 0 };
            grid[layer].set(k, block);
            size++;
        }
        const i = (y - cy * chunk) * chunk + x - cx * chunk;
        block.count += Number(!!frame) - Number(!!block.cells[i]);
        block.cells[i] = frame;
        if (!block.count) {
            grid[layer].delete(k);
            size--;
        }
    }
    function batch({ x, y, width, height }, moving = []) {
        if (!Number.isFinite(x) ||
            !Number.isFinite(y) ||
            Math.abs(x) > 1e11 ||
            Math.abs(y) > 1e11)
            throw RangeError("Invalid camera");
        integer(width, 1, 32768);
        integer(height, 1, 32768);
        integer(moving.length, 0, 1048576);
        const left = Math.floor(x / tile), right = Math.ceil((x + width) / tile);
        const top = Math.floor(y / tile), bottom = Math.ceil((y + height) / tile);
        const x0 = Math.floor(left / chunk), x1 = Math.ceil(right / chunk);
        const y0 = Math.floor(top / chunk), y1 = Math.ceil(bottom / chunk);
        const probes = (x1 - x0) * (y1 - y0) * layers;
        if (probes > 1048576)
            throw RangeError("Camera spans too many chunks");
        for (const list of sprites)
            list.length = 0;
        for (const sprite of moving) {
            integer(sprite.layer, 0, layers - 1);
            integer(sprite.frame, 1, frames);
            if (!Number.isFinite(sprite.x) || !Number.isFinite(sprite.y))
                throw RangeError("Invalid sprite");
            if (sprite.x < x + width &&
                sprite.x + tile > x &&
                sprite.y < y + height &&
                sprite.y + tile > y)
                sprites[sprite.layer].push(sprite);
        }
        let count = 0, chunks = 0;
        function emit(u, v, frame) {
            if (count >= capacity)
                throw RangeError("Visible tile capacity exceeded");
            const i = 3 * count++;
            buffer[i] = u - x;
            buffer[i + 1] = v - y;
            buffer[i + 2] = frame;
        }
        for (let layer = 0; layer < layers; layer++) {
            for (let j = y0; j < y1; j++)
                for (let i = x0; i < x1; i++) {
                    const block = grid[layer].get(i + "," + j);
                    if (!block)
                        continue;
                    chunks++;
                    const u = i * chunk, v = j * chunk;
                    for (let row = Math.max(top, v); row < Math.min(bottom, v + chunk); row++)
                        for (let col = Math.max(left, u); col < Math.min(right, u + chunk); col++) {
                            const frame = block.cells[(row - v) * chunk + col - u];
                            if (frame)
                                emit(col * tile, row * tile, frame);
                        }
                }
            for (const s of sprites[layer])
                emit(s.x, s.y, s.frame);
        }
        return {
            width,
            height,
            tile,
            frames,
            probes,
            chunks,
            count,
            data: buffer.subarray(0, count * 3),
        };
    }
    return {
        set,
        batch,
        get size() {
            return size;
        },
        clear() {
            for (const layer of grid)
                layer.clear();
            size = 0;
        },
    };
}
const vertex = `#version 300 es
layout(location=0) in vec3 sprite;
uniform vec2 viewport;
uniform float tile;
uniform vec2 grid;
flat out vec2 cell;
out vec2 uv;
void main(){
 vec2 corner=vec2(gl_VertexID & 1,gl_VertexID >> 1);
 vec2 pos=(sprite.xy+corner*tile)/viewport;
 gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,0.,1.);
 float frame=sprite.z-1.;
 cell=vec2(mod(frame,grid.x),floor(frame/grid.x));
 uv=corner;
}`;
const fragment = `#version 300 es
precision highp float;
flat in vec2 cell;
in vec2 uv;
uniform vec2 grid;
uniform sampler2D atlas;
out vec4 pixel;
void main(){
 ivec2 size=textureSize(atlas,0)/ivec2(grid);
 ivec2 local=clamp(ivec2(uv*vec2(size)),ivec2(0),size-1);
 pixel=texelFetch(atlas,ivec2(cell)*size+local,0);
}`;
// This driver owns GL state on its canvas. Recreate after context restoration.
export function atlasRenderer(gl, source, frameSize) {
    integer(frameSize, 1, 4096);
    const cols = source.width / frameSize, rows = source.height / frameSize;
    integer(cols, 1, 65535);
    integer(rows, 1, 65535);
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (source.width > max || source.height > max)
        throw RangeError("Atlas too large");
    const program = gl.createProgram(), vao = gl.createVertexArray(), buffer = gl.createBuffer(), texture = gl.createTexture();
    let closed = false, allocated = 0;
    function destroy() {
        if (closed)
            return;
        closed = true;
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(buffer);
        gl.deleteTexture(texture);
        gl.deleteProgram(program);
    }
    try {
        if (!program || !vao || !buffer || !texture)
            throw Error("Renderer allocation failed");
        for (const [type, src] of [
            [gl.VERTEX_SHADER, vertex],
            [gl.FRAGMENT_SHADER, fragment],
        ]) {
            const shader = gl.createShader(type);
            if (!shader)
                throw Error("Shader allocation failed");
            gl.shaderSource(shader, src);
            gl.compileShader(shader);
            const error = gl.getShaderInfoLog(shader);
            gl.attachShader(program, shader);
            gl.deleteShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
                throw Error(error ?? "Shader compilation failed");
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS))
            throw Error(gl.getProgramInfoLog(program) ?? "Program link failed");
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(0, 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        for (const key of [gl.TEXTURE_MAG_FILTER, gl.TEXTURE_MIN_FILTER])
            gl.texParameteri(gl.TEXTURE_2D, key, gl.NEAREST);
        for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
            gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.useProgram(program);
        gl.uniform2f(gl.getUniformLocation(program, "grid"), cols, rows);
        gl.uniform1i(gl.getUniformLocation(program, "atlas"), 0);
        const viewport = gl.getUniformLocation(program, "viewport"), tile = gl.getUniformLocation(program, "tile");
        function draw(frame) {
            if (closed)
                throw Error("Atlas renderer closed");
            if (frame.frames > cols * rows ||
                frame.data.length % 3 ||
                frame.data.length > 3 * 1048576)
                throw Error("Atlas mismatch");
            gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            if (!frame.data.length)
                return;
            gl.useProgram(program);
            gl.bindVertexArray(vao);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            if (frame.data.byteLength > allocated) {
                allocated = 2 ** Math.ceil(Math.log2(frame.data.byteLength));
                gl.bufferData(gl.ARRAY_BUFFER, allocated, gl.DYNAMIC_DRAW);
            }
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, frame.data);
            gl.uniform2f(viewport, frame.width, frame.height);
            gl.uniform1f(tile, frame.tile);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, frame.data.length / 3);
        }
        return { draw, destroy };
    }
    catch (e) {
        destroy();
        throw e;
    }
}
