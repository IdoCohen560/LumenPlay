export class ShaderError extends Error {
    variant;
    stage;
    log;
    source;
    constructor(variant, stage, log, source) {
        super(variant +
            " " +
            stage +
            " " +
            log +
            "\n" +
            source
                .split("\n")
                .map((s, i) => i + 1 + " | " + s)
                .join("\n"));
        this.variant = variant;
        this.stage = stage;
        this.log = log;
        this.source = source;
    }
    get line() {
        const m = this.log.match(/\d+[:(](\d+)/);
        return m ? Number(m[1]) : undefined;
    }
}
// Supply trusted GLSL only. Release all previous variants on any failure.
export function warmup(gl, variants, tier) {
    const programs = new Map();
    function dispose() {
        for (const program of programs.values())
            gl.deleteProgram(program);
        programs.clear();
    }
    try {
        for (const [name, variant] of Object.entries(variants)) {
            if (variant.expensive && tier !== "high")
                continue;
            const program = gl.createProgram();
            if (!program)
                throw Error("Cannot allocate program");
            programs.set(name, program);
            for (const stage of ["vertex", "fragment"]) {
                const shader = gl.createShader(stage === "vertex" ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER);
                if (!shader)
                    throw Error("Cannot allocate shader");
                try {
                    gl.shaderSource(shader, variant[stage]);
                    gl.compileShader(shader);
                    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
                        throw new ShaderError(name, stage, gl.getShaderInfoLog(shader) ?? "", variant[stage]);
                    gl.attachShader(program, shader);
                }
                finally {
                    gl.deleteShader(shader);
                }
            }
            gl.linkProgram(program);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS))
                throw new ShaderError(name, "link", gl.getProgramInfoLog(program) ?? "", variant.vertex + "\n" + variant.fragment);
        }
    }
    catch (e) {
        dispose();
        throw e;
    }
    return { get: (name) => programs.get(name), dispose };
}
const vertex = `#version 300 es
out vec2 uv;
void main(){
 uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(uv*2.-1.,0.,1.);
}`;
const header = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D image;
out vec4 color;
`;
// Final pass for a dedicated WebGL2 renderer. Samples a clamped RGBA texture.
export function compositor(gl, tier) {
    const shaders = warmup(gl, {
        copy: {
            vertex,
            fragment: header + "void main(){color=texture(image,uv);}",
        },
        soften: {
            vertex,
            expensive: true,
            fragment: header +
                `void main(){
 vec2 d=1./vec2(textureSize(image,0));
 vec2 x=vec2(d.x,0.),y=vec2(0.,d.y);
 color=.5*texture(image,uv)+.125*(texture(image,uv+x)+texture(image,uv-x)+texture(image,uv+y)+texture(image,uv-y));
 }`,
        },
    }, tier);
    return {
        dispose: shaders.dispose,
        present(texture, soften = true) {
            const effect = soften && shaders.get("soften") ? "soften" : "copy";
            const program = shaders.get(effect);
            if (!program)
                throw Error("Disposed compositor");
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
            for (const flag of [
                gl.BLEND,
                gl.CULL_FACE,
                gl.DEPTH_TEST,
                gl.STENCIL_TEST,
                gl.SCISSOR_TEST,
                gl.RASTERIZER_DISCARD,
            ])
                gl.disable(flag);
            gl.colorMask(true, true, true, true);
            gl.bindVertexArray(null);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindSampler(0, null);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.useProgram(program);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            return effect;
        },
    };
}
