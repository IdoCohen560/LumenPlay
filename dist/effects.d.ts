export interface Burst {
    seed: number;
    count: number;
    life: number;
    speed: number;
    gravity: number;
    color: string;
    radius: readonly number[];
    opacity: readonly number[];
}
export declare function particles(recipe: Burst, width: number, height: number, tier: "low" | "high"): {
    burst: (x: number, y: number) => number;
    step: () => void;
    frame: (draw?: (x: number, y: number, radius: number, alpha: number, color: string) => void) => {
        live: number;
        drawn: number;
        peak: number;
    };
    capacity: number;
    overlap: number;
};
