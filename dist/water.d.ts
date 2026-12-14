export interface Splash {
    x: number;
    y: number;
    strength: number;
}
export declare function wavePeak(state: Float32Array): number;
export declare function waves(n: number): {
    readonly state: Float32Array<ArrayBuffer>;
    step(s?: Splash): number;
};
export declare function waterSurface(gpuCanvas: HTMLCanvasElement, cpuCanvas: HTMLCanvasElement, n: number, tier: "high" | "low"): Promise<{
    readonly backend: "cpu" | "webgpu";
    readonly material: "reflective" | "simple";
    readonly reason: string;
    advance(count?: number, s?: Splash): Promise<void>;
    snapshot(): Promise<Float32Array<ArrayBuffer>>;
    dispose(): void;
}>;
