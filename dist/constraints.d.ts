import type { Vec } from "./rig.js";
export type Edge = [number, number];
export declare function constraints(rest: Vec[], edges: Edge[], pins: number[], radius?: number): {
    points: Vec[];
    release: (pose: Vec[], velocity?: Vec) => void;
    recover: (ticks?: number) => void;
    tick: (pose: Vec[], distance: number, cutoff: number, floor?: (x: number, z: number) => number) => number;
    readonly state: "animated" | "simulating" | "recovering";
};
export declare function cloth(columns: number, rows: number, spacing: number, origin: Vec): {
    rest: Vec[];
    body: {
        points: Vec[];
        release: (pose: Vec[], velocity?: Vec) => void;
        recover: (ticks?: number) => void;
        tick: (pose: Vec[], distance: number, cutoff: number, floor?: (x: number, z: number) => number) => number;
        readonly state: "animated" | "simulating" | "recovering";
    };
};
