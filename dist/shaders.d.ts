export interface Variant {
    vertex: string;
    fragment: string;
    expensive?: boolean;
}
export type Tier = "low" | "high";
export declare class ShaderError extends Error {
    readonly variant: string;
    readonly stage: "vertex" | "fragment" | "link";
    readonly log: string;
    readonly source: string;
    constructor(variant: string, stage: "vertex" | "fragment" | "link", log: string, source: string);
    get line(): number | undefined;
}
export declare function warmup(gl: WebGL2RenderingContext, variants: Record<string, Variant>, tier: Tier): {
    get: (name: string) => WebGLProgram | undefined;
    dispose: () => void;
};
export declare function compositor(gl: WebGL2RenderingContext, tier: Tier): {
    dispose: () => void;
    present(texture: WebGLTexture, soften?: boolean): "copy" | "soften";
};
