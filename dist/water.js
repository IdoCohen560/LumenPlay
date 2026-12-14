/// <reference types="@webgpu/types" />
function grid(n) {
    if (!Number.isInteger(n) || n < 8 || n > 256)
        throw RangeError("grid size");
    return 2 * n * n;
}
function impulse(n, s) {
    if (!s)
        return -1;
    if (![s.x, s.y].every((v) => Number.isInteger(v) && v > 0 && v < n - 1) ||
        !Number.isFinite(s.strength) ||
        Math.abs(s.strength) > 1)
        throw RangeError("splash");
    return s.x + s.y * n;
}
export function wavePeak(state) {
    let high = 0;
    for (let i = 0; i < state.length; i++)
        high = Math.max(high, Math.abs(state[i]));
    if (!(high <= 8))
        throw RangeError("unstable wave field");
    return high;
}
// Interleaved height and velocity, with a fixed zero boundary.
export function waves(n) {
    let current = new Float32Array(grid(n)), next = new Float32Array(current.length);
    return {
        get state() {
            return current;
        },
        step(s) {
            const hit = 2 * impulse(n, s);
            for (let y = 1; y < n - 1; y++)
                for (let i = 2 * (y * n + 1), end = 2 * (y * n + n - 1); i < end; i += 2) {
                    const h = current[i];
                    const lap = current[i - 2] +
                        current[i + 2] +
                        current[i - 2 * n] +
                        current[i + 2 * n] -
                        4 * h;
                    const v = (current[i + 1] + lap * 0.2 + (i === hit ? s.strength : 0)) *
                        0.975;
                    next[i] = h + v;
                    next[i + 1] = v;
                }
            const old = current;
            current = next;
            next = old;
            return wavePeak(current);
        },
    };
}
function simulation(n) {
    return `
struct Force { index:u32, strength:f32 }
@group(0) @binding(0) var<storage,read> src:array<vec2f>;
@group(0) @binding(1) var<storage,read_write> dst:array<vec2f>;
@group(0) @binding(2) var<uniform> force:Force;
const N = ${n}u;
@compute @workgroup_size(8,8)
fn step(@builtin(global_invocation_id) p:vec3u) {
 if(p.x==0u || p.y==0u || p.x>=N-1u || p.y>=N-1u){return;}
 let i=p.y*N+p.x;
 let h=src[i].x;
 let lap=src[i-1u].x+src[i+1u].x+src[i-N].x+src[i+N].x-4.*h;
 let v=(src[i].y+.2*lap+select(0.,force.strength,i==force.index))*.975;
 dst[i]=vec2f(h+v,v);
}`;
}
function material(n, rich) {
    return `
@group(0) @binding(0) var<storage,read> field:array<vec2f>;
struct Vertex { @builtin(position) position:vec4f, @location(0) uv:vec2f }
@vertex fn screen(@builtin(vertex_index) i:u32)->Vertex{
 let p=vec2f(f32((i<<1u)&2u),f32(i&2u));
 return Vertex(vec4f(p*2.-1.,0.,1.),vec2f(p.x,1.-p.y));
}
const N=${n}u;
fn sampleHeight(p:vec2f)->f32{
 let a=clamp(p,vec2f(0.),vec2f(f32(N-2u)));
 let k=vec2u(a);
 let i=k.y*N+k.x;
 let f=fract(a);
 return mix(mix(field[i].x,field[i+1u].x,f.x),mix(field[i+N].x,field[i+N+1u].x,f.x),f.y);
}
@fragment fn water(v:Vertex)->@location(0) vec4f{
 let q=clamp(vec2u(v.uv*f32(N)),vec2u(1u),vec2u(N-2u));
 let i=q.y*N+q.x;
 let base=mix(vec3f(.025,.15,.23),vec3f(.06,.55,.55),v.uv.y);
 let h=field[i].x;
 ${rich
        ? `
 let p=v.uv*f32(N)-.5;
 let dx=vec2f(.8,0.);
 let dy=vec2f(0.,.8);
 let normal=normalize(vec3f(sampleHeight(p-dx)-sampleHeight(p+dx),sampleHeight(p-dy)-sampleHeight(p+dy),.065));
 let sun=normalize(vec3f(-.42,-.36,1.));
 let spec=pow(max(dot(normal,sun),0.),32.);
 let glow=vec3f(1.,.89,.60)*spec;
 let uv=v.uv+.05*normal.xy;
 let lines=sin(uv.x*22.+cos(uv.y*14.))+cos(uv.y*26.+cos(uv.x*16.));
 let caustic=.12*pow(max(0.,1.-abs(lines)),6.);
 let bed=base+vec3f(.4,.95,1.)*caustic;
 let sky=vec3f(.61,.91,1.)*pow(1.-normal.z,2.);
 return vec4f(bed+sky+glow+normal.x*.18+abs(sampleHeight(p))*.65,1.);
 `
        : `return vec4f(base+abs(h)*1.8,1.);`}
}`;
}
async function pipelines(device, canvas, n, rich) {
    const context = canvas.getContext("webgpu");
    if (!context)
        throw Error("canvas unavailable");
    const format = navigator.gpu.getPreferredCanvasFormat();
    const module = device.createShaderModule({ code: material(n, rich) });
    const [compute, render] = await Promise.all([
        device.createComputePipelineAsync({
            layout: "auto",
            compute: {
                module: device.createShaderModule({ code: simulation(n) }),
                entryPoint: "step",
            },
        }),
        device.createRenderPipelineAsync({
            layout: "auto",
            vertex: { module, entryPoint: "screen" },
            fragment: { module, entryPoint: "water", targets: [{ format }] },
        }),
    ]);
    context.configure({ device, format, alphaMode: "opaque" });
    const size = grid(n) * 4;
    const buffers = [0, 1].map(() => device.createBuffer({
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    }));
    const forces = [0, 1].map(() => device.createBuffer({
        size: 8,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }));
    const staging = device.createBuffer({
        size,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    function group(pipeline, buffers) {
        return device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: buffers.map((buffer, binding) => ({
                binding,
                resource: { buffer },
            })),
        });
    }
    const groups = buffers.map((buffer, i) => forces.map((f) => group(compute, [buffer, buffers[1 - i], f])));
    const draws = buffers.map((buffer) => group(render, [buffer]));
    let front = 0;
    return {
        run(count, s) {
            if (s) {
                const data = new ArrayBuffer(8);
                new Uint32Array(data)[0] = impulse(n, s);
                new Float32Array(data)[1] = s.strength;
                device.queue.writeBuffer(forces[1], 0, data);
            }
            const encoder = device.createCommandEncoder();
            const pass = encoder.beginComputePass();
            pass.setPipeline(compute);
            for (let j = 0; j < count; j++) {
                pass.setBindGroup(0, groups[front][s && j === 0 ? 1 : 0]);
                pass.dispatchWorkgroups(Math.ceil(n / 8), Math.ceil(n / 8));
                front = 1 - front;
            }
            pass.end();
            const frame = encoder.beginRenderPass({
                colorAttachments: [
                    {
                        view: context.getCurrentTexture().createView(),
                        loadOp: "clear",
                        storeOp: "store",
                    },
                ],
            });
            frame.setPipeline(render);
            frame.setBindGroup(0, draws[front]);
            frame.draw(3);
            frame.end();
            device.queue.submit([encoder.finish()]);
        },
        async read() {
            const encoder = device.createCommandEncoder();
            encoder.copyBufferToBuffer(buffers[front], 0, staging, 0, size);
            device.queue.submit([encoder.finish()]);
            await staging.mapAsync(GPUMapMode.READ);
            try {
                return new Float32Array(staging.getMappedRange().slice(0));
            }
            finally {
                staging.unmap();
            }
        },
        close() {
            context.unconfigure();
        },
    };
}
// Use two canvases because WebGPU and 2D contexts cannot share a canvas.
export async function waterSurface(gpuCanvas, cpuCanvas, n, tier) {
    const cpu = waves(n);
    if (cpuCanvas === gpuCanvas)
        throw RangeError("distinct canvases required");
    cpuCanvas.width = cpuCanvas.height = n;
    const ctx = cpuCanvas.getContext("2d");
    if (!ctx)
        throw Error("2d unavailable");
    const pixels = ctx.createImageData(n, n);
    function paint() {
        const data = pixels.data;
        for (let i = 0; i < n * n; i++) {
            const light = Math.abs(cpu.state[i * 2]) * 459, depth = Math.floor(i / n) / n;
            data[i * 4] = 6 + 9 * depth + light;
            data[i * 4 + 1] = 38 + 102 * depth + light;
            data[i * 4 + 2] = 59 + 81 * depth + light;
            data[i * 4 + 3] = 255;
        }
        ctx.putImageData(pixels, 0, 0);
    }
    let gpu;
    let device;
    let reason = "", busy = false, closed = false;
    let pending = [];
    function fallback(why) {
        if (closed || reason)
            return;
        reason = why;
        gpu?.close();
        gpu = undefined;
        device?.destroy();
        for (const s of pending)
            cpu.step(s);
        pending = [];
        cpuCanvas.hidden = false;
        gpuCanvas.hidden = true;
        paint();
    }
    try {
        const adapter = await navigator.gpu?.requestAdapter();
        if (!adapter)
            fallback("adapter unavailable");
        else {
            device = await adapter.requestDevice();
            const active = device;
            const ready = await pipelines(active, gpuCanvas, n, tier === "high");
            gpu = ready;
            gpuCanvas.hidden = false;
            cpuCanvas.hidden = true;
            active.lost.then(() => fallback("device lost"));
            active.addEventListener("uncapturederror", () => fallback("device error"));
        }
    }
    catch {
        fallback("initialization failed");
    }
    function begin() {
        if (closed || busy)
            throw Error(closed ? "closed" : "busy");
        busy = true;
    }
    async function checkpoint() {
        if (!gpu)
            return;
        let data;
        try {
            data = await gpu.read();
        }
        catch {
            if (closed)
                throw Error("closed");
            fallback("readback failed");
            return;
        }
        if (closed)
            throw Error("closed");
        if (!gpu)
            return;
        try {
            wavePeak(data);
        }
        catch {
            fallback("unstable GPU field");
            return;
        }
        cpu.state.set(data);
        pending = [];
    }
    return {
        get backend() {
            return gpu ? "webgpu" : "cpu";
        },
        get material() {
            return gpu && tier === "high" ? "reflective" : "simple";
        },
        get reason() {
            return reason;
        },
        async advance(count = 1, s) {
            if (!Number.isInteger(count) || count < 1 || count > 60)
                throw RangeError("step count");
            impulse(n, s);
            begin();
            try {
                if (gpu) {
                    pending.push(s ? { ...s } : undefined);
                    for (let j = 1; j < count; j++)
                        pending.push(undefined);
                    try {
                        gpu.run(count, s);
                    }
                    catch {
                        fallback("submit failed");
                    }
                    if (pending.length >= 120)
                        await checkpoint();
                }
                else {
                    for (let j = 0; j < count; j++)
                        cpu.step(j === 0 ? s : undefined);
                    paint();
                }
            }
            finally {
                busy = false;
            }
        },
        async snapshot() {
            begin();
            try {
                await checkpoint();
                return cpu.state.slice();
            }
            finally {
                busy = false;
            }
        },
        dispose() {
            if (closed)
                return;
            closed = true;
            gpu?.close();
            gpu = undefined;
            device?.destroy();
            pending = [];
        },
    };
}
