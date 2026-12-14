export type Medium = "fire" | "smoke" | "cloud" | "fog";
export type VolumeTier = "high" | "low" | "reduced";
export declare function volumeBudget(tier: VolumeTier): {
    size: number;
    steps: number;
    octaves: number;
};
export declare function volume(gl: WebGL2RenderingContext, seed: number): {
    draw(medium: Medium, tier: VolumeTier, seconds: number, yaw?: number, drift?: number): void;
    dispose(): void;
};
